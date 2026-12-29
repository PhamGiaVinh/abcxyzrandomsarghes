import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { FEATURES } from "@/lib/featureFlags";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import type { ForecastSnapshotInsert } from "./captureTypes";
import { clearVerifiedRegisteredForecastIntent, createRegisteredForecastIntent, readRegisteredForecastIntents,
  saveRegisteredForecastIntent, type RegisteredForecastIntent } from "./registeredForecastIssueV1";
import { resolveRegisteredForecastIntent, type RegisteredForecastAction } from "./registeredForecastIssueRpc";

export function useRegisteredForecastCapture(clubId: string | null, reload: () => void) {
  const { user, session, loading } = useAuth();
  const enabled = FEATURES.seriesProspectiveResearchCohortV1 && !loading && !!user && !!session && !!clubId;
  const scope = JSON.stringify([enabled, user?.id, sessionReadEpoch(session), clubId]);
  const lifetime = useMemo(() => ({ scope }), [scope]);
  const current = useRef<typeof lifetime | null>(null);
  const job = useRef<AbortController | null>(null);
  const [state, setState] = useState({ scope: "", pending: [] as RegisteredForecastIntent[], error: "", busy: false });
  useLayoutEffect(() => {
    current.current = lifetime;
    return () => {
      current.current = null;
      job.current?.abort();
      job.current = null;
    };
  }, [lifetime]);
  useLayoutEffect(() => {
    if (!enabled) { setState({ scope, pending: [], error: "", busy: false }); return; }
    try { setState({ scope, pending: readRegisteredForecastIntents(user.id, clubId), error: "", busy: false }); }
    catch { setState({ scope, pending: [], error: "Không đọc được yêu cầu đã lưu. Chưa thể ghi dự báo mới; cần đối chiếu dữ liệu khôi phục.", busy: false }); }
  }, [scope, enabled, user?.id, clubId]);

  const visible = state.scope === scope ? state : { scope, pending: [], error: "", busy: false };
  const run = async (action: RegisteredForecastAction, input: RegisteredForecastIntent | Omit<ForecastSnapshotInsert, "club_id">) => {
    if (!enabled || current.current !== lifetime || job.current || state.scope !== scope) return false;
    const controller = new AbortController();
    job.current = controller;
    const active = () => current.current === lifetime && job.current === controller;
    setState(s => ({ ...s, busy: true, error: "" }));
    let message = "", issued = false;
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const intent = "requestId" in input ? input as RegisteredForecastIntent
        : await createRegisteredForecastIntent(user.id, clubId, input);
      if (!active() || controller.signal.aborted || intent.actorId !== user.id || intent.clubId !== clubId) return false;
      saveRegisteredForecastIntent(intent);
      setState(s => ({ ...s, pending: readRegisteredForecastIntents(user.id, clubId) }));
      const result = await resolveRegisteredForecastIntent(intent, action, controller.signal);
      if (!active()) return false;
      if (result.ok === false) {
        message = result.reason === "denied" ? "Quyền truy cập đã bị từ chối. Yêu cầu vẫn được giữ để đối chiếu khi có quyền."
          : "Chưa xác minh được kết quả. Yêu cầu gốc vẫn được giữ; hãy kiểm tra chứng từ trước khi gửi lại.";
      } else if (result.value.status === "not_recorded") {
        message = "Chưa tìm thấy chứng từ. Giữ nguyên yêu cầu để kiểm tra lại, gửi lại hoặc hủy trên server.";
      } else {
        clearVerifiedRegisteredForecastIntent(intent, result.value);
        issued = result.value.status === "issued";
        reload();
      }
    } catch {
      message = "Không thể xác minh hoặc lưu yêu cầu khôi phục. Chưa tạo UUID thay thế; hãy kiểm tra yêu cầu đang chờ.";
    } finally {
      clearTimeout(timer);
      if (active()) {
        job.current = null;
        try { setState({ scope, busy: false, error: message, pending: readRegisteredForecastIntents(user.id, clubId) }); }
        catch { setState({ scope, busy: false, error: "Dữ liệu khôi phục không đọc được; chưa thể ghi mới.", pending: [] }); }
      }
    }
    return issued;
  };
  return { ...visible, ready: enabled && state.scope === scope, issue: (snapshot: Omit<ForecastSnapshotInsert, "club_id">) => run("issue", snapshot),
    resolve: (intent: RegisteredForecastIntent, action: RegisteredForecastAction) => run(action, intent) };
}
