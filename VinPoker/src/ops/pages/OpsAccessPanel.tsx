import type { ReactNode } from "react";
import crest from "@/assets/lotus-crest.webp";

export function OpsAccessPanel({ children }: { children: ReactNode }) {
  return (
    <main className="ops-root flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <section className="w-full min-w-0 max-w-md [overflow-wrap:anywhere]">
        <div className="mb-5 flex items-center justify-center gap-3">
          <img src={crest} alt="" className="h-12 w-16 object-contain" />
          <span className="font-display text-2xl font-semibold">VBacker</span>
        </div>
        <div className="ios-card px-5 py-6 sm:p-8">{children}</div>
      </section>
    </main>
  );
}
