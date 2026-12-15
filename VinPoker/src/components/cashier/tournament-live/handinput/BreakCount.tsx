import {useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import type {StandaloneHandInput} from "./useStandaloneHandInput";

export function BreakCount({hook}:{hook:StandaloneHandInput}){
  const [values,set]=useState<Record<number,string>>({});
  const [reason,explain]=useState("");
  const [message,notify]=useState("");
  const [busy,lock]=useState(false);
  const current=useRef(true);
  const inFlight=useRef(false);
  useEffect(()=>{current.current=true;return ()=>{current.current=false}},[]);
  const table=hook.availableTables.find(t=>t.id===hook.tableId);
  const rows=hook.players.map(p=>({
    seat:p.seat_number,player:p.player_id,entry:p.entry_number,old_stack:p.starting_stack,
    new_stack:Number(values[p.seat_number]??p.starting_stack)
  }));
  const changed=rows.filter(r=>r.old_stack!==r.new_stack);
  const valid=changed.length>0 && changed.every(r=>Number.isSafeInteger(r.new_stack)&&r.new_stack>0&&r.new_stack<=2147483647);
  const total=rows.reduce((n,r)=>n+r.old_stack,0);
  const count=rows.reduce((n,r)=>n+r.new_stack,0);
  const fmt=(n:number)=>n.toLocaleString("vi");
  async function submit(){
    if(inFlight.current||!valid||!reason.trim()||!table?.tableSessionId||!table.controlEpoch||!hook.tournamentTableId||hook.handStarted||hook.orphanHand||hook.isReadOnly)return;
    const key="break-count:"+hook.recountScope;
    inFlight.current=true;
    lock(true);
    try{
      const raw=sessionStorage.getItem(key);
      const body=raw?JSON.parse(raw):{
        p_tournament:hook.tournamentId,p_table:hook.tournamentTableId,p_session:table.tableSessionId,p_epoch:table.controlEpoch,
        p_counts:changed,p_reason:reason.trim(),p_request:crypto.randomUUID()
      };
      if(raw && (JSON.stringify(body.p_counts)!==JSON.stringify(changed)||body.p_reason!==reason.trim())){
        notify("Còn yêu cầu cũ chưa rõ kết quả. Tải lại bàn để đối chiếu trước khi sửa tiếp.");return;
      }
      sessionStorage.setItem(key,JSON.stringify(body));
      const {data,error}=await supabase.rpc("variance_recount" as never,body as never);
      if(!current.current)return;
      if(error||!data||(data as {request:string}).request!==body.p_request){
        if(error && ["P0001","P0002","P0003"].includes(error.code)&&!raw){
          sessionStorage.removeItem(key);
          notify("Máy chủ từ chối. Kiểm tra phiên bàn, số chip và quyền trước khi đếm lại.");return;
        }
        throw new Error();
      }
      sessionStorage.removeItem(key);
      notify("Đã xác nhận · Đang tải lại bàn");
      await hook.handleTableChange(hook.tableId);
    }catch{if(current.current)notify("Chưa xác minh. Thử lại cùng yêu cầu để tránh ghi hai lần.")}
    finally{inFlight.current=false;if(current.current)lock(false)}
  }
  return <details className="rounded-xl border p-3">
    <summary className="cursor-pointer py-3 font-bold">Kiểm đếm chip · {hook.tableName}</summary>
    <fieldset disabled={busy||hook.submitting||hook.isReadOnly} className="grid gap-2">
      {rows.map(r=><label key={r.seat} className="grid grid-cols-[1fr_auto_35%] items-center gap-2">
        G{r.seat} · {hook.playerName(r.player)}<span>{fmt(r.old_stack)}</span>
        <input inputMode="numeric" className="min-h-12 min-w-0 rounded border bg-background p-2" value={values[r.seat]??r.old_stack}
          onChange={e=>set({...values,[r.seat]:e.target.value.replace(/\D/g,"")})}/>
      </label>)}
      <b>{fmt(total)} → {fmt(count)} · Δ {fmt(count-total)}</b>
      <input placeholder="Lý do điều chỉnh" className="min-h-12 rounded border bg-background px-2" maxLength={500} value={reason} onChange={e=>explain(e.target.value)}/>
      <button type="button" disabled={!valid||!reason.trim()} className="min-h-12 rounded bg-primary text-primary-foreground disabled:opacity-40" onClick={submit}>Xác nhận điều chỉnh {changed.length} ghế</button>
    </fieldset>
    <p role="status">{message}</p>
  </details>
}
