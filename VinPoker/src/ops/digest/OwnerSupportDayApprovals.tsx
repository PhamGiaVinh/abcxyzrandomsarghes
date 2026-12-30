import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { AgendaReview, agendaEnabled } from "@/components/floor/AgendaReview";

import OwnerMarketingReview,{ownerPrivateBot} from "./OwnerMarketingReview";
import OwnerShiftReview from "./OwnerShiftReview";

const uuid=z.string().uuid();
const instant=z.string().datetime({offset:true});
const item=z.object({
  kind:z.enum(["shift","agenda","campaign","private"]),id:uuid,creator:uuid.optional(),
  revision:z.string().min(1),source:z.string().min(1),stage:z.enum(["review","publish","preview","check"]),
  deadline:instant.optional(),send_at:instant.optional(),post_id:uuid.optional(),
  work_day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();
export type ApprovalRow=z.infer<typeof item>;
const response=z.object({club_id:uuid,viewer:uuid,as_of:instant,items:z.array(item)}).strict();
const routes={shift:"/dealer-swing",agenda:"/floor",campaign:"/marketing",private:"/marketing"};
type Props={club:string;viewer:string;name:string;onDenied:()=>void};

export default function OwnerApprovals(props:Props) {
  return <Inbox key={props.club+props.viewer} {...props}/>;
}

function Inbox({club,viewer,name,onDenied}:Props) {
  const {t,i18n}=useTranslation();
  const [selected,setSelected]=useState("");
  const [receipt,setReceipt]=useState<string[]>([]);
  const [shiftRun,setShiftRun]=useState("");
  const bot=ownerPrivateBot(club);
  type Decision={id:string;approved:boolean;private:boolean;at:string};
  const [decision,setDecision]=useState<Decision>();
  function reload(ids:string[]=[],run="",record?:Decision){
    setDecision(record);
    setShiftRun(run);
    setSelected("");setReceipt(ids);setFailure(false);setResult(undefined);setAttempt(n=>n+1);
  }
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState<z.infer<typeof response>>();
  const [failure,setFailure]=useState(false);
  function denied(){setResult(undefined);setFailure(true);setSelected("");setReceipt([]);setShiftRun("");setDecision(undefined);onDenied();}
  const loading=attempt>0 && !failure && !result;
  useEffect(()=>{
    if (!attempt) return;
    let active=true;
    let timer:number|undefined;
    const start=performance.now();
    const clear=()=>{if(active){setResult(undefined);setFailure(true);}};
    async function load(){
      try {
        const {supabase}=await import("@/integrations/supabase/client");
        if(!active)return;
        const res=await supabase.rpc("assistant_approval_inbox" as never,{p_club:club} as never);
        if(!active)return;
        if(res.status===401 || res.status===403 || res.error?.code==="42501"){clear();onDenied();return;}
        if(res.error)throw Error();
        const data=response.parse(res.data);
        if(data.viewer!==viewer || data.club_id!==club)throw Error();
        const seen=new Set<string>();
        // Bound freshness relative to server time, even on devices with incorrect local clocks.
        let lifetime=60000;
        for(const row of data.items){
          const key=row.kind+row.id;
          if(seen.has(key) || row.creator===viewer)throw Error();
          seen.add(key);
          if(row.kind==="agenda" || row.kind==="shift"){
            if(!row.creator || !row.deadline || !["review","publish"].includes(row.stage) ||
              (row.kind==="shift" && !row.work_day))throw Error();
          }else if(!row.post_id || row.stage==="publish" || (row.stage==="review" && !row.deadline) ||
            (row.kind==="private" && (row.stage!=="review" || !row.send_at)))throw Error();
          if(row.deadline)lifetime=Math.min(lifetime,Date.parse(row.deadline)-Date.parse(data.as_of));
        }
        lifetime-=performance.now()-start;
        if(!(lifetime>0))throw Error();
        setResult(data);
        timer=window.setTimeout(clear,lifetime);
      }catch{clear();}
    }
    void load();
    const hide=()=>{if(document.hidden){active=false;setSelected("");setReceipt([]);setShiftRun("");setDecision(undefined);setAttempt(0);setResult(undefined);setFailure(false);}};
    document.addEventListener("visibilitychange",hide);
    return ()=>{active=false;window.clearTimeout(timer);document.removeEventListener("visibilitychange",hide);};
  },[club,viewer,attempt,onDenied]);
  const time=(at:string)=>new Date(at).toLocaleString(i18n.language,{timeZoneName:"short"});
  return <section className="mb-4 min-w-0 space-y-2 rounded-xl border border-white/10 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words font-semibold">{t("ownerApproval.title")} · {name}</h2>
      <button className="min-h-11 rounded-lg border border-primary/40 px-3 text-primary disabled:opacity-60"
        type="button" disabled={loading} onClick={()=>reload()}>
        {t(loading?"ownerApproval.loading":attempt?"ownerApproval.reload":"ownerApproval.open")}
      </button>
    </div>
    {failure && <p role="alert">{t("ownerApproval.unavailable")}</p>}
    {result && <>
      <p role="status">{result.items.length?t("ownerApproval.total",{n:result.items.length}):t("ownerApproval.empty")} · {time(result.as_of)}</p>
      {decision && <div role="status" className="break-words rounded-lg border p-3">
        <p>{t(!decision.approved?"ownerApproval.rejected":decision.private?"ownerApproval.privateRecorded":"ownerApproval.scheduled")} · {time(decision.at)}</p>
        <code className="break-all text-xs">{decision.id}</code>
      </div>}
      {shiftRun && <p className="break-all">{t("ownerApproval.shiftRun")} · <code>{shiftRun}</code></p>}
      {receipt.length>0 && <div className="break-all rounded-lg border border-white/10 p-3">
        <p>{t("ownerApproval.publishedIds")}</p>
        {receipt.map(id=><code key={id} className="block text-xs">{id}</code>)}
      </div>}
      {!!result.items.length && <p className="text-muted-foreground">{t("ownerApproval.checkClub")}</p>}
      <ul className="divide-y divide-white/10">{result.items.map(row=>
        <li key={row.kind+row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0 space-y-1 break-words">
            <strong>{t("ownerApproval."+row.kind)} · {t("ownerApproval."+row.stage)}</strong>
            {row.work_day && <p>{row.work_day}</p>}
            {row.deadline && <p>{t("ownerApproval.until")} {time(row.deadline)}</p>}
            {row.send_at && <p>{t("ownerApproval.send")} {time(row.send_at)}</p>}
            <details>
              <summary className="cursor-pointer py-2 text-muted-foreground">{t("ownerApproval.source")}</summary>
              <p className="break-all">{row.source} · {row.revision}</p>
              <code className="block break-all text-xs">{row.id}</code>
              {row.creator && <p className="break-all">{t("ownerApproval.creator")} · {row.creator}</p>}
              {row.post_id && row.post_id!==row.id && <code className="block break-all text-xs">{row.post_id}</code>}
            </details>
          </div>
          {row.stage==="review" && row.send_at && (row.kind==="campaign" || (row.kind==="private" && bot)) ? <>
            <button type="button" aria-expanded={selected===row.kind+row.id}
              className="min-h-11 text-primary underline" onClick={()=>setSelected(selected===row.kind+row.id?"":row.kind+row.id)}>
              {t(row.kind==="private"?"ownerApproval.viewPrivate":"ownerApproval.viewCampaign")}
            </button>
            {selected===row.kind+row.id && <OwnerMarketingReview club={club} viewer={viewer} row={row} bot={bot}
              onDenied={denied} onDecision={record=>reload([],"",record)}/>}
          </> : row.kind==="shift" ? <>
            <button type="button" aria-expanded={selected==="shift"+row.id}
              className="min-h-11 text-primary underline" onClick={()=>setSelected(selected==="shift"+row.id?"":"shift"+row.id)}>
              {t("ownerApproval.shiftView")}
            </button>
            {selected==="shift"+row.id && <OwnerShiftReview club={club} viewer={viewer} row={row}
              onDenied={denied} onChanged={run=>reload([],run)}/>}
          </> : row.kind==="agenda" && agendaEnabled(club) ? <>
            <button type="button" aria-expanded={selected===row.id}
              className="min-h-11 text-primary underline" onClick={()=>setSelected(selected===row.id?"":row.id)}>
              {t("tourAgenda.title")}
            </button>
            {selected===row.id && <div className="w-full min-w-0 [overflow-wrap:anywhere]">
              <p className="pb-2 text-xs text-muted-foreground">{t("ownerApproval.agendaAudience")}</p>
              <AgendaReview club={club} viewer={viewer} rows={[]} disabled={false}
                inbox={{id:row.id,revision:row.revision,creator:row.creator,deadline:row.deadline,
                  source:row.source,stage:row.stage,onDenied:denied,onChanged:reload}} onPublished={reload}/>
            </div>}
          </> : <a className="inline-flex min-h-11 items-center text-primary underline" href={routes[row.kind]}>
            {t("ownerApproval.go")} · {t("ownerApproval."+row.kind)}
          </a>}
        </li>)}</ul>
    </>}
  </section>;
}
