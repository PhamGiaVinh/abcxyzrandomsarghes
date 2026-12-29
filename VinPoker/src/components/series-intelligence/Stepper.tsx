import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export interface StepperItem {
  n: number;
  label: string;
  targetId: string;
}

export function goToSeriesStep(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  section.focus({ preventScroll: true });
  section.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
}

export function Stepper({ items, current }: { items: StepperItem[]; current?: number }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("seriesNav.steps")}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:flex">
      {items.map(({ n, label, targetId }) => (
        <button key={targetId} type="button" onClick={() => goToSeriesStep(targetId)}
          aria-controls={targetId} aria-current={n === current ? "step" : undefined}
          className={cn(
            "flex min-h-12 min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm font-medium leading-tight [overflow-wrap:anywhere] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary",
            n === current ? "bg-[#841226] text-white" : "bg-card text-foreground hover:bg-secondary",
          )}>
          <span className={cn("font-mono text-xs tabular-nums", n === current ? "text-[#ffda93]" : "text-primary")}>
            {String(n).padStart(2, "0")}
          </span>
          {label}
        </button>
      ))}
    </nav>
  );
}
