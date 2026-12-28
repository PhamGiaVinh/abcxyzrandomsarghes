import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { SaveRunArgs } from "@/lib/shiftPlanner/savePayload";
import { Button } from "@/components/ui/button";

const version = z.object({
  club_id: z.string().uuid(), work_date: z.string(), revision: z.number().int().nonnegative(),
});
const receipt=z.object({proposal_id:z.string().uuid(),run_id:z.string().uuid(),publisher:z.string().uuid(),
  published_at:z.string().datetime({offset:true})});
const proposal = version.extend({
  publication:receipt.nullish(),can_publish:z.boolean().optional(),
  can_review:z.boolean().optional(),
  review:z.object({proposal_id:z.string().uuid(),decision:z.enum(["approved","rejected"]),reviewer:z.string().uuid()}).nullish(),
  id: z.string().uuid(), actor: z.string().uuid(), solver: z.string(), zone: z.string(),
  created_at: z.string().datetime({offset:true}),
  roster: z.array(z.object({
    id: z.string().uuid(), full_name: z.string(), label: z.string(), role: z.enum(["Dealer","Lead"]),
    starts: z.string().datetime({offset:true}), ends: z.string().datetime({offset:true}),
  })).min(1),
});
type Props = {payload: SaveRunArgs; disabled: boolean; onPublished?:()=>void};
export function ShiftProposal(props: Props) {
  return <Panel key={props.payload.p_club_id + props.payload.p_work_date} {...props} />;
}

