#!/usr/bin/env -S npx tsx
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { parse as toml } from "smol-toml";
import { look, type Outcome } from "../src/core/agent";
import { WSOL } from "../src/core/coingecko";
import { inspect } from "../src/core/inspect";
import { burnRate, isStable, spreadBps } from "../src/core/policy";
import { RATE_ONE } from "../src/chain/tanker";
import { coingecko, describe, loadKey, once, sol, url, who } from "./common";

const HELP = `tanker <command> [paymaster]

  status   [paymaster]          What the tank holds and allows
  plan     [paymaster]          What the agent would do now. Sends nothing
  run      [paymaster]          Keep watching. Sends nothing unless you add --live
  inspect  <mainnet paymaster>  The same decisions for a real paymaster, with Jupiter quotes. Sends nothing
  limits   --kora kora.toml     Suggest limits for every token your Kora server accepts

Leave out [paymaster] to use the public demo on devnet.

  --live               Let run send transactions (devnet)
  --agent <file>       The agent's key file. Needed with --live
  --every <seconds>    How often run looks. Default 30
  --metrics <port>     Serve Prometheus metrics from run
  --floor, --target    SOL amounts for inspect
  --json               Print JSON
`;
const { positionals, values: v } = parseArgs({
  allowPositionals: true,
  options: {
    live: { type: "boolean" }, agent: { type: "string" }, every: { type: "string" }, metrics: { type: "string" }, kora: { type: "string" },
    floor: { type: "string" }, target: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" },
  },
});
const [command, arg] = positionals;
const json = (x: unknown) => JSON.stringify(x, (_, y) => (typeof y === "bigint" ? y.toString() : y), 2);
const lamports = (s?: string) => (s === undefined ? undefined : Math.round(Number(s) * 1e9));

async function status() {
  const p = who(arg);
  const s = await look(url, p);
  if (!s) throw new Error(`${p.toBase58()} has no tank on devnet.`);
  if (v.json) return console.log(json(s));
  const t = s.tank;
  console.log(`Paymaster  ${t.paymaster}
Holds      ${sol(s.lamports)}
Floor      ${sol(t.floor)}, target ${sol(t.target)}
Agent      ${t.agent}${t.paused ? " (paused)" : ""}
Refuelled  ${t.refuels} times, ${sol(t.totalLamports)} in total`);
  for (const h of s.holdings) console.log(`Token      ${h.mint}  ${Number(h.amount) / 10 ** h.decimals}${h.rule ? "" : "  (not allowed)"}`);
}

async function plan() {
  const o = await once(who(arg));
  if (v.json) return console.log(json(o));
  console.log(`${describe(o.plan, o.tried)}\n\n${o.note}`);
}

async function look_() {
  if (!arg) throw new Error("Give a mainnet address: tanker inspect <paymaster>");
  const r = await inspect(coingecko(), arg, { floor: lamports(v.floor), target: lamports(v.target), rpc: process.env.MAINNET_RPC_URL });
  if (v.json) return console.log(json(r));
  console.log(`${describe(r.plan, r.tried)}\n\nNothing was sent.`);
}

