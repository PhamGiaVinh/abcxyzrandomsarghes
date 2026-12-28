import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const time = z.string().datetime({ offset: true });
const row = z.object({
  attempt_id: z.string().uuid(), post_id: z.string().uuid(),
  channel: z.enum(["telegram", "facebook"]), target: z.string().min(1),
  attempted_at: time, followup_at: time.nullable(), ready: z.boolean(),
  reported: z.string().nullable(), receipt: z.string().nullable(), sent_at: time.nullable(),
  actor: z.string().uuid().nullable(), checked_at: time.nullable(),
  outcome: z.enum(["published", "partial", "absent"]).nullable(),
  evidence_ref: z.string().nullable(),
});
const page = z.object({club: z.string().uuid(), history: z.boolean(), more: z.boolean(), items: row.array().max(10)});
const labels = {published: "Đã đăng đầy đủ", partial: "Chỉ đăng một phần", absent: "Không tìm thấy bài"};
const format = (value:string) => new Date(value).toLocaleString("vi-VN",{timeZoneName:"short"});

export function CampaignDelivery({club}:{club:string}) {
  const [open,setOpen] = useState(false);
  return <>
    <Button size="sm" variant="outline" onClick={()=>setOpen(true)}>Đối soát gửi bài</Button>
    {open && <DeliveryDialog key={club} club={club} close={()=>setOpen(false)} />}
  </>;
}

function DeliveryDialog({club,close}:{club:string;close:()=>void}) {
  const [history,setHistory] = useState(false);
  const [cursors,setCursors] = useState<string[]>([]);
  const [data,setData] = useState<z.infer<typeof page>>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  function change(past:boolean, ids:string[]) {
    setData(undefined);
    setError("");
    setNotice("");
    setHistory(past);
    setCursors(ids);
  }
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const response = await supabase.rpc("assistant_campaign_delivery_list" as never,
          {p_club:club,p_history:history,p_before:cursors.at(-1) ?? null} as never);
        const result=page.parse(response.data);
        if(response.error || result.club!==club || result.history!==history ||
          (result.more && result.items.length!==10) || result.items.some(item =>
            !!item.outcome!==history || !!item.checked_at!==history || !!item.evidence_ref!==history || !!item.actor!==history
          )) throw Error();
        if(active) setData(result);
      } catch {
        if(active) setError("Không tải được danh sách. Kiểm tra quyền chủ CLB và tải lại.");
      }
    }
    void load();
    return ()=>{active=false;};
  },[club,history,cursors]);

  async function save(id:string,outcome:string,evidence:string) {
    if(busy || history) return;
    setBusy(true);
    try {
      const result=await supabase.rpc("assistant_campaign_review_delivery" as never,
        {p_club:club,p_attempt:id,p_outcome:outcome,p_evidence:evidence} as never);
      if(result.error || result.data!==true) throw Error();
      change(false,[]);
      setNotice("Đã ghi nhận kết quả. Xem mục Đã đối soát để kiểm tra.");
    } catch {
      setNotice("");
      setData(undefined);
      setError("Chưa xác nhận được kết quả. Kiểm tra mục Đã đối soát trước khi thử lại.");
    } finally {setBusy(false);}
  }

  return <Dialog open onOpenChange={(show)=>{if(!show && !busy)close();}}>
    <DialogContent className="max-h-[85vh] overflow-y-auto break-words">
      <DialogHeader>
        <DialogTitle>Đối soát gửi bài</DialogTitle>
        <DialogDescription>Kiểm tra trực tiếp trên kênh. Ghi nhận kết quả không gửi lại bài và không thay đổi biên nhận của kênh.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} variant={history?"outline":"default"} onClick={()=>change(false,[])}>Cần kiểm tra</Button>
        <Button disabled={busy} variant={history?"default":"outline"} onClick={()=>change(true,[])}>Đã đối soát</Button>
        <Button disabled={busy} variant="ghost" onClick={()=>change(history,[])}>Tải lại</Button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error ? <p role="alert">{error}</p> : !data ? <p>Đang tải…</p> :
        !data.items.length ? <p>{history?"Chưa có kết quả đối soát.":"Không có lần gửi cần kiểm tra."}</p> :
        data.items.map(item=><article className="space-y-2 border-b pb-4 text-sm" key={item.attempt_id}>
          <p><strong>{item.channel}</strong> · {item.target}</p>
          <p className="break-all">Mã bài {item.post_id}</p>
          <p>Bắt đầu {format(item.attempted_at)}</p>
          {item.followup_at && <p>Bắt đầu xử lý phần bổ sung lúc {format(item.followup_at)}</p>}
          <p>Trạng thái hệ thống · {item.reported ?? "Chưa có phản hồi"}</p>
          {item.receipt && <p className="break-all">Biên nhận {item.receipt}</p>}
          {item.outcome ? <>
            <strong>{labels[item.outcome]}</strong>
            <p>Mã bằng chứng {item.evidence_ref}</p>
            <p className="break-all">{item.actor} · {format(item.checked_at!)}</p>
            {item.reported==="sent" && item.outcome!=="published" && <p role="alert">Biên nhận khác với kết quả đối soát. Kiểm tra lại trên kênh.</p>}
          </> : item.ready ? <Finding busy={busy} save={(value,ref)=>save(item.attempt_id,value,ref)} /> :
            <p>Chờ 5 phút từ lần gửi gần nhất rồi tải lại.</p>}
        </article>)}
      <div className="flex justify-between">
        {!!cursors.length && <Button disabled={busy} variant="outline" onClick={()=>change(history,cursors.slice(0,-1))}>Mới hơn</Button>}
        {data?.more && <Button disabled={busy} onClick={()=>change(history,[...cursors,data.items[9].attempt_id])}>Cũ hơn</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}

function Finding({busy,save}:{busy:boolean;save:(value:string,ref:string)=>void}) {
  const [choice,setChoice]=useState("");
  const [ref,setRef]=useState("");
  return <div className="space-y-2">
    <select aria-label="Kết quả kiểm tra" className="w-full rounded-md border bg-background p-2"
      disabled={busy} value={choice} onChange={e=>setChoice(e.target.value)}>
      <option value="">Chọn kết quả kiểm tra</option>
      {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select>
    <Input aria-label="Mã bằng chứng" placeholder="Mã bằng chứng nội bộ" maxLength={80} value={ref} disabled={busy} onChange={e=>setRef(e.target.value)}/>
    <p className="text-xs text-muted-foreground">Chỉ nhập mã tham chiếu 3–80 ký tự. Kết quả đã ghi không thể sửa.</p>
    <Button disabled={busy || !choice || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{2,79}$/.test(ref)}
      onClick={()=>save(choice,ref)}>Ghi nhận kết quả</Button>
  </div>;
}
