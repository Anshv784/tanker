/**
 * The four decisions, as plain functions. No network, no clock, no randomness: the same inputs
 * always give the same answer, so every choice in the log can be replayed.
 *
 *   1. When        Is the paymaster low?
 *   2. Which       Sell what is falling or hard to sell first. Stablecoins last.
 *   3. How much    Enough to reach the target, but never enough to move the price.
 *   4. Whether     Is the quote close to what CoinGecko says the token is worth?
 */
export const SOL = 1_000_000_000;

export interface PolicyConfig {
  /** Largest share of the price a sale may move, in hundredths of a percent. */
  maxImpactBps: number;
  /** The same, when the paymaster is about to run dry. */
  urgentImpactBps: number;
  urgentRunwayH: number;
  /** Furthest a quote may be below CoinGecko's price, beyond the expected impact. */
  maxSlipBps: number;
  /** If a token's own pools disagree by more than this, its price can't be trusted. */
  maxSpreadBps: number;
  minReserveUsd: number;
  /** Don't bother with sales smaller than this share of what is needed. */
  minShare: number;
}
export const DEFAULTS: PolicyConfig = { maxImpactBps: 100, urgentImpactBps: 300, urgentRunwayH: 1, maxSlipBps: 150, maxSpreadBps: 300, minReserveUsd: 50_000, minShare: 0.02 };

