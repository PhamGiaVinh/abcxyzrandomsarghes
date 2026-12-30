import { useTranslation } from "react-i18next";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChipDisc } from "./ChipDisc";
import { AlertTriangle, Crown, Users, Gauge, CheckCircle2 } from "lucide-react";
import { deriveTournamentChipMetrics } from "@/lib/chipOpsMetrics";
import { parseParticipationSummary } from "@/lib/tournamentParticipation";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

// Reads are open-SELECT tournament tables + the server-authoritative inventory (passed in).
const sb = supabase;
type ParticipationRead = (name: "get_tournament_participation_counts_v1", args: {p_tournament_id: string}) => {
  abortSignal(signal: AbortSignal): PromiseLike<{data: unknown; error: unknown}>;
};

interface InvDenom { denomination_id: string; value: number; color: string | null; issued_count_total: number; current_count?: number }
interface Inventory { denominations: InvDenom[]; total_value: number; reconciled: boolean }
interface Denom { id: string; value: number; color: string | null }
interface Metrics {
  status: string | null; players_remaining: number | null; average_stack: number | null;
  current_level: number | null; current_blinds: string | null;
  small_blind: number | null; big_blind: number | null; ante: number | null; is_break: boolean | null;
  leader_name: string | null; leader_chips: number | null;
  active_seat_count: number; table_chip_total: number; roster_quality: "exact" | "partial";
  participation_stack: number;
}

