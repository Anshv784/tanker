/** Creates the practice market once: test mints, pools, the agent's token accounts and the demo paymaster. Safe to run again. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createPoolIx, poolAddress } from "../src/chain/pool";
import { getAccount, rpc, send } from "../src/chain/send";
import * as T from "../src/chain/tanker";
import { CoinGecko, WSOL } from "../src/core/coingecko";

const load = (n: string) => {
  const f = `keys/${n}.json`;
  if (!existsSync(f)) writeFileSync(f, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(f, "utf8"))));
};
const url = "https://rpc.magicblock.app/devnet";
const [keeper, agent, demo] = [load("keeper"), load("agent"), load("demo")];
const REAL = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
};
const run = async (what: string, ixs: Parameters<typeof send>[1], signers: Keypair[]) => {
  const r = await send(url, ixs, signers);
  if (r.err) throw new Error(`${what}: ${JSON.stringify(r.err)} ${r.sig}`);
  console.log(what, r.sig);
};
const funder = process.env.FUNDER && Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.FUNDER, "utf8"))));
const balance = async (k: PublicKey) => (await rpc<{ value: number }>(url, "getBalance", [k.toBase58()])).value;
if (funder && (await balance(keeper.publicKey)) < 0.2e9)
  await run("fund", [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: keeper.publicKey, lamports: 0.7e9 }), SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: agent.publicKey, lamports: 0.03e9 })], [funder]);

const cg = new CoinGecko(process.env.COINGECKO_API_KEY!);
const m = await cg.markets([...Object.values(REAL), WSOL]);
const solUsd = m.get(WSOL)!.priceUsd;
const coins: { symbol: string; decimals: number; real: string; mint: string }[] = [];
for (const [symbol, real] of Object.entries(REAL)) {
  const mint = load(`mint-${symbol.toLowerCase()}`);
  const k = mint.publicKey;
  const info = m.get(real)!;
  coins.push({ symbol, decimals: info.decimals, real, mint: k.toBase58() });
  if (!(await getAccount(url, k)))
    await run(`${symbol} mint`, [SystemProgram.createAccount({ fromPubkey: keeper.publicKey, newAccountPubkey: k, lamports: 1_461_600, space: 82, programId: T.TOKEN_PROGRAM }), T.initMintIx(k, info.decimals, keeper.publicKey)], [keeper, mint]);
  const pool = poolAddress(keeper.publicKey, k);
  if (!(await getAccount(url, pool))) {
    const side = info.reserveUsd / 2 / 50_000;
    await run(`${symbol} pool`, [
      createPoolIx(keeper.publicKey, k, { solSide: Math.round((side / solUsd) * 1e9), tokenSide: Math.round((side / info.priceUsd) * 10 ** info.decimals), feeBps: 25 }),
      T.createAtaIx(keeper.publicKey, pool, k),
      T.createAtaIx(keeper.publicKey, agent.publicKey, k),
      SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: pool, lamports: 0.05e9 }),
    ], [keeper]);
  }
}
const worth = (c: (typeof coins)[number], usd: number) => BigInt(Math.round((usd / m.get(c.real)!.priceUsd) * 10 ** c.decimals));
if (!(await getAccount(url, T.tankAddress(demo.publicKey)))) {
  const tank = T.tankAddress(demo.publicKey);
  const mints = coins.map((c) => new PublicKey(c.mint));
  await run("demo wallet", [SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: demo.publicKey, lamports: 0.007e9 }), ...mints.flatMap((k, i) => [T.createAtaIx(keeper.publicKey, demo.publicKey, k), T.mintToIx(k, demo.publicKey, keeper.publicKey, worth(coins[i], 0.4))])], [keeper]);
  await run("demo tank", [T.createTankIx(demo.publicKey, keeper.publicKey, { agent: agent.publicKey, floor: 0.004e9, target: 0.008e9, cooldownS: 20, dayCap: 0.25e9, paused: false }), ...mints.map((k) => T.approveIx(demo.publicKey, k, tank))], [keeper, demo]);
  await run("demo rules", mints.map((k, i) => {
    const p = m.get(coins[i].real)!;
    const rate = ((p.priceUsd * 0.6) / solUsd) * 1e9 / 10 ** p.decimals;
    return T.setRuleIx(demo.publicKey, keeper.publicKey, k, worth(coins[i], 2), Math.floor(rate * T.RATE_ONE));
  }), [keeper]);
}
writeFileSync("src/devnet.json", JSON.stringify({ keeper: keeper.publicKey.toBase58(), agent: agent.publicKey.toBase58(), demo: demo.publicKey.toBase58(), coins }, null, 2) + "\n");
console.log("keeper has", (await balance(keeper.publicKey)) / 1e9);
