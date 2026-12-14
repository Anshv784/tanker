/** Places to sell. The agent only needs two things from one: a quote, and the instructions. */
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { getAccount } from "../chain/send";
import { decodePool, poolAddress, quote as curve, sellIx } from "../chain/pool";
import { ata } from "../chain/tanker";

export interface Quote {
  /** Lamports. */
  out: number;
  route: string;
}
export interface Venue {
  name: string;
  quote(mint: string, amount: bigint): Promise<Quote>;
  /** Null when this venue can only quote. */
  sell: null | ((a: { mint: PublicKey; amount: bigint; minOut: number; agent: PublicKey; paymaster: PublicKey }) => { destination: PublicKey; ixs: TransactionInstruction[] });
}

export const practiceVenue = (rpcUrl: string, keeper: PublicKey): Venue => ({
  name: "Practice exchange",
  async quote(mint, amount) {
    const a = await getAccount(rpcUrl, poolAddress(keeper, new PublicKey(mint)));
    if (!a) throw new Error("There is no practice pool for that token.");
    return { out: curve(decodePool(a.data), amount), route: "Practice exchange" };
  },
  sell: ({ mint, amount, minOut, agent, paymaster }) => ({ destination: ata(agent, mint), ixs: [sellIx(keeper, mint, agent, paymaster, amount, minOut)] }),
});

/** Real mainnet quotes from Jupiter. Used for dry runs: the Tanker program is on devnet only. */
export const jupiterVenue = (slippageBps = 50): Venue => ({
  name: "Jupiter",
  async quote(mint, amount) {
    const q = new URLSearchParams({ inputMint: mint, outputMint: "So11111111111111111111111111111111111111112", amount: String(amount), slippageBps: String(slippageBps) });
    const res = await fetch(`https://lite-api.jup.ag/swap/v1/quote?${q}`, { signal: AbortSignal.timeout(12_000) });
    const d = (await res.json().catch(() => null)) as { outAmount?: string; error?: string; routePlan?: { swapInfo: { label: string } }[] } | null;
    if (!res.ok || !d?.outAmount) throw new Error(d?.error ?? `Jupiter answered ${res.status}`);
    return { out: Number(d.outAmount), route: [...new Set((d.routePlan ?? []).map((r) => r.swapInfo.label))].slice(0, 3).join(", ") || "Jupiter" };
  },
  sell: null,
});
