import { Router, Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { YieldRoute } from '../services/yields';
import { countCall, KEYLESS } from '../services/api-keys';
import { agentName, noteCall, rememberAgent } from '../services/api-callers';
import { callerOf, identifyAgent, limiter } from './v1-access';
import { x402 } from './x402';
import { SITE, publicRoute } from './v1-shape';
import {
  Answer,
  ApiFail,
  changesAnswer,
  fillsAnswer,
  healthAnswer,
  historyAnswer,
  matchAnswer,
  methodologyAnswer,
  protocolsAnswer,
  routeAnswer,
  routesAnswer,
  siteTokens,
  statusAnswer,
  watchAnswer,
} from './v1-data';

/**
 * MCP SERVER (/mcp)
 * The public API's judgement as tools an AI agent can call: Claude, Cursor, Grok, or any client that speaks the Model
 * Context Protocol over Streamable HTTP. Read only, like /v1: nothing here builds a transaction or reads a wallet, and
 * every answer is the same data /v1 serves (v1-data.ts). A key comes as x-api-key or Authorization: Bearer.
 *
 * Stateless: no session, no event stream. Each POST carries one JSON-RPC message (or a batch, for 2025-03-26 clients)
 * and gets a JSON answer. GET from an MCP client gets 405, as the spec allows a server that offers no stream. The
 * server is public and takes no cookies or credentials, so it accepts any Origin: a DNS rebinding page could only read
 * what anyone can read here.
 *
 * Limits and counting are the public API's: one budget across /v1 and /mcp per key or client, and each tool call is
 * counted per day, client and tool ("MCP get_route"), never an IP or the arguments.
 */

export const MCP_SERVER_VERSION = '1.0.0';
export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LATEST = MCP_PROTOCOL_VERSIONS[0];

const INSTRUCTIONS = [
  "Hermes compares Solana yield routes for SOL and USDC and rates each with a Safety Score from 0 to 100 built from live data: size, track record, 30-day outflows and how easily a deposit can leave, less deductions for a failed backing check, a pause by Hermes's minute watch, validator concentration and past incidents.",
  "Every minute Hermes also watches each route for a token's value jumping or falling more than it ever does, deposits running and collateral off its price (after the Hylo exploit of 11 Dec 2026). A route's watch field says what it sees and whether Hermes paused new deposits: tell people when it is set.",
  "Hermes also watches the staking tokens its routes hold or lend against, across Solana, around the clock. A value that moves inside one epoch is the Hylo signature. solana_watch lists the open signs and the Hermes routes exposed to each.",
  'These tools are read only. They never move funds, build a transaction or read a wallet.',
  'Rates and shares are decimals: an apy of 0.05 is 5%. APY is today\'s rate, never a promise of returns.',
  'Top rated means a Safety Score of 80 or more and low risk. A high score means less risk found in the data Hermes reads, not none: never call a route guaranteed, risk-free or the safest.',
  'When you cite a number, say where it comes from and when it was read (each route\'s source and updatedAt). Link the route\'s page so people can see how its score was worked out.',
  'Hermes routes to these protocols. It is not partnered with them.',
  'Start with list_routes or match_routes, then get_route for one route in full.',
].join('\n');

// ---------- Tools ----------

type JsonSchema = {
  type: 'object';
  properties: Record<string, { type: 'string' | 'boolean' | 'number' | 'integer'; description: string; enum?: (string | number)[]; default?: unknown }>;
  required?: string[];
  additionalProperties: false;
};

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  run: (args: Record<string, unknown>) => Promise<Answer> | Answer;
}

const ROUTE_ID = {
  type: 'string' as const,
  description: 'The route: its id (jito), its page slug (jitosol, kamino-lend-usdc) or the mint address of the token it gives',
};

