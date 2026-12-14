# Run your own agent

You need Node 22 or newer, [pnpm](https://pnpm.io) and a CoinGecko API key.

```sh
pnpm install
cp .env.example .env        # put your CoinGecko key in it
set -a; . ./.env; set +a
pnpm tanker plan            # what it would do for the public demo
```

## Commands

| Command | Does |
| --- | --- |
| `pnpm tanker status [paymaster]` | What the tank holds and allows |
| `pnpm tanker plan [paymaster]` | The four decisions, right now |
| `pnpm tanker run [paymaster]` | Keeps watching |
| `pnpm tanker inspect <address>` | The same decisions for a mainnet wallet |
| `pnpm tanker limits --kora <file>` | Suggests limits from a Kora config |

Leave out the paymaster to use the demo. Every command only looks, except `run --live`.

## Let it send

```sh
pnpm tanker run <paymaster> --live --agent keys/agent.json --every 15
```

- The agent key must be the one named in the tank. It pays the transaction fee, so it needs a little SOL.
- Only one agent can watch a paymaster from the same folder at a time.
- Every look is written to `.tanker/<paymaster>.jsonl`.

## Watch it

Add `--metrics 9464` and read `http://127.0.0.1:9464/metrics` with Prometheus. It reports the balance, hours left, lamports bought, decisions and errors.

## Run the website and hosted agent

```sh
pnpm dev                    # the site, using our hosted API
```

The hosted agent is a Cloudflare Worker in `worker/`. To run your own:

```sh
FUNDER=~/.config/solana/id.json pnpm bootstrap   # makes keys, test tokens, pools and a demo paymaster
cd worker
npx wrangler deploy
npx wrangler secret put COINGECKO_API_KEY
npx wrangler secret put AGENT_KEY < ../keys/agent.json
npx wrangler secret put KEEPER_KEY < ../keys/keeper.json
npx wrangler secret put DEMO_KEY < ../keys/demo.json
cd .. && API=https://your-worker.workers.dev pnpm dev
```

`FUNDER` is a devnet wallet with about 0.8 SOL. `pnpm bootstrap` writes the new addresses to `src/devnet.json`.

## Tests

```sh
pnpm test                   # the decisions
pnpm test:program           # the program's rules
pnpm e2e                    # 20 checks on devnet, after pnpm bootstrap
```