/** Live "Tổng quan" dashboard — synced to the tournament. Read-only. */
export function DashboardTab({ tournamentId, inv, denoms }: { tournamentId: string; inv: Inventory | null; denoms: Denom[] }) {
  const { t, i18n } = useTranslation();
  const fmt = (n: number) => (n ?? 0).toLocaleString(i18n.resolvedLanguage || i18n.language);
  const [m, setM] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setM(null);
    setLoadError(false);
    if (!tournamentId) { setM(null); return; }
    let active = true;
    let requestInFlight = false;
    let currentRead: AbortController | null = null;
    const load = async () => {
      if (requestInFlight) return;
      if (navigator.onLine === false) { if (active) { setLoading(false); setLoadError(true); } return; }
      requestInFlight = true;
      const controller = new AbortController();
      currentRead = controller;
      const ensureCurrent = () => { if (controller.signal.aborted || !active) throw new Error("chip_dashboard_read_cancelled"); };
      setLoading(true);
      try {
      const next = await observeTrackerContextRead((async (): Promise<Metrics> => {
      const { data: t, error: tournamentError } = await sb.from("tournaments")
        .select("status,players_remaining,average_stack,current_level,current_blinds,starting_stack")
        .eq("id", tournamentId).abortSignal(controller.signal).maybeSingle();
      ensureCurrent();
      if (tournamentError) throw tournamentError;
      const { data: participationData, error: participationError } = await (sb.rpc as unknown as ParticipationRead)("get_tournament_participation_counts_v1", { p_tournament_id: tournamentId }).abortSignal(controller.signal);
      ensureCurrent();
      if (participationError) throw participationError;
      const participation = parseParticipationSummary(participationData, tournamentId);
      let lvl: {small_blind: number | null; big_blind: number | null; ante: number | null; is_break: boolean | null} | null = null;
      if (t?.current_level != null) {
        const { data: l, error: levelError } = await sb.from("tournament_levels")
          .select("small_blind,big_blind,ante,is_break")
          .eq("tournament_id", tournamentId).eq("level_number", t.current_level).abortSignal(controller.signal).maybeSingle();
        ensureCurrent();
        if (levelError) throw levelError;
        lvl = l;
      }
      const { data: activeSeats, error: seatsError } = await sb.from("tournament_seats")
        .select("player_name,chip_count")
        .eq("tournament_id", tournamentId)
        .eq("is_active", true)
        .abortSignal(controller.signal)
        .order("chip_count", { ascending: false });
      ensureCurrent();
      if (seatsError) throw seatsError;
      const normalizedSeats = (activeSeats ?? []) as Array<{ player_name?: string | null; chip_count?: number | null }>;
      const seatStacks = normalizedSeats.map((seat) => (
        seat.chip_count == null ? Number.NaN : Number(seat.chip_count)
      ));
      const chipMetrics = deriveTournamentChipMetrics(
        seatStacks,
        participation.counts.remaining,
      );
      const leader = normalizedSeats.reduce<null | { player_name?: string | null; chip_count?: number | null }>((best, seat) => {
        const chipCount = seat.chip_count == null ? Number.NaN : Number(seat.chip_count);
        if (!Number.isSafeInteger(chipCount) || chipCount < 0) return best;
        const bestCount = best?.chip_count == null ? Number.NEGATIVE_INFINITY : Number(best.chip_count);
        return chipCount > bestCount ? seat : best;
      }, null);
      const leaderName = leader?.player_name ?? null;
      const leaderChips = leader?.chip_count != null ? Number(leader.chip_count) : null;
      return {
        status: t?.status ?? null, players_remaining: participation.counts.remaining, average_stack: participation.averageStack,
        participation_stack: participation.counts.live_entry_stack,
        current_level: t?.current_level ?? null, current_blinds: t?.current_blinds ?? null,
        small_blind: lvl?.small_blind ?? null, big_blind: lvl?.big_blind ?? null, ante: lvl?.ante ?? null, is_break: lvl?.is_break ?? null,
        leader_name: leaderName, leader_chips: leaderChips,
        active_seat_count: chipMetrics.activeSeatCount,
        table_chip_total: chipMetrics.tableChipTotal,
        roster_quality: chipMetrics.rosterQuality,
      };
      })());
      if (!active || controller.signal.aborted) return;
      setLoadError(false);
      setM(next);
      } catch {
        if (active) { setLoading(false); setLoadError(true); }
      } finally {
        controller.abort();
        if (currentRead === controller) currentRead = null;
        requestInFlight = false;
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 4_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onVisibility);
    return () => {
      active = false;
      currentRead?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onVisibility);
    };
  }, [tournamentId]);

  if (!inv) {
    return (
      <Card className="border-border"><CardContent className="py-8 text-sm text-muted-foreground">
        {t("chipSummary.noSetup")}
      </CardContent></Card>
    );
  }

  const issuedInventoryValue = inv.total_value ?? 0;
  const playersLeft = m?.players_remaining ?? null;
  const tableChipTotal = m?.table_chip_total ?? 0;
  const computedAvg = m?.average_stack ?? null;
  const bb = m?.big_blind ?? null;
  const terminal = m?.status === 'completed' || m?.status === 'cancelled';
  const expectedClosedSeats = terminal && m.active_seat_count === 0 && (m.status === 'cancelled' || (playersLeft !== null && playersLeft <= 1));
  const countOf = (d: InvDenom) => d.current_count ?? d.issued_count_total;
  const currentByValue = new Map(inv.denominations.map((d) => [d.value, countOf(d)]));
  const dueDenoms = bb && !terminal ? denoms.filter((d) => d.value < bb && (currentByValue.get(d.value) ?? 0) > 0) : [];

  return (
    <div className="operations-typography min-w-0 space-y-4">
      {loadError && <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
        {t("chipSummary.failed")} {m ? t("chipSummary.stale") : t("chipSummary.none")}
      </p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-3">
        <StatCard label={t("chipSummary.issued")} value={fmt(issuedInventoryValue)} accent
          sub={inv.reconciled ? t("chipSummary.balanced") : t("chipSummary.unbalanced")} />
        <StatCard label={t("chipSummary.seats")} value={m ? fmt(tableChipTotal) : "—"}
          sub={m ? t("chipSummary.active", {value: m.active_seat_count}) : t("chipSummary.roster")} />
        <StatCard label={t("chipSummary.avg")} icon={<Gauge className="h-3.5 w-3.5" />}
          value={computedAvg != null ? fmt(computedAvg) : "—"}
          sub={expectedClosedSeats ? t("chipSummary.closed") : m?.roster_quality === "partial" ? t("chipSummary.partial") : playersLeft != null ? `${fmt(m?.participation_stack ?? 0)} ÷ ${playersLeft}` : ""} />
        <StatCard label={t("chipSummary.players")} icon={<Users className="h-3.5 w-3.5" />}
          value={playersLeft != null ? fmt(playersLeft) : "—"} />
        <StatCard label={t("chipSummary.leader")} icon={<Crown className="h-3.5 w-3.5" />}
          value={m?.leader_chips != null ? fmt(m.leader_chips) : "—"} sub={m?.leader_name ?? ""} />
      </div>

      <Card className="border-border">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <CardTitle className="text-base text-foreground">{t("chipSummary.structure")}</CardTitle>
          {loading
            ? <Skeleton className="h-5 w-16" />
            : m?.status && <Badge variant="outline" className="uppercase">{m.is_break ? t("chipSummary.pause") : m.status}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
            <Field k="Level" v={m?.current_level != null ? String(m.current_level) : "—"} />
            <Field k="Blinds" v={m?.small_blind != null ? `${fmt(m.small_blind)} / ${fmt(m.big_blind ?? 0)}` : (m?.current_blinds ?? "—")} />
            <Field k="Ante" v={m?.ante != null ? fmt(m.ante) : "—"} />
          </div>
          {dueDenoms.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                {t("chipSummary.due")}: <b>{dueDenoms.map((d) => `T${fmt(d.value)}`).join(", ")}</b>{" "}
                <span className="text-muted-foreground">{t("chipSummary.dueHint", {value: fmt(bb ?? 0)})}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-border">
        <CardHeader className="pb-3"><CardTitle className="text-base text-foreground">{t("chipSummary.circulation")}</CardTitle></CardHeader>
        <CardContent>
          {inv.denominations.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{t("chipSummary.notIssued")}</p>
          ) : (
            <div className="flex flex-wrap gap-5">
              {inv.denominations.map((d) => (
                <div key={d.denomination_id} className="flex min-w-20 max-w-full flex-col [overflow-wrap:anywhere] items-center gap-2">
                  <ChipDisc value={d.value} color={d.color} size={52} />
                  <div className="font-display text-sm font-bold tabular-nums text-foreground">{fmt(d.current_count ?? d.issued_count_total)}</div>
                  <div className="text-center text-[11px] leading-tight text-muted-foreground">
                    T{fmt(d.value)}{bb && !terminal && d.value < bb ? <><br /><span className="text-warning">color-up</span></> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {inv.reconciled && <CheckCircle2 className="h-4 w-4 text-primary" />} {t("chipSummary.total")}
            </span>
            <span className="font-display font-semibold tabular-nums text-foreground">{fmt(issuedInventoryValue)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ label, value, sub, accent, icon }: { label: string; value: string; sub?: string; accent?: boolean; icon?: ReactNode }) {
  return (
    <Card className={`min-w-0 border-border ${accent ? "ring-1 ring-primary/20" : ""}`}>
      <CardContent className="min-w-0 px-4 py-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{icon}{label}</div>
        <div className={`mt-1 break-words font-display text-xl font-bold tabular-nums [overflow-wrap:anywhere] ${accent ? "text-primary" : "text-foreground"}`}>{value}</div>
        {sub ? <div className="mt-1 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{k}</div>
      <div className="break-words font-display text-lg font-semibold tabular-nums text-foreground [overflow-wrap:anywhere]">{v}</div>
    </div>
  );
}
