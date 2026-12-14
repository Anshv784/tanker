export function usd(n: number | null | undefined, digits = 4): string {
  if (n == null || !Number.isFinite(n)) return "–";
  if (n === 0) return "$0";
  if (n >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const zeros = -Math.floor(Math.log10(n)) - 1;
  return "$" + n.toFixed(Math.min(12, zeros + digits)).replace(/0+$/, "").padEnd(4, "0");
}
export const compact = (n: number) => "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: n >= 1e6 ? 1 : 0 }).format(n);
/** SOL with enough digits to see a devnet-sized change. */
export const sol = (lamports: number, digits = 4) => {
  const n = lamports / 1e9;
  return n.toLocaleString("en-US", n >= 100 ? { maximumFractionDigits: 1 } : { minimumFractionDigits: Math.min(digits, 4), maximumFractionDigits: digits });
};
export const qty = (raw: string | bigint, decimals: number) => {
  const n = Number(raw) / 10 ** decimals;
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : n >= 10 ? 1 : 3 });
};
export function ago(ms: number) {
  const s = Math.max(0, ms) / 1000;
  if (s < 5) return "just now";
  if (s < 90) return `${Math.round(s)}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)}h ago`;
}
export const hours = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} hours` : `${Math.round(h / 24)} days`);
export const short = (k: string, n = 4) => `${k.slice(0, n)}…${k.slice(-n)}`;
export const txUrl = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const accountUrl = (k: string, mainnet = false) => `https://explorer.solana.com/address/${k}${mainnet ? "" : "?cluster=devnet"}`;
