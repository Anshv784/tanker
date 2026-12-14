/** A paymaster's whole life on devnet, including an agent that tries to steal. Run: pnpm e2e */
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { setPriceIx } from "../src/chain/pool";
import { rpc, send } from "../src/chain/send";
import * as T from "../src/chain/tanker";
import { look, step } from "../src/core/agent";
import { CoinGecko, WSOL } from "../src/core/coingecko";
import type { Market } from "../src/core/policy";
import { practiceVenue } from "../src/core/venues";
import { BASE_RPC, COINS, coinOf, curveFor, SCALE } from "../src/devnet";

const load = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`keys/${n}.json`, "utf8"))));
const [keeper, agent] = [load("keeper"), load("agent")];
const pay = Keypair.generate(); // a new paymaster every run
const P = pay.publicKey;
const tank = T.tankAddress(P);
let n = 0;
const ok = (what: string, pass: boolean, extra = "") => {
  console.log(`${pass ? "ok  " : "FAIL"} ${++n}. ${what}${extra ? `  ${extra}` : ""}`);
  if (!pass) process.exit(1);
};
const go = async (ixs: TransactionInstruction[], signers: Keypair[]) => {
  const r = await send(BASE_RPC, ixs, signers);
  if (r.err) throw new Error(`${r.sig} ${JSON.stringify(r.err)}`);
  return r.sig;
};
/** Expects the transaction to fail with this program error. */
const refused = async (what: string, code: number, ixs: TransactionInstruction[], signers: Keypair[]) => {
  const f = T.failure((await send(BASE_RPC, ixs, signers)).err);
  ok(what, f?.code === code, f ? (T.ERRORS[f.code] ?? `error ${f.code}`) : "it went through");
};
const balance = async (k: PublicKey) => (await rpc<{ value: number }>(BASE_RPC, "getBalance", [k.toBase58(), { commitment: "confirmed" }])).value;
const tokens = async (owner: PublicKey, mint: PublicKey) => BigInt((await rpc<{ value: { amount: string } }>(BASE_RPC, "getTokenAccountBalance", [T.ata(owner, mint).toBase58(), { commitment: "confirmed" }])).value.amount);

const m = await new CoinGecko(process.env.COINGECKO_API_KEY!).markets([...COINS.map((c) => c.real), WSOL]);
const solUsd = m.get(WSOL)!.priceUsd;
const market = (mint: string): Market | null => {
  const r = m.get(coinOf(mint)?.real ?? "");
  return r ? { ...r, symbol: coinOf(mint)!.symbol, depthUsd: Math.max(r.reserveUsd, 100_000) / SCALE } : null;
};
const price = (worseBps = 0) => go(COINS.map((c) => setPriceIx(keeper.publicKey, new PublicKey(c.mint), curveFor(m.get(c.real)!.priceUsd, m.get(c.real)!.reserveUsd, solUsd, c.decimals, worseBps))), [keeper]);
const venue = practiceVenue(BASE_RPC, keeper.publicKey);
const [USDC, WIF] = ["USDC", "WIF"].map((s) => COINS.find((c) => c.symbol === s)!);
const usdc = new PublicKey(USDC.mint);
const wif = new PublicKey(WIF.mint);
const limits: T.Limits = { agent: agent.publicKey, floor: 4e6, target: 8e6, cooldownS: 15, dayCap: 50e6, paused: false };
const rate = (c: typeof USDC, share: number) => Math.floor(((m.get(c.real)!.priceUsd * share) / solUsd) * 1e9 / 10 ** c.decimals * T.RATE_ONE);
const run = async () => step({ url: BASE_RPC, seen: (await look(BASE_RPC, P))!, solUsd, market, venue, agent });
const burnTo = async (left: number) => go([SystemProgram.transfer({ fromPubkey: P, toPubkey: keeper.publicKey, lamports: (await balance(P)) - left - 5_000 })], [pay]);

await price();
await go([
  SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: P, lamports: 6e6 }),
  ...[usdc, wif].flatMap((k) => [T.createAtaIx(keeper.publicKey, P, k), T.mintToIx(k, P, keeper.publicKey, 3_000_000n)]),
  T.createTankIx(P, keeper.publicKey, limits),
  ...[usdc, wif].map((k) => T.approveIx(P, k, tank)),
  T.setRuleIx(P, keeper.publicKey, usdc, 2_000_000n, rate(USDC, 0.9)),
  T.setRuleIx(P, keeper.publicKey, wif, 5_000_000n, rate(WIF, 0.5)),
], [keeper, pay]);
const s0 = (await look(BASE_RPC, P))!;
ok("one transaction sets up the tank, approvals and rules", s0.tank.floor === 4e6 && s0.tank.agent === agent.publicKey.toBase58() && s0.holdings.every((h) => h.rule));
ok("the agent waits while the paymaster has enough", (await run()).result === "nothing to do");

