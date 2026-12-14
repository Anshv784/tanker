# The limits

The agent never holds your paymaster's key. It can ask the program to release some tokens, and the program says no unless everything checks out. You set the limits with a separate operator key.

## How a refuel works

It is one transaction:

1. `begin_refuel` checks the limits, writes down the paymaster's SOL balance and releases the tokens.
2. Any swap runs, on any exchange.
3. `end_refuel` compares the balance with the one written down. If less SOL arrived than the agent promised, it fails.

When any step fails, Solana undoes all of them, and the tokens never left.

## What you control

| Limit | Meaning |
| --- | --- |
| Floor | No refuel while the paymaster holds this much SOL or more |
| Target | Where the agent tries to fill up to |
| Cooldown | Seconds between refuels |
| Daily limit | Most SOL that can be raised in a day |
| Most per sale | For each token |
| Lowest rate | For each token. The program refuses any promise below it |
| Pause | Stops everything |

A token with no rule can't be sold at all.

## If the agent's key is stolen

The thief can do what the agent can: sell allowed tokens, only while the paymaster is low, only up to your limits, and never below your lowest rate. The SOL always has to arrive at your paymaster.

So the worst case is a poor sale. With the lowest rate at 60% of the market, a thief could cost you up to 40% on each sale until the daily limit. Set the rate close to the market for steady tokens, and move it as prices move.

They can't send the tokens elsewhere without paying for them, change a limit or touch your SOL.

## What was tried

`pnpm e2e` runs these against devnet with the agent's real key. The program refuses every one:

- refuelling while there is enough SOL
- a stranger calling it
- taking tokens without `end_refuel`
- keeping the tokens and returning no SOL
- selling more than the limit
- promising less than the lowest rate
- moving tokens directly, around the program
- going again before the cooldown
- going past the daily limit
- refuelling while paused
- the agent changing its own limits

## Good to know

- The program is not audited. It is on devnet only.
- If you stop using Tanker, remove the token rules before closing the tank. A rule left behind would apply again if you made a new tank for the same paymaster.
- Closing the tank doesn't cancel the token approvals. The site does both for you.
