import {TrackerSwitch} from "@/components/tracker/TrackerSwitch";
import "@/components/tracker/varianceOps.css";
import { startTransition, useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, History, Radio, Search, LockKeyhole, Trophy } from "lucide-react";
import { Navigate, useSearchParams } from "react-router-dom";
import { HandHistoryPanel, type HandHistorySelection } from "@/components/cashier/tournament-live/HandHistoryPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { archiveTournamentClubScope } from "@/lib/tracker-poker/trackerHistoryAccess";
import { createHandHistoryLoadGuard } from "@/components/cashier/tournament-live/handHistoryLoadGuard";

type TournamentSummary = {
  id: string;
  club_id: string;
  name: string;
  status: string;
  created_at: string;
};

type TournamentGroup = "running" | "finished" | "other";


function groupOf(status: string): TournamentGroup {
  if (["active", "live", "break", "final_table", "registering", "drawing"].includes(status)) return "running";
  if (["completed", "finished"].includes(status)) return "finished";
  return "other";
}


export default function TrackerHandHistory() {
  const { user, loading: authLoading, authError, rolesLoading, rolesError, isTracker, isAdmin, isClubOwner } = useAuth();
  const { t } = useTranslation();
  const statuses: Record<string, string> = {
    live: "LIVE", final_table: "Final table", completed: t("trackerSwitch.finished"),
    finished: t("trackerSwitch.finished"),
    active: t("trackerSwitch.active"),
    break: t("trackerSwitch.break"),
    registering: t("trackerSwitch.registering"),
    drawing: t("trackerSwitch.drawing"),
    upcoming: t("trackerSwitch.upcoming"),
    cancelled: t("trackerSwitch.cancelled"),
  };
  const statusLabel = (status: string) => Object.prototype.hasOwnProperty.call(statuses, status) ? statuses[status] : status;
  const [searchParams, setSearchParams] = useSearchParams();
  const [tournamentResult, setTournamentResult] = useState<{
    scope: string; data: TournamentSummary[]; error: string | null;
  } | null>(null);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim().toLocaleLowerCase("vi"));
  const selectedTournamentId = searchParams.get("t");
  const selectedTableId = searchParams.get("table");
  const selectedHandId = searchParams.get("hand");
  const selectedActionId = searchParams.get("action");
  const [showTournamentPicker, setShowTournamentPicker] = useState(!selectedTournamentId);
  const [readReload, setReadReload] = useState(0);
  const readGuard = useRef<ReturnType<typeof createHandHistoryLoadGuard> | null>(null);
  if (!readGuard.current) readGuard.current = createHandHistoryLoadGuard();
  const authorized = isTracker || isAdmin || isClubOwner;
  const scopeIdentity = user && authorized && !authLoading && !rolesLoading && !authError
    ? JSON.stringify([user.id, isAdmin, isTracker, isClubOwner]) : null;
  const scopeOwner = useRef({ identity: scopeIdentity, generation: 0 });
  if (scopeOwner.current.identity !== scopeIdentity) {
    scopeOwner.current = { identity: scopeIdentity, generation: scopeOwner.current.generation + 1 };
  }
  const generation = scopeOwner.current.generation;
  const readScope = scopeIdentity === null ? null : `${scopeIdentity}:${generation}`;
  const tournaments = readScope && tournamentResult?.scope === readScope ? tournamentResult.data : null;
  const loadError = readScope && tournamentResult?.scope === readScope ? tournamentResult.error : null;

  useEffect(() => {
    if (!user || !readScope) return;
    let cancelled = false;
    const request = readGuard.current!.begin(() => {
      if (cancelled || scopeOwner.current.generation !== generation) return;
      cancelled = true;
      setTournamentResult({ scope: readScope, data: [], error: t("trackerSwitch.timeout") });
    });
    const isCurrent = () => !cancelled && scopeOwner.current.generation === generation && readGuard.current!.isCurrent(request);
    void (async () => {
      const { data: ids, error: idsError } = await supabase.rpc("tracker_club_ids", { _user_id: user.id });
      if (!isCurrent()) return;
      if (idsError) {
        setTournamentResult({ scope: readScope, data: [], error: idsError.message });
        return;
      }
      if (!Array.isArray(ids) || ids.some((clubId) => typeof clubId !== "string" || !clubId.trim())) {
        throw new Error(t("trackerSwitch.invalidClub"));
      }
      const clubIds = ids;
      const archiveClubScope = archiveTournamentClubScope({ isAdmin, trackerClubIds: clubIds });
      let query = supabase
        .from("tournaments")
        .select("id, club_id, name, status, created_at")
        .order("created_at", { ascending: false });
      if (archiveClubScope && archiveClubScope.length > 0) query = query.in("club_id", archiveClubScope);
      else if (archiveClubScope && archiveClubScope.length === 0) {
        setTournamentResult({ scope: readScope, data: [], error: null });
        return;
      }
      const { data, error } = await query;
      if (!isCurrent()) return;
      if (error) {
        setTournamentResult({ scope: readScope, data: [], error: error.message });
        return;
      }
      if (!Array.isArray(data) || data.some((row) => !row
        || typeof row.id !== "string" || !row.id.trim()
        || typeof row.club_id !== "string" || !row.club_id.trim()
        || typeof row.name !== "string" || !row.name.trim()
        || typeof row.status !== "string" || !row.status.trim()
        || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))
        || (archiveClubScope !== null && !archiveClubScope.includes(row.club_id)))
        || new Set(data.map((row) => row.id)).size !== data.length) {
        throw new Error(t("trackerSwitch.invalidTour"));
      }
      setTournamentResult({ scope: readScope, data, error: null });
    })().catch((error: unknown) => {
      if (!isCurrent()) return;
      setTournamentResult({ scope: readScope, data: [], error: error instanceof Error ? error.message : t("common.archiveUnavailable") });
    }).finally(() => { readGuard.current?.finish(request); });
    return () => { cancelled = true; readGuard.current?.invalidate(); };
  }, [generation, isAdmin, readReload, readScope, t, user]);

  useEffect(() => {
    if (!tournaments || tournaments.length === 0 || selectedTournamentId) return;
    const first = tournaments.find((tournament) => groupOf(tournament.status) === "running") ?? tournaments[0];
    setSearchParams({ t: first.id }, { replace: true });
  }, [selectedTournamentId, setSearchParams, tournaments]);

  const chooseTournament = useCallback((tournamentId: string) => {
    setShowTournamentPicker(false);
    startTransition(() => setSearchParams({ t: tournamentId }));
  }, [setSearchParams]);

  const updateHandSelection = useCallback((selection: HandHistorySelection) => {
    if (!selectedTournamentId) return;
    const next = new URLSearchParams({ t: selectedTournamentId });
    if (selection.tableId) next.set("table", selection.tableId);
    if (selection.handId) next.set("hand", selection.handId);
    if (selection.handId === selectedHandId && selectedActionId) next.set("action", selectedActionId);
    setSearchParams(next, { replace: true });
  }, [selectedActionId, selectedHandId, selectedTournamentId, setSearchParams]);

  if (authLoading || (user && rolesLoading)) {
    return <div aria-busy="true" className="container mx-auto space-y-4 p-3 md:p-6"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-[620px] rounded-2xl" /></div>;
  }
  const accessError = authError || (!authorized ? rolesError : null);
  if (accessError) return <div className="container mx-auto p-3 md:p-6">
    <Card role="alert" className="space-y-3 border-destructive/40 bg-destructive/10 p-4 text-sm">
      <p>{accessError}</p>
      <Button type="button" variant="outline" onClick={() => window.location.reload()}>{t("common.retry")}</Button>
    </Card>
  </div>;
  if (!user) return <Navigate to="/auth" replace />;
  if (!authorized) return <Navigate to="/" replace />;
  if (tournaments === null) {
    return <div className="container mx-auto space-y-4 p-3 md:p-6"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-[620px] rounded-2xl" /></div>;
  }

  const visibleTournaments = (tournaments ?? []).filter((tournament) =>
    !deferredSearch || tournament.name.toLocaleLowerCase("vi").includes(deferredSearch),
  );
  const selectedTournament = (tournaments ?? []).find((tournament) => tournament.id === selectedTournamentId) ?? null;

  return (
    <div className="min-h-[calc(100vh-5rem)] bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.08),transparent_34%),linear-gradient(180deg,hsl(var(--background)),hsl(var(--background)))]">
      <div className="variance-ops container mx-auto space-y-4 p-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-6">
        <header className="space-y-3">
          <TrackerSwitch archive canBrowse tournament={selectedTournament?.id??null}/>
          <div className="rounded-xl border border-[#b58458]/40 bg-card p-4">
            <h1 className="text-xl font-semibold text-foreground">{t("trackerSwitch.title")}</h1>
            <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
              <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden/>{t("trackerSwitch.locked")}
            </p>
          </div>
        </header>

        {loadError && <Card role="alert" className="space-y-3 border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <p>{t("trackerSwitch.unavailable")}: {loadError}</p>
          <Button type="button" variant="outline" onClick={() => { setTournamentResult(null); setReadReload((current) => current + 1); }}>{t("common.retry")}</Button>
        </Card>}

        {selectedTournament && (
          <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal break-all xl:hidden" onClick={() => setShowTournamentPicker((current) => !current)}>
            {showTournamentPicker ? t("trackerSwitch.hide") : t("trackerSwitch.change", {name: selectedTournament.name})}
          </Button>
        )}
        <div className="grid min-w-0 gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
          <aside className={`self-start rounded-2xl border border-border/50 bg-card/80 p-3 xl:sticky xl:top-20 ${selectedTournament && !showTournamentPicker ? "hidden xl:block" : ""}`} aria-label={t("trackerSwitch.pick")}>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("trackerSwitch.placeholder")} className="min-h-11 pl-9" aria-label={t("trackerSwitch.search")} />
            </div>
            <div className="mt-3 space-y-4 pr-1 xl:max-h-[620px] xl:overflow-y-auto">
              {(["running", "finished", "other"] as TournamentGroup[]).map((group) => {
                const rows = visibleTournaments.filter((tournament) => groupOf(tournament.status) === group);
                if (rows.length === 0) return null;
                return (
                  <section key={group} aria-labelledby={`tour-group-${group}`}>
                    <h2 id={`tour-group-${group}`} className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{t(`trackerSwitch.${group}`)}</h2>
                    <div className="space-y-1.5">
                      {rows.map((tournament) => {
                        const active = selectedTournament?.id === tournament.id;
                        return (
                          <button
                            key={tournament.id}
                            type="button"
                            onClick={() => chooseTournament(tournament.id)}
                            className={`min-h-14 w-full rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${active ? "border-emerald-400/55 bg-emerald-950/30" : "border-border/40 bg-background/25 hover:border-border"}`}
                          >
                            <span className="block truncate text-sm font-semibold">{tournament.name}</span>
                            <span className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span>{new Date(tournament.created_at).toLocaleDateString("vi-VN")}</span>
                              <span className={group === "running" ? "text-emerald-300" : ""}>{statusLabel(tournament.status)}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
              {visibleTournaments.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t("trackerSwitch.empty")}</p>}
            </div>
          </aside>

          <main className="min-w-0 space-y-3">
            {selectedTournament ? (
              <>
                <div className="flex flex-col gap-3 rounded-2xl border border-border/50 bg-card/80 p-3 sm:flex-row sm:items-center sm:justify-between md:p-4">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{t("trackerSwitch.selected")}</p>
                    <h2 className="truncate text-lg font-bold md:text-xl">{selectedTournament.name}</h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline" className="min-h-8 border-emerald-500/30 text-emerald-300"><Radio className="mr-1 h-3.5 w-3.5" /> {statusLabel(selectedTournament.status)}</Badge>
                    <Badge variant="outline" className="min-h-8"><Trophy className="mr-1 h-3.5 w-3.5" /> {t("trackerSwitch.table")}</Badge>
                  </div>
                </div>
                <Card className="overflow-hidden border-border/50 bg-card/75 p-3 md:p-4">
                  <HandHistoryPanel
                    key={selectedTournament.id}
                    tournamentId={selectedTournament.id}
                    initialTableId={selectedTableId}
                    initialHandId={selectedHandId}
                    initialActionId={selectedActionId}
                    onSelectionChange={updateHandSelection}
                    workspaceMode
                    enableHistoricalBatchControls
                  />
                </Card>
              </>
            ) : (
              <Card className="flex min-h-[420px] items-center justify-center border-dashed p-8 text-center">
                <div><History className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-3 font-semibold">{t("trackerSwitch.open")}</p><p className="mt-1 text-sm text-muted-foreground">{t("trackerSwitch.hint")}</p></div>
              </Card>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
