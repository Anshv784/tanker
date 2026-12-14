# The four decisions

Each time the agent looks at a paymaster it answers four questions. The code is in `src/core/policy.ts`. It uses no network, clock or randomness, so the same numbers always give the same answer.

## When

It acts when the paymaster's SOL is below the floor you set, the cooldown has passed, and today's limit isn't used up.

It also measures how fast SOL is being spent. If less than an hour is left at that pace, it treats the refuel as urgent and accepts up to 3% price impact instead of 1%.

## Which

Every token it may sell gets a score from CoinGecko's numbers, and the highest goes first.

| What it looks at | Effect |
| --- | --- |
| Price change over the last hour and day | Falling tokens go first. The hour counts three times as much |
| Liquidity across the token's pools | Harder-to-sell tokens go earlier, so you aren't stuck with them |
| Priced at about one dollar, and steady | Stablecoins go last, because they can wait |

Some tokens are left alone:

- CoinGecko has no price for it
- It has less than $50,000 in its pools
- Its prices disagree by more than 3% between its main pools and the wider market
- The market is already below your floor price
- It holds too little to cover 2% of what's needed

## How much

Enough to reach the target, and never more than the smallest of these:

- what the paymaster holds
- the amount that would move the price by 1%, worked out from the token's liquidity
- your limit for one sale
- what's left of today's limit

## Whether

It asks the exchange for a quote and compares it with CoinGecko's price. The quote may be below by the expected price impact plus 1.5%. Anything worse is refused, and it tries the next token.

If every quote is refused it sells nothing, and looks again a few seconds later. On the demo you can cause this yourself with **Make the exchange offer a bad price**.

## Change the numbers

They are all in `DEFAULTS` in `src/core/policy.ts`. Your limits in the program apply whatever you choose here.
