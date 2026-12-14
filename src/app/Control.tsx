import { useState, type ReactNode } from "react";
import { api, type Entry, type HangarStatus, type TankView } from "../api";
import { accountUrl, ago, hours, qty, short, sol, txUrl, usd } from "../format";
import { useNow, useTank } from "../live";
import { Aircraft } from "./Aircraft";
import { Decisions } from "./Decisions";

export interface Burst {
  symbol: string;
  usd: number;
  spent: number;
  sig: string | null;
  tx: string | null;
}
interface Props {
  status: HangarStatus | null;
  paymaster: string | null;
  title?: string;
  /** Signs the simulated traffic when the paymaster is the visitor's own. */
  finish?: (b: Burst) => Promise<string>;
  children?: (view: TankView, again: () => Promise<void>) => ReactNode;
}
export function Control({ status, paymaster, title = "The demo paymaster", finish, children }: Props) {
  const { data: view, error, again } = useTank(paymaster);
  if (!status || !view) return error ? <p className="alert" role="alert">{error}</p> : <div className="wait" aria-label="Loading"><i /></div>;
  const last = view.log[0];
  const t = view.tank;
  const low = view.lamports < t.floor;
  const state = t.paused
    ? "Paused. The agent can’t refuel until you resume."
    : low
      ? last?.result === "held" && view.at - last.at < 60_000
        ? "Below its floor. The agent is refusing bad prices."
        : "Below its floor. The tanker is on its way."
      : view.plan.runwayH !== null && view.plan.runwayH < 48
        ? `At this pace its SOL lasts ${hours(view.plan.runwayH)}.`
        : "It has enough SOL. The agent is waiting.";
  return (
    <main className="control">
      <section className="sky">
        <header>
          <div>
            <h1>{title}</h1>
            <a className="num" href={accountUrl(paymaster!)} target="_blank" rel="noreferrer">{short(paymaster!, 5)}</a>
          </div>
          <div className="read">
            <b className="num" data-low={low || undefined}>{sol(view.lamports)}</b> SOL
            <p aria-live="polite">{state}</p>
          </div>
        </header>
        <Aircraft view={view} status={status} />
        <Actions status={status} view={view} again={again} finish={finish} />
      </section>

      <div className="deck">
        <section>
          <h2>{low ? "What it is deciding now" : "What it would do now"}</h2>
          <Decisions plan={view.plan} tried={view.plan.act && last && view.at - last.at < 30_000 ? last.tried : []} icon={(m) => status.coins.find((c) => c.mint === m)?.image ?? null} />
        </section>
        <section>
          <h2>What it has done</h2>
          <Log entries={view.log} />
        </section>
      </div>

      <section className="limits">
        <h2>Limits the agent can’t change</h2>
        <dl>
          <div><dt>Refuel below</dt><dd><b className="num">{sol(t.floor)}</b> SOL</dd></div>
          <div><dt>Fill up to</dt><dd><b className="num">{sol(t.target)}</b> SOL</dd></div>
          <div><dt>At most per day</dt><dd><b className="num">{sol(t.dayCap, 3)}</b> SOL</dd></div>
          <div><dt>Wait between refuels</dt><dd><b className="num">{t.cooldownS}</b> seconds</dd></div>
        </dl>
        <div className="scroll">
          <table>
            <thead><tr><th>Token</th><th>Holds</th><th>CoinGecko price</th><th>Never sells below</th><th>At most per sale</th></tr></thead>
            <tbody>
              {view.tokens.map((x) => {
                const c = status.coins.find((y) => y.mint === x.mint);
                const floorUsd = x.rule && ((x.rule.minRate / 1e9) * 10 ** x.decimals * status.solUsd) / 1e9;
                return (
                  <tr key={x.mint}>
                    <td><b>{c?.symbol ?? short(x.mint)}</b></td>
                    <td className="num">{qty(x.amount, x.decimals)}</td>
                    <td className="num">{usd(c?.priceUsd)}</td>
                    <td className="num">{x.rule ? usd(floorUsd) : "Not allowed"}</td>
                    <td className="num">{x.rule ? qty(x.rule.maxPerRun, x.decimals) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {children?.(view, again)}
      </section>
    </main>
  );
}

function Actions({ status, view, again, finish }: { status: HangarStatus; view: TankView; again: () => Promise<void>; finish?: Props["finish"] }) {
  const [busy, setBusy] = useState<"burst" | "bend" | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [bent, setBent] = useState(0);
  const now = useNow();
  const until = Math.max(bent, status.bentUntil);
  const run = async (what: "burst" | "bend") => {
    setBusy(what);
    setNote(null);
    try {
      if (what === "burst") {
        const b = await api<Burst>("/burst", { paymaster: view.paymaster });
        if (b.tx) await finish!(b);
        setNote({ ok: true, text: `Paid ${sol(b.spent)} SOL in fees for ten users. They paid back ${usd(b.usd)} in ${b.symbol}.` });
      } else {
        setBent((await api<{ until: number }>("/bend", {})).until);
        setNote({ ok: true, text: "The exchange now pays 7% too little. Send transactions until the tank is low and see what the agent does." });
      }
      await again();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    }
    setBusy(null);
  };
  return (
    <div className="do">
      <button className="btn main" disabled={!!busy} onClick={() => run("burst")}>{busy === "burst" ? "Sending" : "Send 10 sponsored transactions"}</button>
      <button className="btn plain" disabled={!!busy || until > now} onClick={() => run("bend")}>{until > now ? `Bad prices for ${Math.ceil((until - now) / 1000)}s` : busy === "bend" ? "Changing the price" : "Make the exchange offer a bad price"}</button>
      <p role="status" data-bad={(note && !note.ok) || undefined}>{note?.text ?? "Each press spends the paymaster’s SOL and earns it tokens. Do it until it drops below the floor."}</p>
    </div>
  );
}

function Log({ entries }: { entries: Entry[] }) {
  const now = useNow(5_000);
  if (!entries.length) return <p className="none">Nothing yet. The agent writes here each time it acts or refuses to.</p>;
  return (
    <ol className="log">
      {entries.slice(0, 12).map((e) => (
        <li key={e.at} data-result={e.result}>
          <div>
            <b>{e.result === "refuelled" ? `Sold ${e.pick?.symbol} for ${sol(e.received)} SOL` : e.result === "held" ? "Refused every quote" : "Couldn’t refuel"}</b>
            <time dateTime={new Date(e.at).toISOString()}>{ago(now - e.at)}</time>
          </div>
          <p>
            {e.result === "refuelled" ? (e.tried.find((t) => t.ok)?.text ?? e.note) : e.result === "held" ? e.tried.map((t) => `${t.symbol} ${/\d[\d.]*% below/.exec(t.text)?.[0] ?? "no quote"}`).join(", ") + "." : e.note}
            {e.sig && <> <a href={txUrl(e.sig)} target="_blank" rel="noreferrer">See the transaction</a></>}
          </p>
        </li>
      ))}
    </ol>
  );
}
