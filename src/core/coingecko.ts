/** The CoinGecko calls Tanker makes. Every price it trusts comes from here. */
import type { Market } from "./policy";

const API = "https://pro-api.coingecko.com/api/v3";
export const WSOL = "So11111111111111111111111111111111111111112";

interface Pool {
  id: string;
  attributes: {
    name: string;
    base_token_price_usd: string;
    quote_token_price_usd: string;
    reserve_in_usd: string | null;
    price_change_percentage: { h1?: string; h24?: string };
  };
  relationships: { base_token: { data: { id: string } } };
}
interface Token {
  attributes: { address: string; symbol: string; name: string; image_url: string | null; coingecko_coin_id: string | null; decimals: number; price_usd: string | null; total_reserve_in_usd: string | null; volume_usd: { h24: string | null } };
  relationships?: { top_pools?: { data: { id: string }[] } };
}
export interface Priced extends Market {
  mint: string;
  name: string;
  image: string | null;
  decimals: number;
}
export interface WalletToken {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  balance_raw: string;
  value_usd: string | null;
}

/**
 * Which price to trust. The on-chain price is the fresher one, but it is sometimes null for a while,
 * even for USDC. Then the coin's price across all exchanges speaks, then the middle of its own pools.
 */
export function priceOf(onchain: string | null, market: number | undefined, pools: { priceUsd: number; reserveUsd: number }[]): number {
  if (Number(onchain) > 0) return Number(onchain);
  if (market && market > 0) return market;
  const p = pools.filter((x) => x.priceUsd > 0 && x.reserveUsd >= 50_000).map((x) => x.priceUsd).sort((a, b) => a - b);
  if (!p.length) return 0;
  return p.length % 2 ? p[(p.length - 1) / 2] : (p[p.length / 2 - 1] + p[p.length / 2]) / 2;
}

export class CoinGecko {
  constructor(private key: string) {}

  private async get<T>(path: string): Promise<T | null> {
    for (let i = 0; ; i++) {
      const res = await fetch(API + path, { headers: { "x-cg-pro-api-key": this.key, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) return null;
      if ((res.status === 429 || res.status >= 500) && i < 2) {
        await new Promise((r) => setTimeout(r, 700 * 2 ** i));
        continue;
      }
      throw new Error(`CoinGecko answered ${res.status} for ${path.split("?")[0]}`);
    }
  }

  /** `/simple/price`: the price across every exchange CoinGecko tracks, for coins it lists. */
  private async listed(ids: string[]) {
    if (!ids.length) return {};
    return (await this.get<Record<string, { usd?: number; usd_24h_change?: number }>>(`/simple/price?ids=${ids.join(",")}&vs_currencies=usd&include_24hr_change=true`).catch(() => null)) ?? {};
  }

  /** `/onchain/networks/solana/tokens/multi?include=top_pools`: price, liquidity and the largest pools. */
  async markets(mints: string[]): Promise<Map<string, Priced>> {
    const out = new Map<string, Priced>();
    for (let i = 0; i < mints.length; i += 30) {
      const r = await this.get<{ data: Token[]; included?: Pool[] }>(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(",")}?include=top_pools`);
      const pools = new Map((r?.included ?? []).map((p) => [p.id, p]));
      const market = await this.listed((r?.data ?? []).flatMap((t) => t.attributes.coingecko_coin_id ?? []));
      for (const t of r?.data ?? []) {
        const a = t.attributes;
        const coin = market[a.coingecko_coin_id ?? ""];
        const mine = (t.relationships?.top_pools?.data ?? []).map((d) => pools.get(d.id)).filter((p): p is Pool => !!p);
        const isBase = (p: Pool) => p.relationships.base_token.data.id === `solana_${a.address}`;
        // A pool's change is the change of its base token, so only those speak for this one.
        const lead = mine.find(isBase)?.attributes.price_change_percentage;
        const its = mine.map((p) => ({ name: p.attributes.name, priceUsd: Number(isBase(p) ? p.attributes.base_token_price_usd : p.attributes.quote_token_price_usd), reserveUsd: Number(p.attributes.reserve_in_usd ?? 0) }));
        // Listed beside the pools, so a token whose two prices disagree is treated like one whose pools do.
        if (coin?.usd) its.push({ name: "All exchanges", priceUsd: coin.usd, reserveUsd: Number(a.total_reserve_in_usd ?? 0) });
        out.set(a.address, {
          mint: a.address,
          symbol: a.symbol.replace(/^\$/, ""),
          name: a.name,
          image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
          decimals: a.decimals,
          // SOL trades mostly off-chain, so the wider market prices it best.
          priceUsd: a.address === WSOL && coin?.usd ? coin.usd : priceOf(a.price_usd, coin?.usd, its),
          reserveUsd: Number(a.total_reserve_in_usd ?? 0),
          volume24hUsd: Number(a.volume_usd?.h24 ?? 0),
          change: { h1: Number(lead?.h1 ?? 0), h24: Number(lead?.h24 ?? coin?.usd_24h_change ?? 0) },
          pools: its,
        });
      }
    }
    return out;
  }

  /** `/onchain/wallets/{address}/balances`: what a mainnet paymaster holds. */
  async wallet(address: string): Promise<WalletToken[]> {
    const r = await this.get<{ data: { attributes: { balances?: WalletToken[] } } }>(`/onchain/wallets/${address}/balances?networks=solana`);
    return r?.data.attributes.balances ?? [];
  }
}
