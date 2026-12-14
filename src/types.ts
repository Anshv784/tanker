/** What the hosted agent sends and the site reads. */
import type { Candidate } from "./core/policy";
import type { Outcome } from "./core/agent";
import type { Tank } from "./chain/tanker";

type Plain<T> = T extends bigint ? string : T extends (infer U)[] ? Plain<U>[] : T extends object ? { [K in keyof T]: Plain<T[K]> } : T;
export type Entry = Plain<Omit<Outcome, "plan"> & { need: number; urgent: boolean; candidates: Candidate[]; when: string }>;
export interface CoinView {
  symbol: string;
  mint: string;
  real: string;
  decimals: number;
  image: string | null;
  priceUsd: number;
  reserveUsd: number;
  change: { h1: number; h24: number };
}
export interface TankView {
  paymaster: string;
  lamports: number;
  tank: Tank;
  tokens: { mint: string; amount: string; decimals: number; rule: { maxPerRun: string; minRate: number; sold: string } | null }[];
  plan: Plain<Outcome["plan"]>;
  burnPerHour: number | null;
  log: Entry[];
  at: number;
}
export interface HangarStatus {
  agent: string;
  keeper: string;
  demo: string;
  solUsd: number;
  coins: CoinView[];
  bentUntil: number;
  pricedAt: number;
}
