import { Docs, type Page } from "../kit/Docs";
import { WalletDialog } from "../kit/WalletDialog";
import { Bar, Foot } from "./App";
import "./app.css";
import "./docs.css";
import start from "../../docs/start.md?raw";
import kora from "../../docs/kora.md?raw";
import run from "../../docs/run.md?raw";
import mcp from "../../docs/mcp.md?raw";
import decisions from "../../docs/decisions.md?raw";
import limits from "../../docs/limits.md?raw";
import coingecko from "../../docs/coingecko.md?raw";
import solana from "../../docs/solana.md?raw";

const PAGES: Page[] = [
  { slug: "start", title: "Start here", group: "Use it", source: start },
  { slug: "kora", title: "Use it with Kora", group: "Use it", source: kora },
  { slug: "run", title: "Run your own agent", group: "Use it", source: run },
  { slug: "mcp", title: "Ask your assistant", group: "Use it", source: mcp },
  { slug: "decisions", title: "The four decisions", group: "Understand it", source: decisions },
  { slug: "limits", title: "The limits", group: "Understand it", source: limits },
  { slug: "coingecko", title: "How CoinGecko is used", group: "Understand it", source: coingecko },
  { slug: "solana", title: "How Solana is used", group: "Understand it", source: solana },
];
export default function DocsPage({ path }: { path: string }) {
  return (
    <div className="app">
      <Bar path={path} />
      <Docs pages={PAGES} slug={path.replace(/^\/docs\/?/, "") || "start"} />
      <Foot />
      <WalletDialog note="Tanker runs on devnet." />
    </div>
  );
}