export interface Market {
  symbol: string;
  priceUsd: number;
  reserveUsd: number;
  /** Liquidity the sale will really use, if that is less. The practice exchange is a scale model. */
  depthUsd?: number;
  volume24hUsd: number;
  change: { h1: number; h24: number };
  /** Price in each of the token's largest pools. */
  pools: { name: string; priceUsd: number; reserveUsd: number }[];
}
export interface Holding {
  mint: string;
  decimals: number;
  amount: bigint;
  market: Market | null;
  /** The operator's limits. Null means the operator never allowed this token. */
  rule: { maxPerRun: bigint; minRate: number } | null;
}
export interface Situation {
  lamports: number;
  floor: number;
  target: number;
  solUsd: number;
  /** Lamports spent per hour lately, if known. */
  burnPerHour: number | null;
  holdings: Holding[];
  /** Lamports the operator still allows today. */
  dayLeft: number;
  paused: boolean;
  cooldownLeftS: number;
}
export interface Candidate {
  mint: string;
  symbol: string;
  valueUsd: number;
  score: number;
  /** Why it ranks where it does, in words. */
  because: string;
  /** Set when this token may not be sold at all right now. */
  skip: string | null;
  amount: bigint;
  /** What CoinGecko says that amount is worth, in lamports. */
  fair: number;
  impactBps: number;
  /** The least we would accept, in lamports. */
  minOut: number;
  /** What held the size down. */
  cappedBy: "need" | "balance" | "impact" | "limit" | "day";
}
export interface Plan {
  act: boolean;
  when: string;
  need: number;
  runwayH: number | null;
  urgent: boolean;
  candidates: Candidate[];
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const pct = (n: number) => `${Math.abs(n).toFixed(Math.abs(n) < 10 ? 1 : 0)}%`;
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${n.toFixed(0)}`);

export const isStable = (m: Market) => Math.abs(m.priceUsd - 1) < 0.02 && Math.abs(m.change.h24) < 1;

/** Share of the price a sale moves in a constant-product pool holding `reserveUsd` in both tokens. */
export const impactBps = (valueUsd: number, reserveUsd: number) => (valueUsd / (reserveUsd / 2 + valueUsd)) * 10_000;
export const sizeForImpact = (bps: number, reserveUsd: number) => ((reserveUsd / 2) * (bps / 10_000)) / (1 - bps / 10_000);

export function spreadBps(m: Market): number {
  // A pool holding a sliver of the liquidity says little about the price.
  const big = m.pools.filter((p) => p.priceUsd > 0 && p.reserveUsd >= m.reserveUsd * 0.05);
  if (big.length < 2) return 0;
  const prices = big.map((p) => p.priceUsd);
  return (Math.max(...prices) / Math.min(...prices) - 1) * 10_000;
}

/** Higher sells first. */
export function rank(m: Market): { score: number; because: string } {
  if (isStable(m)) return { score: -100, because: "A stablecoin holds its value, so it can wait." };
  const fall = clamp(-(m.change.h1 * 3 + m.change.h24) * 2, -50, 50);
  const thin = clamp((7 - Math.log10(Math.max(1, m.reserveUsd))) * 12, 0, 40);
  const why = [
    m.change.h24 < -0.5 || m.change.h1 < -0.3 ? `It is down ${m.change.h1 < -0.3 ? `${pct(m.change.h1)} this hour` : `${pct(m.change.h24)} today`}` : m.change.h24 > 0.5 ? `It is up ${pct(m.change.h24)} today` : "It is steady today",
    thin > 12 ? `and only ${usd(m.reserveUsd)} sits in its pools` : `with ${usd(m.reserveUsd)} in its pools`,
  ];
  return { score: fall + thin, because: `${why.join(" ")}.` };
}

export function decide(s: Situation, cfg: PolicyConfig = DEFAULTS): Plan {
  const runwayH = s.burnPerHour && s.burnPerHour > 0 ? s.lamports / s.burnPerHour : null;
  const urgent = runwayH !== null && runwayH < cfg.urgentRunwayH;
  const need = Math.max(0, s.target - s.lamports);
  const sol = (n: number) => `${(n / SOL).toLocaleString("en-US", n >= 100 * SOL ? { maximumFractionDigits: 1 } : { minimumFractionDigits: 4, maximumFractionDigits: 4 })} SOL`;
  const low = s.lamports < s.floor;
  const when = s.paused
    ? "The operator has paused refuelling."
    : !low
      ? `It holds ${sol(s.lamports)}, above its floor of ${sol(s.floor)}.`
      : s.cooldownLeftS > 0
        ? `It is low, but must wait ${s.cooldownLeftS}s after the last refuel.`
        : s.dayLeft <= 0
          ? "It is low, but the daily limit is used up."
          : `It holds ${sol(s.lamports)}, below its floor of ${sol(s.floor)}. It needs ${sol(need)}.`;
  const act = low && !s.paused && s.cooldownLeftS <= 0 && s.dayLeft > 0;

  const candidates = s.holdings
    .filter((h) => h.amount > 0n)
    .map((h) => size(h, s, need, urgent ? cfg.urgentImpactBps : cfg.maxImpactBps, cfg))
    .sort((a, b) => Number(!!a.skip) - Number(!!b.skip) || b.score - a.score || (a.mint < b.mint ? -1 : 1));
  return { act, when, need, runwayH, urgent, candidates };
}

function size(h: Holding, s: Situation, need: number, capBps: number, cfg: PolicyConfig): Candidate {
  const m = h.market;
  const c: Candidate = { mint: h.mint, symbol: m?.symbol ?? h.mint.slice(0, 4), valueUsd: 0, score: -999, because: "", skip: null, amount: 0n, fair: 0, impactBps: 0, minOut: 0, cappedBy: "need" };
  if (!m || !(m.priceUsd > 0)) return { ...c, skip: "CoinGecko has no price for it." };
  const unit = 10 ** h.decimals;
  c.valueUsd = (Number(h.amount) / unit) * m.priceUsd;
  Object.assign(c, rank(m));
  if (!h.rule) return { ...c, skip: "The operator has not allowed it." };
  if (m.reserveUsd < cfg.minReserveUsd) return { ...c, skip: `Only ${usd(m.reserveUsd)} in its pools. Too thin to trust.` };
  const spread = spreadBps(m);
  if (spread > cfg.maxSpreadBps) return { ...c, skip: `Its prices disagree by ${pct(spread / 100)}. Waiting for them to agree.` };

  const lamportsPerUnit = (m.priceUsd / s.solUsd) * SOL / unit;
  // Ask for a little extra to cover the impact and the pool's fee.
  const limits: [Candidate["cappedBy"], number][] = [
    ["need", (need * 1.01) / lamportsPerUnit],
    ["balance", Number(h.amount)],
    ["impact", (sizeForImpact(capBps, m.depthUsd ?? m.reserveUsd) / m.priceUsd) * unit],
    ["limit", Number(h.rule.maxPerRun)],
    ["day", s.dayLeft / lamportsPerUnit],
  ];
  const [cappedBy, amount] = limits.reduce((a, b) => (b[1] < a[1] ? b : a));
  c.cappedBy = cappedBy;
  c.amount = BigInt(Math.floor(amount));
  if (c.amount > h.amount) c.amount = h.amount;
  if (c.amount > h.rule.maxPerRun) c.amount = h.rule.maxPerRun;
  c.fair = Math.floor(Number(c.amount) * lamportsPerUnit);
  if (need > 0 && c.fair < need * cfg.minShare) return { ...c, skip: cappedBy === "impact" ? "Its pools are too small for a sale that would help." : "Too little of it to be worth a transaction." };
  c.impactBps = impactBps((Number(c.amount) / unit) * m.priceUsd, m.depthUsd ?? m.reserveUsd);
  c.minOut = Math.floor(c.fair * (1 - (c.impactBps + cfg.maxSlipBps) / 10_000));
  const worst = worstAcceptable(c.amount, h.rule.minRate);
  if (c.minOut < worst) {
    if (c.fair < worst) return { ...c, skip: "The market is below the operator's floor rate." };
    c.minOut = worst;
  }
  return c;
}

/** The same sum as the program, rounded the same way. */
export const worstAcceptable = (amount: bigint, minRate: number) => Number((amount * BigInt(Math.trunc(minRate)) + 999_999_999n) / 1_000_000_000n);

/** The fourth decision. `out` is what an exchange offers, in lamports. */
export function judge(c: Candidate, out: number): { ok: boolean; gapBps: number; text: string } {
  const gapBps = c.fair ? (1 - out / c.fair) * 10_000 : 10_000;
  const gap = `${Math.abs(gapBps / 100).toFixed(2)}% ${gapBps >= 0 ? "below" : "above"} CoinGecko's price`;
  return out >= c.minOut ? { ok: true, gapBps, text: `The quote is ${gap}. Good enough.` } : { ok: false, gapBps, text: `The quote is ${gap}. Refused.` };
}

/** Lamports spent per hour. Refuels show up as jumps, and are left out. */
export function burnRate(samples: { at: number; lamports: number }[]): number | null {
  if (samples.length < 2) return null;
  let spent = 0;
  for (let i = 1; i < samples.length; i++) spent += Math.max(0, samples[i - 1].lamports - samples[i].lamports);
  const hours = (samples.at(-1)!.at - samples[0].at) / 3_600_000;
  return hours > 0 ? spent / hours : null;
}
