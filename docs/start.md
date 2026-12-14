# Start here

A paymaster pays Solana fees in SOL so that users don't have to, and users pay it back in tokens. The tokens pile up, the SOL runs out, and then nobody's transaction goes through. Tanker is an agent that sells some of those tokens and tops up the SOL first.

It decides with CoinGecko's data, and a Solana program limits what it may do. Everything here runs on devnet.

## See it work

1. Open [the demo paymaster](https://tanker.anshverma.tech/app).
2. Press **Send 10 sponsored transactions** a few times. The SOL falls and the tokens grow.
3. When the SOL drops below the floor, the agent refuels it, usually within ten seconds. The log shows what it sold, for how much, and links to the transaction.
4. Press **Make the exchange offer a bad price** and do it again. This time the agent refuses every quote, then refuels once prices are fair.

## Set up your own

1. Open [Your tank](https://tanker.anshverma.tech/app/mine) and connect a wallet. The practice wallet works without installing anything.
2. If you have no devnet SOL, press **Get some devnet SOL**.
3. Choose a floor, a target and up to three tokens, then approve one transaction.

That transaction makes a new test paymaster, gives it test tokens, and sets the limits. Your wallet is the operator. Closing the tank sends its SOL back to you.

## Check a real paymaster

[Check a paymaster](https://tanker.anshverma.tech/app/inspect) takes any mainnet address. It reads real balances, uses real prices and asks Jupiter for real quotes, then tells you what it would sell. It can't send anything.

## Next

- [The four decisions](decisions.md): how it picks what to sell
- [The limits](limits.md): what the program refuses
- [Use it with Kora](kora.md)
- [Run your own agent](run.md)
