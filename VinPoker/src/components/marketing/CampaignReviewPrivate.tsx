import {useState} from "react";
import {z} from "zod";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";

const preview = z.object({
  batch:z.string().uuid(), body:z.string().min(1), recipients:z.number().int().positive(),
});
const labels = {
  queued:"Đang chờ", suppressed:"Đã loại khỏi lượt gửi", sending:"Chờ xác minh kết quả",
  accepted:"Telegram đã nhận", failed:"Gửi thất bại", unknown:"Chưa rõ kết quả",
};
const history = z.array(z.object({
  binding:z.string().uuid(), revision:z.number().int().positive(),
  state:z.enum(["queued","suppressed","sending","accepted","failed","unknown"]),
})).min(1).max(50);
type Props = {club:string; review:string; body:string; schedule:string};

export function PrivateCampaign(props:Props) {
  let bot:unknown;
  try {
    bot=JSON.parse(import.meta.env.VITE_ASSISTANT_PRIVATE_BOT_IDS || "{}")[props.club];
  } catch { return null; }
  if(typeof bot!=="number" || !Number.isSafeInteger(bot) || bot<=0) return null;
  return <Panel key={[props.club,props.review,bot].join(":")} {...props} bot={bot}/>;
}

function Panel({club,review,body,schedule,bot}:Props & {bot:number}) {
  const [batch,setBatch]=useState<z.infer<typeof preview>>();
  const [rows,setRows]=useState<z.infer<typeof history>>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function rpc(name:string,args:Record<string,unknown>){
    const result=await supabase.rpc(name as never,{p_club:club,...args} as never);
    if(result.error) throw Error();
    return result.data as unknown;
  }
  async function run(action:"preview"|"approve"|"refresh"|"more"){
    setBusy(true);
    setError(false);
    try {
      const item=action==="preview" ? preview.parse(await rpc("assistant_private_preview",{
        p_review:review,p_bot:bot,
      })) : batch;
      if(!item || item.body!==body) throw Error();
      if(action==="approve" && await rpc("assistant_private_approve",{p_batch:item.batch})!==true) throw Error();
      const more=action==="more";
      const raw=await rpc("assistant_private_history",{
        p_batch:item.batch,p_after:more?rows[rows.length-1].binding:null,
      });
      const next=raw===null && action==="preview" ? [] : history.parse(raw);
      const list=more?[...rows,...next]:next;
      if(new Set(list.map(row=>row.binding)).size!==list.length || list.length>item.recipients) throw Error();
      setBatch(item);
      setRows(list);
    } catch {
      setBatch(undefined);
      setRows([]);
      setError(true);
    } finally { setBusy(false); }
  }
  return <section className="space-y-2 border-t pt-3">
    <h4 className="font-semibold">Tin riêng Telegram</h4>
    {error && <p role="alert">Chưa xác minh được trạng thái. Mở lại bản xem trước để kiểm tra.</p>}
    {!batch ? <Button disabled={busy} variant="outline" onClick={()=>run("preview")}>Xem trước tin riêng</Button> : <>
      <p>Bot {bot} · {batch.recipients} tài khoản đã đồng ý</p>
      <p>Lịch dự kiến {schedule}</p>
      <p className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3">{batch.body}</p>
      {!rows.length ? <>
        <p>Chỉ gửi nội dung trên. Hệ thống kiểm tra lại quyền nhận tin trước mỗi lượt gửi.</p>
        <Button disabled={busy} onClick={()=>run("approve")}>Duyệt gửi tin riêng</Button>
        <Button disabled={busy} variant="ghost" onClick={()=>setBatch(undefined)}>Đóng xem trước</Button>
      </> : <>
        <p role="status">Đã duyệt · {rows.length}/{batch.recipients} bản ghi</p>
        <Button disabled={busy} variant="outline" onClick={()=>run("refresh")}>Cập nhật kết quả</Button>
        <ul className="max-h-60 space-y-2 overflow-auto">
          {rows.map(row=><li key={row.binding} className="break-all">
            {labels[row.state]} · Đồng ý bản {row.revision}
            <p className="font-mono text-xs">{row.binding}</p>
          </li>)}
        </ul>
        {rows.length<batch.recipients && <Button disabled={busy} onClick={()=>run("more")}>Xem thêm người nhận</Button>}
      </>}
    </>}
  </section>;
}
