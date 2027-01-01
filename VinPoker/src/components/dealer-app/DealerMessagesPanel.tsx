import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, CheckCheck, ArrowUpRight, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useWeeklySchedule } from "@/hooks/dealer/useWeeklySchedule";
import { useScheduleDate } from "./DealerSchedule";
import { useClubDay } from "@/hooks/dealer/useClubDay";
import { shiftTimeLabel, formatHm } from "@/lib/dealerApp/selectors";
import { Button } from "@/components/ui/button";
import { FEATURES } from "@/lib/featureFlags";
import { supabase } from "@/integrations/supabase/client";
import { WorkChat } from "@/components/groups/WorkChat";
import { TaskWorkspace } from "@/components/groups/ClubTasks";

import { useDispatchNotices, publishedShifts, type DealerScope, type Notice } from "@/hooks/dealer/useDispatchNotices";
const timestamp = z.string().datetime({ offset: true });

export function DealerMessagesPanel({scope}:{scope:DealerScope & {clubName?: string}}) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const tabs = FEATURES.clubTasks ? ["alerts","exchange","tasks"] : ["alerts","exchange"];
  const requested = params.get("view");
  const view = requested && tabs.includes(requested) ? requested : "exchange";
  return <>
    <nav className="flex rounded-2xl border bg-card p-1" aria-label={t("workChat.title")}>
      {tabs.map(tab => <Link key={tab} to={"/dealer/messages?view="+tab}
        aria-current={view === tab ? "page" : false}
        onClick={event => {
          // A new history entry would drop the active room's workVisit.
          if (view === tab && event.button === 0 && !event.ctrlKey && !event.metaKey &&
            !event.shiftKey && !event.altKey) event.preventDefault();
        }}
        className={"grid min-h-11 min-w-0 flex-1 place-items-center rounded-xl px-1 text-center text-sm font-semibold [overflow-wrap:anywhere] "+
          (view === tab ? "bg-[#b81029] text-white" : "text-muted-foreground")}>
        {t("dispatch."+tab)}
      </Link>)}
    </nav>
    <WorkChat clubName={scope.clubName} beforeRooms={view === "alerts" && <DispatchList scope={scope}/>}
      actor={scope.userId!} club={scope.clubId} section={view === "alerts" ? "notice" : view === "tasks" ? "hidden" : "exchange"}/>
    {view === "tasks" && FEATURES.clubTasks && <TaskWorkspace club={scope.clubId}
      pendingDealer={FEATURES.dealerPendingTasks && params.get("filter") === "pending" ? scope.dealerId : undefined}/>}
  </>;
}

