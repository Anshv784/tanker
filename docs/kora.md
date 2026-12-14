# Use it with Kora

[Kora](https://github.com/solana-foundation/kora) is the Solana Foundation's paymaster server. Refuelling it automatically is an open request on its repository, [issue #646](https://github.com/solana-foundation/kora/issues/646). Tanker is a separate program that works next to Kora. It isn't part of it.

It also works with any other paymaster whose fee payer is an ordinary wallet.

## Get suggested limits

Point it at your config:

```sh
pnpm tanker limits --kora path/to/kora.toml
```

It reads `allowed_spl_paid_tokens`, looks each token up on CoinGecko and prints a limit for each:

```text
USDC     sell at most $1,487,900 at a time, never below $0.9014
JUP      sell at most $15,073 at a time, never below $0.1168
```

Each sale is sized to move the price by at most 1%. Add `--json` to get the numbers that `set_rule` takes.

## See what it would do

```sh
pnpm tanker inspect <your fee payer> --floor 5 --target 20
```

This is safe to run against a live paymaster. It reads public data and sends nothing.

## Connect it

1. Make an operator key and an agent key. Keep the operator key offline.
2. Call `create_tank`, signed by both the operator and the fee payer.
3. For each token, approve the tank's address as delegate on the fee payer's token account, and call `set_rule`.
4. Run the agent with the agent key. See [Run your own agent](run.md).

Steps 2 and 3 fit in one transaction for up to three tokens. The setup code in `worker/src/hangar.ts` shows it.

Kora can keep tokens in a separate account through `payment_address`. If you use that, the tank has to be made for the wallet that holds the tokens, and SOL is refilled there.

On mainnet only the look-only commands work today.
