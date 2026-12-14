export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 40 26" width="40" height="26" aria-hidden="true">
        <path d="M2 8.500C2 5.500 4.500 4 8 4h19c5.500 0 9 2.200 11 4.500-2 2.300-5.500 4-11 4H8c-3.500 0-6-1-6-4Z" fill="currentColor" />
        <path d="M2 8 4.500 1h3.200L11 6Z" fill="currentColor" />
        <path d="M12 11.500 5.500 22" stroke="var(--hot)" strokeWidth="2.600" strokeLinecap="round" />
        <circle cx="4.800" cy="23" r="2.600" fill="var(--hot)" />
      </svg>
      <span>Tanker</span>
    </span>
  );
}
/** CoinGecko's API terms ask for this wording, at a readable size. */
export const Attribution = () => (
  <a className="cg" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Powered by CoinGecko</a>
);
