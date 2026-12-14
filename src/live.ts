import { useCallback, useEffect, useRef, useState } from "react";
import { api, type HangarStatus, type TankView } from "./api";

export function usePoll<T>(get: (() => Promise<T>) | null, every: number, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fn = useRef(get);
  fn.current = get;
  const again = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    setData(null);
    setError(null);
    let dead = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      clearTimeout(t);
      if (fn.current && !document.hidden) {
        try {
          const d = await fn.current();
          if (dead) return;
          setData(d);
          setError(null);
        } catch (e) {
          if (!dead) setError((e as Error).message);
        }
      }
      if (!dead) t = setTimeout(tick, every);
    };
    again.current = tick;
    void tick();
    const back = () => !document.hidden && void tick();
    document.addEventListener("visibilitychange", back);
    return () => {
      dead = true;
      clearTimeout(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [key, every]);
  return { data, error, again: useCallback(() => again.current(), []) };
}
export const useStatus = () => usePoll(() => api<HangarStatus>("/status"), 15_000, "status");
export const useTank = (paymaster: string | null) => usePoll(paymaster ? () => api<TankView>(`/tank/${paymaster}`) : null, 2_500, paymaster ?? "none");
export function useNow(every = 1_000) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
