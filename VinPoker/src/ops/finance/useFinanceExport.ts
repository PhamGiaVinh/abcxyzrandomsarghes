import { useEffect, useReducer } from "react";

export const financeFreshMs = 15_000;

// Both periods have to be current. A background tab can delay the timer,
// so the export handler also checks the real clock before creating a file.
export function useFinanceExport(loading: boolean, ...times: [number | undefined] | [number | undefined, number | undefined]) {
  const [, refresh] = useReducer(n => n + 1, 0);
  const oldest = Math.min(...times.map(at => at ?? NaN));
  useEffect(() => {
    const delay = oldest + financeFreshMs - Date.now();
    const timer = delay > 0 && delay <= financeFreshMs ? window.setTimeout(refresh, delay) : undefined;
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [oldest]);

  return () => {
    const now = Date.now();
    return !loading && navigator.onLine && !document.hidden &&
      times.every(at => at !== undefined && Number.isFinite(at) && at <= now && now - at < financeFreshMs);
  };
}
