/**
 * The hosted agent, and the practice market it trades on. One Durable Object does both:
 *   - keeps the practice pools at CoinGecko's prices
 *   - looks at every tank that is being watched, and refuels it when it is low
 *   - plays the part of users on the demo paymaster, so there is always something to refuel
 */
import { DurableObject } from "cloudflare:workers";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { decodePool, poolAddress, setPriceIx } from "../../src/chain/pool";
import { getAccount, latestBlockhash, rpc, send } from "../../src/chain/send";
import * as T from "../../src/chain/tanker";
import { look, step, think, type Outcome, type Seen } from "../../src/core/agent";
import { CoinGecko, WSOL, type Priced } from "../../src/core/coingecko";
import { burnRate, type Market } from "../../src/core/policy";
import { practiceVenue } from "../../src/core/venues";
import { BASE_RPC, COINS, coinOf, curveFor, SCALE } from "../../src/devnet";
import type { Entry, HangarStatus, TankView } from "../../src/types";
import { Refusal, type Env } from "./env";

const WATCH_MS = 60_000;
const TICK_MS = 6_000;
const IDLE_MS = 15 * 60_000;
const PRICE_MS = 20_000;
const BEND_MS = 45_000;
const BEND_BPS = 700;
const DAY = 24 * 3_600_000;
/** CoinGecko's figures are not kept longer than this. */
const LOG_MS = DAY;
/** Ten sponsored transactions: a base fee and a priority fee each. */
const BURST = 800_000;
const RENT_FLOOR = 900_000;
const DRIP = 0.025e9;

interface Known {
  paymaster: string;
  since: number;
}
interface Live extends Known {
  watchedUntil: number;
  samples: { at: number; lamports: number }[];
  seen: { at: number; value: Seen } | null;
  busy: boolean;
}
const keyOf = (json: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(json)));
const valid = (s: unknown): PublicKey => {
  try {
    return new PublicKey(s as string);
  } catch {
    throw new Refusal("That isn't a Solana address.");
  }
};

