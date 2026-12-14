import { useEffect, useRef, useState } from "react";
import { api, type HangarStatus, type TankView } from "../api";
import { compact, sol, usd } from "../format";
import { navigate, to } from "../kit/router";
import { Attribution, Logo } from "../Logo";
import { ACTS, fuelAt, mountFlight, span } from "./flight";
import "./landing.css";

const FLOOR = 0.36;

export default function Landing() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const caps = useRef<(HTMLElement | null)[]>([]);
  const gauge = useRef<HTMLDivElement>(null);
  const steps = useRef<(HTMLLIElement | null)[]>([]);
  const [status, setStatus] = useState<HangarStatus | null>(null);
  const [tank, setTank] = useState<TankView | null>(null);

  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const order = Object.values(ACTS);
    const frame = (p: number) => {
      order.forEach(([a, b], i) => {
        const el = caps.current[i];
        if (!el) return;
        const inn = i === 0 ? 1 : span(p, a - 0.025, a + 0.01);
        const out = i === order.length - 1 ? 0 : span(p, b - 0.005, b + 0.025);
        const o = inn * (1 - out);
        el.style.opacity = o.toFixed(3);
        el.style.transform = `translateY(${((1 - inn) * 26 - out * 26).toFixed(1)}px)`;
        el.style.visibility = o < 0.01 ? "hidden" : "visible";
        el.inert = o < 0.5;
      });
      steps.current.forEach((el, i) => el && (el.style.opacity = String(0.16 + 0.84 * span(p, 0.555 + i * 0.033, 0.58 + i * 0.033))));
      const g = gauge.current;
      if (g) {
        const fuel = fuelAt(p);
        g.style.setProperty("--fuel", fuel.toFixed(4));
        g.style.opacity = String(span(p, 0.1, 0.14) * (1 - span(p, 0.9, 0.93)));
        g.dataset.low = String(fuel < FLOOR);
      }
    };
    const f = mountFlight(canvas.current!, calm, frame);
    const scroll = () => {
      const r = track.current!.getBoundingClientRect();
      f.set(Math.min(1, Math.max(0, -r.top / (r.height - innerHeight))));
    };
    scroll();
    addEventListener("scroll", scroll, { passive: true });
    return () => {
      removeEventListener("scroll", scroll);
      f.dispose();
    };
  }, []);
  useEffect(() => {
    api<HangarStatus>("/status")
      .then((s) => (setStatus(s), api<TankView>(`/tank/${s.demo}`)))
      .then(setTank)
      .catch(() => {});
  }, []);

  const cap = (i: number) => (el: HTMLElement | null) => void (caps.current[i] = el);
  const step = (i: number) => (el: HTMLLIElement | null) => void (steps.current[i] = el);
  const last = tank?.log.find((e) => e.result === "refuelled");
  const first = tank?.plan.candidates.find((c) => !c.skip);
  const coin = status?.coins.find((c) => c.mint === first?.mint);
  return (
    <div className="land">
      <div ref={track} className="track">
        <div className="stage">
          <header className="land-bar">
            <a {...to("/")} aria-label="Tanker home"><Logo /></a>
            <nav>
              <a {...to("/app/inspect")}>Check a paymaster</a>
              <a {...to("/docs")}>Docs</a>
              <a {...to("/app")} className="btn plain">Open control</a>
            </nav>
          </header>
          <canvas ref={canvas} role="img" aria-label="An airliner runs low on fuel above the clouds. A tanker aircraft arrives and refuels it in the air." />

          <section ref={cap(0)} className="cap hero">
            <h1>Your paymaster never lands.</h1>
            <p>It pays your users’ fees in SOL and collects tokens. Tanker is the agent that sells those tokens and tops up the SOL before it runs out.</p>
            <div className="acts">
              <a {...to("/app")} className="btn main">Watch it refuel</a>
              {tank && tank.tank.refuels > 0 && <span className="fact"><b className="num">{tank.tank.refuels}</b> refuels of the devnet demo so far</span>}
            </div>
          </section>

          <section ref={cap(1)} className="cap side">
            <h2>It earns tokens. It burns SOL.</h2>
            <p>Every sponsored transaction costs the paymaster a little SOL. Users pay it back in USDC, BONK or whatever you accept, so the cargo grows while the fuel drops.</p>
            <p>When the SOL is gone, every user’s transaction fails.</p>
          </section>

          <section ref={cap(2)} className="cap low">
            <h2>Tokens go out. SOL comes in. One transaction.</h2>
            <p>If less SOL arrives than promised, all of it is undone. The agent never holds your money between steps.</p>
          </section>

          <section ref={cap(3)} className="cap wide">
            <h2>Four decisions, all on CoinGecko’s numbers</h2>
            <ol>
              <li ref={step(0)}><b>When</b><span>It measures how fast SOL is being spent, and works out how long is left.</span></li>
              <li ref={step(1)}><b>Which</b><span>{coin ? `Falling tokens go first, stablecoins last. Right now that’s ${coin.symbol}, ${coin.change.h24 < 0 ? "down" : "up"} ${Math.abs(coin.change.h24).toFixed(1)}% today.` : "Falling tokens go first, stablecoins last."}</span></li>
              <li ref={step(2)}><b>How much</b><span>{coin ? `Enough to fill up without moving the price. ${coin.symbol} has ${compact(coin.reserveUsd)} in its pools.` : "Enough to fill up, without moving the price."}</span></li>
              <li ref={step(3)}><b>Whether</b><span>{coin ? `It holds the exchange’s quote against CoinGecko’s price, ${usd(coin.priceUsd)}.` : "It holds the exchange’s quote against CoinGecko’s price."}</span></li>
            </ol>
          </section>

          <section ref={cap(4)} className="cap top">
            <h2>A bad price stays in the hose.</h2>
            <p>When a quote is too far below CoinGecko, the agent turns it down. If the agent itself goes bad, the limits you set are in a Solana program, and it can’t change them.</p>
          </section>

          <section ref={cap(5)} className="cap hero last">
            <h2>Give yours a tanker.</h2>
            <p>It runs on devnet. Set one up in a single transaction, with your own wallet or a practice one.</p>
            <div className="acts">
              <a {...to("/app/mine")} className="btn main">Set up a tank</a>
              <a {...to("/docs")} className="btn plain">Read the docs</a>
            </div>
          </section>

          <div ref={gauge} className="gauge" aria-hidden="true">
            <span>SOL</span>
            <div className="tube"><i /><em style={{ bottom: `${FLOOR * 100}%` }}>floor</em></div>
          </div>
        </div>
      </div>

      <main className="below">
        <section className="proof">
          <div>
            <h2>We tried to rob it.</h2>
            <p>These run against the live program on devnet, using the agent’s own key. Each one is refused by the program, not by our server.</p>
            <a {...to("/docs/limits")} className="btn plain">How the limits work</a>
          </div>
          <table>
            <thead><tr><th>What the agent tried</th><th>What the program said</th></tr></thead>
            <tbody>
              <tr><td>Take the tokens and keep them</td><td>The swap did not bring enough SOL</td></tr>
              <tr><td>Take them without finishing the refuel</td><td>end_refuel must follow in the same transaction</td></tr>
              <tr><td>Sell below your floor price</td><td>Worse than the operator’s floor rate</td></tr>
              <tr><td>Sell more than you allow</td><td>More than the operator allows in one go</td></tr>
              <tr><td>Refuel when it isn’t needed</td><td>The paymaster still has enough SOL</td></tr>
              <tr><td>Change its own limits</td><td>Only the operator can change this</td></tr>
            </tbody>
          </table>
        </section>

        <section className="real">
          <h2>Already running a paymaster? Look before you sign anything.</h2>
          <p>Paste any mainnet wallet. Tanker reads what it holds, prices it with CoinGecko, gets real quotes from Jupiter and tells you what it would sell. Nothing is sent.</p>
          <Check />
        </section>

        <section className="facts">
          <h2>What it is today, and what it isn’t</h2>
          <dl>
            <div><dt>Runs on devnet</dt><dd>Devnet has no real exchange, so it trades on a practice one that we keep at CoinGecko’s live mainnet prices. The tokens are test copies of USDC, BONK, JUP and WIF.</dd></div>
            <div><dt>Mainnet is look-only</dt><dd>Real balances, real prices and real Jupiter quotes, but no transactions. The program hasn’t been audited.</dd></div>
            <div><dt>Made for Kora</dt><dd>Kora is the Solana Foundation’s paymaster. Refuelling it is <a href="https://github.com/solana-foundation/kora/issues/646" target="_blank" rel="noreferrer">an open request</a> on its repository. Tanker reads your kora.toml, and works with any paymaster that’s an ordinary wallet.</dd></div>
            <div><dt>No model in the loop</dt><dd>The decisions are plain, tested code, so the same numbers always give the same answer. Your own assistant can ask it questions through the MCP server.</dd></div>
          </dl>
        </section>
        {last && <p className="lately">Last refuel of the demo: sold {last.pick?.symbol} for <span className="num">{sol(last.received)}</span> SOL.</p>}
        <footer className="foot">
          <Logo />
          <nav>
            <a {...to("/app")}>Control</a>
            <a {...to("/app/inspect")}>Check a paymaster</a>
            <a {...to("/docs")}>Docs</a>
          </nav>
          <Attribution />
        </footer>
      </main>
    </div>
  );
}
function Check() {
  const [v, setV] = useState("");
  return (
    <form className="check" onSubmit={(e) => (e.preventDefault(), v.trim() && navigate(`/app/inspect/${v.trim()}`))}>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Paymaster address on mainnet" aria-label="Paymaster address on mainnet" spellCheck={false} autoComplete="off" />
      <button className="btn main">Check it</button>
    </form>
  );
}