/** A route in one line for a list: the numbers that compare routes, with the page that explains them */
function routeRow(route: YieldRoute) {
  const r = publicRoute(route);
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    protocol: r.protocol,
    type: r.type,
    token: r.token,
    receipt: r.receipt,
    apy: r.apy,
    apyWindow: r.apyWindow,
    reward: r.reward,
    tvlUsd: r.tvlUsd,
    safetyScore: r.safety?.score ?? null,
    topRated: r.topRated,
    risk: r.risk,
    exitCost: r.exitCost,
    utilization: r.utilization,
    withdrawable: r.withdrawable,
    backing: r.backing?.status ?? null,
    watch: r.watch ? { depositsPaused: r.watch.depositsPaused, signs: r.watch.events.map((e) => e.title) } : null,
    depositsOpen: r.deposit.open,
    depositCap: r.deposit.cap,
    source: r.source,
    updatedAt: r.updatedAt,
    page: r.links.page,
  };
}

const TOOLS: Tool[] = [
  {
    name: 'list_routes',
    title: 'List yield routes',
    description:
      "Every live Solana yield route Hermes routes to, Safety Score first, then APY. Each row: today's APY and the window it covers, TVL, Safety Score (0 to 100), Top rated, risk tier, exit cost (liquid staking), the share borrowed (lending) or that can leave now, the backing check, whether deposits are open, the rate's source and the route's page. Call get_route for the score part by part, market terms and swap depth.",
    inputSchema: {
      type: 'object',
      properties: {
        token: { type: 'string', enum: siteTokens(), description: 'Only routes for this deposit token' },
        topRated: { type: 'boolean', description: 'Only Top rated routes: Safety Score 80 or more and low risk' },
        mint: { type: 'string', description: "A token's mint address: a deposit token's lists every route for it, a staking or jl token's the one route that gives it" },
      },
      additionalProperties: false,
    },
    run: async (args) => {
      const { data, meta } = await routesAnswer({ token: args.token, topRated: args.topRated === true, mint: args.mint });
      return { data: data.map(routeRow), meta };
    },
  },
  {
    name: 'get_route',
    title: 'Get one route in full',
    description:
      "One route in full: the Safety Score part by part (size, track record, 30-day outflows, exit) with each part's points, what it measured and its source, every deduction, market terms (room under the deposit limit, borrowers' highest LTV and liquidation threshold, the withdrawal cap, the protocol's cut), the backing check read from the chain, what the minute watch sees, what backs a lending route's loans (collateral, its market and protocol prices), exit cost and swap depth at sizes from 0.1 to 10,000.",
    inputSchema: { type: 'object', properties: { id: ROUTE_ID }, required: ['id'], additionalProperties: false },
    run: (args) => routeAnswer(String(args.id)),
  },
  {
    name: 'route_history',
    title: 'Route history',
    description:
      "A route's APY, TVL and deposits (each bin's median) and its lowest Safety Score over the last 7, 30 or 90 days, from Hermes's own readings every 10 minutes. Bins are an hour, 6 hours or a day.",
    inputSchema: {
      type: 'object',
      properties: { id: ROUTE_ID, days: { type: 'integer', enum: [7, 30, 90], default: 30, description: 'How far back' } },
      required: ['id'],
      additionalProperties: false,
    },
    run: (args) => historyAnswer(String(args.id), args.days),
  },
  {
    name: 'route_changes',
    title: 'Route term changes',
    description:
      "Every change to a route's market parameters in the last 90 days, with its date, before and after: deposit and borrow limits, LTVs and liquidation thresholds, collateral, fees, the withdrawal cap, the rate curve and the price feed.",
    inputSchema: { type: 'object', properties: { id: ROUTE_ID }, required: ['id'], additionalProperties: false },
    run: (args) => changesAnswer(String(args.id)),
  },
  {
    name: 'list_protocols',
    title: 'List protocols',
    description:
      "Each protocol Hermes routes to: its routes with their scores and APYs, total TVL, its Safety Score range, its worst backing check, and incidents from DefiLlama's hacks list that count against its score.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => protocolsAnswer(),
  },
  {
    name: 'match_routes',
    title: 'Match routes to a need',
    description:
      "The routes that fit a need, ranked the way the Hermes app's Match ranks them: by what the amount leaves over the horizon at today's APY once the exit cost is taken off (leaves, in the token). risk: low keeps Top rated routes only, moderate a Safety Score of 60 or more and not high risk, any every route. access: any-day leaves out lending reserves 95% or more borrowed, can-wait keeps them. Over a month, lending can beat a staking token with a higher APY, since selling the token back costs more than a month earns.",
    inputSchema: {
      type: 'object',
      properties: {
        token: { type: 'string', enum: siteTokens(), description: 'The token to deposit' },
        risk: { type: 'string', enum: ['low', 'moderate', 'any'], default: 'low', description: 'How much risk' },
        horizon: { type: 'string', enum: ['1m', '6m', '1y'], default: '1y', description: 'How long the deposit stays' },
        access: { type: 'string', enum: ['any-day', 'can-wait'], default: 'any-day', description: 'Whether the money may be needed any day' },
        amount: { type: 'number', default: 1, description: 'The amount, in the token' },
      },
      required: ['token'],
      additionalProperties: false,
    },
    run: async (args) => {
      const { data, meta } = await matchAnswer(args);
      return { data: data.map(({ rank, leaves, route }) => ({ rank, leaves, route: routeRow(route) })), meta };
    },
  },
  {
    name: 'swap_fills',
    title: 'Swap fills',
    description:
      "What Hermes's own swaps really filled at against their Jupiter quotes over 30 days, by pair, size and venues (only where 5 or more landed): the mean, spread and 95th percentile shortfall in basis points, refusals, and the slippage Hermes now sets from them. Also which chains of a withdrawal, a swap and a deposit fit in one transaction.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => fillsAnswer(),
  },
  {
    name: 'safety_methodology',
    title: 'Safety Score method',
    description:
      'How the Safety Score is worked out today: its four parts and their thresholds, every deduction, the live settings (Top rated from, moderate from) and every change to the method with its date.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => methodologyAnswer(),
  },
  {
    name: 'deposit_status',
    title: 'Deposit status',
    description: 'Whether Hermes takes deposits right now, why not when paused, and any notice shown on the site.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => statusAnswer(),
  },
  {
    name: 'solana_watch',
    title: 'Solana-wide watch',
    description:
      "Open signs on staking tokens across Solana that Hermes's routes hold or lend against: a value that moved more than staking explains, in the last day (inside one epoch is the signature of the Hylo exploit), with the Hermes routes exposed to each and what Hermes did there (paused deposits, alerted, or recorded). live says whether the watch is reading now.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => watchAnswer(),
  },
  {
    name: 'service_health',
    title: 'Service health',
    description:
      "Whether Hermes is working right now: listed routes with a live rate (and which are missing), when rates were last recorded, whether deposits are open, and uptime from Hermes's own record (a mark every 5 minutes) over the last 90 days, with the last 7 days one by one.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async () => {
      const { data, meta } = await healthAnswer();
      const uptime = data.uptime && { since: data.uptime.since, slotMinutes: data.uptime.slotMinutes, total: data.uptime.total, last7Days: data.uptime.days.slice(-7) };
      return { data: { ...data, uptime }, meta };
    },
  },
];