function Panel({payload,disabled,onPublished}:Props) {
  const {p_club_id:club,p_work_date:day}=payload;
  const [open,setOpen]=useState(false);
  const [current,setCurrent]=useState<z.infer<typeof proposal> | null>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const lock=useRef(false);
  const [submitted,setSubmitted]=useState("");
  const refresh=useRef(onPublished);
  refresh.current=onPublished;
  const recovering=useRef(false);
  const signature=JSON.stringify(payload);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    async function load(){
      try {
        const {data,error}=await supabase.rpc("assistant_shift_review_state" as never,{p_club:club,p_day:day} as never);
        const v=version.parse(data);
        if(error || v.club_id!==club || v.work_date!==day)throw Error();
        const value=v.revision===0?null:proposal.parse(data);
        if(value)new Intl.DateTimeFormat("vi-VN",{timeZone:value.zone});
        if(value?.publication && (value.publication.proposal_id!==value.id ||
          value.publication.publisher!==value.review?.reviewer || value.review.decision!=="approved"))throw Error();
        if(active){
          setCurrent(value);
          if(recovering.current){recovering.current=false;refresh.current?.();}
        }
      } catch {
        if(active)setError("Không tải được đề xuất. Kiểm tra quyền xếp lịch và múi giờ CLB.");
      }
    }
    void load();
    return ()=>{active=false;};
  },[open,club,day,reload]);

  async function review(decision:"approved"|"rejected"){
    if(!current?.can_review || current.review || lock.current || disabled)return;
    lock.current=true;
    setBusy(true);
    try{
      const {data,error}=await supabase.rpc("assistant_review_shifts" as never,{
        p_club:club,p_day:day,p_id:current.id,p_revision:current.revision,p_decision:decision,
      } as never);
      const next=proposal.parse(data);
      if(error || next.club_id!==club || next.work_date!==day || next.id!==current.id ||
        next.revision!==current.revision || next.review?.proposal_id!==current.id ||
        next.review.decision!==decision)throw Error();
      setCurrent(next);
    }catch{
      setCurrent(undefined);
      setError("Chưa xác minh được quyết định. Tải lại để kiểm tra phiên bản và quyền duyệt.");
    }finally{lock.current=false;setBusy(false);}
  }

  async function publish(){
    if(!current?.can_publish || current.publication || current.review?.decision!=="approved" ||
      current.review.proposal_id!==current.id || disabled || lock.current)return;
    if(!window.confirm("Công bố bản "+current.revision+" ngày "+day+" gồm "+current.roster.length+" ca?"))return;
    lock.current=true;
    setBusy(true);
    try{
      const {data,error}=await supabase.rpc("assistant_publish_shifts" as never,{
        p_club_id:club,p_work_date:day,p_id:current.id,p_revision:current.revision,
      } as never);
      const publication=receipt.parse(data);
      if(error || publication.proposal_id!==current.id || publication.publisher!==current.review.reviewer)throw Error();
      setCurrent({...current,publication,can_publish:false});
      refresh.current?.();
    }catch{
      recovering.current=true;
      setCurrent(undefined);
      setError("Chưa xác minh được kết quả công bố. Tải lại để kiểm tra biên nhận và lịch hiện hành.");
    }finally{lock.current=false;setBusy(false);}
  }

  async function submit(){
    if(current===undefined || disabled || lock.current || !payload.p_assignments.length || submitted===signature)return;
    lock.current=true;
    setBusy(true);
    try {
      const request=crypto.randomUUID(), expected=current?.revision ?? 0;
      const {data,error}=await supabase.rpc("assistant_propose_shifts" as never,
        {...payload,p_request:request,p_expected:expected} as never);
      const next=proposal.parse(data);
      if(error || next.id!==request || next.club_id!==club || next.work_date!==day ||
        next.revision!==expected+1 || next.roster.length!==payload.p_assignments.length)throw Error();
      new Intl.DateTimeFormat("vi-VN",{timeZone:next.zone});
      setCurrent(next);
      setSubmitted(signature);
    }catch{
      setCurrent(undefined);
      setError("Chưa xác nhận được phiên bản mới. Tải lại và đối chiếu lịch trước khi gửi tiếp.");
    }finally{lock.current=false;setBusy(false);}
  }
  const fmt=current && new Intl.DateTimeFormat("vi-VN",{timeZone:current.zone,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  return <section className="space-y-2 rounded-xl border p-3 text-sm">
    <Button variant="outline" size="sm" aria-expanded={open} disabled={busy} onClick={()=>{
      setCurrent(undefined);setError("");setOpen(!open);
    }}>Đề xuất phân ca · {day}</Button>
    {open && <>
      <p>Công bố dùng bản đã duyệt bên dưới. Thao tác này không gửi tin nhắn cho dealer.</p>
      {error ? <p role="alert">{error}</p> : current===undefined ? <p>Đang tải…</p> : <>
        {current && fmt ? <>
          <p className="font-medium">Bản {current.revision} · {current.roster.length} ca · {current.zone}</p>
          <p className="break-all text-xs text-muted-foreground">Người lập {current.actor} · {fmt.format(new Date(current.created_at))} · {current.solver}</p>
          <ul className="max-h-64 divide-y overflow-y-auto">
            {current.roster.map(r=><li className="flex flex-wrap justify-between gap-1 py-2" key={r.id}>
              <span>{r.full_name} · {r.label} · {r.role}</span>
              <span>{fmt.format(new Date(r.starts))} → {fmt.format(new Date(r.ends))}</span>
            </li>)}
          </ul>
          {current.review ? <p>{current.review.decision==="approved"?"Đã duyệt":"Đã từ chối"} · {current.review.reviewer}</p> :
            current.can_review ? <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || disabled} onClick={()=>review("approved")}>Duyệt bản {current.revision}</Button>
              <Button size="sm" variant="outline" disabled={busy || disabled} onClick={()=>review("rejected")}>Từ chối bản {current.revision}</Button>
            </div> : <p>Chưa có quyết định</p>}
          {current.publication ? <p role="status" className="break-all">Đã công bố lúc {fmt.format(new Date(current.publication.published_at))} · Mã lịch {current.publication.run_id}</p> :
            current.can_publish && current.review?.decision==="approved" &&
            <Button size="sm" disabled={disabled || busy} onClick={publish}>Công bố bản {current.revision}</Button>}
        </> : <p>Chưa có đề xuất cho ngày này.</p>}
        <Button size="sm" disabled={!!current?.publication || disabled || busy || !payload.p_assignments.length || submitted===signature}
          onClick={submit}>{busy?"Đang lưu…":submitted===signature?"Đã lưu đề xuất":"Lưu đề xuất từ lịch đang xếp ("+payload.p_assignments.length+" ca)"}</Button>
      </>}
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>{
        setCurrent(undefined);setError("");setReload(v=>v+1);
      }}>Tải lại đề xuất</Button>
    </>}
  </section>;
}
