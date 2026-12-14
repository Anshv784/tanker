/** What would Tanker do for a paymaster that isn't using it? Real balances, real prices, real quotes, nothing sent. */
import { PublicKey } from "@solana/web3.js";
import { rpc } from "../chain/send";
import { type CoinGecko, type Priced, WSOL } from "./coingecko";
import { decide, DEFAULTS, judge, type PolicyConfig } from "./policy";
import type { Tried } from "./agent";
import { jupiterVenue } from "./venues";

const MAINNET = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];
const CASH = new Set([WSOL, "11111111111111111111111111111111"]);

async function balance(address: string, urls: string[]) {
  let last: unknown;
  for (const url of [...urls, ...urls]) {
    try {
      return (await rpc<{ value: number }>(url, "getBalance", [address])).value;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`Couldn't read the SOL balance: ${(last as Error).message}`);
}

export interface Inspection {
  address: string;
  at: number;
  lamports: number;
  floor: number;
  target: number;
  solUsd: number;
  plan: ReturnType<typeof decide>;
  tried: Tried[];
  coins: Record<string, Pick<Priced, "symbol" | "name" | "image" | "priceUsd">>;
}
export async function inspect(cg: CoinGecko, address: string, o: { floor?: number; target?: number; rpc?: string; config?: Partial<PolicyConfig> } = {}): Promise<Inspection> {
  new PublicKey(address);
  const [lamports, wallet] = await Promise.all([balance(address, o.rpc ? [o.rpc] : MAINNET), cg.wallet(address)]);
  // Without limits of its own, pretend it just ran low: the interesting question is what it would sell.
  const target = o.target ?? Math.max(lamports * 2, 1e9);
  const floor = o.floor ?? Math.max(Math.round(lamports * 1.25), Math.floor(target / 2));
  const held = wallet.filter((t) => !CASH.has(t.address) && Number(t.value_usd) > 0.5).slice(0, 25);
  const m = await cg.markets([...held.map((t) => t.address), WSOL]);
  const solUsd = m.get(WSOL)?.priceUsd ?? 0;
  if (!solUsd) throw new Error("CoinGecko has no SOL price right now.");
  const plan = decide(
    {
      lamports, floor, target, solUsd, burnPerHour: null, dayLeft: Number.MAX_SAFE_INTEGER, paused: false, cooldownLeftS: 0,
      holdings: held.map((t) => ({ mint: t.address, decimals: t.decimals, amount: BigInt(t.balance_raw), market: m.get(t.address) ?? null, rule: { maxPerRun: 2n ** 63n, minRate: 1 } })),
    },
    { ...DEFAULTS, ...o.config },
  );
  const venue = jupiterVenue();
  const tried: Tried[] = [];
  if (plan.act)
    for (const c of plan.candidates.filter((x) => !x.skip).slice(0, 4)) {
      try {
        const q = await venue.quote(c.mint, c.amount);
        const v = judge(c, q.out);
        tried.push({ symbol: c.symbol, mint: c.mint, out: q.out, route: q.route, ok: v.ok, text: v.text });
        if (v.ok) break;
      } catch (e) {
        tried.push({ symbol: c.symbol, mint: c.mint, out: 0, route: "Jupiter", ok: false, text: `No quote: ${(e as Error).message}` });
      }
    }
  const coins = Object.fromEntries([...m.values()].map((x) => [x.mint, { symbol: x.symbol, name: x.name, image: x.image, priceUsd: x.priceUsd }]));
  return { address, at: Date.now(), lamports, floor, target, solUsd, plan, tried, coins };
}