const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

const toolList = () =>
  TOOLS.map(({ name, title, description, inputSchema }) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));

/** Check a call's arguments against the tool's schema. Numbers and booleans sent as strings are read as such. */
function checkArgs(tool: Tool, given: unknown): Record<string, unknown> {
  if (given !== undefined && (given === null || typeof given !== 'object' || Array.isArray(given))) throw new ApiFail(400, 'bad_arguments', 'arguments must be an object');
  const args = { ...((given as Record<string, unknown>) ?? {}) };
  const { properties, required = [] } = tool.inputSchema;
  for (const key of Object.keys(args)) {
    const spec = properties[key];
    if (!spec) throw new ApiFail(400, 'bad_arguments', `Unknown argument ${key}. ${tool.name} takes ${Object.keys(properties).join(', ') || 'no arguments'}.`);
    let value = args[key];
    if (value === null || value === undefined) {
      delete args[key];
      continue;
    }
    if ((spec.type === 'number' || spec.type === 'integer') && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) value = Number(value);
    if (spec.type === 'boolean' && (value === 'true' || value === 'false')) value = value === 'true';
    const ok =
      spec.type === 'string'
        ? typeof value === 'string'
        : spec.type === 'boolean'
          ? typeof value === 'boolean'
          : typeof value === 'number' && Number.isFinite(value) && (spec.type === 'number' || Number.isInteger(value));
    if (!ok) throw new ApiFail(400, 'bad_arguments', `${key} must be ${spec.type === 'integer' ? 'a whole number' : `a ${spec.type}`}`);
    if (spec.enum && !spec.enum.includes(typeof value === 'string' && key === 'token' ? value.toUpperCase() : (value as string | number)))
      throw new ApiFail(400, 'bad_arguments', `${key} must be one of ${spec.enum.join(', ')}`);
    args[key] = value;
  }
  for (const key of required) if (args[key] === undefined) throw new ApiFail(400, 'bad_arguments', `${key} is required`);
  return args;
}

