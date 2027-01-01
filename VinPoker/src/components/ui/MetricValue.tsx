import { useEffect, useRef } from "react";

/** Highlight a refreshed reading without delaying or interpolating its displayed value. */
export function MetricValue({ value }: { value: string | number }) {
  const output = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);

  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = output.current?.animate?.(
      [
        { backgroundColor: "transparent" },
        { backgroundColor: "hsl(var(--primary) / 0.22)", offset: 0.22 },
        { backgroundColor: "transparent" },
      ],
      { duration: 850, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [value]);

  return <span ref={output} className="rounded-sm tabular-nums">{value}</span>;
}
