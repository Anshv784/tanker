import { useEffect, useState } from "react";
import { api } from "../api";
import type { Inspection } from "../core/inspect";
import { accountUrl, short, sol, usd } from "../format";
import { navigate } from "../kit/router";
import { Decisions } from "./Decisions";

/** A busy mainnet wallet with many tokens, so there is something to look at. */
const EXAMPLE = "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2";

export function Inspect({ address }: { address: string }) {
  const [v, setV] = useState(address);
  const [floor, setFloor] = useState("");
  const [target, setTarget] = useState("");
  const [r, setR] = useState<Inspection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (a: string) => {
    setBusy(true);
    setError(null);
    setR(null);
    try {
      const q = new URLSearchParams(Object.entries({ floor, target }).filter(([, x]) => Number(x) > 0));
      setR(await api<Inspection>(`/inspect/${a}?${q}`));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  useEffect(() => {
    setV(address);
    if (address) void run(address);
  }, [address]);
  const go = (a: string) => (a === address ? void run(a) : a && navigate(`/app/inspect/${a}`));
  const got = r?.tried.find((t) => t.ok);
  return (
    <main className="inspect">
      <h1>What would it sell for your paymaster?</h1>
      <p>Paste any mainnet wallet. It reads the real balances, prices them with CoinGecko and gets real quotes from Jupiter. Nothing is signed or sent.</p>
      <form onSubmit={(e) => (e.preventDefault(), go(v.trim()))}>
        <label className="grow">Wallet address<input value={v} onChange={(e) => setV(e.target.value)} spellCheck={false} autoComplete="off" className="num" /></label>
        <label>Refuel below<input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="decimal" placeholder="Auto" /></label>
        <label>Fill up to<input value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" placeholder="Auto" /></label>
        <button className="btn main" disabled={busy || !v.trim()}>{busy ? "Looking" : "Check it"}</button>
      </form>
      {!address && <p className="hint">No address to hand? <button className="link" onClick={() => go(EXAMPLE)}>Try a busy wallet</button></p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {busy && <div className="wait" aria-label="Looking"><i /></div>}
      {r && (
        <section className="result">
          <header>
            <a className="num" href={accountUrl(r.address, true)} target="_blank" rel="noreferrer">{short(r.address, 6)}</a>
            <p><b className="num">{sol(r.lamports)}</b> SOL now. Checked as if its floor were <b className="num">{sol(r.floor)}</b> and its target <b className="num">{sol(r.target)}</b>.</p>
          </header>
          <Decisions plan={{ ...r.plan, candidates: r.plan.candidates.map((c) => ({ ...c, amount: String(c.amount) })) }} tried={r.tried} icon={(m) => r.coins[m]?.image ?? null} />
          <p className="verdict">{got ? `It would sell ${got.symbol} for ${sol(got.out)} SOL, worth ${usd((got.out / 1e9) * r.solUsd)}.` : r.plan.act ? "It would sell nothing and look again later." : "It would do nothing."}</p>
        </section>
      )}
    </main>
  );
}
