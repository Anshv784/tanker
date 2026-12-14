# Tanker

**An agent that keeps Solana paymasters from running out of SOL.**

A paymaster pays users' fees in SOL and earns tokens in return. The tokens pile up, the SOL runs out, and then every user's transaction fails. Tanker sells some of those tokens and tops up the SOL first. It decides with CoinGecko's data, and a Solana program limits what it may do.

Live on devnet: **[tanker.anshverma.tech](https://tanker.anshverma.tech)** · [Docs](https://tanker.anshverma.tech/docs)

![A tanker aircraft refuels an airliner above the clouds while token crates go the other way](docs/images/landing.png)

## Try it in a minute

1. Open [the demo paymaster](https://tanker.anshverma.tech/app) and press **Send 10 sponsored transactions** until the SOL drops below the floor. The agent refuels it by itself.
2. Press **Make the exchange offer a bad price** and do it again. The agent refuses every quote until prices are fair.
3. [Set up your own tank](https://tanker.anshverma.tech/app/mine) in one transaction. The practice wallet needs no install, and the page can give you devnet SOL.
4. [Check any mainnet wallet](https://tanker.anshverma.tech/app/inspect). Real balances, real Jupiter quotes, nothing sent.

![The tanker alongside the demo paymaster, with the four decisions and the log below](docs/images/control.png)

## The gap it fills

[Kora](https://github.com/solana-foundation/kora) is the Solana Foundation's paymaster. Refuelling it automatically is an open request on its repository, [issue #646](https://github.com/solana-foundation/kora/issues/646). Tanker reads a `kora.toml` and works with any paymaster that is an ordinary wallet.

## How it works

The agent answers four questions, all from CoinGecko's numbers:

| Decision | How |
| --- | --- |
| **When** | The SOL is below the floor. It also measures how fast SOL is being spent |
| **Which** | Falling and hard-to-sell tokens first, stablecoins last |
| **How much** | Enough to reach the target, without moving the price more than 1% |
| **Whether** | The exchange's quote has to be close to CoinGecko's price |

Then one transaction does the work. `begin_refuel` checks the limits and releases the tokens, a swap sells them, and `end_refuel` fails unless the promised SOL arrived. If any step fails, all of it is undone.

The agent never has the paymaster's key. If the agent's own key is stolen, the thief still can't go past your limits, sell below your lowest rate or keep the tokens. [The limits](docs/limits.md) covers what could go wrong.

## How CoinGecko API is used

| Endpoint | Used for |
| --- | --- |
| `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Price, liquidity, price change and largest pools of every token held. Feeds all four decisions |
| `/simple/price` | The price across all exchanges: a cross-check, and the fallback when the on-chain price is empty |
| `/onchain/wallets/{address}/balances` | What a mainnet paymaster holds |

If CoinGecko has no price for a token, the agent won't sell it. [More detail](docs/coingecko.md).

## How Solana is used

- **The Tanker program** holds the limits and guards every refuel: `GappfBsE2Bto52JXQHX7p3i775frbPSNh8Dxm28RWEFY`
- **A practice exchange** stands in for a real one on devnet, kept at CoinGecko's live prices: `BZDKahHkiS96xd4hnSAGNuSaxThqAnHy499VR69gnuuy`

The program reads the rest of its own transaction to make sure `end_refuel` is there. [More detail](docs/solana.md).

## Run it

You need Node 22 or newer, [pnpm](https://pnpm.io) and a CoinGecko API key.

```sh
pnpm install
cp .env.example .env          # put your CoinGecko key in it
set -a; . ./.env; set +a

pnpm dev                      # the site, at http://localhost:5202
pnpm tanker plan              # what the agent would do for the demo
pnpm tanker inspect <address> # the same for a mainnet wallet
pnpm test                     # the decisions
```

`pnpm dev` uses the hosted agent, so the site works straight away. To run the whole thing yourself, see [Run your own agent](docs/run.md).

There is also a read-only [MCP server](docs/mcp.md), so an assistant can answer questions about a paymaster.

![The check page showing what Tanker would sell for a mainnet wallet](docs/images/inspect.png)

## What's in here

| Folder | What |
| --- | --- |
| `programs/tanker` | The program that holds the limits |
| `programs/practice-pool` | The practice exchange |
| `src/core` | The agent: decisions, CoinGecko client, one refuel |
| `cli` | The command line and the MCP server |
| `worker` | The hosted agent, on Cloudflare |
| `src/landing`, `src/app` | The site |
| `docs` | The docs, also shown on the site |
| `scripts/e2e.ts` | 20 checks on devnet, including an agent that tries to steal |

## What it isn't yet

- It runs on devnet. On mainnet it only looks.
- The program has not been audited.
- Devnet tokens are test copies of USDC, BONK, JUP and WIF.

## Licence

[MIT](LICENSE). Powered by [CoinGecko](https://www.coingecko.com/en/api).
