import { useRef, useState } from "react";
import { z } from "zod";

const verdict = z.enum(["incorrect","incomplete","correct"]);
type Verdict = z.infer<typeof verdict>;
const labels = {incorrect:"Sai thông tin", incomplete:"Thiếu thông tin", correct:"Đúng thông tin"};
const result = z.object({
  event:z.string(), club:z.string(), locale:z.string(),
  articles:z.array(z.object({id:z.string(),version:z.number().int().positive(),answer:z.string().min(1)})).min(1),
  verdict:verdict.nullable(), reviewedAt:z.string().datetime({offset:true}).nullable(),
});

export default function AnswerReview({club,ids}:{club:string;ids:string[]}) {
  const [event,setEvent]=useState("");
  const [value,setValue]=useState<z.infer<typeof result>>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const lock=useRef(false);
  async function request(id:string,choice:Verdict|null) {
    if(lock.current || !ids.includes(id))return;
    if(choice && (!value || value.event!==id || value.verdict ||
      !window.confirm("Lưu kết luận “"+labels[choice]+"” cho "+id+"? Không thể ghi đè kết luận đã lưu.")))return;
    lock.current=true;
    setBusy(true);
    setFailed(false);
    setValue(undefined);
    try {
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error}=await supabase.rpc("assistant_review_answer" as never,
        {p_club:club,p_event:id,p_verdict:choice} as never);
      const next=result.parse(data);
      if(error || next.club!==club || next.event!==id || (!!next.verdict!==!!next.reviewedAt) ||
        (choice && next.verdict!==choice))throw Error();
      setValue(next);
    } catch {setFailed(true);}
    finally {lock.current=false;setBusy(false);}
  }
  if(!ids.length)return null;
  return <section className="space-y-2 border-t border-white/10 pt-3">
    <label className="block">Kiểm tra nội dung nguồn
      <select className="block min-h-11 w-full rounded-lg bg-slate-900 px-2" disabled={busy} value={event}
        onChange={e=>{
          const id=e.target.value;
          setEvent(id);
          if(id)void request(id,null);
        }}>
        <option value="" disabled>Chọn mã câu trả lời</option>
        {ids.map(id=><option key={id} value={id}>{id}</option>)}
      </select>
    </label>
    {busy && <p>Đang kiểm tra…</p>}
    {failed && <p role="alert">Chưa xác minh được kết quả. <button onClick={()=>request(event,null)}>Tải lại kết luận</button></p>}
    {value && <>
      {value.articles.map((a,i)=><div key={i} className="break-words rounded-lg bg-white/5 p-3">
        <strong>{a.id} · Bản {a.version} · {value.locale}</strong>
        <p className="whitespace-pre-wrap">{a.answer}</p>
      </div>)}
      {value.verdict ? <p role="status">Kết luận đã lưu · {labels[value.verdict]}</p> :
        <><p>Chỉ đánh giá nội dung tài liệu. Kết luận lưu riêng và không sửa bài.</p>
          <div className="flex flex-wrap gap-2">{verdict.options.map(v=>
            <button key={v} type="button" className="min-h-11 rounded-lg border px-3" onClick={()=>request(event,v)}>{labels[v]}</button>)}</div></>}
    </>}
  </section>;
}