function DispatchList({scope}:{scope:DealerScope}) {
  const {t} = useTranslation();
  const [,chooseDay] = useScheduleDate();
  const today = useClubDay();
  const week = useWeeklySchedule(scope, today);
  const shifts = publishedShifts(week.data ?? [], scope, today);
  const {key,scopeKey,query,rows,enabled,access,ready} = useDispatchNotices(scope);
  const client = useQueryClient();
  const pending = useRef(false);
  const seen = useMutation({
    mutationKey: scopeKey,
    networkMode: "always",
    retry: false,
    mutationFn: async (row: Notice) => {
      if (!ready || !navigator.onLine || document.visibilityState === "hidden" ||
          client.getQueryState(key)?.fetchStatus !== "idle" || client.getQueryData(key) !== rows ||
          !rows.includes(row) || row.seen) throw new Error("dispatch_unavailable");
      const {data,error} = await waitForManualPlayerResponse(supabase.rpc("dealer_dispatch_seen_v1" as never, {
        p_club:scope.clubId, p_dealer:scope.dealerId, p_assignment:row.assignment,
        p_session:row.session, p_attendance:row.attendance, p_dispatched:row.dispatched, p_incoming:row.incoming,
      } as never));
      if (error) throw error;
      return timestamp.parse(data);
    },
    onSettled: () => client.invalidateQueries({queryKey:scopeKey}),
  });
  async function mark(row:Notice) {
    if (!ready || row.seen || query.isFetching || pending.current || !rows.includes(row)) return;
    pending.current = true;
    try { await seen.mutateAsync(row); }
    catch { /* Show a generic error. Only a server readback may clear the unread state. */ }
    finally { pending.current = false; }
  }

  if (!enabled || !access.visible) return null;
  if (!access.online) return <p className="rounded-xl border bg-card p-3 text-sm" role="alert">{t("dealer.arrival.offline")}</p>;
  // A write response cannot establish that the notice is read. Only a fresh
  // server snapshot can confirm it. Never carry an error to a different table.
  const submitted = seen.variables;
  const unresolved = seen.isError || seen.isSuccess ? rows.find(row => !row.seen &&
    row.assignment === submitted?.assignment && row.session === submitted.session &&
    row.attendance === submitted.attendance && row.dispatched === submitted.dispatched &&
    row.incoming === submitted.incoming) : undefined;

  return <section aria-label={t("dispatch.alerts")} className="space-y-3">
    {query.isLoading && <p role="status">{t("dispatch.loading")}</p>}
    {(query.isError || query.isPaused) && <Button variant="outline" onClick={()=>void query.refetch()}>{t("dispatch.retry")}</Button>}
    {enabled && query.isSuccess && !query.isPaused && rows.length > 0 && (
      <h2 className="flex items-center justify-between gap-2 text-sm font-semibold">
        {t("dispatch.unreadTables")} <span className="tabular-nums text-primary">{rows.filter(row => !row.seen).length}</span>
      </h2>
    )}
    {rows.map(row => <article key={[row.assignment,row.session,row.attendance,row.dispatched,row.incoming].join(":")}
      className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><Clock3 size={14}/>{t(row.incoming?"dispatch.next":"dispatch.current")}</span>
        <time dateTime={row.dispatched}>{formatHm(row.dispatched)}</time>
      </div>
      <h3 className="break-words text-xl font-bold">{row.table}</h3>
      {row.tournament && <p className="break-words text-sm">{row.tournament}</p>}
      <p className="text-xs text-muted-foreground">{t("dispatch.hint")}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/dealer#table-arrivals"
          state={{ dispatchKey: JSON.stringify([scope.userId, scope.clubId, scope.dealerId, row.assignment,
            row.session, row.attendance, row.dispatched, row.incoming]) }}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
          {t("dispatch.open")}<ArrowUpRight size={15}/>
        </Link>
        {row.seen ? <span className="inline-flex items-center gap-1 text-sm"><CheckCheck size={16}/>{t("dispatch.seen")}</span> :
          <Button className="h-auto min-h-11 whitespace-normal" disabled={seen.isPending || query.isFetching} onClick={()=>void mark(row)}>{t("dispatch.mark")}</Button>}
      </div>
      {row === unresolved && <p className="text-sm" role="alert">{t("dispatch.failed")}</p>}
    </article>)}
    {week.isSuccess && !week.isPaused && !week.isError && shifts.length > 0 && (
      <h2 className="flex items-center justify-between gap-2 pt-1 text-sm font-semibold">
        {t("dispatch.weekShifts")} <span className="tabular-nums text-primary">{shifts.length}</span>
      </h2>
    )}
    {(week.isError || week.isPaused) ? <Button variant="outline" onClick={()=>void week.refetch()}>{t("dispatch.retryWeek")}</Button> :
      shifts.map(s => <Link key={s.id} to="/dealer/day" onClick={()=>chooseDay(s.workDate)}
        className="flex items-center gap-3 rounded-xl border bg-card p-3">
        <CalendarDays className="size-5 shrink-0 text-primary"/>
        <span className="min-w-0 flex-1"><strong className="block text-sm">{t("dispatch.shift")}</strong>
          <span className="text-sm text-muted-foreground">{s.workDate} · {shiftTimeLabel(s)}</span></span>
        <ArrowUpRight className="size-4 shrink-0"/>
      </Link>)}
    {enabled && query.isSuccess && !query.isPaused && !rows.length && week.isSuccess && !week.isPaused && !shifts.length &&
      <p role="status" className="py-4 text-sm text-muted-foreground">{t("dispatch.empty")}</p>}
  </section>;
}
