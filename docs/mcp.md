# Ask your assistant

Tanker comes with an MCP server, so an assistant such as Claude can look at a paymaster and explain it. It is read-only. None of its tools can send a transaction, and it never asks for a key to a wallet.

## Add it

For Claude Code, from this folder:

```sh
claude mcp add tanker --env COINGECKO_API_KEY=your-key -- npx tsx "$PWD/cli/mcp.ts"
```

For other clients:

```json
{
  "mcpServers": {
    "tanker": {
      "command": "npx",
      "args": ["tsx", "/path/to/tanker/cli/mcp.ts"],
      "env": { "COINGECKO_API_KEY": "your-key" }
    }
  }
}
```

## Tools

| Tool | Answers |
| --- | --- |
| `paymaster_status` | What does it hold, and what are its limits? |
| `explain_next_refuel` | What would the agent do now, and why? |
| `inspect_mainnet_paymaster` | What would it sell for this mainnet wallet? |

Try asking: "How long will the demo paymaster last, and what will Tanker sell next?"

## Why the assistant doesn't decide

Selling is done by fixed rules, not by a language model. The rules can be tested, and a token's name or description can't talk them into anything.
