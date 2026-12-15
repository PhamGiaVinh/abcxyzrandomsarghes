import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { startLiveReportRefresh } from "@/lib/liveReportRefresh";
import type { ForecastSnapshot } from "@/lib/series-intelligence/captureTypes";
import type { DecisionEventStateResponse } from "@/lib/series-intelligence/decisionPacketRuntimeTypes";
import { readRegisteredForecastComparisonV1 } from "@/lib/series-intelligence/registeredForecastComparisonV1";
import { FEATURES } from "@/lib/featureFlags";

type Result = Awaited<ReturnType<typeof readRegisteredForecastComparisonV1>>;
function percent(numerator: string, denominator: string): string {
  const divisor = BigInt(denominator);
  const hundredths = (BigInt(numerator) * 10000n + divisor / 2n) / divisor;
  return `${hundredths / 100n},${String(hundredths % 100n).padStart(2, "0")}%`;
}

export function ForecastEvaluationPanelV1({ state, snapshots }: { state: DecisionEventStateResponse; snapshots: readonly ForecastSnapshot[] }) {
  const { user, session, loading } = useAuth();
  const packet = state.decisionPackets.find(item => item.packetId === state.scoring.candidatePacketId);
  const snapshot = snapshots.find(item => item.id === packet?.forecastSnapshotId);
  const scope = JSON.stringify([user?.id, sessionReadEpoch(session), state.event.clubId, state.event.eventId,
    state.scoring.candidatePacketId, state.scoring.candidateActualRevisionId, snapshot?.id, FEATURES.seriesProspectiveResearchCohortV1]);
  const [result, setResult] = useState<{ scope: string; value: Result | null }>({ scope: "", value: null });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setResult({ scope, value: null });
    if (loading || !user || !snapshot) return () => { active = false; controller.abort(); };
    const stop = startLiveReportRefresh(async () => {
      const value = await readRegisteredForecastComparisonV1(state, snapshot, user.id, FEATURES.seriesProspectiveResearchCohortV1, controller.signal);
      if (active && !controller.signal.aborted) setResult({ scope, value });
    }, 4_000);
    return () => { active = false; stop(); controller.abort(); };
  }, [scope, state, snapshot, loading, user]);
  if (loading || !user) return null;
  const value = result.scope === scope ? result.value : null;
  return <Card data-testid="forecast-evaluation-v1" data-evaluation-id={value?.ok === true ? value.evaluation.evaluationId : undefined} aria-label="Kết quả đối chiếu dự báo">
    <CardHeader className="pb-3"><CardTitle className="text-base">Đối chiếu dự báo · nghiên cứu</CardTitle></CardHeader>
    <CardContent className="space-y-3 text-sm">
      {!snapshot ? <p role="status">Chưa đọc được snapshot đã gắn vào packet.</p>
        : !value ? <p role="status">Đang xác minh dữ liệu đối chiếu…</p>
          : value.ok === false ? <p role="status">Chưa xác minh được đầy đủ bản ghi. Tải lại trạng thái để thử lại.</p>
            : <>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-muted-foreground">Dự báo</dt><dd data-testid="evaluation-point">{value.evaluation.pointEstimate} entry</dd></div>
                <div><dt className="text-muted-foreground">Thực tế</dt><dd data-testid="evaluation-actual">{value.evaluation.actual} entry</dd></div>
                <div><dt className="text-muted-foreground">Sai số tuyệt đối</dt><dd data-testid="evaluation-absolute">{value.evaluation.absoluteError} entry</dd></div>
                <div><dt className="text-muted-foreground">Lệch (dự báo − thực tế)</dt><dd data-testid="evaluation-bias">{value.evaluation.signedError} entry</dd></div>
                <div><dt className="text-muted-foreground">WAPE</dt><dd data-testid="evaluation-wape">{value.aggregate.wape ? percent(value.aggregate.wape.numerator, value.aggregate.wape.denominator) : "Chưa tính vì số entry thực tế bằng 0"}</dd></div>
                <div><dt className="text-muted-foreground">Dải mô tả đã ghi</dt><dd>{value.evaluation.band.low ?? "—"}–{value.evaluation.band.high ?? "—"} entry</dd></div>
                <div><dt className="text-muted-foreground">Độ rộng dải</dt><dd>{value.evaluation.band.width ?? "Chưa có"} entry</dd></div>
                <div><dt className="text-muted-foreground">Thực tế trong dải</dt><dd>{value.evaluation.band.actualInsideBand === null ? "Chưa có dữ liệu" : value.evaluation.band.actualInsideBand ? "Có" : "Không"}</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">Chỉ mô tả 1 cặp đã xác minh; chưa kết luận chất lượng mô hình. Dải mô tả không phải xác suất đã hiệu chuẩn.</p>
              {value.comparison.status === "off" ? <p className="text-xs text-muted-foreground">Đối chiếu baseline đang tắt.</p>
                : value.comparison.status === "unavailable" ? <p className="text-xs text-muted-foreground">Chưa có baseline được ghi trước cho cặp này; không bổ sung hồi tố.</p>
                  : value.comparison.status === "unqualified" ? <p className="text-xs text-muted-foreground">Baseline đã lưu chưa đủ điều kiện đối chiếu theo chính sách hiện tại; giữ nguyên bản ghi.</p>
                    : value.comparison.status === "missing_history" ? <p className="text-xs text-muted-foreground">Chưa có lịch sử hợp lệ để tính baseline; không thay dữ liệu thiếu bằng 0.</p>
                      : <div className="space-y-2 border-t border-border pt-3" data-testid="registered-baseline-pair">
                        <dl className="grid gap-3 sm:grid-cols-3">
                          <div><dt className="text-muted-foreground">Baseline đã ghi trước</dt><dd>{value.comparison.estimate} entry</dd></div>
                          <div><dt className="text-muted-foreground">Sai số tuyệt đối baseline</dt><dd>{value.comparison.absoluteError} entry</dd></div>
                          <div><dt className="text-muted-foreground">Lệch baseline</dt><dd>{value.comparison.signedError} entry</dd></div>
                        </dl>
                        <p className="text-xs text-muted-foreground">Giả thuyết · theo dõi tham khảo. Chỉ mô tả cặp này, chưa đủ mẫu để kết luận mô hình tốt hơn baseline.</p>
                        {!value.comparison.primaryTimingEligible && <p className="text-xs text-muted-foreground">Đăng ký muộn trong khung cho phép; không đưa vào nhóm chấm chính.</p>}
                        <p className="text-xs text-muted-foreground">Chưa chấm cohort hoặc xác minh snapshot đầu tiên của nhóm. Tối thiểu 20 giải độc lập và 5 giải mỗi nhóm bảo vệ; không tự kích hoạt mô hình.</p>
                      </div>}
              <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Bản ghi dùng để đối chiếu</summary>
                <dl className="mt-2 space-y-1 break-all"><div><dt>Snapshot</dt><dd>{value.evaluation.forecastSnapshotId}</dd></div><div><dt>Packet</dt><dd>{value.evaluation.packetId}</dd></div><div><dt>Revision kết quả</dt><dd>{value.evaluation.actualRevisionId}</dd></div></dl>
              </details>
            </>}
    </CardContent>
  </Card>;
}
