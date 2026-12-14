import type { Inspection } from "../core/inspect";
import type { Entry, TankView } from "../api";
import { compact, sol, usd } from "../format";

type Plan = TankView["plan"];
type Cand = Plan["candidates"][number];
const CAPPED: Record<Cand["cappedBy"], string> = {
  need: "That is all it needs.",
  balance: "That is all it holds.",
  impact: "Any more would move the price too far.",
  limit: "Your limit for one sale stops it there.",
  day: "Today’s limit stops it there.",
};
/** The four answers, in order. Works for a live plan, a past entry and a mainnet check. */
export function Decisions({ plan, tried, icon }: { plan: Plan; tried: Entry["tried"] | Inspection["tried"]; icon: (mint: string) => string | null }) {
  const open = plan.candidates.filter((c) => !c.skip);
  const shut = plan.candidates.filter((c) => c.skip);
  // Once quotes are in, the size shown is for the one that was taken.
  const taken = tried.find((t) => t.ok);
  const pick = (taken && plan.candidates.find((c) => c.mint === taken.mint)) ?? open[0];
  return (
    <ol className="four">
      <li>
        <h3>When</h3>
        <p>{plan.when}</p>
      </li>
      <li>
        <h3>Which</h3>
        {open.length ? (
          <ol className="rank">
            {open.slice(0, 6).map((c) => (
              <li key={c.mint}>
                {icon(c.mint) ? <img src={icon(c.mint)!} alt="" width="26" height="26" loading="lazy" /> : <i aria-hidden="true" />}
                <b>{c.symbol}</b>
                <span className="num">{c.valueUsd >= 10_000 ? compact(c.valueUsd) : usd(c.valueUsd)}</span>
                <span>{c.because}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p>Nothing it holds can be sold right now.</p>
        )}
        {shut.length > 0 && (
          <details>
            <summary>{shut.length} {shut.length === 1 ? "token" : "tokens"} left alone</summary>
            <ul>{shut.map((c) => <li key={c.mint}><b>{c.symbol}</b> {c.skip}</li>)}</ul>
          </details>
        )}
      </li>
      <li>
        <h3>How much</h3>
        {plan.act && pick ? <p>About <b className="num">{sol(pick.fair)}</b> SOL worth of {pick.symbol}, which should move its price {(pick.impactBps / 100).toFixed(2)}%. {CAPPED[pick.cappedBy]}</p> : <p>Nothing yet.</p>}
      </li>
      <li>
        <h3>Whether</h3>
        {tried.length ? (
          <ul className="quotes">
            {tried.map((t, i) => <li key={i} data-ok={t.ok}><b>{t.symbol}</b> {t.text}{t.route && <small> {t.route}</small>}</li>)}
          </ul>
        ) : (
          <p>{plan.act ? "Asking the exchange for a quote." : "It asks for a quote only when it needs one."}</p>
        )}
      </li>
    </ol>
  );
}
