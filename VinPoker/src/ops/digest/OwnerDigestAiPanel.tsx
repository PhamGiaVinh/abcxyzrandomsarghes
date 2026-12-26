import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { OwnerDigestAiError, type OwnerDigestAiLocale, type OwnerDigestAiSource, type OwnerDigestAiState } from "./ownerDigestAiSource";
import type { OwnerDailyDigestReport } from "./ownerDailyDigestReadAdapter";

type Props = { onAccessLost?: () => void; report: OwnerDailyDigestReport; authContext: unknown; loadSource: () => Promise<OwnerDigestAiSource> };
type View = { authContext: unknown; busy: boolean; result: OwnerDigestAiState | null; error: string | null; retryAt: number | null };
export function OwnerDigestAiPanel(props: Props) {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language ?? "vi";
  const locale = (language.startsWith("zh") ? "zh-CN" : language.split("-")[0]) as OwnerDigestAiLocale;
  const supported = ["vi", "en", "zh-CN", "ko", "ja", "th"].includes(locale) ? locale : "vi";
  // Remount before rendering any previous artifact/locale's prose, not after an effect.
  const key = JSON.stringify([props.report.clubId, props.report.digestId, props.report.reportDate, props.report.generatedAt, props.report.sourceSha256, supported]);
  return <PanelSession key={key} {...props} locale={supported} />;
}
function PanelSession({ report, authContext, loadSource, onAccessLost, locale }: Props & { locale: OwnerDigestAiLocale }) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>({ authContext, busy: true, result: null, error: null, retryAt: null });
  const controls = useRef<{ read: () => void; generate: () => void } | null>(null);
  useEffect(() => {
    let active = true, busy = false, timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let result: OwnerDigestAiState | null = null;
    let requestId = crypto.randomUUID();
    let retryAt: number | null = null;
    setView({ authContext, busy: true, result: null, error: null, retryAt: null });
    const schedule = () => {
      clearTimeout(timer);
      if (active && result?.status === "running" && document.visibilityState !== "hidden") timer = setTimeout(() => { void run("read"); }, 3000);
    };
    async function run(action: "read" | "generate") {
      if (!active || busy || !report.sourceSha256) return;
      if (action === "generate" && (retryAt !== null && Date.now() < retryAt)) return;
      busy = true; clearTimeout(timer); controller = new AbortController();
      if (action === "generate") requestId = crypto.randomUUID();
      setView({ authContext, busy: true, result, error: null, retryAt });
      try {
        const source = await loadSource();
        if (!active) return;
        const next = await source.query({ report, locale, action, requestId, signal: controller.signal });
        if (!active) return;
        result = next; retryAt = null;
        setView({ authContext, busy: false, result, error: null, retryAt });
      } catch (error) {
        if (!active) return;
        const code = error instanceof OwnerDigestAiError ? error.code : "DIGEST_AI_UNAVAILABLE";
        if (code === "DIGEST_AI_FORBIDDEN" || code === "DIGEST_AI_UNAUTHENTICATED") onAccessLost?.();
        retryAt = error instanceof OwnerDigestAiError && error.retryAfterSeconds !== undefined ? Date.now() + error.retryAfterSeconds * 1000 : null;
        // An ambiguous generate ACK must be recovered by read, never auto-regenerated.
        result = null;
        setView({ authContext, busy: false, result: null, error: code, retryAt });
      } finally { busy = false; if (active) schedule(); }
    }
    controls.current = { read: () => { void run("read"); }, generate: () => { void run("generate"); } };
    const revalidate = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "hidden" && !busy) {
        // A stable bearer is not evidence of current source-read permission.
        // Retire ready prose until the server has checked the actor again.
        result = null;
        void run("read");
      }
    };
    document.addEventListener("visibilitychange", revalidate);
    window.addEventListener("focus", revalidate);
    if (report.sourceSha256) void run("read");
    else setView({ authContext, busy: false, result: null, error: "DIGEST_AI_SOURCE_UNAVAILABLE", retryAt: null });
    return () => { active = false; controller?.abort(); clearTimeout(timer); controls.current = null; document.removeEventListener("visibilitychange", revalidate); window.removeEventListener("focus", revalidate); };
  }, [authContext, loadSource, locale, onAccessLost, report]);
  const current = view.authContext === authContext ? view : { busy: true, result: null, error: null, retryAt: null };
  const result = current.result;
  const blocked = current.error === "DIGEST_AI_UNAUTHENTICATED" || current.error === "DIGEST_AI_FORBIDDEN" || current.error === "DIGEST_AI_SOURCE_CHANGED";
  const canGenerate = result && ["absent", "failed", "retry_required"].includes(result.status) && !current.error;
  const sourceMissing = !report.sourceSha256;
  return <section aria-labelledby="owner-digest-ai-title" className="rounded-3xl border border-white/10 bg-[#07100c] p-4 sm:p-5">
    <h2 id="owner-digest-ai-title" className="font-semibold text-white">{t("ownerDigest.ai.title", "Nhận xét AI")}</h2>
    <p className="mt-2 text-sm leading-6 text-[#91a49b]">{t("ownerDigest.ai.review", "AI có thể sai. Kiểm tra nguồn trước khi quyết định; số tạm tính chưa phải số đã chốt.")}</p>
    <div role="status" aria-live="polite" className="mt-3 text-sm text-[#d7e3dc]">
      {current.busy ? t("ownerDigest.ai.loading", "Đang kiểm tra báo cáo AI…")
        : sourceMissing ? t("ownerDigest.ai.sourceMissing", "Báo cáo này chưa có mã kiểm chứng nguồn để tạo nhận xét AI.")
        : blocked ? t("ownerDigest.ai.accessLost", "Nguồn hoặc quyền truy cập đã thay đổi. Hãy tải lại báo cáo.")
        : current.error ? t("ownerDigest.ai.unavailable", "Chưa đọc được kết quả AI. Kiểm tra kết quả đã lưu trước khi thử tạo lại.")
        : result?.status === "running" ? t("ownerDigest.ai.running", "Đang tạo nhận xét. Bạn có thể quay lại để đọc kết quả đã lưu.")
        : result?.status === "failed" || result?.status === "retry_required" ? t("ownerDigest.ai.failed", "Lần tạo trước chưa thành công. Bạn có thể chủ động thử lại.")
        : result?.status === "absent" ? t("ownerDigest.ai.absent", "Chưa có nhận xét AI cho nguồn và ngôn ngữ này.") : null}
    </div>
    {result?.status === "ready" && <>
      <ul className="mt-4 space-y-4 text-sm leading-6 text-[#d7e3dc]">
        {result.observations.map((observation, index) => <li key={index}>
          <p className="break-words">{observation.text}</p>
          <div className="mt-1 flex flex-wrap gap-2">{observation.citations.map(metric => <a key={metric} href={`#owner-digest-metric-${metric}`}
            onClick={() => document.getElementById(`owner-digest-metric-${metric}`)?.focus()}
            className="inline-flex min-h-11 items-center rounded-lg px-2 text-emerald-200 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
            {String(t(`ownerDigest.ai.metrics.${metric}`, metric))}
          </a>)}</div>
        </li>)}
      </ul>
      <p className="mt-4 break-words text-xs leading-5 text-[#91a49b]">{t("ownerDigest.ai.sourceTime", "Nguồn lúc")} {new Date(report.generatedAt).toLocaleString(locale)} · {t("ownerDigest.ai.generatedTime", "AI lúc")} {result.finishedAt && new Date(result.finishedAt).toLocaleString(locale)} · {result.modelId}</p>
    </>}
    {!sourceMissing && !blocked && result?.status !== "ready" && <div className="mt-4 flex flex-wrap gap-2">
      {canGenerate && <button type="button" disabled={current.busy} onClick={() => controls.current?.generate()}
        className="min-h-11 rounded-xl border border-emerald-300/20 px-4 text-sm font-semibold text-emerald-200 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
        {t(result.status === "absent" ? "ownerDigest.ai.generate" : "ownerDigest.ai.retry", result.status === "absent" ? "Tạo nhận xét AI" : "Thử tạo lại")}
      </button>}
      <button type="button" disabled={current.busy} onClick={() => controls.current?.read()}
        className="min-h-11 rounded-xl border border-white/10 px-4 text-sm text-[#d7e3dc] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
        {t("ownerDigest.ai.check", "Kiểm tra kết quả đã lưu")}
      </button>
    </div>}
  </section>;
}
