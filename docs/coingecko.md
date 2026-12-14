# How CoinGecko is used

Every decision is made on CoinGecko's numbers. Without them the agent can't tell a fair quote from a bad one, so if they are missing it does nothing.

| Endpoint | Used for |
| --- | --- |
| `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Price, liquidity, and price change of every token held, with its largest pools. Feeds all four decisions |
| `/simple/price` | The price across all exchanges. A cross-check on the on-chain price, and the fallback when that is missing |
| `/onchain/wallets/{address}/balances` | What a mainnet paymaster holds, for the look-only check |

## Why both prices

The on-chain price is fresher, but it is sometimes empty for a while. We saw this with USDC while building. Then the price across all exchanges is used, and after that the middle price of the token's own pools.

When both exist and differ by more than 3%, the token is left alone until they agree.

## The practice exchange

Devnet has no real markets. The practice exchange copies four tokens, and its prices are set to CoinGecko's live mainnet prices right before each sale. Its pools hold 1/50,000 of the real liquidity, so a small devnet sale moves the price as a large one would on mainnet.

## Keeping to the terms

- The API key stays on the server. The browser never sees it.
- Market figures in the decision log are dropped after 24 hours.
- The site says "Powered by CoinGecko" on every page.
