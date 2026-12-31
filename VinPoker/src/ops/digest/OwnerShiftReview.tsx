import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { ApprovalRow } from "./OwnerSupportDayApprovals";
import { ShiftRestWarning } from "@/components/cashier/shift-planner-v2/ShiftRestWarning";
import { proposal } from "@/components/cashier/shift-planner-v2/shiftProposalSchema";

const detail=proposal.extend({
  expires_at:z.string().datetime({offset:true}),expired:z.literal(false),
  can_publish:z.boolean(),can_review:z.boolean(),
});
type Props={
  club:string; viewer:string;
  row:ApprovalRow;
  onDenied:()=>void; onChanged:(run?:string)=>void;
};

export default function OwnerShiftReview({club,viewer,row,onDenied,onChanged}:Props){
  const {t,i18n}=useTranslation();
  const [value,setValue]=useState<z.infer<typeof detail>>();
  const [attempt,setAttempt]=useState(0);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const active=useRef(false),lock=useRef(false);
  const callbacks=useRef({onDenied,onChanged});
  callbacks.current={onDenied,onChanged};
  function reload(){
    setValue(undefined);setFailed(false);setAttempt(n=>n+1);
  }
  useEffect(()=>{
    let stale=false;
    active.current=true;
    async function read(){
      try{
        const {data,error,status}=await supabase.rpc("assistant_shift_review_state" as never,
          {p_club:club,p_day:row.work_day} as never);
        if(stale)return;
        if(status===401 || status===403 || error?.code==="42501")return callbacks.current.onDenied();
        if(error)throw Error();
        const v=detail.parse(data);
        const {review,publication}=v;
        // Both shift RPCs serialize their deadline in UTC.
        if(v.club_id!==club || v.work_date!==row.work_day || v.id!==row.id || v.actor===viewer ||
          v.actor!==row.creator || v.solver!==row.source || String(v.revision)!==row.revision ||
          v.expires_at!==row.deadline || (review && (review.reviewer!==viewer || review.proposal_id!==v.id)) ||
          new Set(v.roster.map(r=>r.id)).size!==v.roster.length ||
          v.roster.some(r=>Date.parse(r.ends)<=Date.parse(r.starts)) ||
          Math.min(...v.roster.map(r=>Date.parse(r.starts)))!==Date.parse(v.expires_at))throw Error();
        if(publication){
          if(publication.publisher!==viewer || publication.proposal_id!==v.id || review?.decision!=="approved")throw Error();
          return callbacks.current.onChanged(publication.run_id);
        }
        if(review && (row.stage==="review" || review.decision==="rejected"))return callbacks.current.onChanged();
        if(row.stage==="review" ? !v.can_review || v.can_publish :
          row.stage!=="publish" || !v.can_publish || v.can_review || review?.decision!=="approved")throw Error();
        new Intl.DateTimeFormat("vi-VN",{timeZone:v.zone});
        setValue(v);
      }catch{if(!stale)setFailed(true);}
    }
    void read();
    return ()=>{stale=true;active.current=false;};
  },[club,viewer,row,attempt]);

  async function decide(action:"approved"|"rejected"|"publish"){
    const publish=action==="publish";
    if(!value || lock.current || (publish?!value.can_publish:!value.can_review))return;
    if(publish && !window.confirm(t("ownerApproval.shiftConfirm",{
      revision:value.revision,day:value.work_date,n:value.roster.length})))return;
    lock.current=true;setBusy(true);
    try{
      const base={p_id:value.id,p_revision:value.revision};
      const args=publish?{...base,p_club_id:club,p_work_date:value.work_date}:
        {...base,p_club:club,p_day:value.work_date,p_decision:action};
      const {error,status}=await supabase.rpc((publish?"assistant_publish_shifts":"assistant_review_shifts") as never,args as never);
      if(!active.current)return;
      if(status===401 || status===403 || error?.code==="42501")return callbacks.current.onDenied();
      if(error)throw Error();
      // Only a fresh read can remove a task or display a publication receipt.
      reload();
    }catch{if(active.current){setValue(undefined);setFailed(true);}}
    finally{lock.current=false;if(active.current)setBusy(false);}
  }
  const fmt=value && new Intl.DateTimeFormat(i18n.language,{timeZone:value.zone,
    day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  return <section aria-label={t("ownerApproval.shiftView")} className="w-full min-w-0 space-y-3 rounded-lg border p-3 [overflow-wrap:anywhere]">
    {failed?<><p role="alert">{t("ownerApproval.unavailable")}</p>
      <Button variant="outline" onClick={reload}>{t("ownerApproval.shiftReload")}</Button></>:
      !value || !fmt?<p role="status">{t("ownerApproval.loading")}</p>:<>
        <p>{t("ownerApproval.shiftAudience")} · {value.zone}</p>
        <p className="break-all text-xs">{t("ownerApproval.creator")} · {value.actor}</p>
        {value.review && <p className="break-all text-xs">{t("ownerApproval.reviewer")} · {value.review.reviewer}</p>}
        <ul className="max-h-64 divide-y overflow-y-auto">
          {value.roster.map(r=><li key={r.id} className="flex flex-wrap justify-between gap-1 py-2">
            <span>{r.full_name} · {r.label} · {r.role}</span>
            <span>{fmt.format(new Date(r.starts))} → {fmt.format(new Date(r.ends))}</span>
            <ShiftRestWarning rest={r.rest} />
          </li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          {value.can_review?<><Button disabled={busy} onClick={()=>decide("approved")}>{t("tourAgenda.approve",{revision:value.revision})}</Button>
            <Button disabled={busy} variant="outline" onClick={()=>decide("rejected")}>{t("tourAgenda.reject")}</Button></>:
            <Button disabled={busy} onClick={()=>decide("publish")}>{t("tourAgenda.publish",{revision:value.revision})}</Button>}
        </div>
      </>}
  </section>;
}
