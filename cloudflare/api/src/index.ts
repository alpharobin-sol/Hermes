import { DurableObject } from "cloudflare:workers";

// The Hermes API runs unchanged in one container. This Worker forwards every
// request to it and wakes it each minute, so the background work never sleeps.
const PORT = 8080;
const IDLE_MS = 15 * 60 * 1000;
// Bump to restart the container on the next request, so it reads new settings.
const GENERATION = "2";

type Env = Record<string, unknown> & { API: DurableObjectNamespace<ApiContainer> };

export class ApiContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;

  async fetch(request: Request): Promise<Response> {
    this.starting ??= this.start().finally(() => (this.starting = undefined));
    await this.starting;
    const url = new URL(request.url);
    const forwarded = new Request(`http://container${url.pathname}${url.search}`, request);
    return this.ctx.container!.getTcpPort(PORT).fetch(forwarded);
  }

  private async start(): Promise<void> {
    const c = this.ctx.container!;
    if (c.running && (await this.ctx.storage.get("generation")) !== GENERATION) {
      await c.destroy();
      for (let i = 0; i < 60 && c.running; i++) await scheduler.wait(500);
    }
    await this.ctx.storage.put("generation", GENERATION);
    if (!c.running) {
      // Every plain-text variable and secret on the Worker becomes the API's environment.
      const env: Record<string, string> = { PORT: String(PORT) };
      for (const [k, v] of Object.entries(this.env)) if (typeof v === "string") env[k] = v;
      c.start({ image: c.images.base, instance: "basic", enableInternet: true, env });
      this.ctx.waitUntil(c.monitor().catch((e: unknown) => console.error("API container exited:", e)));
    }
    await c.setInactivityTimeout(IDLE_MS);
    const port = c.getTcpPort(PORT);
    for (let i = 0; i < 300; i++) {
      try {
        const r = await port.fetch("http://container/health", { signal: AbortSignal.timeout(2000) });
        await r.body?.cancel();
        if (r.ok) return;
      } catch {}
      await scheduler.wait(500);
    }
    throw new Error("The API did not start");
  }
}

const api = (env: Env) => env.API.getByName("main");

export default {
  fetch: (request: Request, env: Env) => api(env).fetch(request),
  scheduled: async (_e: ScheduledController, env: Env) => {
    const r = await api(env).fetch("https://api/health");
    await r.body?.cancel();
  },
};
