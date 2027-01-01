import { useEffect, useRef, useState } from "react";

type LiveReading = {
  scope: string;
  amount: number;
  format?: (delta: number) => string;
  expense?: boolean;
  reserveLine?: boolean;
};

type Props = { value: string | number; live?: LiveReading };

export function MetricValue(props: Props) {
  return <Reading key={props.live?.scope} {...props} />;
}

function Reading({ value, live }: Props) {
  const output = useRef<HTMLSpanElement>(null);
  const amount = live?.amount;
  const baseline = useRef(amount);
  const previous = useRef(value);
  const [change, setChange] = useState<{ delta: number } | null>(null);

  // Only debounce feedback. The displayed reading always follows the server.
  useEffect(() => {
    if (amount === undefined || baseline.current === amount) return;
    setChange(null);
    const start = baseline.current;
    const timer = window.setTimeout(() => {
      baseline.current = amount;
      if (start === undefined || !Number.isSafeInteger(start) || !Number.isSafeInteger(amount)) return;
      const delta = amount - start;
      if (Number.isSafeInteger(delta) && delta !== 0) setChange({ delta });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [amount]);

  useEffect(() => {
    if (!change) return;
    const timer = window.setTimeout(() => setChange(null), 2200);
    return () => window.clearTimeout(timer);
  }, [change]);

  const legacyValue = live ? undefined : value;
  const expense = live?.expense;
  useEffect(() => {
    if (legacyValue === undefined ? !change : previous.current === legacyValue) return;
    if (legacyValue !== undefined) previous.current = legacyValue;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const loss = change && (expense ? change.delta > 0 : change.delta < 0);
    const animation = output.current?.animate?.(
      [
        { backgroundColor: "transparent" },
        { backgroundColor: loss ? "#ff534550" : "#efbf6055", offset: 0.22 },
        { backgroundColor: "transparent" },
      ],
      { duration: 850, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [legacyValue, change, expense]);

  const badge = live && change && (
    <small className="inline-block max-w-full rounded bg-black/80 px-1.5 text-xs font-medium tabular-nums text-white">
      {change.delta > 0 ? "+" : ""}{live.format ? live.format(change.delta) : change.delta}
    </small>
  );
  return <>
    <span ref={output} className="rounded-sm tabular-nums">{value}</span>
    {live?.reserveLine ? <span className="block min-h-5 text-xs">{badge}</span> : badge && <span className="ms-1">{badge}</span>}
  </>;
}
