import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { formatVND } from "@/lib/format";

type Club = { id: string; name: string };
type Staff = { staff_id: string; club_id: string; employment_type: string; full_name: string; balance_vnd: number; accrued_minutes: number };
type Intent = { p_actor_id: string; p_club_id: string; p_staff_id: string; p_request_id: string; p_expected_vnd: number; p_expected_minutes: number };
type Receipt = { payment_id: string; actor_id: string; club_id: string; staff_id: string; request_id: string; amount_vnd: number; minutes_paid: number; payment_method: string };
type Confirm = (name: "confirm_staff_pt_cash_v1", intent: Intent) => PromiseLike<{ data: Receipt | null; error: { code?: string } | null }>;

function positive(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function CashList({ club, actor }: { club: Club; actor: string }) {
  const key = ["staff-pt-cash", actor, club.id].join(":");
  const [saved, setSaved] = useState(() => {
    try { return sessionStorage.getItem(key); } catch { return "invalid"; }
  });
  const [selected, setSelected] = useState<Staff | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const query = useQuery({
    queryKey: ["cashier-staff-pt", actor, club.id],
    retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always", gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_club_staff_payroll", { p_club_id: club.id }).abortSignal(signal);
      const result = data as unknown as { club_id: string; staff: Staff[] };
      if (error || result?.club_id !== club.id || !Array.isArray(result.staff)) throw new Error("payroll");
      return result.staff.filter(s => s.club_id === club.id && s.employment_type === "part_time");
    },
  });
  if (query.isError) return <Button variant="outline" onClick={() => query.refetch()}>Không đọc được lương. Tải lại</Button>;
  if (!query.data || query.isFetching) return <p>Đang đối chiếu lương…</p>;
  let retry: Intent | undefined;
  if (saved) {
    try { retry = JSON.parse(saved); } catch { /* Keep invalid recovery state closed. */ }
    if (!retry || retry.p_actor_id !== actor || retry.p_club_id !== club.id || !retry.p_request_id ||
      !positive(retry.p_expected_vnd) || !positive(retry.p_expected_minutes) ||
      !query.data.some(s => s.staff_id === retry?.p_staff_id)) {
      return <p role="alert">Không khớp yêu cầu đã lưu. Hãy đối chiếu chứng từ với chủ CLB trước khi chi tiếp.</p>;
    }
  }
  const current = query.data.find(s => s.staff_id === (retry?.p_staff_id ?? selected?.staff_id));
  const stale = selected && (!current || current.balance_vnd !== selected.balance_vnd || current.accrued_minutes !== selected.accrued_minutes);
  async function confirm(staff: Staff) {
    if (sending.current || (!retry && (stale || staff !== current))) return;
    sending.current = true;
    setBusy(true);
    setMessage("");
    const intent = retry ?? {
      p_request_id: crypto.randomUUID(), p_actor_id: actor, p_club_id: club.id,
      p_staff_id: staff.staff_id, p_expected_vnd: staff.balance_vnd, p_expected_minutes: staff.accrued_minutes,
    };
    try {
      if (sessionStorage.getItem(key) !== saved) throw new Error("storage changed");
      const pending = JSON.stringify(intent);
      sessionStorage.setItem(key, pending);
      setSaved(pending);
      const { data, error } = await (supabase.rpc as unknown as Confirm)("confirm_staff_pt_cash_v1", intent);
      if (error?.code === "42501" || error?.code === "P0001" || error?.code === "22023") {
        if (!retry) { sessionStorage.removeItem(key); setSaved(null); }
        setMessage("Không thể xác nhận. Kiểm tra quyền, số dư và chứng từ trước khi chi.");
      } else {
        if (error || !data?.payment_id || data.request_id !== intent.p_request_id || data.club_id !== club.id ||
          data.actor_id !== actor || data.staff_id !== staff.staff_id || data.payment_method !== "cash" ||
          data.amount_vnd !== intent.p_expected_vnd || data.minutes_paid !== intent.p_expected_minutes) throw new Error("receipt");
        sessionStorage.removeItem(key);
        setSaved(null);
        setReceipt(data);
      }
      setSelected(null);
      await query.refetch();
    } catch {
      setMessage("Chưa xác minh được chứng từ. Không giao tiền thêm. Tải lại trang và đối chiếu yêu cầu đã lưu.");
    } finally { sending.current = false; setBusy(false); }
  }
  const rows = query.data.filter(s => positive(s.balance_vnd) && positive(s.accrued_minutes));
  return <div className="space-y-3 text-sm">
    <p>Tiền mặt từ quỹ riêng ngoài két thu ngân. Ghi nhận toàn bộ số dư do máy chủ tính.</p>
    {message && <p role="alert">{message}</p>}
    {receipt && <p role="status" className="break-words">Đã ghi nhận {formatVND(receipt.amount_vnd)} · {query.data.find(s => s.staff_id === receipt.staff_id)?.full_name} · Mã chi {receipt.payment_id}</p>}
    {stale && !retry && <p role="alert">Số dư đã đổi. Chọn lại nhân viên.</p>}
    {current && (retry || (selected && !stale)) ? <div className="space-y-2 rounded-lg border p-3">
      <p>{club.name} · {current.full_name} · {retry?.p_expected_minutes ?? current.accrued_minutes} phút</p>
      <strong>{formatVND(retry?.p_expected_vnd ?? current.balance_vnd)}</strong>
      {retry && !busy && <p className="break-words">Yêu cầu {retry.p_request_id} chưa rõ kết quả. Thử lại có thể hoàn tất khoản chi ban đầu. Không giao tiền hai lần.</p>}
      <div className="flex flex-wrap gap-2">
        {!retry && <Button variant="outline" disabled={busy} onClick={() => setSelected(null)}>Hủy</Button>}
        <Button disabled={busy} onClick={() => confirm(current)}>{busy ? "Đang xác nhận…" : retry ? "Thử lại cùng yêu cầu" : "Xác nhận đã chi tiền mặt"}</Button>
      </div>
    </div> : rows.length ? rows.map(s => <div key={s.staff_id} className="flex flex-wrap items-center justify-between gap-2">
      <span>{s.full_name} · {s.accrued_minutes} phút · {formatVND(s.balance_vnd)}</span>
      <Button variant="outline" onClick={() => { setReceipt(null); setMessage(""); setSelected(s); }}>Kiểm tra khoản chi</Button>
    </div>) : <p>Không có số dư PT ngoài dealer cần chi.</p>}
    <Button variant="ghost" disabled={busy} onClick={() => query.refetch()}>Đọc lại số dư</Button>
  </div>;
}

export default function StaffPtCash({ clubs, actor }: { clubs: Club[]; actor: string }) {
  const [id, setId] = useState("");
  const club = clubs.find(c => c.id === id);
  return <section className="mb-4 space-y-3 rounded-xl border p-4" aria-label="Lương PT ngoài dealer">
    <h2 className="font-semibold">Lương PT ngoài dealer</h2>
    <select aria-label="CLB chi lương" className="w-full rounded-md border bg-background p-2" value={id} onChange={e => setId(e.target.value)}>
      <option value="">Chọn CLB để xem số dư</option>
      {clubs.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
    {club && <CashList key={actor + club.id} club={club} actor={actor} />}
  </section>;
}
