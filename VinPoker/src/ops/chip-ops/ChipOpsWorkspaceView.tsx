import { useTranslation } from "react-i18next";
import { CircleAlert, Coins, RefreshCw, ShieldCheck } from "lucide-react";
import type {
  ChipOpsTournamentOption,
  IssuedChipInventory,
  IssuedStackSummary,
} from "@/ops/chip-ops/chipOpsReadAdapter";

export function ChipOpsWorkspaceView({
  clubName,
  tournaments,
  selectedTournamentId,
  inventory,
  stacks,
  loading,
  errorCode,
  onSelectTournament,
  onRefresh,
}: {
  clubName: string;
  tournaments: ChipOpsTournamentOption[];
  selectedTournamentId: string;
  inventory: IssuedChipInventory | null;
  stacks: IssuedStackSummary | null;
  loading: boolean;
  errorCode: string | null;
  onSelectTournament: (tournamentId: string) => void;
  onRefresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  const format = (n: number) => n.toLocaleString(i18n.resolvedLanguage || i18n.language);
  const statuses: Record<string, string> = {
    scheduled: t("chipInventory.scheduled"), live: t("chipInventory.live"),
    completed: t("chipInventory.finished"), finished: t("chipInventory.finished"),
    cancelled: t("chipInventory.cancelled"),
  };

  return (
    <div className="min-w-0 space-y-4 text-foreground [overflow-wrap:anywhere]">
      <header className="vb-masthead vb-work text-white">
        <div className="flex items-center gap-2 text-sm font-medium text-[#ffe3ab]">
          <Coins className="size-4 shrink-0" aria-hidden /> Chip Ops
        </div>
        <h1 className="mt-1 font-bold">{t("chipInventory.title")}</h1>
        <p className="mt-1 text-sm">{clubName}</p>
      </header>

      <div className="flex items-end gap-2">
        <label className="block min-w-0 flex-1 text-sm font-medium">
          {t("chipInventory.event")}
          <select
            value={selectedTournamentId}
            onChange={(event) => onSelectTournament(event.target.value)}
            className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-base text-card-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">{t("chipInventory.pick")}</option>
            {tournaments.map(({ id, name, status }) => (
              <option key={id} value={id}>{name} · {Object.prototype.hasOwnProperty.call(statuses, status) ? statuses[status] : status}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-ops-action="chip-ops.refresh"
          onClick={onRefresh}
          disabled={loading}
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-border bg-card text-card-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          aria-label={t("chipInventory.refresh")}
        >
          <RefreshCw aria-hidden className={loading ? "size-4 motion-safe:animate-spin" : "size-4"} />
        </button>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        <ShieldCheck aria-hidden className="mr-1 inline size-4" />
        <strong className="text-foreground">{t("chipInventory.readOnly")}</strong> · {t("chipInventory.note")}
      </p>

      {errorCode ? (
        <StateCard title={t("chipInventory.error")} detail={errorCode} />
      ) : loading ? (
        <StateCard title={t("chipInventory.loading")} />
      ) : !selectedTournamentId ? (
        <StateCard title={t("chipInventory.prompt")} />
      ) : !inventory ? (
        <StateCard title={t("chipInventory.empty")} />
      ) : (
        <>
          <section className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
            <div role="status" className={inventory.reconciled
              ? "flex flex-wrap items-center gap-2 border-b border-border px-4 py-3"
              : "flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-3"}>
              {inventory.reconciled ? <ShieldCheck className="size-5 text-emerald-600 dark:text-emerald-300" aria-hidden />
                : <CircleAlert className="size-5 text-amber-700 dark:text-amber-300" aria-hidden />}
              <span className="text-sm">{t("chipInventory.reconcile")}</span>
              <strong className="ml-auto">{inventory.reconciled ? t("chipInventory.match") : t("chipInventory.mismatch")}</strong>
            </div>
            <dl className="flex flex-wrap gap-x-4 gap-y-3 p-4">
              <Metric label={t("chipInventory.stacks")} value={stacks ? format(stacks.totalIssuedStacks) : t("chipInventory.unknown")} />
              <Metric label={t("chipInventory.chips")} value={format(inventory.totalIssuedChips)} />
              <Metric label={t("chipInventory.value")} value={format(inventory.totalValue)} />
              <Metric label={t("chipInventory.check")} value={format(inventory.reconciliationValue)} />
            </dl>
          </section>

          {stacks && stacks.templates.length > 0 && (
            <section className="rounded-xl border border-border bg-card text-card-foreground">
              <h2 className="px-4 py-3 font-semibold">{t("chipInventory.templates")}</h2>
              {stacks.templates.map((stack) => (
                <div key={stack.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{stack.name}</p>
                    <p className="text-sm tabular-nums text-muted-foreground">{t("chipInventory.perStack", {value: format(stack.stackValue)})}</p>
                  </div>
                  <strong className="tabular-nums">{t("chipInventory.sets", {value: format(stack.issuedCount)})}</strong>
                </div>
              ))}
            </section>
          )}
          <section className="rounded-xl border border-border bg-card text-card-foreground">
            <div className="grid grid-cols-2 gap-3 px-4 py-3 text-sm font-semibold">
              <h2>{t("chipInventory.denomination")}</h2>
              <span className="text-right">{t("chipInventory.quantity")}</span>
            </div>
            {inventory.denominations.length === 0 ? (
              <p className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">{t("chipInventory.noDenoms")}</p>
            ) : inventory.denominations.map((denomination) => (
              <div key={denomination.denominationId} className="grid grid-cols-2 items-center gap-3 border-t border-border px-4 py-3 tabular-nums">
                <div className="min-w-0">
                  <span className="font-semibold">{format(denomination.value)}</span>
                  <span className="block text-sm text-muted-foreground">{denomination.color ?? t("chipInventory.noColor")}</span>
                </div>
                <span className="text-right font-semibold">{format(denomination.issuedCount)}</span>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="max-w-full grow basis-[9rem] [overflow-wrap:break-word]">
      <dt className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
      <dd className="mt-1 w-max max-w-full text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function StateCard({ title, detail }: { title: string; detail?: string }) {
  return (
    <div role={detail ? "alert" : "status"} className="rounded-xl border border-border bg-card p-5 text-center text-card-foreground">
      {detail && <CircleAlert className="mx-auto mb-3 size-6 text-destructive" aria-hidden />}
      <p className="font-semibold">{title}</p>
      {detail && <p className="mt-1 font-mono text-sm text-muted-foreground">{detail}</p>}
    </div>
  );
}
