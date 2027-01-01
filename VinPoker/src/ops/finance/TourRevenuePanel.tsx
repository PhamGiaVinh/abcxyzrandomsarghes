import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/featureFlags";
import { compareEntryTime } from "./flightEntryContract";
import { FlightEntrySummary } from "./FlightEntrySummary";
import { MetricValue } from "@/components/ui/MetricValue";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { Button } from "@/components/ui/button";
import { finalTourRevenueCsv, loadFinalTourRevenue, loadLiveTourRevenue, type FinalTourRevenue, type LiveTourRevenue } from "./tourRevenueRead";


type PanelProps = { clubId: string; headingRef?: React.Ref<HTMLHeadingElement> };

export default function TourRevenuePanel({ clubId, headingRef }: PanelProps) {
  return <ClubTourRevenue key={clubId} clubId={clubId} headingRef={headingRef}/>;
}

function ClubTourRevenue({clubId, headingRef}: PanelProps) {
  const { t, i18n } = useTranslation();
  const money = (n: number | null) => n === null ? t("rakePanel.missing")
    : new Intl.NumberFormat(i18n.language).format(n) + (i18n.language === "vi" ? " đ" : " VND");
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [stale, setStale] = useState(false);
  const [verified, setVerified] = useState(false);
  const ready = verified && !offline && !stale;
  const client = useSupabaseClient();
  const selectId = useId();
  const [live, setLive] = useState<LiveTourRevenue | null>(null);
  const [error, setError] = useState(false);
  // null chooses the first report once. An empty string requires explicit reselection.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [final, setFinal] = useState<{ id: string; report: FinalTourRevenue | null; error: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [download, setDownload] = useState<{ tourId: string; url: string } | null>(null);
  const exportRequest = useRef(0);
  const current = live?.clubId === clubId ? live : null;
  // Keep repeated event names distinguishable without relying on list order.
  const names = new Set<string>();
  const repeated = new Set<string>();
  const suffixes = new Set<string>();
  const collisions = new Set<string>();
  for (const row of current?.tours ?? []) {
    const name = row.name.trim().toLowerCase();
    const suffix = row.tournamentId.slice(-8);
    if (names.has(name)) repeated.add(name);
    if (suffixes.has(suffix)) collisions.add(suffix);
    names.add(name);
    suffixes.add(suffix);
  }
  const eventLabel = (row: LiveTourRevenue["tours"][number]) => {
    if (!repeated.has(row.name.trim().toLowerCase())) return row.name;
    const suffix = row.tournamentId.slice(-8);
    return [row.eventDay ?? t("rakePanel.unknown"), "#" + (collisions.has(suffix) ? row.tournamentId : suffix), row.name].join(" · ");
  };
  const tour = current?.tours.find(t => t.tournamentId === selectedId);
  const tourId = tour?.tournamentId;
  const closeMarker = tour?.registrationClosedAt;
  // Server asOf is statement_timestamp(), independent of activity and the device clock.
  useEffect(() => {
    setStale(false);
    if (!current?.asOf) return;
    const timer = window.setTimeout(() => setStale(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [clubId, current?.asOf]);

  // Discard late results before rendering a new selection or close cycle.
  useLayoutEffect(() => {
    setExporting(false);
    setExportError(false);
    setFinal(null);
    setDownload(null);
    return () => { exportRequest.current += 1; };
  }, [client, clubId, tourId, closeMarker, revision, ready]);
  useLayoutEffect(() => () => { if (download) URL.revokeObjectURL(download.url); }, [download]);

  useEffect(() => {
    let active = true, busy = false, refreshPending = false;
    let connected = navigator.onLine;
    let generation = 0;
    let latest: string | undefined;
    setOffline(!connected);
    setVerified(false);
    setLive(null); setError(false); setSyncing(false);
    let slowRead: number | undefined;
    const load = async () => {
      if (busy || !active || !connected || document.visibilityState === "hidden") return;
      const attempt = generation;
      busy = true;
      slowRead = window.setTimeout(() => setSyncing(true), 800);
      try {
        const result = await loadLiveTourRevenue(client, clubId);
        if (!active || generation !== attempt) return;
        if (latest && compareEntryTime(latest, result.asOf) > 0) return;
        latest = result.asOf;
        setSelectedId(previous => {
          if (previous === null) return (result.tours.find(row => row.paidBuys > 0) ?? result.tours[0])?.tournamentId ?? null;
          return result.tours.some(row => row.tournamentId === previous) ? previous : "";
        });
        setLive(result);
        setVerified(true);
        setError(false);
      } catch {
        if (active && generation === attempt) {
          setVerified(false);
          setLive(null);
          setError(true);
        }
      } finally {
        window.clearTimeout(slowRead);
        if (active) setSyncing(false);
        busy = false;
        if (active && refreshPending) {
          refreshPending = false;
          refresh();
        }
      }
    };
    const refresh = () => { if (document.visibilityState !== "hidden") void load(); };
    const onChange = () => {
      if (busy) refreshPending = true;
      else refresh();
    };
    // A request started before an interruption cannot unlock a later export.
    const suspend = () => {
      generation++;
      refreshPending = false;
      window.clearTimeout(slowRead);
      setSyncing(false);
      setVerified(false);
      exportRequest.current++;
      setExporting(false);
      setDownload(null);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        suspend();
        setLive(null);
      } else onChange();
    };
    const disconnect = () => { connected = false; setOffline(true); suspend(); };
    const reconnect = () => { connected = true; setOffline(false); onChange(); };
    void load();
    const channel = client.channel(`owner-tour-revenue:${clubId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournament_registrations", filter: `club_id=eq.${clubId}` }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournaments", filter: `club_id=eq.${clubId}` }, onChange)
      .subscribe();
    const timer = window.setInterval(refresh, 5_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", reconnect);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibility);
      window.clearTimeout(slowRead);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", reconnect);
      void client.removeChannel(channel);
    };
  }, [client, clubId, revision]);

  useEffect(() => {
    let active = true;

    if (ready && tourId) void loadFinalTourRevenue(client, tourId).then(report => {
      if (report.canExport && report.snapshot?.registrationClosedAt !== closeMarker)
        throw new Error("TOUR_CLOSE_CHANGED");
      if (active) setFinal({ id: tourId, report, error: false });
    }).catch(() => { if (active) setFinal({ id: tourId, report: null, error: true }); });
    return () => { active = false; };
  }, [client, clubId, tourId, closeMarker, revision, ready]);

  const official = final?.id === tourId ? final : null;
  const snapshot = ready && tour?.buyState === "closed" && official?.report?.canExport
    ? official.report.snapshot : null;
  const metrics = [["rake","rake"],["serviceFee","service"],["paidBuys","buys"],["uniquePlayers","players"]] as const;
  const differs = tour && snapshot && metrics.some(([key]) => tour[key] !== snapshot[key]);
  const exportReport = async () => {
    if (!ready || !tourId || !closeMarker || !official?.report?.canExport || exporting) return;
    const request = ++exportRequest.current;
    setExporting(true); setExportError(false); setDownload(null);
    try {
      // Always re-read the immutable server snapshot at click time.
      const report = await loadFinalTourRevenue(client, tourId);
      if (request !== exportRequest.current) return;
      if (report.snapshot?.registrationClosedAt !== closeMarker || report.snapshot.tournamentId !== tourId ||
          report.capturedAt !== official.report.capturedAt) throw new Error("TOUR_CLOSE_CHANGED");
      const csv = finalTourRevenueCsv(report);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      setDownload({ tourId, url });
      const link = document.createElement("a"); link.href = url; link.download = `rake-${tourId}.csv`;
      document.body.append(link); link.click(); link.remove();
    } catch { if (request === exportRequest.current) setExportError(true); }
    finally { if (request === exportRequest.current) setExporting(false); }
  };

  return <section aria-labelledby={`${selectId}-heading`} className="mt-5 min-w-0 rounded-2xl border border-white/10 bg-gradient-to-br from-[#361317] via-[#1f1013] to-[#160f12] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h2 ref={headingRef} tabIndex={-1} id={`${selectId}-heading`} className="scroll-mt-24 text-balance font-semibold text-white focus-visible:outline-amber-400">{t("rakePanel.title")}</h2>
        <p className="mt-1 text-pretty text-sm text-[#c7b4aa]">{t("rakePanel.info")}</p></div>
      <Button variant="outline" disabled={offline} className="h-auto min-h-11 rounded-lg whitespace-normal" onClick={() => setRevision(v => v + 1)}>{t("rakePanel.refresh")}</Button>
    </div>
    {(offline || (current && (stale || syncing || !verified))) && <div role="status" className="mt-2 text-sm text-amber-200">
      {offline ? t("rakePanel.offline") : stale ? t("rakePanel.stale") : t("rakePanel.sync")}
    </div>}
    {error ? <p role="alert" className="mt-3 text-sm text-amber-200">{t("rakePanel.error")}</p>
      : !current ? !offline && <p role="status" className="mt-3 text-sm text-[#c7b4aa]">{t("rakePanel.loading")}</p>
        : !current.tours.length ? <p className="mt-3 text-sm text-[#c7b4aa]">{t("rakePanel.empty")}</p> : <>
          <label htmlFor={selectId} className="mt-4 block text-sm text-[#c7b4aa]">{t("rakePanel.select")}</label>
          <select id={selectId} value={tourId ?? ""} disabled={exporting || !ready} onChange={e => setSelectedId(e.target.value)}
            className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/20 bg-[#191215] px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084]">
            {!tour && <option value="" disabled>{t("rakePanel.select")}</option>}
            {current.tours.map(t => <option key={t.tournamentId} value={t.tournamentId}>{eventLabel(t)}</option>)}
          </select>
          {!tour ? <p role="status" className="mt-3 text-sm text-amber-200">{t("rakePanel.reselect")}</p> : <>
          <p className="mt-2 break-words text-sm text-white">{eventLabel(tour)}</p>
          <p className="mt-1 text-xs text-[#c7b4aa]">{t("rakePanel.date")}: {tour.eventDay ?? t("rakePanel.unknown")}</p>
          <p className="mt-2 text-xs text-[#c7b4aa]">
            {ready && !syncing && <>{t("rakePanel.auto")} · </>}
            <time dateTime={current.asOf}>{new Date(current.asOf).toLocaleString(i18n.language,{timeZone:"Asia/Ho_Chi_Minh"})} · GMT+7</time>
          </p>
          {differs && <p role="note" className="mt-3 border-s-2 border-[#ffda94] ps-3 text-sm text-[#ffda94]">
            {t("rakePanel.difference")}
          </p>}
          <dl className="mt-4 grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 lg:grid-cols-4">
            {metrics.map(([key,label]) => {
              const amount = tour[key];
              const format = key === "rake" || key === "serviceFee" ? money : String;
              const value = format(amount);
              return <div key={key} className="min-w-0 rounded-xl border border-white/10 bg-black/15 p-3 [overflow-wrap:anywhere]">
                <dt className="text-xs text-[#c7b4aa]">{t("rakePanel."+label)}</dt>
                <dd className="mt-1 font-semibold tabular-nums text-white">
                  {amount === null ? value : <MetricValue value={value} live={ready ? {scope:clubId+":"+tour.tournamentId,amount,format} : undefined}/>}
                  {snapshot && snapshot[key] !== amount && <span className="mt-1 block text-xs font-medium text-[#ffda94]">
                    {t("rakePanel.confirmed",{value:format(snapshot[key])})}
                  </span>}
                </dd>
              </div>;
            })}
          </dl>
          {verified && FEATURES.ownerFlightEntrySummary && <FlightEntrySummary
            key={clubId+":"+tour.tournamentId} clubId={clubId} tournamentId={tour.tournamentId} revision={current.asOf}/>}
          {tour.waitingSeatBuys > 0 && <p className="mt-3 text-sm text-amber-200">{t("rakePanel.waiting", { n: tour.waitingSeatBuys })}</p>}
          {tour.unavailableBuys > 0 && <p role="alert" className="mt-3 text-sm text-amber-200">{t("rakePanel.incomplete", { n: tour.unavailableBuys })}</p>}
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="text-sm text-[#c7b4aa]">{tour.buyState === "open" ? t("rakePanel.open")
              : tour.buyState === "terminal" ? t("rakePanel.terminal")
              : !ready ? null
              : official?.report?.canExport ? t("rakePanel.final", { rake: money(official.report.snapshot?.rake ?? null), fee: money(official.report.snapshot?.serviceFee ?? null) })
                : official?.error ? t("rakePanel.failure")
                  : !official ? t("rakePanel.checking") : t("rakePanel.unavailable")}</p>
            <Button variant="outline" className="mt-3 h-auto min-h-11 max-w-full rounded-lg whitespace-normal" disabled={!ready || tour.buyState !== "closed" || !official?.report?.canExport || exporting} onClick={() => { void exportReport(); }}>
              {exporting ? t("rakePanel.downloading") : t("rakePanel.export")}
            </Button>
            {ready && download?.tourId === tourId && <a className="mt-3 block w-fit max-w-full break-words text-sm text-emerald-200 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e6c084]"
              href={download.url} download={`rake-${tourId}.csv`}>{t("rakePanel.retry")}</a>}
            {exportError && <p role="alert" className="mt-2 text-sm text-amber-200">{t("rakePanel.exportError")}</p>}
          </div>
          </>}
        </>}
  </section>;
}
