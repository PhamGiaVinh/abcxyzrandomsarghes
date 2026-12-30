import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, FileSpreadsheet, Info, ShieldCheck, ChevronDown, FileText, BarChart3, CalendarRange, Dice5, FileImage, ClipboardList } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useAuth } from "@/hooks/useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { FEATURES } from "@/lib/featureFlags";
import { SERIES_INTEL } from "@/lib/seriesIntelligence";
import { OwnerCommandCenter } from "@/components/series-intelligence/OwnerCommandCenter";
import { SeriesHealthReport } from "@/components/series-intelligence/SeriesHealthReport";
import { CsvImportPanel } from "@/components/series-intelligence/CsvImportPanel";
import { SeriesLibraryPanel } from "@/components/series-intelligence/SeriesLibraryPanel";
import { ReferenceDistributionPanel } from "@/components/series-intelligence/ReferenceDistributionPanel";
import { MonteCarloPanel } from "@/components/series-intelligence/MonteCarloPanel";
import { TurnoutForecastPanel, type ForecastFeedWithFee } from "@/components/series-intelligence/TurnoutForecastPanel";
import { ScheduleGeneratorPanel } from "@/components/series-intelligence/ScheduleGeneratorPanel";
import { FestivalEvPanel } from "@/components/series-intelligence/FestivalEvPanel";
import { ScheduleExportPanel } from "@/components/series-intelligence/ScheduleExportPanel";
import { goToSeriesStep, Stepper, type StepperItem } from "@/components/series-intelligence/Stepper";
import { StepSection } from "@/components/series-intelligence/StepSection";
import { SeriesIntelEmptyState } from "@/components/series-intelligence/SeriesIntelEmptyState";
import { SeriesCaptureConsole } from "@/components/series-intelligence/SeriesCaptureConsole";
import { SeriesAssistant } from "@/components/series-intelligence/SeriesAssistant";
import { VCopilotPanel } from "@/components/series-intelligence/VCopilotPanel";
import { ClubPulsePanel } from "@/components/series-intelligence/ClubPulsePanel";
import TourRevenuePanel from "@/ops/finance/TourRevenuePanel";
import { SeriesCandidateAuthoringPanel } from "@/components/series-intelligence/SeriesCandidateAuthoringPanel";
import { RegistrationPacePanel } from "@/components/series-intelligence/RegistrationPacePanel";
import { SeriesIntelligenceWorkspaceNav } from "@/components/series-intelligence/SeriesIntelligenceWorkspaceNav";
import { parseSeriesCsv, SAMPLE_CSV_TEXT } from "@/lib/series-intelligence/csvImport";
import type { ScheduleEvent } from "@/lib/series-intelligence/scheduleGenerator";
import { useSeriesLibrary } from "@/lib/series-intelligence/useSeriesLibrary";
import { useGroupingOverrides } from "@/lib/series-intelligence/useGroupingOverrides";
import { mapClubPulseToExternalCopilotContextV1, type SeriesClubLivePulseV1 } from "@/lib/series-intelligence/seriesClubLivePulseV1";
import { mapSeriesClubPulseDemoToCopilotContextV1, SERIES_CLUB_PULSE_DEMO_CLUB_ID } from "@/lib/series-intelligence/seriesClubPulseDemoV1";

/**
 * Club Admin → Series Intelligence — Owner Command Center (Phase 9).
 * Role-guarded (club admin / club owner / super_admin). Reads the club's own live native series data
 * (read-only) and presents it as a guided 5-step flow: ①Nạp dữ liệu → ②Dữ liệu nói gì → ③Lên lịch →
 * ④Kiểm rủi ro & EV → ⑤Xuất. UI-only re-architecture — no backend / DB / write path, no logic change.
 */
