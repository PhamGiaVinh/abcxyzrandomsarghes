import {useEffect,useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import {z} from "zod";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";
import type {ApprovalRow} from "./OwnerSupportDayApprovals";

const id=z.string().uuid(), time=z.string().datetime({offset:true});
const identity=z.object({club:id,viewer:id,kind:z.enum(["campaign","private"]),id,post:id,review:id,
  revision:z.string(),send_at:time,status:z.enum(["pending","approved","rejected"])});
const channel=z.object({body:z.string(),title:z.string().nullable(),hashtags:z.array(z.string()),
  media:z.array(z.string()),targets:z.record(z.string(),z.string().min(1))}).strict()
  .refine(v=>Object.keys(v.targets).length>0 && Object.keys(v.targets).every(k=>["telegram","facebook"].includes(k)));
const direct=z.object({body:z.string().min(1),bot:z.number().int().positive().safe(),
  recipients:z.number().int().positive(),eligible:z.number().int().nonnegative()}).strict()
  .refine(v=>v.eligible<=v.recipients);
const pending=identity.extend({task:z.object({creator:id.optional(),source:z.string(),id,post_id:id,kind:z.string(),
  revision:z.string(),stage:z.literal("review"),deadline:time,send_at:time}),content:z.union([direct,channel])});
type Props={club:string;viewer:string;row:ApprovalRow;bot?:number;onDenied:()=>void;
  onDecision:(receipt:{id:string;approved:boolean;private:boolean;at:string})=>void};

export function ownerPrivateBot(club:string):number|undefined {
  try{
    const bot=JSON.parse(import.meta.env.VITE_ASSISTANT_PRIVATE_BOT_IDS || "{}")[club];
    return Number.isSafeInteger(bot) && bot>0?bot:undefined;
  }catch{return undefined;}
}

export default function OwnerMarketingReview({club,viewer,row,bot,onDenied,onDecision}:Props){
  const {t,i18n}=useTranslation();
  const [item,setItem]=useState<z.infer<typeof pending>>();
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const active=useRef(false),locked=useRef(false);
  const pinned=useRef<string|null>(null);
  const events=useRef({onDecision,onDenied});
  events.current={onDecision,onDenied};
  const privateMode=row.kind==="private";
  const label=t(privateMode?"ownerApproval.viewPrivate":"ownerApproval.viewCampaign");
  function reread(){setFailed(false);setItem(undefined);setAttempt(n=>n+1);}
  useEffect(()=>{
    let stale=false;
    active.current=true;
    async function load(){
      try{
        const {data,error,status}=await supabase.rpc("assistant_marketing_review_detail" as never,
          {p_club:club,p_kind:row.kind,p_id:row.id,p_review:pinned.current} as never);
        if(stale)return;
        if(status===403 || status===401 || error?.code==="42501")return events.current.onDenied();
        if(error)throw Error();
        const v=identity.parse(data);
        if(v.club!==club || v.viewer!==viewer || v.kind!==row.kind || v.id!==row.id || v.post!==row.post_id ||
          v.revision!==row.revision || v.send_at!==row.send_at || (pinned.current && v.review!==pinned.current))throw Error();
        if(v.status!=="pending"){
          if(!pinned.current || (privateMode && v.status!=="approved"))throw Error();
          const at=z.object({decided:time}).parse(data).decided;
          return events.current.onDecision({id:privateMode?v.id:v.review,approved:v.status==="approved",private:privateMode,at});
        }
        const next=pending.parse(data);
        const {task,content}=next;
        if(task.creator!==row.creator || task.creator===viewer || task.id!==row.id || task.kind!==row.kind ||
          task.post_id!==row.post_id || task.source!==row.source || task.revision!==row.revision ||
          task.deadline!==row.deadline || task.send_at!==row.send_at ||
          ("bot" in content ? !privateMode || content.bot!==bot : privateMode || v.post!==v.id))throw Error();
        pinned.current=v.review;
        setItem(next);
      }catch{if(!stale)setFailed(true);}
    }
    void load();
    return ()=>{active.current=false;stale=true;};
  },[attempt,club,viewer,row,bot,privateMode]);

  async function decide(accept:boolean){
    if(!item || locked.current || (privateMode && !accept))return;
    const content=item.content;
    if("bot" in content && !content.eligible)return;
    const action=privateMode?"ownerApproval.approvePrivate":"ownerApproval.approveCampaign";
    if(accept && !window.confirm(t(action)+"?"))return;
    locked.current=true;setBusy(true);
    try{
      const args=privateMode?{p_club:club,p_batch:item.id}:{p_club:club,p_review:item.review,p_accept:accept};
      const {data,error,status}=await supabase.rpc((privateMode?"assistant_private_approve":"assistant_campaign_decide") as never,args as never);
      if(!active.current)return;
      if(status===403 || status===401 || error?.code==="42501")return events.current.onDenied();
      if(error || (privateMode && data!==true))throw Error();
      reread();
    }catch{if(active.current){setFailed(true);setItem(undefined);}}
    finally{locked.current=false;if(active.current)setBusy(false);}
  }
  const detail=item?.content;
  return <section aria-label={label} className="w-full min-w-0 space-y-3 rounded-lg border p-3 [overflow-wrap:anywhere]">
    {failed?<><p role="alert">{t("ownerApproval.unavailable")}</p>
      <Button variant="outline" onClick={reread}>{t("ownerApproval.recheckDecision")}</Button></>:
      !detail?<p role="status">{t("ownerApproval.loading")}</p>:<>
        <p>{t("ownerApproval.send")} · {new Date(item.send_at).toLocaleString(i18n.language,{timeZoneName:"short"})}</p>
        {"bot" in detail && <p>{t("ownerApproval.audience",{bot:detail.bot,n:detail.eligible,total:detail.recipients})}</p>}
        {"targets" in detail && <>
          {Object.entries(detail.targets).map(([key,target])=><p key={key}>{key} · {target}</p>)}
          {detail.title && <strong>{detail.title}</strong>}
        </>}
        <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{detail.body}</p>
        {"media" in detail && <>
          {detail.hashtags.length>0 && <p>{detail.hashtags.join(" ")}</p>}
          {detail.media.map((url,i)=><p className="break-all" key={i}>{url}</p>)}
        </>}
        <p className="text-xs text-muted-foreground">{t("ownerApproval.source")} · {row.source} · {row.revision}</p>
        <code className="block break-all text-xs">{privateMode?item.id:item.review}</code>
        <div className="flex flex-wrap gap-2">
          {!privateMode && <Button disabled={busy} variant="outline" onClick={()=>decide(false)}>{t("tourAgenda.reject")}</Button>}
          <Button className="h-auto min-h-11 whitespace-normal" disabled={busy || ("bot" in detail && detail.eligible===0)}
            onClick={()=>decide(true)}>{t(privateMode?"ownerApproval.approvePrivate":"ownerApproval.approveCampaign")}</Button>
        </div>
      </>}
  </section>;
}
