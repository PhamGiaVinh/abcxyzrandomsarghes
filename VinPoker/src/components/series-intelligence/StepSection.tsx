import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface StepSectionProps {
  id: string;
  n: number;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  /** small muted note under the header (e.g. an honest hint) */
  note?: ReactNode;
  children: ReactNode;
}

export function StepSection({ id, n, title, subtitle, icon, note, children }: StepSectionProps) {
  return (
    <section id={id} aria-labelledby={id + "-heading"} tabIndex={-1} className="scroll-mt-20 space-y-3 rounded-md focus-visible:outline-primary">
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "grid place-items-center h-8 w-8 shrink-0 rounded-full text-sm font-semibold",
            "bg-primary/15 text-primary ring-1 ring-primary/40",
          )}
          aria-hidden
        >
          {n}
        </div>
        <div className="min-w-0">
          <h2 id={id + "-heading"} className="font-display text-lg leading-tight flex items-center gap-2">
            {icon}
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {note && <div className="text-xs text-muted-foreground sm:pl-11">{note}</div>}
      <div className="space-y-4 sm:pl-11">{children}</div>
    </section>
  );
}
