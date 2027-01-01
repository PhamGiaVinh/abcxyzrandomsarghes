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
  const [baseline, setBaseline] = useState(amount);
  const [visible, setVisible] = useState(false);
  const previous = useRef(value);
  const delta = amount !== undefined && baseline !== undefined
    ? amount - baseline : 0;
  const valid = Number.isSafeInteger(amount) && Number.isSafeInteger(baseline) && Number.isSafeInteger(delta);
  const moving = valid && delta !== 0;

  // Start the reveal once. A continuous stream must not keep postponing it.
  useEffect(() => {
    if (!moving) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 250);
    return () => window.clearTimeout(timer);
  }, [moving]);

  // Keep a single net delta until the stream goes quiet. Only feedback is
  // batched. The total above it always comes directly from the latest reading.
  useEffect(() => {
    if (!valid) {
      setBaseline(amount);
      return;
    }
    if (!visible || !moving) return;
    const timer = window.setTimeout(() => setBaseline(amount), 2200);
    return () => window.clearTimeout(timer);
  }, [amount, moving, valid, visible]);

  const legacyValue = live ? undefined : value;
  const showDelta = visible && moving;
  const loss = showDelta && (live?.expense ? delta > 0 : delta < 0);
  useEffect(() => {
    if (legacyValue === undefined ? !showDelta : previous.current === legacyValue) return;
    if (legacyValue !== undefined) previous.current = legacyValue;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = output.current?.animate?.(
      [
        { backgroundColor: "transparent" },
        { backgroundColor: loss ? "#ff534550" : "#efbf6055", offset: 0.22 },
        { backgroundColor: "transparent" },
      ],
      { duration: 850, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [legacyValue, showDelta, loss]);

  const badge = live && showDelta && (
    <small className="inline-block max-w-full rounded bg-black/80 px-1.5 text-xs font-medium tabular-nums text-white">
      {delta > 0 ? "+" : ""}{live.format ? live.format(delta) : delta}
    </small>
  );
  return <>
    <span ref={output} className="rounded-sm tabular-nums">{value}</span>
    {live?.reserveLine ? <span className="block min-h-5 text-xs">{badge}</span> : badge && <span className="ms-1">{badge}</span>}
  </>;
}
