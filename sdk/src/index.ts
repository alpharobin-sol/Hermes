import type {
  ApiErrorBody,
  Changes,
  Fills,
  History,
  MatchMeta,
  MatchParams,
  MatchResult,
  Meta,
  Methodology,
  Protocol,
  HermesResponse,
  Route,
  RouteDetail,
  RoutesMeta,
  Status,
  Token,
} from './types.js';

export * from './types.js';

export const DEFAULT_BASE_URL = 'https://hermes-api-pyw9.onrender.com';

export interface HermesOptions {
  /**
   * A partner key from Hermes. Raises the limit from 60 to 600 requests a minute.
   * Keep it on your server: anyone who can read your page can read a key sent from a browser.
   */
  apiKey?: string;
  /** Default https://hermes-api-pyw9.onrender.com */
  baseUrl?: string;
  /** A fetch to use in place of the global one (Node 18 and later have one) */
  fetch?: typeof fetch;
  /** Give up after this long. Default 20 seconds: the API may take a few seconds to wake */
  timeoutMs?: number;
}

/** An answer from Hermes that wasn't a success, or no answer at all */
export class HermesError extends Error {
  /** The HTTP status, or 0 when no answer came */
  readonly status: number;
  /** Hermes's error code: not_found, bad_token, rate_limited, timeout, network... */
  readonly code: string;
  /** For a 429: seconds until the limit resets, when Hermes said */
  readonly retryAfter: number | null;

  constructor(status: number, code: string, message: string, retryAfter: number | null = null) {
    super(message);
    this.name = 'HermesError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

type Query = Record<string, string | number | boolean | undefined>;

/**
 * The Hermes public API: every Solana yield route Hermes routes to, with its live rate, Safety Score part by part,
 * market terms, backing check, exit cost and swap depth. Read only.
 *
 *   const hermes = new Hermes();
 *   const { data: routes } = await hermes.routes({ token: 'SOL', topRated: true });
 */
export class Hermes {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: HermesOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    const fetcher = options.fetch ?? (typeof fetch === 'function' ? fetch : undefined);
    if (!fetcher) throw new Error('No fetch here. Use Node 18 or later, or pass options.fetch.');
    // Called unbound, a browser's fetch throws "Illegal invocation"
    this.fetcher = options.fetch ? options.fetch : (input, init) => fetcher(input, init);
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  /**
   * Every live route, Safety Score first, then APY. `mint`: a deposit token's mint lists every route for it, a staking
   * or jl token's mint the one route that gives it.
   */
  routes(params: { token?: Token; topRated?: boolean; mint?: string } = {}): Promise<HermesResponse<Route[], RoutesMeta>> {
    return this.get('/v1/routes', { token: params.token, topRated: params.topRated ? true : undefined, mint: params.mint });
  }

  /** One route by its id (jito), page slug (jitosol) or the mint of the token it gives, with its swap depth */
  route(id: string): Promise<HermesResponse<RouteDetail>> {
    return this.get(`/v1/routes/${encodeURIComponent(id)}`);
  }

  /** APY, TVL, deposits and the Safety Score over 7, 30 or 90 days from Hermes's own readings */
  history(id: string, params: { days?: 7 | 30 | 90 } = {}): Promise<HermesResponse<History>> {
    return this.get(`/v1/routes/${encodeURIComponent(id)}/history`, { days: params.days });
  }

  /** Every change to a route's market parameters in the last 90 days: limits, LTVs, fees, price feeds */
  changes(id: string): Promise<HermesResponse<Changes>> {
    return this.get(`/v1/routes/${encodeURIComponent(id)}/changes`);
  }

  /** Each protocol's routes, score range, worst backing check and incidents */
  protocols(): Promise<HermesResponse<Protocol[], Meta & { count: number }>> {
    return this.get('/v1/protocols');
  }

  /** The routes that fit a risk, horizon and liquidity need, ranked by what they leave after the exit cost */
  match(params: MatchParams): Promise<HermesResponse<MatchResult[], MatchMeta>> {
    return this.get('/v1/match', { ...params });
  }

  /** What Hermes's own swaps filled at against their quotes over 30 days, pairs with 5 or more landed */
  fills(): Promise<HermesResponse<Fills>> {
    return this.get('/v1/swaps/fills');
  }

  /** How the Safety Score is worked out today, its live settings and every change to the method */
  methodology(): Promise<HermesResponse<Methodology>> {
    return this.get('/v1/methodology');
  }

  /**
   * The address of a route's Safety badge, an SVG to show with <img>. Builds the URL only, no request. Link the image to
   * the route's page (links.page), so readers can see how the score was worked out.
   */
  badgeUrl(id: string): string {
    return `${this.baseUrl}/v1/badge/${encodeURIComponent(id)}.svg`;
  }

  /** Whether Hermes takes deposits right now, and its banner */
  status(): Promise<HermesResponse<Status>> {
    return this.get('/v1/status');
  }

  private async get<T>(path: string, query: Query = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, String(value));

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.apiKey) headers['x-api-key'] = this.apiKey;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetcher(url.toString(), { headers, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) throw new HermesError(0, 'timeout', `Hermes didn't answer within ${this.timeoutMs} ms.`);
      throw new HermesError(0, 'network', `Couldn't reach Hermes: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }

    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // not JSON: a proxy's error page, or the API waking up
    }
    if (!res.ok) {
      const error = (body as ApiErrorBody | null)?.error;
      const reset = Number(res.headers.get('retry-after') ?? res.headers.get('ratelimit-reset'));
      throw new HermesError(
        res.status,
        error?.code ?? `http_${res.status}`,
        error?.message ?? `Hermes answered ${res.status}.`,
        res.status === 429 && Number.isFinite(reset) && reset > 0 ? reset : null
      );
    }
    if (!body || typeof body !== 'object' || !('data' in body)) throw new HermesError(res.status, 'bad_response', 'Hermes sent an answer this client cannot read.');
    return body as T;
  }
}

export default Hermes;
