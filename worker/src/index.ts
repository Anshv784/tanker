import { CoinGecko } from "../../src/core/coingecko";
import { inspect } from "../../src/core/inspect";
import { explain, Refusal, type Env } from "./env";
import type { Hangar } from "./hangar";
export { Hangar } from "./hangar";

const json = (body: unknown, status = 200, cache = 0) =>
  new Response(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": cache ? `public, max-age=${cache}` : "no-store" },
  });
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "");
  const hangar = env.HANGAR.get(env.HANGAR.idFromName("main")) as unknown as Hangar;
  const visitor = req.headers.get("x-real-ip") ?? req.headers.get("cf-connecting-ip") ?? "local";
  if (req.method === "GET") {
    if (path === "/status") return json(await hangar.status());
    const tank = /^\/tank\/([^/]+)$/.exec(path);
    if (tank) return json(await hangar.view(tank[1]));
    const look = /^\/inspect\/([^/]+)$/.exec(path);
    if (look) {
      if (!ADDRESS.test(look[1])) throw new Refusal("That isn't a Solana address.");
      await hangar.allow(visitor, "inspect", 8);
      const n = (k: string) => {
        const v = Number(url.searchParams.get(k));
        return v > 0 && v < 1e7 ? Math.round(v * 1e9) : undefined;
      };
      const r = await inspect(new CoinGecko(env.COINGECKO_API_KEY), look[1], { floor: n("floor"), target: n("target") }).catch((e: Error) => {
        console.error("inspect", e.message.replace(/CG-\w+/g, ""));
        throw new Refusal(/balance/.test(e.message) ? "Couldn't read that wallet from a public mainnet node. Try again in a moment." : "Couldn't finish that check. Try again in a moment.", 502);
      });
      return json(r);
    }
  }
  if (req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as Record<string, never>;
    if (path === "/burst") return json(await hangar.burst(String(b.paymaster), visitor));
    if (path === "/bend") return json(await hangar.bend(visitor));
    if (path === "/setup") return json((await hangar.allow(visitor, "setup", 6)) && (await hangar.setup(b)));
    if (path === "/adopt") return json(await hangar.adopt(b.paymaster));
    if (path === "/drip") return json(await hangar.drip(b.address, visitor));
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(req: Request, env: Env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST" } });
    try {
      return await route(req, env);
    } catch (e) {
      const x = explain(e);
      if (x.status === 500) console.error(String(e).replace(/CG-\w+/g, ""));
      return json({ error: x.message }, x.status);
    }
  },
} satisfies ExportedHandler<Env>;
