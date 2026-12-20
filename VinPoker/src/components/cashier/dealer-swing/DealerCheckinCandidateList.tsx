import { Button } from "@/components/ui/button";
import { Check } from "lucide-react";
import type { CheckinCandidate, CheckinCandidateStatus } from "@/lib/dealerCheckinCandidates";

const groups: { status: CheckinCandidateStatus; title: string; selectable: boolean }[] = [
  { status: "already_checked_in", title: "Đã có ca đang mở", selectable: false },
  { status: "ambiguous", title: "Dữ liệu ca cần đối soát", selectable: false },
  { status: "previously_checked_out", title: "Check-in lại · ca trước đã đóng", selectable: true },
  { status: "new", title: "Check-in mới", selectable: true },
];

export function DealerCheckinCandidateList({ candidates, selectedIds, onSelection, loading, error, busy, onRetry }: {
  candidates: CheckinCandidate[];
  selectedIds: string[];
  onSelection: (ids: string[]) => void;
  loading: boolean;
  error: string | null;
  busy: boolean;
  onRetry: () => void;
}) {
  const selectableIds = candidates.filter((d) => d.checkinStatus === "new" || d.checkinStatus === "previously_checked_out").map((d) => d.id);
  const selected = new Set(selectedIds);
  const blocked = loading || !!error || busy;
  return <>
    {error && <div role="alert" className="text-sm text-warning">
      {error}
      <Button variant="outline" size="sm" disabled={loading || busy} onClick={onRetry}>Tải lại trạng thái ca</Button>
    </div>}
    <div aria-busy={loading} className="max-h-72 overflow-y-auto space-y-2 border border-border p-2 rounded">
      {loading || error ? <p role="status" className="text-xs text-muted-foreground py-4">
        {loading ? "Đang xác minh trạng thái ca…" : "Chưa xác minh được danh sách."}
      </p> : candidates.length === 0 ? <p role="status" className="text-xs text-muted-foreground py-4">
        Không có dealer phù hợp trong CLB đã chọn.
      </p> : groups.map((group) => {
        const rows = candidates.filter((d) => d.checkinStatus === group.status);
        if (!rows.length) return null;
        return <section key={group.status} aria-label={group.title}>
          <h3 className="text-xs font-semibold text-muted-foreground">{group.title} · {rows.length}</h3>
          {rows.map((d) => <label key={d.id} className="flex items-center gap-2 rounded border border-border p-2 text-xs">
            <span className="relative h-4 w-4 shrink-0">
              <input type="checkbox" role="checkbox" aria-label={d.full_name}
                className="block h-4 w-4 appearance-none rounded-sm border border-primary checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 forced-colors:appearance-auto"
                disabled={blocked || !group.selectable}
                checked={group.selectable && selected.has(d.id)}
                onChange={(event) => {
                  if (blocked || !group.selectable) return;
                  onSelection(event.target.checked ? [...new Set([...selectedIds, d.id])] : selectedIds.filter((id) => id !== d.id));
                }} />
              {group.selectable && selected.has(d.id) && (
                <Check aria-hidden="true" className="pointer-events-none absolute inset-0 h-4 w-4 text-primary-foreground forced-colors:hidden" />
              )}
            </span>
            <span className="font-semibold">{d.full_name}</span><span className="text-muted-foreground">{d.tier}</span>
          </label>)}
        </section>;
      })}
    </div>
    <p className="text-xs text-muted-foreground">Trạng thái chỉ để đối chiếu; máy chủ kiểm tra lại ca và ngày vận hành khi gửi.</p>
    <div className="flex items-center justify-between text-xs">
      <span className="text-muted-foreground">Đã chọn: {selectedIds.length}</span>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" disabled={blocked || selectableIds.length === 0} onClick={() => onSelection(selectableIds)}>Chọn tất cả</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onSelection([])}>Bỏ chọn</Button>
      </div>
    </div>
  </>;
}
