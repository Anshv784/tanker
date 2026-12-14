import { readFileSync } from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import { look, step, type Outcome } from "../src/core/agent";
import { CoinGecko, WSOL } from "../src/core/coingecko";
import type { Market, Plan } from "../src/core/policy";
import { practiceVenue } from "../src/core/venues";
import { BASE_RPC, COINS, coinOf, DEMO, KEEPER, SCALE } from "../src/devnet";

export const url = process.env.RPC_URL ?? BASE_RPC;
export function coingecko() {
  if (!process.env.COINGECKO_API_KEY) throw new Error("Set COINGECKO_API_KEY. Copy .env.example to .env and run with: node --env-file=.env");
  return new CoinGecko(process.env.COINGECKO_API_KEY);
}
export const loadKey = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
export const who = (s?: string) => (!s || s === "demo" ? DEMO : new PublicKey(s));
export const sol = (lamports: number) => `${(lamports / 1e9).toFixed(5)} SOL`;

/** CoinGecko's price for each test token's real twin, with the practice pool's depth. */
export async function practiceMarket(cg: CoinGecko) {
  const m = await cg.markets([...COINS.map((c) => c.real), WSOL]);
  const solUsd = m.get(WSOL)?.priceUsd;
  if (!solUsd) throw new Error("CoinGecko has no SOL price right now.");
  const market = (mint: string): Market | null => {
    const r = m.get(coinOf(mint)?.real ?? "");
    return r ? { ...r, symbol: coinOf(mint)!.symbol, depthUsd: Math.max(r.reserveUsd, 100_000) / SCALE } : null;
  };
  return { solUsd, market };
}
export async function once(paymaster: PublicKey, agent?: Keypair, burnPerHour?: number | null): Promise<Outcome> {
  const [seen, prices] = await Promise.all([look(url, paymaster), practiceMarket(coingecko())]);
  if (!seen) throw new Error(`${paymaster.toBase58()} has no tank on devnet.`);
  return step({ url, seen, ...prices, venue: practiceVenue(url, KEEPER), agent, dryRun: !agent, burnPerHour });
}
export function describe(plan: Plan, tried: Outcome["tried"] = []): string {
  const out = [`When      ${plan.when}`];
  if (plan.runwayH !== null) out.push(`          At this pace it lasts ${plan.runwayH.toFixed(1)} hours.`);
  plan.candidates.forEach((c, i) => {
    out.push(`${i ? "          " : "Which     "}${i + 1}. ${c.symbol.padEnd(7)} $${c.valueUsd.toFixed(2).padEnd(10)} ${c.skip ?? c.because}`);
  });
  const top = plan.candidates.find((c) => !c.skip);
  if (plan.act && top) out.push(`How much  Worth ${sol(top.fair)} of ${top.symbol}, held back by ${{ need: "nothing: that is all it needs", balance: "its balance", impact: "its effect on the price", limit: "the operator's limit", day: "the daily limit" }[top.cappedBy]}. It moves the price ${(top.impactBps / 100).toFixed(2)}%.`);
  tried.forEach((t, i) => out.push(`${i ? "          " : "Whether   "}${t.symbol}: ${t.text} (${t.route})`));
  return out.join("\n");
}
