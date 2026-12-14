import { useStatus } from "../live";
import { short } from "../format";
import { askToConnect, useAccount } from "../kit/wallet";
import { to } from "../kit/router";
import { WalletDialog } from "../kit/WalletDialog";
import { Attribution, Logo } from "../Logo";
import { Inspect } from "./Inspect";
import { Mine } from "./Mine";
import { Control } from "./Control";
import "./app.css";

const TABS = [["/app", "Demo paymaster"], ["/app/mine", "Your tank"], ["/app/inspect", "Check a paymaster"]] as const;

export function Bar({ path }: { path: string }) {
  const account = useAccount();
  return (
    <header className="bar">
      <a {...to("/")} aria-label="Tanker home"><Logo /></a>
      <nav aria-label="Main">
        {TABS.map(([href, name]) => (
          <a key={href} {...to(href)} aria-current={(href === "/app" ? path === "/app" : path.startsWith(href)) ? "page" : undefined}>{name}</a>
        ))}
        <a {...to("/docs")} aria-current={path.startsWith("/docs") ? "page" : undefined}>Docs</a>
      </nav>
      {account ? (
        <a {...to("/app/mine")} className="btn plain who"><i aria-hidden="true" /><span className="num">{short(account.publicKey.toBase58())}</span></a>
      ) : (
        <button className="btn plain who" onClick={() => askToConnect()}>Connect wallet</button>
      )}
    </header>
  );
}
export const Foot = () => (
  <footer className="app-foot">
    <span>Devnet. Test tokens and test SOL, real market prices.</span>
    <Attribution />
  </footer>
);

export default function App({ path }: { path: string }) {
  const { data: status, error } = useStatus();
  return (
    <div className="app">
      <Bar path={path} />
      {error && !status && <p className="alert" role="alert">{error}</p>}
      {path.startsWith("/app/inspect") ? <Inspect address={path.split("/")[3] ?? ""} /> : path.startsWith("/app/mine") ? <Mine status={status} /> : <Control status={status} paymaster={status?.demo ?? null} />}
      <Foot />
      <WalletDialog note="Tanker runs on devnet. The practice wallet is a key kept in this browser, for trying things out." />
    </div>
  );
}
