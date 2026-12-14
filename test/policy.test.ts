import { describe, expect, it } from "vitest";
import { burnRate, decide, DEFAULTS, impactBps, isStable, judge, rank, sizeForImpact, SOL, spreadBps, worstAcceptable, type Holding, type Market, type Situation } from "../src/core/policy";

const market = (o: Partial<Market> = {}): Market => ({ symbol: "JUP", priceUsd: 0.5, reserveUsd: 5_000_000, volume24hUsd: 1e6, change: { h1: 0, h24: 0 }, pools: [], ...o });
const holding = (o: Partial<Holding> = {}): Holding => ({ mint: "m", decimals: 6, amount: 1_000_000_000n, market: market(), rule: { maxPerRun: 10n ** 15n, minRate: 1 }, ...o });
const now = (o: Partial<Situation> = {}): Situation => ({ lamports: 0.5 * SOL, floor: SOL, target: 2 * SOL, solUsd: 100, burnPerHour: null, holdings: [holding()], dayLeft: 100 * SOL, paused: false, cooldownLeftS: 0, ...o });
const usdc = holding({ mint: "usdc", market: market({ symbol: "USDC", priceUsd: 1, reserveUsd: 80e6 }) });

describe("when", () => {
  it("acts only below the floor", () => {
    expect(decide(now()).act).toBe(true);
    expect(decide(now({ lamports: SOL })).act).toBe(false);
    expect(decide(now({ paused: true })).act).toBe(false);
    expect(decide(now({ cooldownLeftS: 5 })).act).toBe(false);
    expect(decide(now({ dayLeft: 0 })).act).toBe(false);
  });
  it("aims for the target", () => expect(decide(now()).need).toBe(1.5 * SOL));
  it("measures the runway", () => {
    expect(decide(now({ burnPerHour: SOL })).runwayH).toBe(0.5);
    expect(decide(now({ burnPerHour: SOL })).urgent).toBe(true);
    expect(decide(now()).runwayH).toBe(null);
  });
  it("ignores refuels when measuring the burn", () => {
    const h = 3_600_000;
    expect(burnRate([{ at: 0, lamports: 10 }, { at: h, lamports: 6 }, { at: 2 * h, lamports: 20 }, { at: 4 * h, lamports: 16 }])).toBe(2);
    expect(burnRate([{ at: 0, lamports: 10 }])).toBe(null);
  });
});

describe("which", () => {
  const falling = holding({ mint: "fall", market: market({ symbol: "WIF", change: { h1: -2, h24: -9 } }) });
  const rising = holding({ mint: "rise", market: market({ symbol: "JUP", change: { h1: 1, h24: 6 } }) });
  it("sells falling tokens first and stablecoins last", () => {
    expect(decide(now({ holdings: [usdc, rising, falling] })).candidates.map((c) => c.symbol)).toEqual(["WIF", "JUP", "USDC"]);
  });
  it("sells the thinner of two equal tokens first", () => {
    expect(rank(market({ reserveUsd: 100_000 })).score).toBeGreaterThan(rank(market()).score);
  });
  it("does not call a depegged coin stable", () => {
    expect(isStable(usdc.market!)).toBe(true);
    expect(isStable(market({ priceUsd: 0.95 }))).toBe(false);
    expect(isStable(market({ priceUsd: 0.99, change: { h1: -1, h24: -1.2 } }))).toBe(false);
  });
  it("puts tokens it may not sell at the end, with the reason", () => {
    const c = decide(now({ holdings: [holding({ mint: "a", rule: null }), holding({ mint: "b", market: null }), usdc] })).candidates;
    expect(c[0].symbol).toBe("USDC");
    expect(c.slice(1).every((x) => x.skip)).toBe(true);
  });
});

