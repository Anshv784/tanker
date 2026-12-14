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
  attributes: { address: string; symbol: string; name: string; image_url: string | null; decimals: number; price_usd: string | null; total_reserve_in_usd: string | null; volume_usd: { h24: string | null } };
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

  /** `/onchain/networks/solana/tokens/multi?include=top_pools`: price, liquidity and the largest pools. */
  async markets(mints: string[]): Promise<Map<string, Priced>> {
    const out = new Map<string, Priced>();
    for (let i = 0; i < mints.length; i += 30) {
      const r = await this.get<{ data: Token[]; included?: Pool[] }>(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(",")}?include=top_pools`);
      const pools = new Map((r?.included ?? []).map((p) => [p.id, p]));
      for (const t of r?.data ?? []) {
        const a = t.attributes;
        const mine = (t.relationships?.top_pools?.data ?? []).map((d) => pools.get(d.id)).filter((p): p is Pool => !!p);
        const isBase = (p: Pool) => p.relationships.base_token.data.id === `solana_${a.address}`;
        // A pool's change is the change of its base token, so only those speak for this one.
        const lead = mine.find(isBase)?.attributes.price_change_percentage;
        out.set(a.address, {
          mint: a.address,
          symbol: a.symbol.replace(/^\$/, ""),
          name: a.name,
          image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
          decimals: a.decimals,
          priceUsd: Number(a.price_usd ?? 0),
          reserveUsd: Number(a.total_reserve_in_usd ?? 0),
          volume24hUsd: Number(a.volume_usd?.h24 ?? 0),
          change: { h1: Number(lead?.h1 ?? 0), h24: Number(lead?.h24 ?? 0) },
          pools: mine.map((p) => ({ name: p.attributes.name, priceUsd: Number(isBase(p) ? p.attributes.base_token_price_usd : p.attributes.quote_token_price_usd), reserveUsd: Number(p.attributes.reserve_in_usd ?? 0) })),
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
