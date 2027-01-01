import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatVND } from "@/lib/format";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

type Line = {
  line_id: string; name: string; qty: number; refund_id: string;
  refund_vnd: number; waste_cost: number; ingredients: { ingredient_id: string; qty: number }[];
};
type ReadWaste = (name: "fnb_order_waste_v1", args: {p_club_id: string; p_order_id: string}) =>
  Promise<{data: {club_id: string; order_id: string; lines: Line[]} | null; error: unknown}>;

const text = (s: unknown) => typeof s === "string" && !!s.trim();
function valid(lines: Line[]) {
  return Array.isArray(lines) && lines.every(l => l && text(l.line_id) && text(l.name) && text(l.refund_id)
    && Number.isSafeInteger(l.qty) && l.qty > 0 && Number.isSafeInteger(l.refund_vnd) && l.refund_vnd > 0
    && Number.isFinite(l.waste_cost) && l.waste_cost >= 0 && Array.isArray(l.ingredients)
    && l.ingredients.every(i => i && text(i.ingredient_id) && Number.isFinite(i.qty) && i.qty > 0))
    && new Set(lines.map(l => l.line_id)).size === lines.length
    && new Set(lines.map(l => l.refund_id)).size === lines.length;
}

export function OrderWaste({clubId, orderId, ingredientName}: {
  clubId: string; orderId: string; ingredientName: (id: string) => string;
}) {
  const [result, setResult] = useState<Line[] | "error" | null>(null);
  useEffect(() => {
    let active = true;
    setResult(null);
    void (async () => {
      try {
        const {data, error} = await observeTrackerContextRead((supabase.rpc as unknown as ReadWaste)(
          "fnb_order_waste_v1", {p_club_id: clubId, p_order_id: orderId},
        ));
        if (error || data?.club_id !== clubId || data.order_id !== orderId || !valid(data.lines)) {
          throw new Error("unverified");
        }
        if (active) setResult(data.lines);
      } catch {
        if (active) setResult("error");
      }
    })();
    return () => { active = false; };
  }, [clubId, orderId]);
  if (!result) return <p role="status">Đang tra hao hụt…</p>;
  if (result === "error") return <p role="alert">Chưa xác minh được hao hụt. Hãy tra lại bằng tài khoản chủ CLB.</p>;
  if (!result.length) return null;
  return <section className="space-y-2 rounded-md border p-3 text-sm">
    <h3 className="font-semibold">Hao hụt món đã làm</h3>
    <p>Đã xuất khi thu tiền. Không nhập lại hoặc trừ kho lần nữa.</p>
    {result.map(line => <div key={line.line_id} className="space-y-1 break-words border-t pt-2">
      <strong>{line.qty}× {line.name}</strong>
      {line.ingredients.map(i => <p key={i.ingredient_id}>
        {ingredientName(i.ingredient_id)} · {i.qty.toLocaleString("vi-VN",{maximumFractionDigits:12})}
      </p>)}
      <p>Giá vốn hao hụt {formatVND(line.waste_cost)}</p>
      <p>Số tiền theo phiếu hoàn {formatVND(line.refund_vnd)}</p>
      <p>Mã khoản hoàn <span className="select-all break-all font-mono">{line.refund_id}</span></p>
    </div>)}
  </section>;
}