// The client's key (or keyless), and the request, to name where the call came from (services/api-callers.ts)
interface Caller {
  client: string;
  req: Request;
}

async function callTool(name: string, given: unknown, { client, req }: Caller) {
  const tool = BY_NAME.get(name)!;
  countCall(client, `MCP ${name}`);
  noteCall(req, client, `MCP ${name}`);
  try {
    const answer = await tool.run(checkArgs(tool, given));
    // The JSON as text for every client, and as structured content for clients that read it (2025-06-18 and later)
    return { content: [{ type: 'text', text: JSON.stringify(answer) }], structuredContent: answer, isError: false };
  } catch (error) {
    // A tool's own failure goes back as its result, so the agent can read it and try again
    if (error instanceof ApiFail) return { content: [{ type: 'text', text: `${error.message} (${error.code})` }], isError: true };
    logger.error(`MCP ${name} failed: ${error instanceof Error ? error.message : error}`);
    return { content: [{ type: 'text', text: 'Something failed on Hermes. Try again shortly. (internal)' }], isError: true };
  }
}

// ---------- JSON-RPC ----------

type Id = string | number;
const rpcError = (id: Id | null, code: number, message: string) => ({ jsonrpc: '2.0' as const, id, error: { code, message } });
const rpcResult = (id: Id, result: unknown) => ({ jsonrpc: '2.0' as const, id, result });

/** One message: the answer to a request, or null for a notification or a response */
async function handleMessage(message: unknown, caller: Caller) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return rpcError(null, -32600, 'Invalid Request: a JSON-RPC message is an object');
  const msg = message as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  const hasId = 'id' in msg && msg.id !== undefined;
  const id = typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : null;
  if (msg.jsonrpc !== '2.0') return hasId ? rpcError(id, -32600, 'Invalid Request: jsonrpc must be "2.0"') : null;
  // A response from the client (Hermes never asks it anything), or a notification: nothing to answer
  if (typeof msg.method !== 'string') return hasId && !('result' in msg || 'error' in msg) ? rpcError(id, -32600, 'Invalid Request: method is missing') : null;
  if (!hasId) return null;
  if (id === null) return rpcError(null, -32600, 'Invalid Request: id must be a string or a number');

  const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;
  switch (msg.method) {
    case 'initialize': {
      countCall(caller.client, 'MCP connect');
      // The name the agent gives itself (Claude, Cursor, Grok), kept an hour for its later calls under a hash
      const info = params.clientInfo && typeof params.clientInfo === 'object' ? (params.clientInfo as Record<string, unknown>) : {};
      const agent = agentName(info.name);
      if (agent) rememberAgent(caller.req, agent);
      noteCall(caller.req, caller.client, 'MCP connect', agent);
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return rpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : LATEST,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'hermes', title: 'Hermes', version: MCP_SERVER_VERSION, websiteUrl: SITE },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: toolList() });
    case 'tools/call': {
      const name = params.name;
      if (typeof name !== 'string' || !BY_NAME.has(name)) return rpcError(id, -32602, `Unknown tool: ${String(name)}. Call tools/list for the tools.`);
      return rpcResult(id, await callTool(name, params.arguments, caller));
    }
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

