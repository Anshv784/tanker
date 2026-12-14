#!/usr/bin/env -S npx tsx
/** Lets an assistant ask what Tanker sees and why. Read-only: no tool here can send a transaction. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { look } from "../src/core/agent";
import { inspect } from "../src/core/inspect";
import { coingecko, describe, once, sol, url, who } from "./common";

const server = new McpServer({ name: "tanker", version: "0.1.0" });
const readOnly = { readOnlyHint: true, openWorldHint: true };
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const guard = <A,>(f: (a: A) => Promise<string>) => async (a: A) => {
  try {
    return text(await f(a));
  } catch (e) {
    return { ...text((e as Error).message), isError: true };
  }
};
const address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a Solana address");

server.registerTool(
  "paymaster_status",
  { title: "Paymaster status", description: "How much SOL and which tokens a Tanker paymaster holds on devnet, and the limits its operator set. Leave the address out for the public demo.", inputSchema: { paymaster: address.optional() }, annotations: readOnly },
  guard(async ({ paymaster }: { paymaster?: string }) => {
    const s = await look(url, who(paymaster));
    if (!s) return "That address has no tank on devnet.";
    const t = s.tank;
    return [`Holds ${sol(s.lamports)}. Floor ${sol(t.floor)}, target ${sol(t.target)}.${t.paused ? " Paused." : ""}`, `Refuelled ${t.refuels} times for ${sol(t.totalLamports)}.`, ...s.holdings.map((h) => `${Number(h.amount) / 10 ** h.decimals} of ${h.mint}${h.rule ? "" : " (not allowed)"}`)].join("\n");
  }),
);
server.registerTool(
  "explain_next_refuel",
  { title: "Explain the next refuel", description: "The four decisions Tanker would make right now for a devnet paymaster: when, which token, how much, and whether the quote is good enough. Sends nothing.", inputSchema: { paymaster: address.optional() }, annotations: readOnly },
  guard(async ({ paymaster }: { paymaster?: string }) => {
    const o = await once(who(paymaster));
    return `${describe(o.plan, o.tried)}\n\n${o.note}`;
  }),
);
server.registerTool(
  "inspect_mainnet_paymaster",
  { title: "Inspect a mainnet paymaster", description: "Runs the same decisions for any real mainnet wallet, using CoinGecko balances and prices and live Jupiter quotes. Sends nothing.", inputSchema: { address, floor_sol: z.number().positive().optional(), target_sol: z.number().positive().optional() }, annotations: readOnly },
  guard(async (a: { address: string; floor_sol?: number; target_sol?: number }) => {
    const r = await inspect(coingecko(), a.address, { floor: a.floor_sol && Math.round(a.floor_sol * 1e9), target: a.target_sol && Math.round(a.target_sol * 1e9), rpc: process.env.MAINNET_RPC_URL });
    return describe(r.plan, r.tried);
  }),
);
await server.connect(new StdioServerTransport());