describe("how much", () => {
  it("never sells enough to move the price past the limit", () => {
    const c = decide(now({ holdings: [holding({ market: market({ reserveUsd: 60_000 }), amount: 10n ** 12n })] })).candidates[0];
    // $30k on the token side at 1% allows about $303, though $150 is needed.
    expect(c.cappedBy).toBe("need");
    const big = decide(now({ target: 50 * SOL, floor: SOL, holdings: [holding({ market: market({ reserveUsd: 60_000 }), amount: 10n ** 12n })] })).candidates[0];
    expect(big.cappedBy).toBe("impact");
    expect(big.impactBps).toBeLessThanOrEqual(DEFAULTS.maxImpactBps + 0.01);
  });
  it("accepts more impact when nearly dry", () => {
    const s = now({ target: 50 * SOL, holdings: [holding({ market: market({ reserveUsd: 60_000 }), amount: 10n ** 12n })] });
    expect(decide({ ...s, burnPerHour: 10 * SOL }).candidates[0].fair).toBeGreaterThan(decide(s).candidates[0].fair * 2.5);
  });
  it("stays inside the balance, the operator's limit and the daily limit", () => {
    expect(decide(now({ holdings: [holding({ amount: 50_000_000n })] })).candidates[0]).toMatchObject({ cappedBy: "balance", amount: 50_000_000n });
    expect(decide(now({ holdings: [holding({ rule: { maxPerRun: 9_000_000n, minRate: 1 } })] })).candidates[0]).toMatchObject({ cappedBy: "limit", amount: 9_000_000n });
    const c = decide(now({ dayLeft: 0.1 * SOL })).candidates[0];
    expect(c.cappedBy).toBe("day");
    expect(c.fair).toBeLessThanOrEqual(0.1 * SOL);
  });
  it("leaves dust alone", () => expect(decide(now({ holdings: [holding({ amount: 1_000n })] })).candidates[0].skip).toMatch(/Too little/));
  it("impact and size are inverses", () => expect(impactBps(sizeForImpact(100, 1e6), 1e6)).toBeCloseTo(100, 6));
});

describe("whether", () => {
  const c = decide(now()).candidates[0];
  it("takes a fair quote and refuses a bad one", () => {
    expect(judge(c, Math.floor(c.fair * 0.995)).ok).toBe(true);
    expect(judge(c, Math.floor(c.fair * 0.95))).toMatchObject({ ok: false });
    expect(judge(c, 0).ok).toBe(false);
  });
  it("waits when a token's own pools disagree", () => {
    const pools = [{ name: "a", priceUsd: 0.5, reserveUsd: 3e6 }, { name: "b", priceUsd: 0.53, reserveUsd: 2e6 }];
    expect(decide(now({ holdings: [holding({ market: market({ pools }) })] })).candidates[0].skip).toMatch(/disagree/);
  });
  it("ignores a tiny pool with a silly price", () => {
    expect(spreadBps(market({ pools: [{ name: "a", priceUsd: 0.5, reserveUsd: 5e6 }, { name: "b", priceUsd: 9, reserveUsd: 900 }] }))).toBe(0);
  });
  it("never goes below the operator's floor rate", () => {
    // 1 token = 0.005 SOL = 5 lamports per base unit. A floor of 4.95 sits between fair and our own limit.
    const tight = decide(now({ holdings: [holding({ rule: { maxPerRun: 10n ** 15n, minRate: 4_950_000_000 } })] })).candidates[0];
    expect(tight.skip).toBe(null);
    expect(tight.minOut).toBe(worstAcceptable(tight.amount, 4_950_000_000));
    expect(decide(now({ holdings: [holding({ rule: { maxPerRun: 10n ** 15n, minRate: 6_000_000_000 } })] })).candidates[0].skip).toMatch(/floor rate/);
  });
  it("rounds the floor rate up, like the program", () => {
    expect(worstAcceptable(1n, 1)).toBe(1);
    expect(worstAcceptable(3n, 333_333_334)).toBe(2);
    expect(worstAcceptable(50_000_000n, 16_000_000_000)).toBe(800_000_000);
  });
});