// ---------- HTTP ----------

const router = Router();
router.use(identifyAgent);
router.use(x402);
router.use(limiter);
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.set('X-Hermes-Api', 'mcp');
  res.set('Cache-Control', 'no-store');
  return next();
});

const httpError = (res: Response, status: number, message: string) => res.status(status).json(rpcError(null, -32000, message));

router.post('/', async (req: Request, res: Response) => {
  try {
    const version = req.headers['mcp-protocol-version'];
    if (typeof version === 'string' && !MCP_PROTOCOL_VERSIONS.includes(version))
      return httpError(res, 400, `Bad Request: Unsupported protocol version: ${version} (supported versions: ${MCP_PROTOCOL_VERSIONS.join(', ')})`);
    if (!req.is('application/json')) return httpError(res, 415, 'Unsupported Media Type: Content-Type must be application/json');
    const caller: Caller = { client: callerOf(res, KEYLESS), req };
    const body: unknown = req.body;
    if (Array.isArray(body)) {
      if (body.length === 0 || body.length > 20) return res.status(400).json(rpcError(null, -32600, 'Invalid Request: a batch holds 1 to 20 messages'));
      const answers = (await Promise.all(body.map((message) => handleMessage(message, caller)))).filter((a) => a !== null);
      return answers.length ? res.json(answers) : res.status(202).end();
    }
    const answer = await handleMessage(body, caller);
    return answer ? res.json(answer) : res.status(202).end();
  } catch (error) {
    logger.error(`MCP request failed: ${error instanceof Error ? error.message : error}`);
    if (!res.headersSent) res.status(500).json(rpcError(null, -32603, 'Internal error'));
    return undefined;
  }
});

// No event stream and no sessions. A person who opens the address in a browser gets a note on how to connect.
router.get('/', (req: Request, res: Response) => {
  if (String(req.headers.accept ?? '').includes('text/event-stream')) return res.set('Allow', 'POST').status(405).json(rpcError(null, -32000, 'Method not allowed.'));
  return res.json({
    name: 'Hermes MCP server',
    transport: 'Streamable HTTP. POST JSON-RPC messages to this address.',
    tools: TOOLS.map((tool) => tool.name),
    protocolVersions: MCP_PROTOCOL_VERSIONS,
    docs: `${SITE}/docs/api#mcp`,
  });
});
router.delete('/', (_req: Request, res: Response) => res.set('Allow', 'GET, POST').status(405).json(rpcError(null, -32000, 'Method not allowed: this server keeps no sessions.')));
router.all('/', (_req: Request, res: Response) => res.set('Allow', 'GET, POST').status(405).json(rpcError(null, -32000, 'Method not allowed.')));
router.use((_req: Request, res: Response) => res.status(404).json(rpcError(null, -32000, 'Not found. The MCP server is at /mcp.')));

/** A body that isn't JSON gets a JSON-RPC parse error, not the API's 500 */
export function mcpParseError(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json(rpcError(null, -32700, 'Parse error: Invalid JSON'));
  if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') return res.status(413).json(rpcError(null, -32000, 'Payload too large'));
  return next(err);
}

export const MCP_TOOL_NAMES = TOOLS.map((tool) => tool.name);
export default router;