const a = agent.publicKey;
const fair = (n: number) => Math.floor((n / solUsd) * 1e9);
const begin = (o: Partial<T.Refuel> = {}) => T.beginRefuelIx({ paymaster: P, agent: a, mint: usdc, destination: T.ata(a, usdc), amount: 100_000n, minOut: fair(0.095), ...o });
const end = T.endRefuelIx(P);
const sell = (amount: bigint, minOut = 1) => venue.sell!({ mint: usdc, amount, minOut, agent: a, paymaster: P }).ixs;
await refused("the program refuses a refuel while the balance is above the floor", 6006, [begin(), ...sell(100_000n), end], [agent]);

await burnTo(2e6);
await refused("a stranger cannot refuel", 6001, [begin({ agent: keeper.publicKey }), end], [keeper]);
await refused("tokens cannot leave without end_refuel", 6012, [begin()], [agent]);
await refused("the agent cannot keep the tokens", 6011, [begin(), end], [agent]);
await refused("the agent cannot sell more than the limit", 6008, [begin({ amount: 2_000_001n, minOut: fair(2) }), end], [agent]);
await refused("the agent cannot accept a bad rate", 6009, [begin({ minOut: fair(0.08) }), ...sell(100_000n), end], [agent]);
const theft = new (await import("@solana/web3.js")).TransactionInstruction({
  programId: T.TOKEN_PROGRAM, data: Buffer.concat([Buffer.from([3]), T.u64(1_000)]),
  keys: [{ pubkey: T.ata(P, usdc), isSigner: false, isWritable: true }, { pubkey: T.ata(a, usdc), isSigner: false, isWritable: true }, { pubkey: a, isSigner: true, isWritable: false }],
});
await refused("the agent cannot take tokens directly", 4, [theft], [agent]);
ok("after all that, nothing was lost", (await tokens(P, usdc)) === 3_000_000n && (await tokens(P, wif)) === 3_000_000n);

await price(700);
const held = await run();
ok("the agent refuses every quote when the exchange is 7% off", held.result === "held" && held.tried.length > 0 && held.tried.every((t) => !t.ok), held.tried.map((t) => `${t.symbol}: ${t.text}`).join(" "));
await price();
const before = await balance(P);
const done = await run();
ok("the agent refuels", done.result === "refuelled" && done.received > 0, `${done.note} ${done.sig}`);
ok("the paymaster got at least the promised minimum", (await balance(P)) - before >= done.pick!.minOut);
const s1 = (await look(BASE_RPC, P))!;
ok("the program counted it", s1.tank.refuels === 1 && s1.tank.totalLamports === done.received);
ok("the agent kept no tokens", (await tokens(a, new PublicKey(done.pick!.mint))) === 0n);

await burnTo(2e6);
await go([T.setLimitsIx(P, keeper.publicKey, { ...limits, cooldownS: 3_600 })], [keeper]);
await refused("the cooldown holds", 6007, [begin(), ...sell(100_000n), end], [agent]);
await go([T.setLimitsIx(P, keeper.publicKey, { ...limits, cooldownS: 0, paused: true })], [keeper]);
await refused("the operator can pause it", 6003, [begin(), ...sell(100_000n), end], [agent]);
await refused("the agent cannot change the limits", 6000, [T.setLimitsIx(P, a, { ...limits, paused: false })], [agent]);
await go([T.setLimitsIx(P, keeper.publicKey, { ...limits, cooldownS: 0, dayCap: s1.tank.totalLamports + 1 })], [keeper]);
await refused("the daily limit holds", 6010, [begin(), ...sell(100_000n), end], [agent]);

await go([T.revokeIx(P, usdc), T.revokeIx(P, wif), T.removeRuleIx(P, keeper.publicKey, usdc), T.removeRuleIx(P, keeper.publicKey, wif), T.closeTankIx(P, keeper.publicKey)], [keeper, pay]);
ok("closing removes everything", (await look(BASE_RPC, P)) === null);
const left = await balance(P);
await go([SystemProgram.transfer({ fromPubkey: P, toPubkey: keeper.publicKey, lamports: left })], [keeper, pay]);
console.log(`\n${n} checks passed`);