/** Runs until stopped. One per paymaster, enforced by a lock file, with every decision written to a journal. */
async function run() {
  const p = who(arg);
  if (v.live && !v.agent) throw new Error("--live needs --agent <key file>");
  const key = v.live ? loadKey(v.agent!) : undefined;
  mkdirSync(".tanker", { recursive: true });
  const lock = `.tanker/${p.toBase58()}.lock`;
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch {
      alive = false;
    }
    if (alive) throw new Error(`Another tanker (process ${pid}) is already watching this paymaster.`);
    unlinkSync(lock);
  }
  const fd = openSync(lock, "wx");
  writeSync(fd, String(process.pid));
  closeSync(fd);
  const quit = () => {
    if (existsSync(lock)) unlinkSync(lock);
    process.exit(0);
  };
  process.on("SIGINT", quit).on("SIGTERM", quit);

  const samples: { at: number; lamports: number }[] = [];
  const count: Record<string, number> = {};
  let last: Outcome | null = null;
  let errors = 0;
  let bought = 0;
  if (v.metrics)
    createServer((_, res) => {
      const l = last;
      const lines: [string, string, string, number | null][] = [
        ["tanker_paymaster_lamports", "gauge", "", l?.lamports ?? null],
        ["tanker_needed_lamports", "gauge", "", l?.plan.need ?? null],
        ["tanker_runway_hours", "gauge", "", l?.plan.runwayH ?? null],
        ["tanker_bought_lamports_total", "counter", "", bought],
        ["tanker_errors_total", "counter", "", errors],
        ["tanker_last_look_seconds", "gauge", "", l ? Math.floor(l.at / 1000) : null],
        ...Object.entries(count).map(([k, n]): [string, string, string, number] => ["tanker_decisions_total", "counter", `{result="${k}"}`, n]),
      ];
      const typed = new Set<string>();
      res.setHeader("content-type", "text/plain; version=0.0.4");
      res.end(lines.filter((x) => x[3] !== null).map(([n, t, tag, x]) => `${typed.has(n) ? "" : (typed.add(n), `# TYPE ${n} ${t}\n`)}${n}${tag} ${x}`).join("\n") + "\n");
    }).listen(Number(v.metrics), "127.0.0.1", () => console.log(`Metrics at http://127.0.0.1:${v.metrics}/metrics`));

  console.log(`Watching ${p.toBase58()}. ${key ? "LIVE: refuels will be sent on devnet." : "Dry run: nothing will be sent. Add --live to refuel."}`);
  for (;;) {
    try {
      const o = await once(p, key, burnRate(samples));
      samples.push({ at: o.at, lamports: o.received ? o.lamports + o.received : o.lamports });
      if (samples.length > 500) samples.shift();
      count[o.result] = (count[o.result] ?? 0) + 1;
      bought += o.received;
      const changed = last?.result !== o.result || o.result === "refuelled";
      last = o;
      appendFileSync(`.tanker/${p.toBase58()}.jsonl`, JSON.stringify({ at: new Date(o.at).toISOString(), lamports: o.lamports, result: o.result, note: o.note, sold: o.pick?.mint, received: o.received, sig: o.sig }) + "\n");
      if (changed || v.json) console.log(v.json ? json(o) : `${new Date(o.at).toLocaleTimeString()}  ${sol(o.lamports)}  ${o.result}. ${o.note}${o.sig ? `\n          ${o.sig}` : ""}`);
    } catch (e) {
      errors++;
      console.error(`${new Date().toLocaleTimeString()}  ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, Math.max(5, Number(v.every ?? 30)) * 1000));
  }
}

async function limits() {
  if (!v.kora) throw new Error("Give your Kora config: tanker limits --kora kora.toml");
  const file = toml(readFileSync(v.kora, "utf8")) as { validation?: { allowed_spl_paid_tokens?: string[] | string; allowed_tokens?: string[] }; kora?: { payment_address?: string } };
  const listed = file.validation?.allowed_spl_paid_tokens;
  const mints = Array.isArray(listed) ? listed : (file.validation?.allowed_tokens ?? []);
  if (!mints.length) throw new Error("That file lists no allowed_spl_paid_tokens.");
  const m = await coingecko().markets([...mints, WSOL]);
  const solUsd = m.get(WSOL)!.priceUsd;
  const rows = mints.map((mint) => {
    const t = m.get(mint);
    if (!t?.priceUsd) return { mint, allow: false, why: "CoinGecko has no price for it on mainnet" };
    if (t.reserveUsd < 50_000) return { mint, symbol: t.symbol, allow: false, why: "too little liquidity" };
    // At most 1% impact in one sale, and never below 90% (stable) or 60% of today's price.
    const usd = (t.reserveUsd / 2) * 0.01;
    const floorShare = isStable(t) ? 0.9 : 0.6;
    const perUnit = (t.priceUsd / solUsd) * 1e9 / 10 ** t.decimals;
    return { mint, symbol: t.symbol, allow: true, maxPerRun: String(Math.floor((usd / t.priceUsd) * 10 ** t.decimals)), minRate: String(Math.floor(perUnit * floorShare * RATE_ONE)), maxPerRunUsd: Math.round(usd), floorPriceUsd: t.priceUsd * floorShare, poolsDisagreeBps: Math.round(spreadBps(t)) };
  });
  if (v.json) return console.log(json(rows));
  for (const r of rows) console.log(r.allow && "maxPerRunUsd" in r ? `${(r.symbol ?? "").padEnd(8)} sell at most $${r.maxPerRunUsd!.toLocaleString("en-US")} at a time, never below $${r.floorPriceUsd!.toPrecision(4)}` : `${(r.symbol ?? r.mint).padEnd(8)} skip: ${(r as { why: string }).why}`);
  console.log("\nAdd --json for the numbers set_rule takes.");
}

const commands: Record<string, () => Promise<void>> = { status, plan, run, inspect: look_, limits };
if (v.help || !command || !commands[command]) {
  console.log(HELP);
  process.exit(command && !v.help ? 1 : 0);
}
commands[command]().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