export default function SeriesIntelligence() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { user, session, isAdmin, isClubAdmin, isClubOwner, loading } = useAuth();
  const readerScope = JSON.stringify([user?.id ?? null, sessionReadEpoch(session)]);
  // W3 — F5 redirect race: useAuth flips `loading` false as soon as getSession resolves, but roles /
  // club-ownership are fetched a beat later (fetchRoles is async + fired separately). On a hard reload
  // that left an authorized owner briefly "unauthorized" → Navigate("/") kicked them home. Give roles a
  // short grace before actually redirecting; if they arrive (owner/admin becomes true) we cancel.
  const authorized = isClubAdmin || isClubOwner || isAdmin;
  const [redirectReady, setRedirectReady] = useState(false);
  useEffect(() => {
    if (loading || authorized) {
      setRedirectReady(false);
      return;
    }
    const t = setTimeout(() => setRedirectReady(true), 1500);
    return () => clearTimeout(t);
  }, [loading, authorized]);
  const [mode, setMode] = useState<"dashboard" | "report">("dashboard");
  // Series Library (browser-only). The dashboard renders the ACTIVE series, or live native when none.
  const lib = useSeriesLibrary();
  // Manual grouping overrides for the reference distribution (browser-only, persisted).
  const grouping = useGroupingOverrides(lib.series);
  // Generated festival schedule — LIFTED here so the EV (④) and Export (⑤) panels share it with the generator (③).
  const [draft, setDraft] = useState<ScheduleEvent[] | null>(null);
  // Forecast → overlay feed (lifted like `draft`): TurnoutForecastPanel emits it; MonteCarloPanel offers it
  // as an OPT-IN center source (default stays group history). Only exists while the forecast flag is on.
  const [showForecast, setShowForecast] = useState(true);
  const [forecastFeed, setForecastFeed] = useState<ForecastFeedWithFee | null>(null);
  // CTA "Xem rủi ro overlay với dự đoán này": bump the signal → the simulator switches source + we scroll to it.
  const [forecastSignal, setForecastSignal] = useState(0);
  const [acceptedClubPulse, setAcceptedClubPulse] = useState<{
    scope: string;
    value: SeriesClubLivePulseV1 | null;
  } | null>(null);
  const liveClubPulse = acceptedClubPulse?.scope === readerScope ? acceptedClubPulse.value : null;
  const acceptClubPulse = useCallback((value: SeriesClubLivePulseV1 | null) => {
    setAcceptedClubPulse({ scope: readerScope, value });
  }, [readerScope]);
  const [clubPulseDemoMode, setClubPulseDemoMode] = useState(false);
  // Demo->live clears asynchronously in ClubPulsePanel; never send its sentinel to a money reader.
  const moneyClubId = liveClubPulse?.clubId === SERIES_CLUB_PULSE_DEMO_CLUB_ID ? null : liveClubPulse?.clubId;
  const viewOverlayWithForecast = () => {
    setForecastSignal((s) => s + 1);
    // scroll after the state flush so the panel has re-rendered in forecast mode
    setTimeout(() => goToSeriesStep("mc-overlay-panel"), 60);
  };

  const hasData = lib.count > 0;
  const scrollToLoad = (): void => goToSeriesStep("step-load");
  // "Dùng dữ liệu mẫu" — reuses the EXISTING sample CSV + parser + add-handler (no new data/logic).
  const loadSample = (): void => {
    const parsed = parseSeriesCsv(SAMPLE_CSV_TEXT);
    if (parsed.events.length > 0) lib.addSeriesFromParse("series-mau.csv", parsed.events);
  };

  const stepItems: StepperItem[] = [
    { n: 1, label: t("seriesNav.load"), targetId: "step-load" },
    { n: 2, label: t("seriesNav.insights"), targetId: "step-insights" },
    ...(FEATURES.forwardLayerMonteCarlo
      ? [
          { n: 3, label: t("seriesNav.schedule"), targetId: "step-schedule" },
          { n: 4, label: t("seriesNav.risk"), targetId: "step-risk" },
          { n: 5, label: t("seriesNav.export"), targetId: "step-export" },
        ]
      : []),
    ...(FEATURES.seriesDecisionLog ? [{ n: 6, label: t("seriesNav.log"), targetId: "step-capture" }] : []),
  ];

  if (loading) return null;
  // Wait out the roles grace before redirecting (fixes the F5-kicks-you-home race). Only redirect
  // once roles have had time to load and the user is genuinely unauthorized.
  if (!authorized) return redirectReady ? <Navigate to="/" replace /> : null;

  if (mode === "report") {
    return (
      <div className="container max-w-5xl mx-auto p-4 space-y-4">
        <SeriesHealthReport onBack={() => setMode("dashboard")} />
      </div>
    );
  }

  return (
    <div className="container max-w-5xl mx-auto p-4 space-y-5">
      {/* header */}
      <div className="vb-masthead vb-work flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={() => nav(-1)} className="size-11 shrink-0 -ml-2" aria-label={t("seriesNav.back")}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl text-primary [overflow-wrap:anywhere]">
            {SERIES_INTEL.title}
          </h1>
          <p className="text-xs text-muted-foreground">{t("seriesNav.intro")}</p>
        </div>
      </div>

      <SeriesIntelligenceWorkspaceNav active="operations" />

      <Stepper items={stepItems} current={hasData ? undefined : 1} />

      <aside className="space-y-2 border-y border-border/70 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
            {t("seriesNav.source")}
          </h2>
          <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-[50%] shrink-0 gap-2 whitespace-normal" onClick={() => setMode("report")}>
            <FileText aria-hidden className="hidden size-4 sm:block" /> {t("seriesNav.report")}
          </Button>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("seriesNav.boundary")}</p>
      </aside>

      {!FEATURES.clubSeriesIntelligence && (
        <Card className="p-3 border-primary/40 bg-primary/5 flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="w-4 h-4 text-primary shrink-0" />
          <span>{t("seriesNav.preview")}</span>
        </Card>
      )}

      {FEATURES.seriesClubPulseV1 && <ClubPulsePanel key={readerScope} enabled demoMode={clubPulseDemoMode} onDemoModeChange={setClubPulseDemoMode} onPulseChange={acceptClubPulse} />}
      {FEATURES.seriesClubPulseV1 && user && !clubPulseDemoMode && moneyClubId && (
        <TourRevenuePanel key={`${readerScope}:${moneyClubId}`} clubId={moneyClubId} />
      )}

      {/* W1 — Trợ lý Series: workflow ring + "hôm nay cần làm gì" (gated; hooks only run when mounted) */}
      {FEATURES.seriesAssistant && <SeriesAssistant csvEvents={lib.activeEvents} onLoadSample={loadSample} />}
      {FEATURES.seriesVCandidateAuthoringV1 && !clubPulseDemoMode && (
        <SeriesCandidateAuthoringPanel clubId={liveClubPulse?.clubId ?? null} />
      )}
      {FEATURES.seriesVCopilotV1 && (
        <VCopilotPanel
          contextMode={clubPulseDemoMode ? "mock" : FEATURES.seriesClubPulseV1 ? "live" : "mock"}
          clubId={liveClubPulse?.clubId ?? null}
          clubPulse={liveClubPulse
            ? clubPulseDemoMode
              ? mapSeriesClubPulseDemoToCopilotContextV1(liveClubPulse)
              : mapClubPulseToExternalCopilotContextV1(liveClubPulse)
            : null}
        />
      )}

      {/* start-here CTA when no series is loaded */}
      {!hasData && <SeriesIntelEmptyState onUpload={scrollToLoad} onSample={loadSample} />}

      {/* ① Nạp dữ liệu */}
      <StepSection
        id="step-load"
        n={1}
        title={t("seriesNav.load")}
        subtitle={t("seriesNav.loadHint")}
        icon={<FileSpreadsheet className="h-4 w-4 text-primary" />}
      >
        <Collapsible defaultOpen={!hasData}>
          <CollapsibleTrigger asChild>
            <Button variant="outline" className="min-h-11 h-auto whitespace-normal w-full justify-between gap-2">
              <span className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" /> {t("seriesNav.csv")}
              </span>
              <ChevronDown className="w-4 h-4 opacity-60" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-3 pt-3">
            {FEATURES.seriesIntelligenceCsvImport ? (
              <CsvImportPanel
                onSeriesParsed={lib.addSeriesFromParse}
                loadedCount={lib.count}
                existingFilenames={lib.filenames}
                lastSaveError={lib.lastSaveError}
              />
            ) : (
              <>
                {/* legacy static fallback (flag off) */}
                <div className="space-y-3">
                  {SERIES_INTEL.steps.map((s) => (
                    <Card key={s.n} className="p-4 gradient-card border-primary/40 flex items-start gap-3">
                      <div className="grid place-items-center w-7 h-7 rounded-full bg-primary/15 text-primary text-sm font-semibold shrink-0">
                        {s.n}
                      </div>
                      <div>
                        <h3 className="font-display text-base">{s.label}</h3>
                        <p className="text-xs text-muted-foreground">{s.desc}</p>
                      </div>
                    </Card>
                  ))}
                </div>

                <Card className="p-4 gradient-card border-primary/40">
                  <h3 className="font-display text-base flex items-center gap-2 mb-2">
                    <FileSpreadsheet className="w-4 h-4 text-primary" /> {t("seriesNav.columns")}
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {SERIES_INTEL.requiredColumns.map((c) => (
                      <Badge key={c} variant="secondary" className="font-mono text-[11px]">
                        {c}
                      </Badge>
                    ))}
                  </div>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{SERIES_INTEL.eventIdNote}</span>
                  </p>
                </Card>

                <Card className="p-4 border-primary/30">
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {SERIES_INTEL.demoNotes.map((n, i) => (
                      <li key={i} className="flex gap-2">
                        <span aria-hidden>•</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                </Card>

                <Button disabled variant="outline" className="w-full gap-2">
                  <FileSpreadsheet className="w-4 h-4" /> {SERIES_INTEL.ctaDisabledLabel}
                </Button>
              </>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* Series Library — loaded CSV series; pick the active one (browser-only). Secondary, near ①. */}
        {FEATURES.seriesIntelligenceCsvImport && (
          <SeriesLibraryPanel
            series={lib.series}
            activeId={lib.activeId}
            onSelect={lib.select}
            onRename={lib.rename}
            onRemove={lib.remove}
            onClearAll={lib.clearAll}
          />
        )}
      </StepSection>

      {/* ② Dữ liệu nói gì */}
      <StepSection
        id="step-insights"
        n={2}
        title={t("seriesNav.insights")}
        subtitle={t("seriesNav.insightsHint")}
        icon={<BarChart3 className="h-4 w-4 text-primary" />}
      >
        <OwnerCommandCenter csvEvents={lib.activeEvents} />
        {FEATURES.seriesIntelligenceCsvImport && (
          <ReferenceDistributionPanel
            series={lib.series}
            overrideLabels={grouping.overrideLabels}
            onMerge={grouping.merge}
            onReset={grouping.reset}
            onResetAll={grouping.resetAll}
            hasOverrides={grouping.hasOverrides}
          />
        )}
      </StepSection>

      {/* ③ Lên lịch */}
      {FEATURES.forwardLayerMonteCarlo && (
        <StepSection
          id="step-schedule"
          n={3}
          title={t("seriesNav.schedule")}
          subtitle={t("seriesNav.scheduleHint")}
          icon={<CalendarRange className="h-4 w-4 text-primary" />}
        >
          <ScheduleGeneratorPanel draft={draft} onDraftChange={setDraft} />
        </StepSection>
      )}

      {/* ④ Kiểm rủi ro & EV — overlay 1 giải TRƯỚC, EV festival SAU */}
      {FEATURES.forwardLayerMonteCarlo && (
        <StepSection
          id="step-risk"
          n={4}
          title={t("seriesNav.risk")}
          subtitle={t("seriesNav.riskHint")}
          icon={<Dice5 className="h-4 w-4 text-primary" />}
        >
          {/* forecast FIRST (reading order = data flow: dự báo → rủi ro overlay → EV) */}
          {FEATURES.seriesTurnoutForecast && (
            <label className="flex items-center gap-3 text-sm font-medium">
              <Switch
                aria-label="Dự báo lượt tham dự"
                checked={showForecast}
                onCheckedChange={(checked) => {
                  setShowForecast(checked);
                  if (!checked) setForecastFeed(null);
                }}
              />
              Dự báo lượt tham dự
            </label>
          )}
          {FEATURES.seriesTurnoutForecast && showForecast && (
            <TurnoutForecastPanel
              csvEvents={lib.activeEvents}
              onForecastFeed={setForecastFeed}
              onViewOverlayWithForecast={viewOverlayWithForecast}
            />
          )}
          <MonteCarloPanel
            series={lib.series}
            overrideLabels={grouping.overrideLabels}
            audience="internal"
            forecastFeed={FEATURES.seriesTurnoutForecast && showForecast ? forecastFeed : undefined}
            forecastSourceSignal={forecastSignal}
          />
          <FestivalEvPanel draft={draft} />
          {FEATURES.seriesRegistrationPace && <RegistrationPacePanel />}
        </StepSection>
      )}

      {/* ⑤ Xuất — poster PNG + Excel, sau khi đã kiểm rủi ro */}
      {FEATURES.forwardLayerMonteCarlo && (
        <StepSection
          id="step-export"
          n={5}
          title={t("seriesNav.export")}
          subtitle={t("seriesNav.exportHint")}
          icon={<FileImage className="h-4 w-4 text-primary" />}
        >
          <ScheduleExportPanel draft={draft} />
        </StepSection>
      )}

      {/* ⑥ Ghi quyết định & Kết quả — CAPTURE console (owner-scoped DB write, flag-gated) */}
      {FEATURES.seriesDecisionLog && (
        <StepSection
          id="step-capture"
          n={6}
          title={t("seriesNav.log")}
          subtitle={t("seriesNav.logHint")}
          icon={<ClipboardList className="h-4 w-4 text-primary" />}
        >
          <SeriesCaptureConsole />
        </StepSection>
      )}
    </div>
  );
}