export class Hangar extends DurableObject<Env> {
  private cg = new CoinGecko(this.env.COINGECKO_API_KEY);
  private agent = keyOf(this.env.AGENT_KEY);
  private keeper = keyOf(this.env.KEEPER_KEY);
  private demo = keyOf(this.env.DEMO_KEY);
  private venue = practiceVenue(BASE_RPC, this.keeper.publicKey);
  private tanks = new Map<string, Live>();
  private prices: { at: number; m: Map<string, Priced>; solUsd: number } | null = null;
  private bentUntil = 0;
  private bursts = 0;
  private lastBurst = 0;
  private hits = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      for (const k of (await ctx.storage.list<Known>({ prefix: "tank:" })).values()) this.remember(k);
      this.remember({ paymaster: this.demo.publicKey.toBase58(), since: 0 });
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + TICK_MS);
    });
  }
  private remember(k: Known): Live {
    const had = this.tanks.get(k.paymaster);
    if (had) return had;
    const live: Live = { ...k, watchedUntil: 0, samples: [], seen: null, busy: false };
    this.tanks.set(k.paymaster, live);
    return live;
  }
  private known(paymaster: string): Live {
    const t = this.tanks.get(paymaster);
    if (!t) throw new Refusal("This agent doesn't know that paymaster.", 404);
    return t;
  }
  /** At most `max` calls in a minute from one visitor. */
  allow(visitor: string, what: string, max: number) {
    const key = `${what}:${visitor}`;
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= max) throw new Refusal("That's a lot of requests. Wait a minute and try again.", 429);
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5_000) this.hits.clear();
    return true;
  }

  // ---------------------------------------------------------------- reading
  private async market() {
    if (!this.prices || Date.now() - this.prices.at > PRICE_MS) {
      const m = await this.cg.markets([...COINS.map((c) => c.real), WSOL]);
      const solUsd = m.get(WSOL)?.priceUsd;
      if (!solUsd) throw new Error("no SOL price");
      this.prices = { at: Date.now(), m, solUsd };
    }
    return this.prices;
  }
  private marketOf = (mint: string): Market | null => {
    const r = this.prices?.m.get(coinOf(mint)?.real ?? "");
    return r ? { ...r, symbol: coinOf(mint)!.symbol, depthUsd: Math.max(r.reserveUsd, 100_000) / SCALE } : null;
  };
  async status(): Promise<HangarStatus> {
    const p = await this.market();
    return {
      agent: this.agent.publicKey.toBase58(), keeper: this.keeper.publicKey.toBase58(), demo: this.demo.publicKey.toBase58(), solUsd: p.solUsd, bentUntil: this.bentUntil, pricedAt: p.at,
      coins: COINS.map((c) => {
        const r = p.m.get(c.real);
        return { ...c, image: r?.image ?? null, priceUsd: r?.priceUsd ?? 0, reserveUsd: r?.reserveUsd ?? 0, change: r?.change ?? { h1: 0, h24: 0 } };
      }),
    };
  }
  private async see(t: Live, maxAge = 1_500) {
    if (t.seen && Date.now() - t.seen.at < maxAge) return t.seen.value;
    const value = await look(BASE_RPC, new PublicKey(t.paymaster));
    if (!value) {
      await this.drop(t.paymaster);
      throw new Refusal("That paymaster's tank is closed.", 404);
    }
    t.seen = { at: Date.now(), value };
    if (t.samples.at(-1)?.lamports !== value.lamports) t.samples.push({ at: Date.now(), lamports: value.lamports });
    if (t.samples.length > 300) t.samples.shift();
    return value;
  }
  private burn(t: Live) {
    const recent = t.samples.filter((s) => Date.now() - s.at < 3_600_000);
    // A couple of clicks in ten seconds is not a trend.
    return recent.length > 2 && Date.now() - recent[0].at > 120_000 ? burnRate([...recent, { at: Date.now(), lamports: recent.at(-1)!.lamports }]) : null;
  }
  async view(paymaster: string): Promise<TankView> {
    const t = this.known(paymaster);
    t.watchedUntil = Date.now() + WATCH_MS;
    await this.wake();
    const [seen, p, log] = await Promise.all([this.see(t), this.market(), this.log(paymaster)]);
    const burnPerHour = this.burn(t);
    const plan = think({ url: BASE_RPC, seen, solUsd: p.solUsd, market: this.marketOf, venue: this.venue, burnPerHour });
    return {
      paymaster, lamports: seen.lamports, tank: seen.tank, burnPerHour, log, at: Date.now(),
      plan: { ...plan, candidates: plan.candidates.map((c) => ({ ...c, amount: c.amount.toString() })) },
      tokens: seen.holdings.map((h) => ({ mint: h.mint, decimals: h.decimals, amount: h.amount.toString(), rule: h.rule && { maxPerRun: h.rule.maxPerRun.toString(), minRate: h.rule.minRate, sold: h.rule.sold.toString() } })),
    };
  }

  // ---------------------------------------------------------------- the log
  private async log(paymaster: string) {
    return ((await this.ctx.storage.get<Entry[]>(`log:${paymaster}`)) ?? []).filter((e) => Date.now() - e.at < LOG_MS);
  }
  private async write(paymaster: string, o: Outcome) {
    const { plan, pick, ...rest } = o;
    const plain = (c: Outcome["plan"]["candidates"][number]) => ({ ...c, amount: c.amount.toString() });
    const e: Entry = { ...rest, need: plan.need, urgent: plan.urgent, when: plan.when, candidates: plan.candidates.map(plain), pick: pick && { ...plain(pick), out: pick.out } };
    const log = await this.log(paymaster);
    // Holding for a minute is one decision, not ten.
    if (e.result === "held" && log[0]?.result === "held" && e.at - log[0].at < 60_000) log.shift();
    await this.ctx.storage.put(`log:${paymaster}`, [e, ...log].slice(0, 30));
  }

  // ---------------------------------------------------------------- the loop
  private async wake() {
    const at = await this.ctx.storage.getAlarm();
    if (!at || at > Date.now() + TICK_MS) await this.ctx.storage.setAlarm(Date.now() + 1_000);
  }
  async alarm() {
    const now = Date.now();
    const watched = [...this.tanks.values()].filter((t) => t.watchedUntil > now);
    try {
      if (watched.length || now < this.bentUntil + 10_000) await Promise.all(watched.map((t) => this.tend(t)));
      else await this.idle();
      if (this.bentUntil && now > this.bentUntil) {
        this.bentUntil = 0;
        await this.reprice();
      }
    } catch (e) {
      console.error("loop", String(e).replace(/CG-\w+/g, ""));
    }
    const awake = [...this.tanks.values()].some((t) => t.watchedUntil > Date.now()) || this.bentUntil;
    await this.ctx.storage.setAlarm(Date.now() + (awake ? TICK_MS : IDLE_MS));
  }
  /** Nobody is here. Keep the demo flying, and look in on everyone else. */
  private async idle() {
    await this.burst(this.demo.publicKey.toBase58(), "idle").catch(() => {});
    for (const t of this.tanks.values()) await this.tend(t).catch(() => {});
  }
  /** The agent's job, for one tank. */
  private async tend(t: Live) {
    if (t.busy) return;
    t.busy = true;
    try {
      const first = await this.see(t);
      if (first.lamports >= first.tank.floor) return;
      const p = await this.market();
      await this.reprice();
      const seen = await this.see(t, 0);
      const o = await step({ url: BASE_RPC, seen, solUsd: p.solUsd, market: this.marketOf, venue: this.venue, burnPerHour: this.burn(t), agent: this.agent });
      t.seen = null;
      if (o.result !== "nothing to do") await this.write(t.paymaster, o);
    } finally {
      t.busy = false;
    }
  }
  /** Move the practice pools to CoinGecko's prices, if they have drifted. */
  private async reprice() {
    const p = await this.market();
    const worse = Date.now() < this.bentUntil ? BEND_BPS : 0;
    const accounts = await rpc<{ value: ({ data: [string, string] } | null)[] }>(BASE_RPC, "getMultipleAccounts", [COINS.map((c) => poolAddress(this.keeper.publicKey, new PublicKey(c.mint)).toBase58()), { encoding: "base64", commitment: "confirmed" }]);
    const ixs = COINS.flatMap((c, i) => {
      const r = p.m.get(c.real);
      const a = accounts.value[i];
      if (!r?.priceUsd || !a) return [];
      const want = curveFor(r.priceUsd, r.reserveUsd, p.solUsd, c.decimals, worse);
      const have = decodePool(new Uint8Array(Buffer.from(a.data[0], "base64")));
      const off = Math.abs(have.solSide / have.tokenSide / (want.solSide / want.tokenSide) - 1);
      const deep = Math.abs(have.solSide / want.solSide - 1);
      return off > 0.002 || deep > 0.05 ? [setPriceIx(this.keeper.publicKey, new PublicKey(c.mint), want)] : [];
    });
    if (ixs.length) await this.must("price", ixs, [this.keeper]);
  }
  private async must(what: string, ixs: TransactionInstruction[], signers: Keypair[]) {
    const r = await send(BASE_RPC, ixs, signers, { timeoutMs: 30_000 });
    if (r.err) throw new Error(`${what}: ${JSON.stringify(r.err)}`);
    return r.sig;
  }

  // ---------------------------------------------------------------- playing the users
  /**
   * Ten sponsored transactions rolled into one: the paymaster pays their fees, and the users pay it
   * in a token. The fees go to whichever practice pool holds least SOL, so devnet SOL goes round.
   */
  async burst(paymaster: string, visitor: string) {
    const t = this.known(paymaster);
    const isDemo = paymaster === this.demo.publicKey.toBase58();
    if (isDemo) {
      this.allow(visitor, "burst", 20);
      if (Date.now() - this.lastBurst < 1_200) throw new Refusal("Someone else just sent some. Try again in a second.", 429);
      this.lastBurst = Date.now();
    }
    const p = await this.market();
    const seen = await this.see(t, 0);
    if (seen.lamports < BURST + RENT_FLOOR + 10_000) throw new Refusal("The paymaster is nearly empty. Wait for the tanker.", 409);
    const allowed = COINS.filter((c) => p.m.get(c.real)?.priceUsd && seen.holdings.some((h) => h.mint === c.mint));
    if (!allowed.length) throw new Refusal("This paymaster has no token accounts.");
    const coin = allowed[this.bursts++ % allowed.length];
    const usd = ((BURST * 1.25) / 1e9) * p.solUsd;
    const mint = new PublicKey(coin.mint);
    const key = new PublicKey(paymaster);
    const pools = COINS.map((c) => poolAddress(this.keeper.publicKey, new PublicKey(c.mint)));
    const held = await rpc<{ value: ({ lamports: number } | null)[] }>(BASE_RPC, "getMultipleAccounts", [pools.map(String), { encoding: "base64" }]);
    const driest = pools.reduce((a, b, i) => ((held.value[i]?.lamports ?? 0) < (held.value[pools.indexOf(a)]?.lamports ?? 0) ? b : a));
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: key, toPubkey: driest, lamports: BURST }),
      T.mintToIx(mint, key, this.keeper.publicKey, BigInt(Math.round((usd / p.m.get(coin.real)!.priceUsd) * 10 ** coin.decimals))),
    );
    t.seen = null;
    const earned = { symbol: coin.symbol, usd, spent: BURST };
    if (isDemo) return { ...earned, tx: null, sig: await this.must("burst", tx.instructions, [this.demo, this.keeper]) };
    tx.feePayer = key;
    tx.recentBlockhash = (await latestBlockhash(BASE_RPC)).blockhash;
    tx.partialSign(this.keeper);
    return { ...earned, sig: null, tx: Buffer.from(tx.serialize({ requireAllSignatures: false })).toString("base64") };
  }

  /** The exchange turns bad for a while. The agent should notice. */
  async bend(visitor: string) {
    this.allow(visitor, "bend", 3);
    this.bentUntil = Date.now() + BEND_MS;
    await this.reprice();
    await this.wake();
    return { until: this.bentUntil };
  }

  // ---------------------------------------------------------------- your own tank
  /** Everything in one transaction. The visitor's wallet pays; we only sign to mint the test tokens. */
  async setup(b: { operator?: string; paymaster?: string; floor?: number; target?: number; mints?: string[] }) {
    const [operator, paymaster] = [valid(b.operator), valid(b.paymaster)];
    const floor = Math.round(Number(b.floor));
    const target = Math.round(Number(b.target));
    if (!(floor >= 2e6 && floor <= 50e6 && target > floor && target <= 100e6)) throw new Refusal("Pick a floor from 0.002 to 0.05 SOL, and a target above it, up to 0.1.");
    const coins = COINS.filter((c) => b.mints?.includes(c.mint));
    if (!coins.length) throw new Refusal("Pick at least one token.");
    if (await getAccount(BASE_RPC, T.tankAddress(paymaster))) throw new Refusal("That paymaster already has a tank.", 409);
    const p = await this.market();
    if (coins.length > 3) throw new Refusal("One transaction has room for three tokens.");
    if (coins.some((c) => !p.m.get(c.real)?.priceUsd)) throw new Refusal("CoinGecko has no price for one of those tokens right now. Try again in a minute.", 503);
    const tank = T.tankAddress(paymaster);
    const worth = (c: (typeof COINS)[number], usd: number) => BigInt(Math.round((usd / p.m.get(c.real)!.priceUsd) * 10 ** c.decimals));
    const start = (target / 1e9) * p.solUsd * 0.8;
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: operator, toPubkey: paymaster, lamports: floor + 1.5e6 }),
      T.createTankIx(paymaster, operator, { agent: this.agent.publicKey, floor, target, cooldownS: 10, dayCap: target * 20, paused: false }),
      ...coins.flatMap((c) => {
        const mint = new PublicKey(c.mint);
        const price = p.m.get(c.real)!.priceUsd;
        // Never sell below 60% of today's price (90% for a stablecoin). Only the operator can change it.
        const share = Math.abs(price - 1) < 0.02 ? 0.9 : 0.6;
        const minRate = Math.floor((((price * share) / p.solUsd) * 1e9) / 10 ** c.decimals * T.RATE_ONE);
        return [T.createAtaIx(operator, paymaster, mint), T.mintToIx(mint, paymaster, this.keeper.publicKey, worth(c, start)), T.approveIx(paymaster, mint, tank), T.setRuleIx(paymaster, operator, mint, worth(c, start * 4), minRate)];
      }),
    );
    tx.feePayer = operator;
    tx.recentBlockhash = (await latestBlockhash(BASE_RPC)).blockhash;
    tx.partialSign(this.keeper);
    return { tx: Buffer.from(tx.serialize({ requireAllSignatures: false })).toString("base64") };
  }
  async adopt(paymaster: unknown) {
    const key = valid(paymaster);
    const seen = await look(BASE_RPC, key);
    if (!seen) throw new Refusal("There is no tank for that paymaster yet.", 404);
    if (seen.tank.agent !== this.agent.publicKey.toBase58()) throw new Refusal("That tank names a different agent.", 409);
    const k: Known = { paymaster: key.toBase58(), since: Date.now() };
    if (!this.tanks.has(k.paymaster) && this.tanks.size >= 300) throw new Refusal("The hosted agent is full. You can run your own.", 503);
    await this.ctx.storage.put(`tank:${k.paymaster}`, k);
    this.remember(k);
    return this.view(k.paymaster);
  }
  private async drop(paymaster: string) {
    if (paymaster === this.demo.publicKey.toBase58()) return;
    this.tanks.delete(paymaster);
    await this.ctx.storage.delete([`tank:${paymaster}`, `log:${paymaster}`]);
  }
  /** A little devnet SOL for a first try. The public faucet is often dry. */
  async drip(address: unknown, visitor: string) {
    const to = valid(address);
    const day = new Date().toISOString().slice(0, 10);
    const given = (await this.ctx.storage.get<Record<string, number>>(`drip:${day}`)) ?? {};
    if (given[visitor] || given[to.toBase58()]) throw new Refusal("You've had today's devnet SOL. Try faucet.solana.com.", 429);
    if (Object.keys(given).length >= 30) throw new Refusal("Today's devnet SOL is all given out. Try faucet.solana.com.", 429);
    const [mine, theirs] = await Promise.all([this.keeper.publicKey, to].map((k) => rpc<{ value: number }>(BASE_RPC, "getBalance", [k.toBase58()])));
    if (theirs.value > 0.02e9) throw new Refusal("That wallet already has enough devnet SOL.", 409);
    if (mine.value < 0.12e9) throw new Refusal("We're out of devnet SOL. Try faucet.solana.com.", 503);
    await this.ctx.storage.put(`drip:${day}`, { ...given, [visitor]: 1, [to.toBase58()]: 1 });
    return { sig: await this.must("drip", [SystemProgram.transfer({ fromPubkey: this.keeper.publicKey, toPubkey: to, lamports: DRIP })], [this.keeper]) };
  }
}
