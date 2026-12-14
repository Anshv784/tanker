/** One look at one paymaster: read, decide, ask for quotes, and maybe act. The CLI, the MCP server and the hosted agent all run this. */
import { PublicKey, type Keypair } from "@solana/web3.js";
import { Buffer } from "buffer";
import { getAccount, rpc, send } from "../chain/send";
import { POOL_ERRORS } from "../chain/pool";
import { beginRefuelIx, decodeRule, decodeTank, endRefuelIx, ERRORS, failure, ruleAddress, tankAddress, TOKEN_PROGRAM, type Rule, type Tank } from "../chain/tanker";
import { decide, DEFAULTS, judge, type Candidate, type Holding, type Market, type Plan, type PolicyConfig } from "./policy";
import type { Venue } from "./venues";

export interface Seen {
  tank: Tank;
  lamports: number;
  holdings: { mint: string; amount: bigint; decimals: number; rule: Rule | null }[];
}
/** Everything on chain about one tank. */
export async function look(url: string, paymaster: PublicKey): Promise<Seen | null> {
  const address = tankAddress(paymaster);
  const [account, balance, tokens] = await Promise.all([
    getAccount(url, address),
    rpc<{ value: number }>(url, "getBalance", [paymaster.toBase58(), { commitment: "confirmed" }]),
    rpc<{ value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } }[] }>(url, "getTokenAccountsByOwner", [
      paymaster.toBase58(),
      { programId: TOKEN_PROGRAM.toBase58() },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]),
  ]);
  if (!account) return null;
  const held = tokens.value.map((t) => t.account.data.parsed.info).map((i) => ({ mint: i.mint, amount: BigInt(i.tokenAmount.amount), decimals: i.tokenAmount.decimals }));
  const rules = held.length
    ? (await rpc<{ value: ({ data: [string, string] } | null)[] }>(url, "getMultipleAccounts", [held.map((h) => ruleAddress(address, new PublicKey(h.mint)).toBase58()), { encoding: "base64", commitment: "confirmed" }])).value
    : [];
  return { tank: decodeTank(account.data), lamports: balance.value, holdings: held.map((h, i) => ({ ...h, rule: rules[i] ? decodeRule(Buffer.from(rules[i]!.data[0], "base64")) : null })) };
}

export interface Tried {
  symbol: string;
  mint: string;
  out: number;
  route: string;
  ok: boolean;
  text: string;
}
export interface Outcome {
  at: number;
  lamports: number;
  plan: Plan;
  tried: Tried[];
  /** What it would sell, or did. */
  pick: (Candidate & { out: number }) | null;
  result: "nothing to do" | "would refuel" | "refuelled" | "held" | "failed";
  sig: string | null;
  received: number;
  note: string;
}
export interface Run {
  url: string;
  seen: Seen;
  solUsd: number;
  market: (mint: string) => Market | null;
  venue: Venue;
  burnPerHour?: number | null;
  config?: Partial<PolicyConfig>;
  /** Without an agent key this is always a dry run. */
  agent?: Keypair;
  dryRun?: boolean;
  now?: number;
}

export function think(r: Run): Plan {
  const now = Math.floor((r.now ?? Date.now()) / 1000);
  const t = r.seen.tank;
  const used = now - t.windowStart >= 86_400 ? 0 : t.windowLamports;
  const holdings: Holding[] = r.seen.holdings.map((h) => ({ ...h, market: r.market(h.mint) }));
  return decide(
    {
      lamports: r.seen.lamports, floor: t.floor, target: t.target, solUsd: r.solUsd, burnPerHour: r.burnPerHour ?? null, holdings, paused: t.paused,
      dayLeft: t.dayCap - used, cooldownLeftS: t.refuels ? Math.max(0, t.lastRefuel + t.cooldownS - now) : 0,
    },
    { ...DEFAULTS, ...r.config },
  );
}

export async function step(r: Run): Promise<Outcome> {
  const plan = think(r);
  const o: Outcome = { at: r.now ?? Date.now(), lamports: r.seen.lamports, plan, tried: [], pick: null, result: "nothing to do", sig: null, received: 0, note: plan.when };
  if (!plan.act) return o;
  const paymaster = new PublicKey(r.seen.tank.paymaster);

  for (const c of plan.candidates.filter((x) => !x.skip).slice(0, 4)) {
    try {
      const q = await r.venue.quote(c.mint, c.amount);
      const verdict = judge(c, q.out);
      o.tried.push({ symbol: c.symbol, mint: c.mint, out: q.out, route: q.route, ok: verdict.ok, text: verdict.text });
      if (!verdict.ok) continue;
      o.pick = { ...c, out: q.out };
      break;
    } catch (e) {
      o.tried.push({ symbol: c.symbol, mint: c.mint, out: 0, route: r.venue.name, ok: false, text: `No quote: ${(e as Error).message}` });
    }
  }
  if (!o.pick) {
    const why = o.tried.length ? "No token got an acceptable quote." : "No token can be sold right now.";
    return { ...o, result: "held", note: `${why} It will look again shortly.` };
  }
  const p = o.pick;
  if (r.dryRun || !r.agent || !r.venue.sell) return { ...o, result: "would refuel", note: `It would sell ${p.symbol} for about ${(p.out / 1e9).toFixed(4)} SOL.` };

  const mint = new PublicKey(p.mint);
  const swap = r.venue.sell({ mint, amount: p.amount, minOut: p.minOut, agent: r.agent.publicKey, paymaster });
  const ixs = [beginRefuelIx({ paymaster, agent: r.agent.publicKey, mint, destination: swap.destination, amount: p.amount, minOut: p.minOut }), ...swap.ixs, endRefuelIx(paymaster)];
  const landed = await send(r.url, ixs, [r.agent]);
  o.sig = landed.sig;
  if (landed.err) {
    const f = failure(landed.err);
    const inSwap = f && f.at > 0 && f.at < ixs.length - 1;
    return { ...o, result: "failed", note: f ? ((inSwap ? POOL_ERRORS : ERRORS)[f.code] ?? `Error ${f.code}`) : JSON.stringify(landed.err) };
  }
  const after = await rpc<{ value: number }>(r.url, "getBalance", [paymaster.toBase58(), { commitment: "confirmed" }]);
  o.received = after.value - r.seen.lamports;
  return { ...o, result: "refuelled", note: `Sold ${p.symbol} for ${(o.received / 1e9).toFixed(4)} SOL.` };
}
