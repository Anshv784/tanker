import { useEffect, useRef, useState } from "react";
import type { HangarStatus, TankView } from "../api";
import { sol } from "../format";

const HULL = "M70 196c0-26 34-40 92-44 30-2 60-2 96-2h400c92 0 168 26 214 62 8 7 8 13 0 20-46 34-122 54-214 54H258c-92 0-150-18-178-62-6-9-10-18-10-28Z";
const TUBE = { x: 236, y: 226, w: 470, h: 34 };
const COLORS: Record<string, [string, string]> = { USDC: ["#2f6fb5", "#fff"], BONK: ["#f0a32c", "#2b1a06"], JUP: ["#2f9079", "#fff"], WIF: ["#b98a64", "#2b1a06"] };

/**
 * The paymaster, cut open. Fuel is its SOL, crates are the tokens it has earned, and the tanker
 * comes alongside when the hosted agent does something.
 */
export function Aircraft({ view, status }: { view: TankView; status: HangarStatus }) {
  const { floor, target } = view.tank;
  const top = Math.max(target * 1.15, floor * 1.2);
  const at = (lamports: number) => TUBE.x + Math.min(1, lamports / top) * TUBE.w;
  const low = view.lamports < floor;
  const visit = useVisit(view);
  // Crates: about one per 8% of the target's worth, so a full hold looks full.
  const unit = ((target / 1e9) * status.solUsd) / 12;
  const crates = view.tokens
    .flatMap((t) => {
      const c = status.coins.find((x) => x.mint === t.mint);
      if (!c) return [];
      const usd = (Number(t.amount) / 10 ** t.decimals) * c.priceUsd;
      return Array.from({ length: Math.min(12, Math.ceil(usd / unit - 0.2)) }, () => c.symbol);
    })
    .slice(0, 32);
  return (
    <svg className="craft" viewBox="0 0 1000 420" role="img" aria-label={`The paymaster holds ${sol(view.lamports)} SOL. Its floor is ${sol(floor)} and its target ${sol(target)}.`} data-visit={visit ?? undefined}>
      <defs>
        <clipPath id="tube"><rect x={TUBE.x} y={TUBE.y} width={TUBE.w} height={TUBE.h} rx="17" /></clipPath>
      </defs>
      <g className="puffs" fill="#fff">
        <path d="M-40 420c10-40 70-52 104-28 22-38 96-40 118 0 40-20 86-4 92 28Z" />
        <path d="M330 420c8-30 52-42 84-24 26-34 92-30 108 4 34-12 66 0 72 20Z" />
        <path d="M690 420c10-42 72-58 110-30 30-40 108-34 122 8 40-14 90-2 96 22Z" />
      </g>

      <g className="liner">
        <path d="M96 170 58 40h52c10 0 17 4 22 13l58 100Z" fill="#ff5a1f" />
        <path d="M84 206 20 190c-6-2-5-9 2-9l110 8Z" fill="#b9c6cc" />
        <path d={HULL} fill="#fbfaf5" />
        <path d="M80 214c30 52 92 72 178 72h400c92 0 168-20 214-54 4-3 6-6 6-10-60 26-130 40-220 40H258C176 262 112 250 80 214Z" fill="#c3d0d6" />
        <path d="M776 170c38 10 70 24 96 42 4 3 6 6 6 10l-82-4c-12-1-19-7-20-18Z" fill="#14243d" />
        <path d="M392 276 304 366c-6 6-16 9-24 9h-44l64-99Z" fill="#aebcc3" />
        <rect x="222" y="142" width="498" height="136" rx="20" fill="#14243d" />
        <g>
          {crates.map((s, i) => {
            const [bg, ink] = COLORS[s] ?? ["#889", "#fff"];
            const col = i % 16;
            const row = Math.floor(i / 16);
            return (
              <g key={`${s}${i}`} className="crate" style={{ transform: `translate(${236 + col * 29.6}px, ${186 - row * 29}px)` }}>
                <rect width="26.500" height="26.500" rx="3" fill={bg} />
                <path d="M0 7h26.500M0 19.500h26.500" stroke={ink} strokeOpacity=".25" strokeWidth="1.400" />
                <text x="13.250" y="16" textAnchor="middle" fill={ink} fontSize="7.600" fontWeight="700">{s}</text>
              </g>
            );
          })}
          {!crates.length && <text x="471" y="186" textAnchor="middle" fill="#9fb1c8" fontSize="15">The hold is empty</text>}
        </g>
        <rect x={TUBE.x} y={TUBE.y} width={TUBE.w} height={TUBE.h} rx="17" fill="#2b4166" />
        <g clipPath="url(#tube)">
          <rect className="fuel" data-low={low || undefined} x={TUBE.x} y={TUBE.y} width={TUBE.w} height={TUBE.h} style={{ transform: `scaleX(${Math.min(1, view.lamports / top)})`, transformOrigin: `${TUBE.x}px 0` }} />
        </g>
        {([["floor", floor], ["target", target]] as const).map(([name, v]) => (
          <g key={name} className="mark" style={{ transform: `translateX(${at(v)}px)` }}>
            <path d={`M0 ${TUBE.y - 5}v${TUBE.h + 62}`} stroke="#14243d" strokeWidth="2" />
            <path d={`M0 ${TUBE.y - 5}v${TUBE.h + 10}`} stroke="#fbfaf5" strokeWidth="2" />
            <text x="0" y={TUBE.y + TUBE.h + 78} textAnchor="middle" fontSize="16" fontWeight="600" fill="#14243d">{name}</text>
            <text className="num" x="0" y={TUBE.y + TUBE.h + 98} textAnchor="middle" fontSize="15" fill="#44546c">{sol(v)}</text>
          </g>
        ))}
        <path d="M660 152v-14h20v14" fill="none" stroke="#14243d" strokeWidth="3" />
      </g>

      <g className="tanker">
        <path className="hose" d="M792 74 676 134" stroke="#ff5a1f" strokeWidth="9" strokeLinecap="round" />
        <path className="hose-flow" d="M792 74 676 134" strokeWidth="5" strokeLinecap="round" />
        <path className="fin" d="m744 78 14 26 8-4-14-26Z" fill="#ff5a1f" />
        <path d="M790 30 768-36h30c6 0 10 2 13 8l32 54Z" fill="#ff5a1f" />
        <path d="M776 50c0-16 22-24 58-26 80-4 170-2 230 2h400v72h-400c-80 2-170 2-222-6-42-6-66-20-66-42Z" fill="#14243d" />
        <path d="M780 62c60 8 180 8 284 6h400" stroke="#ff5a1f" strokeWidth="5" fill="none" />
        <path d="M782 48 738 40c-6-1-6-8 1-8l66 2Z" fill="#243a5a" />
      </g>
    </svg>
  );
}

/** What the tanker is doing right now, if it did something in the last few seconds. */
function useVisit(view: TankView): "fuel" | "refuse" | "coming" | null {
  const first = view.log[0];
  const [until, setUntil] = useState(0);
  const seen = useRef<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!first) return;
    const fresh = seen.current === null ? Date.now() - first.at < 8_000 : first.at !== seen.current;
    seen.current = first.at;
    if (!fresh) return;
    setUntil(Date.now() + 9_000);
    const t = setTimeout(() => tick((n) => n + 1), 9_100);
    return () => clearTimeout(t);
  }, [first?.at]);
  if (first && Date.now() < until) return first.result === "refuelled" ? "fuel" : first.result === "held" ? "refuse" : null;
  return view.lamports < view.tank.floor && !view.tank.paused ? "coming" : null;
}
