import { PrivateCampaign } from "./CampaignReviewPrivate";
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
        if (active) setError("Không mở được bản duyệt. Kiểm tra quyền duyệt, lịch gửi và kênh nhận.");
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

const decision = review.extend({
  approved: z.boolean(), decided: z.string().datetime({offset:true}), reviewer: z.string().uuid(),
});
const historyPage = z.object({
  club: z.string().uuid(), more: z.boolean(), items: z.array(decision).max(10),
});

export function CampaignReviewHistory({club}: {club: string}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Lịch sử phê duyệt</Button>
    {open && <HistoryDialog key={club} club={club} close={() => setOpen(false)} />}
  </>;
}

function HistoryDialog({club, close}: {club:string; close:()=>void}) {
  const [cursors,setCursors] = useState<string[]>([]);
  const [page,setPage] = useState<z.infer<typeof historyPage>>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setPage(undefined);
    setFailed(false);
    async function load() {
      try {
        const {data,error} = await supabase.rpc("assistant_campaign_history" as never,
          {p_club:club, p_before:cursors.at(-1) ?? null} as never);
        const result = historyPage.parse(data);
        if (error || result.club !== club || (result.more && result.items.length !== 10) ||
          result.items.some((r) => r.club_id !== club || r.snapshot.club !== club ||
            r.post_id !== r.snapshot.post || !Object.keys(r.snapshot.targets).length)) throw Error();
        if (active) setPage(result);
      } catch {
        if (active) setFailed(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [club,cursors]);

  return <Dialog open onOpenChange={(value) => { if (!value) close(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto break-words">
      <DialogHeader>
        <DialogTitle>Lịch sử phê duyệt</DialogTitle>
        <DialogDescription>Quyết định phê duyệt theo từng phiên bản. Kiểm tra trạng thái gửi trong danh sách bài đăng.</DialogDescription>
      </DialogHeader>
      {failed ? <p role="alert">Không tải được lịch sử. Kiểm tra quyền chủ CLB và thử lại.</p>
        : !page ? <p>Đang tải lịch sử…</p>
        : page.items.length === 0 ? <p>Chưa có quyết định.</p>
        : page.items.map((r) => <details key={r.id} className="border-b pb-3 text-sm">
          <summary className="cursor-pointer">
            <strong>{r.approved ? "Đã duyệt" : "Từ chối"}</strong> · {fmt(r.decided)}
            <span className="block truncate">{r.snapshot.title || r.snapshot.body}</span>
          </summary>
          <div className="mt-3 space-y-2">
            {r.snapshot.title && <p className="font-semibold">{r.snapshot.title}</p>}
            <p className="whitespace-pre-wrap">{r.snapshot.body}</p>
            <p>{r.snapshot.hashtags.join(" ")}</p>
            {r.snapshot.media.map((url,i) => <p className="break-all" key={i}>{url}</p>)}
            {Object.entries(r.snapshot.targets).map(([channel,target]) =>
              <p key={channel}><strong>{channel}</strong> · {target}</p>)}
            {r.approved && r.snapshot.targets.telegram && r.snapshot.media.length===0 &&
              <PrivateCampaign club={club} review={r.id} body={r.snapshot.body} schedule={fmt(r.send_at)}/>}
            <p>Lịch đề xuất {fmt(r.send_at)}</p>
            <p>Phiên bản {fmt(r.revision)} · Hạn duyệt {fmt(r.expires_at)}</p>
            <div className="space-y-1 break-all text-xs text-muted-foreground">
              <p>Nguồn {r.snapshot.source} · Người tạo {r.snapshot.creator ?? "Hệ thống"}</p>
              <p>Người quyết định {r.reviewer}</p>
              <p>Mã bài {r.post_id}</p>
              <p>Mã duyệt {r.id}</p>
            </div>
          </div>
        </details>)}
      <div className="flex justify-between">
        {cursors.length > 0 && <Button variant="outline" onClick={() => setCursors(cursors.slice(0,-1))}>Mới hơn</Button>}
        {failed && <Button onClick={() => setCursors([...cursors])}>Thử lại</Button>}
        {page?.more && <Button onClick={() => setCursors([...cursors,page.items[page.items.length-1].id])}>Cũ hơn</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
