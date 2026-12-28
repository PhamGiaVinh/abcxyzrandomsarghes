import { useState } from "react";
import { z } from "zod";
import { loadFinalTourRevenue, type FinalTourRevenue } from "../finance/tourRevenueRead";

function TourFees({ tour }: { tour: string }) {
  const [result, setResult] = useState<FinalTourRevenue | "loading" | "failed" | null>(null);
  async function read() {
    setResult("loading");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      setResult(await loadFinalTourRevenue(supabase, tour));
    } catch {
      setResult("failed");
    }
  }
  const report = typeof result === "object" ? result : null;
  const row = report?.snapshot;
  return <>
    <button type="button" className="py-3 underline" disabled={result === "loading"} onClick={read}>
      {result === "loading" ? "Đang tra cứu…" : "Xem phí khi đóng đăng ký"}
    </button>
    {result === "failed" && <p>Không đọc được bản chốt. Kiểm tra quyền tài chính hoặc thử lại.</p>}
    {report && !row && <p>{report.status === "buy_open" ? "Giải còn mở đăng ký." :
      report.status === "closure_changed" ? "Mốc đóng đăng ký đã thay đổi." : "Chưa có bản chốt hợp lệ."}</p>}
    {row && <div>
      <p>{row.name} · Ngày giải {row.eventDay}</p>
      <p>Rake toàn giải · {row.rake?.toLocaleString("vi-VN")} ₫</p>
      <p>Phí dịch vụ toàn giải · {row.serviceFee?.toLocaleString("vi-VN")} ₫</p>
      <p>Ghi nhận lúc {report?.capturedAt}</p>
    </div>}
  </>;
}

export default function BotTours({ bot, sources }: { bot: string[]; sources: unknown }) {
  if (!bot.length) return null;
  const parsed = z.record(z.string().uuid(), z.string().uuid()).safeParse(sources);
  if (!parsed.success || Object.keys(parsed.data).length !== bot.length ||
      bot.some(id => !parsed.data[id])) return <p>Chưa có liên kết đăng ký với giải.</p>;
  const groups = new Map<string, string[]>();
  for (const id of bot) {
    const tour = parsed.data[id];
    if (!groups.has(tour)) groups.set(tour, []);
    groups.get(tour)!.push(id);
  }
  return <section className="space-y-2 break-words">
    <h4 className="font-semibold">Đối chiếu giải có đăng ký qua bot</h4>
    <p>Phí tra cứu theo bản chốt toàn giải, có thể gồm nhiều ngày và mọi kênh. Chưa xác định phần đóng góp riêng của AI.</p>
    {Array.from(groups, ([tour, ids]) => <details key={tour}>
      <summary className="cursor-pointer break-all">Giải {tour} · {ids.length} lượt qua bot</summary>
      {ids.map(id => <p className="break-all" key={id}>Đăng ký {id}</p>)}
      <TourFees tour={tour} />
    </details>)}
  </section>;
}
