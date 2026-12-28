import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const review = z.object({
  id: z.string().uuid(), club_id: z.string().uuid(), post_id: z.string().uuid(),
  revision: z.string(), send_at: z.string(), expires_at: z.string(),
  snapshot: z.object({
    post: z.string(), club: z.string(), title: z.string().nullable(), body: z.string(),
    creator: z.string().nullable(), source: z.string(), media: z.array(z.string()),
    hashtags: z.array(z.string()), targets: z.record(z.string(), z.string()),
  }),
});
type Props = { club: string; post: string; when: string | null; close: () => void; refresh: () => void };
const fmt = (v: string) => new Date(v).toLocaleString("vi-VN", { timeZoneName: "short" });

export function CampaignReview({ club, post, when, close, refresh }: Props) {
  const [item, setItem] = useState<z.infer<typeof review>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setItem(undefined);
    setError("");
    async function load() {
      try {
        const result = await supabase.rpc("assistant_campaign_preview" as never,
          {p_club: club, p_post: post, p_when: when} as never);
        const v = review.parse(result.data);
        if (result.error || v.club_id !== club || v.post_id !== post || v.snapshot.club !== club ||
          v.snapshot.post !== post || !Object.keys(v.snapshot.targets).length) throw Error();
        if (active) setItem(v);
      } catch {
        if (active) setError("Không mở được bản duyệt. Kiểm tra quyền chủ CLB, lịch gửi và kênh nhận.");
      }
    }
    void load();
    return () => { active = false; };
  }, [club, post, when]);

  async function decide(accept: boolean) {
    if (!item || busy || item.club_id !== club || item.post_id !== post) return;
    setBusy(true);
    try {
      const {data, error} = await supabase.rpc("assistant_campaign_decide" as never,
        {p_club: club, p_review: item.id, p_accept: accept} as never);
      const value = data as unknown as {status?: string; approved?: boolean};
      if (error || !(value?.status === (accept ? "ok" : "rejected") ||
        (value?.status === "recorded" && value.approved === accept))) throw Error();
      close();
      refresh();
    } catch {
      setError("Chưa xác nhận được kết quả. Tải lại danh sách và kiểm tra lịch trước khi duyệt lại.");
      setItem(undefined);
    } finally { setBusy(false); }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto break-words">
      <DialogHeader>
        <DialogTitle>Duyệt bài tự động</DialogTitle>
        <DialogDescription>Kiểm tra nội dung và đích nhận. Duyệt sẽ xếp lịch gửi cho các kênh dưới đây.</DialogDescription>
      </DialogHeader>
      {error ? <p role="alert">{error}</p> : !item ? <p>Đang tải bản duyệt…</p> : <>
        <p className="text-sm">CLB {club} · {item.snapshot.source} · {item.snapshot.creator ?? "Hệ thống"}</p>
        <p className="font-semibold">{item.snapshot.title}</p>
        <p className="whitespace-pre-wrap">{item.snapshot.body}</p>
        <p>{item.snapshot.hashtags.join(" ")}</p>
        {item.snapshot.media.map((media, i) => <p className="break-all text-sm" key={i}>{media}</p>)}
        {Object.entries(item.snapshot.targets).map(([channel, target]) =>
          <p key={channel}><strong>{channel}</strong> · {target}</p>)}
        <p>{when ? "Gửi lúc " + fmt(item.send_at) : "Gửi ở lượt xử lý tiếp theo sau khi duyệt"}</p>
        <p className="text-sm">Phiên bản {fmt(item.revision)} · Hạn duyệt {fmt(item.expires_at)}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="outline" onClick={() => decide(false)}>Từ chối bản này</Button>
          <Button disabled={busy} onClick={() => decide(true)}>Duyệt và xếp lịch</Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
