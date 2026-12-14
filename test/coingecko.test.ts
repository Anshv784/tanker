import { expect, test } from "vitest";
import { priceOf } from "../src/core/coingecko";

const pool = (priceUsd: number, reserveUsd = 1e6) => ({ priceUsd, reserveUsd });
test("the on-chain price wins", () => expect(priceOf("2.5", 3, [pool(9)])).toBe(2.5));
test("then the price across exchanges", () => expect(priceOf(null, 1, [pool(9)])).toBe(1));
test("with neither, the middle pool speaks", () => {
  expect(priceOf(null, undefined, [pool(1.01), pool(0.99), pool(7)])).toBe(1.01);
  expect(priceOf(null, undefined, [pool(1), pool(3)])).toBe(2);
});
test("tiny pools are ignored", () => expect(priceOf(null, undefined, [pool(50, 900), pool(1)])).toBe(1));
test("no price at all is zero, which the policy refuses to sell on", () => expect(priceOf(null, undefined, [])).toBe(0));
