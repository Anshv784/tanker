# How Solana is used

## The program

`GappfBsE2Bto52JXQHX7p3i775frbPSNh8Dxm28RWEFY` on devnet, written with Anchor.

| Instruction | Signed by | Does |
| --- | --- | --- |
| `create_tank` | operator and paymaster | Makes the tank and sets its limits |
| `set_limits` | operator | Changes the floor, target, cooldown, daily limit, agent or pause |
| `set_rule` | operator | Allows a token, with its most per sale and lowest rate |
| `remove_rule` | operator | Stops a token being sold |
| `close_tank` | operator | Closes the tank and returns its rent |
| `begin_refuel` | agent | Checks every limit and releases the tokens |
| `end_refuel` | nobody | Fails unless enough SOL arrived |

## Looking at the rest of the transaction

`begin_refuel` reads the transaction it is running in and refuses unless a matching `end_refuel` comes later. It also refuses to run when called from another program, where that check could be faked.

## Token approvals

The paymaster approves the tank's address as delegate on each token account. Only the program can sign for that address, so the approval is worth nothing to anyone else. You can revoke it at any time.

## Addresses

| Account | Seeds |
| --- | --- |
| Tank | `"tank"`, paymaster |
| Rule | `"rule"`, tank, mint |

Rates are lamports per base unit of the token, times one billion. Rounding always favours the paymaster.

## The practice exchange

`BZDKahHkiS96xd4hnSAGNuSaxThqAnHy499VR69gnuuy` is a small test exchange: one pool per token, a 0.25% fee, and a price curve that only our key can set. It exists to give the agent somewhere to trade on devnet.
