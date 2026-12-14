/** The practice market on devnet: test tokens that copy real ones, priced from CoinGecko. */
import { PublicKey } from "@solana/web3.js";
import file from "./devnet.json";

export const BASE_RPC = "https://rpc.magicblock.app/devnet";
/** The practice pools are this many times smaller than the real markets they copy. */
export const SCALE = 50_000;
export const FEE_BPS = 25;
export const KEEPER = new PublicKey(file.keeper);
export const AGENT = new PublicKey(file.agent);
export const DEMO = new PublicKey(file.demo);
export interface Coin {
  symbol: string;
  decimals: number;
  /** The real token on mainnet, which CoinGecko prices. */
  real: string;
  /** Its stand-in on devnet. */
  mint: string;
}
export const COINS: Coin[] = file.coins;
export const coinOf = (mint: string) => COINS.find((c) => c.mint === mint);

/** The curve that gives this token CoinGecko's price, at 1:SCALE of its real liquidity. */
export function curveFor(priceUsd: number, reserveUsd: number, solUsd: number, decimals: number, worseBps = 0) {
  const side = Math.max(reserveUsd, 100_000) / 2 / SCALE;
  return { solSide: Math.round((side / solUsd) * 1e9), tokenSide: Math.round((side / priceUsd) * 10 ** decimals * (1 + worseBps / 10_000)) };
}
