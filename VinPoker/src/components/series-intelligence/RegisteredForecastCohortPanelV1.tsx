import { useEffect, useLayoutEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { FEATURES } from "@/lib/featureFlags";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import { isRegisteredCohortStillCurrentV1, readRegisteredForecastCohortV1 } from "@/lib/series-intelligence/registeredForecastCohortReadV1";

type Value = Extract<Awaited<ReturnType<typeof readRegisteredForecastCohortV1>>, { ok: true }>;
type Phase = "idle" | "loading" | "ready" | "error";
function fraction(value: { numerator: string; denominator: number | string } | null, percent = false) {
  if (!value) return "Chưa có";
  const numerator = BigInt(value.numerator), denominator = BigInt(value.denominator);
  if (denominator <= 0n) return "Chưa có";
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (magnitude * (percent ? 10_000n : 100n) + denominator / 2n) / denominator;
  return `${numerator < 0n && rounded > 0n ? "−" : ""}${rounded / 100n},${String(rounded % 100n).padStart(2, "0")}${percent ? "%" : ""}`;
}
const dispositionLabels = { unregistered: "Chưa đăng ký baseline", unqualified: "Chính sách chưa đủ điều kiện",
  identity_ineligible: "Thiếu nhận diện mô hình", late_not_primary: "Đăng ký muộn, ngoài nhóm chấm chính",
  later_registration: "Bản đăng ký sau", missing_pair: "Chưa có cặp hiện hành", missing_baseline: "Thiếu lịch sử baseline", paired: "Đã ghép cặp để chấm" };

export function RegisteredForecastCohortPanelV1({ clubId }: { clubId: string | null }) {
  const { user, session, loading } = useAuth();
  const enabled = FEATURES.seriesProspectiveResearchCohortV1 && !!user && !!clubId && !loading;
  const scope = JSON.stringify([enabled, user?.id, sessionReadEpoch(session), clubId]);
  const [request, setRequest] = useState({ scope: "", sequence: 0 });
  const [state, setState] = useState({ scope: "", sequence: 0, phase: "idle" as Phase, value: null as Value | null, checked: 0, total: 0 });
  const visible = state.scope === scope ? state : null;
  const busy = request.scope === scope && (state.scope !== scope || state.sequence !== request.sequence || state.phase === "loading");
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    if (!enabled || request.scope !== scope) {
      setState({ scope, sequence: 0, phase: "idle", value: null, checked: 0, total: 0 });
      return () => { active = false; controller.abort(); };
    }
    setState({ scope, sequence: request.sequence, phase: "loading", value: null, checked: 0, total: 0 });
    const timer = setTimeout(() => {
      controller.abort();
      if (active) setState(s => ({ ...s, phase: "error", value: null }));
    }, 30_000);
    void readRegisteredForecastCohortV1(clubId, user.id, enabled, controller.signal, (checked, total) => {
      if (active && !controller.signal.aborted) setState(s => ({ ...s, checked, total }));
    }).then(value => {
      if (active && !controller.signal.aborted) setState(s => ({ ...s, phase: value.ok ? "ready" : "error", value: value.ok ? value : null }));
    }).finally(() => clearTimeout(timer));
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [scope, enabled, request, clubId, user?.id]);
  const [concealed, setConcealed] = useState(false);
  useLayoutEffect(() => {
    if (!enabled || visible?.phase !== "ready" || !visible.value) return;
    const value = visible.value;
    let stop: (() => void) | undefined;
    let controller: AbortController | undefined;
    const monitor = (verifyFirst: boolean) => {
      controller?.abort();
      stop?.();
      setConcealed(verifyFirst);
      if (document.visibilityState === "hidden") return;
      const current = new AbortController();
      controller = current;
      const invalidate = () => {
        if (!current.signal.aborted) {
          current.abort();
          setState(s => s.value === value ? { ...s, phase: "error", value: null } : s);
        }
      };
      stop = startLiveReportRefresh(async () => {
        if (current.signal.aborted) return;
        const timer = window.setTimeout(invalidate, 30_000);
        const clear = () => window.clearTimeout(timer);
        current.signal.addEventListener("abort", clear, { once: true });
        try {
          const valid = await isRegisteredCohortStillCurrentV1(value, clubId, user.id, current.signal);
          if (!valid) invalidate();
          else if (!current.signal.aborted) setConcealed(false);
        } catch {
          invalidate();
        } finally {
          current.signal.removeEventListener("abort", clear);
          clear();
        }
      }, 4_000);
    };
    const recheck = () => monitor(true);
    const restore = (event: PageTransitionEvent) => { if (event.persisted) recheck(); };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("pageshow", restore);
    monitor(document.visibilityState === "hidden");
    return () => {
      controller?.abort();
      stop?.();
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("pageshow", restore);
    };
  }, [scope, enabled, visible?.phase, visible?.value, clubId, user?.id]);
  if (!enabled) return null;
  const report = visible?.value?.report;
  return <section className="space-y-3 rounded-md border border-border p-3" aria-label="Đối chiếu theo nhóm đã đăng ký" data-testid="registered-cohort-v1" data-policy-hash={concealed ? undefined : report?.policyHash}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-sm font-medium">Đối chiếu theo nhóm</h3>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => setRequest(old => ({ scope, sequence: old.sequence + 1 }))}>Đối chiếu nhóm đã đăng ký</Button>
    </div>
    <p className="text-xs text-muted-foreground">Chọn dự báo đăng ký đầu tiên trước khi đọc kết quả, theo CLB, thể thức, mốc và phiên bản mô hình. Chỉ tham khảo; không tự nâng mô hình hoặc quyết định tiền.</p>
    {busy && <p role="status" className="text-sm text-muted-foreground">Đang xác minh toàn bộ nguồn{visible?.total ? ` · ${visible.checked}/${visible.total} snapshot` : ""}…</p>}
    {visible?.phase === "error" && <p role="status" className="text-sm text-destructive">Quyền hoặc nguồn dữ liệu chưa được xác minh, hoặc đã thay đổi. Chưa có kết luận; hãy đối chiếu lại.</p>}
    {concealed && report && <p role="status">Đang xác minh lại quyền và nguồn dữ liệu…</p>}
    {!concealed && report && <>
      <p className="text-xs text-muted-foreground">Đối chiếu lúc {new Date(visible.value.checkedAt).toLocaleString("vi-VN")}. Khi nguồn hoặc quyền thay đổi, kết quả này sẽ được ẩn để kiểm tra lại.</p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Snapshot đã kiểm</dt><dd>{report.snapshotRows}</dd></div>
        <div><dt className="text-muted-foreground">Dự báo đầu tiên</dt><dd>{report.selectedForecasts}</dd></div>
        <div><dt className="text-muted-foreground">Cặp đủ điều kiện</dt><dd data-testid="cohort-paired">{report.pairedPredictions}</dd></div>
        <div><dt className="text-muted-foreground">Giải có cặp kết quả</dt><dd>{report.distinctTargets}</dd></div>
        <div><dt className="text-muted-foreground">Thiếu cặp</dt><dd data-testid="cohort-missing">{report.missingPairs}</dd></div>
      </dl>
      {report.groups.length === 0 && <p className="text-sm text-muted-foreground">Chưa có nhóm đăng ký đúng hạn để chấm; chưa đủ mẫu.</p>}
      {report.groups.map(group => <div key={group.key} className="space-y-3 rounded-md border border-border p-3" data-testid="registered-cohort-group">
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{group.config.eventType} · {group.config.horizon}</span><Badge variant="outline">{group.hypothesis ? "Giả thuyết" : "Quan sát tham khảo"}</Badge></div>
        <p className="text-xs text-muted-foreground">{group.pairedTargets} cặp / {group.selectedForecasts} dự báo đầu tiên · thiếu {group.missingTargets} cặp.</p>
        {group.hypothesis && <p className="text-xs text-muted-foreground">Có dự báo dùng dưới 12 giải lịch sử hoặc chưa có 12 cặp đối chiếu.</p>}
        <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <caption className="sr-only">Sai số mô hình và baseline trên cùng cặp</caption>
          <thead><tr><th scope="col" className="py-1">Chỉ số</th><th scope="col" className="py-1">Mô hình</th><th scope="col" className="py-1">Baseline</th></tr></thead>
          <tbody>
            <tr><th scope="row" className="py-1 font-normal">MAE (entry)</th><td>{fraction(group.model.mae)}</td><td>{fraction(group.baseline.mae)}</td></tr>
            <tr><th scope="row" className="py-1 font-normal">Bias (entry)</th><td>{fraction(group.model.bias)}</td><td>{fraction(group.baseline.bias)}</td></tr>
            <tr><th scope="row" className="py-1 font-normal">WAPE</th><td>{fraction(group.model.wape, true)}</td><td>{fraction(group.baseline.wape, true)}</td></tr>
          </tbody>
        </table></div>
        {!group.model.wape && <p className="text-xs text-muted-foreground">{group.pairedTargets ? "WAPE chưa tính vì tổng actual bằng 0." : "Chưa có cặp để tính sai số."}</p>}
        <p className="text-xs text-muted-foreground">Độ phủ dải: {fraction(group.band.coverage, true)} · độ rộng trung bình: {fraction(group.band.meanWidth)} entry. Dải mô tả không phải xác suất đã hiệu chuẩn.</p>
        <p className="text-xs font-medium">{group.quality.mayClaimObservedImprovement ? "Sai số thấp hơn baseline trong nhóm cặp đã quan sát."
          : !group.quality.sampleReady || !group.quality.protectedGroupsReady ? "Chưa đủ mẫu."
            : !group.quality.protectedNoRegression ? "Có nhóm cần bảo vệ đang kém hơn baseline."
              : "Chưa có sai số thấp hơn baseline."}</p>
        <p className="text-xs text-muted-foreground">Cần ít nhất 20 giải trong nhóm chấm và 5 giải mỗi nhóm bảo vệ, cùng điều kiện không hồi quy. Không suy rộng kết quả ra ngoài các cặp đã quan sát.</p>
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Phiên bản và nguồn</summary><dl className="mt-2 space-y-1 break-all">
          <div><dt>CLB</dt><dd>{group.config.clubId}</dd></div><div><dt>Mô hình</dt><dd>{group.config.engineVersion}</dd></div>
          <div><dt>Mã bộ dự báo</dt><dd>{group.config.predictorId}</dd></div>
          <div><dt>Phiên bản dữ liệu đầu vào</dt><dd>{group.config.featureSchemaVersion}</dd></div>
          <div><dt>Phiên bản source</dt><dd>{group.config.codeSha}</dd></div><div><dt>Cấu hình</dt><dd>{group.config.modelConfigHash}</dd></div>
          <div><dt>Snapshot đầu tiên</dt><dd>{group.snapshotIds.join(", ")}</dd></div>
        </dl></details>
      </div>)}
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Các bản ghi chưa đưa vào phép chấm</summary>
        <ul className="mt-2 space-y-1">{Object.entries(dispositionLabels).filter(([key]) => key !== "paired").map(([key, label]) => <li key={key}>{label}: {report.rows.filter(row => row.disposition === key).length}</li>)}</ul>
      </details>
    </>}
  </section>;
}
