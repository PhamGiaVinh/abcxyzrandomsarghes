import {useEffect, useRef, useState} from "react";
import {useTranslation} from "react-i18next";
import {useQuery} from "@tanstack/react-query";
import {z} from "zod";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";
import {usePayrollActions} from "@/components/cashier/PayrollDelegation";
import {formatVND} from "@/lib/format";
import {waitForManualPlayerResponse} from "@/lib/floorManualPlayerIntent";

const id=z.string().uuid();
const count=z.number().safe().int().nonnegative();
const staff=z.object({staff_id:id,club_id:id,employment_type:z.literal("part_time"),full_name:z.string().min(1),
  balance_vnd:count,accrued_minutes:count,current_shift_open:z.boolean()});
const list=z.object({actor_id:id,club_id:id,staff:z.array(staff)});
const request=z.object({p_actor_id:id,p_club_id:id,p_staff_id:id,p_request_id:id,
  p_expected_vnd:count.positive(),p_expected_minutes:count.positive()}).strict();
const receipt=z.object({payment_id:id,request_id:id,actor_id:id,club_id:id,staff_id:id,source:z.literal("staff_fund"),
  payment_method:z.literal("cash"),amount_vnd:count.positive(),minutes_paid:count.positive()});
type Intent=z.infer<typeof request>;
type Staff=z.infer<typeof staff>;
type Props={club:string;actor:string;clubName:string;epoch:number};
type Rpc=(name:"staff_pt_fund_list_v1"|"confirm_staff_pt_cash_v1",args:Record<string,unknown>)=>
  PromiseLike<{data:unknown;error:{code?:string}|null}>;
const rpc:Rpc=(name,args)=>(supabase.rpc as unknown as Rpc)(name,args);

export function StaffPtFund(props:Props){
  const {rights}=usePayrollActions(props.club,props.actor,null,null);
  return rights?.pay ? <CashList key={JSON.stringify([props.club,props.actor,props.epoch])} {...props}/> : null;
}

function CashList({club,actor,clubName,epoch}:Props){
  const {t}=useTranslation();
  const key=["staff-pt-cash",actor,club].join(":");
  const [saved,setSaved]=useState(()=>{try{return sessionStorage.getItem(key)}catch{return "invalid"}});
  const [selected,select]=useState<Staff|null>(null);
  const [paid,setPaid]=useState<z.infer<typeof receipt>|null>(null);
  const [notice,setNotice]=useState("");
  const [missing,setMissing]=useState(false);
  const [busy,setBusy]=useState(false);
  const flight=useRef(false);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[]);
  const query=useQuery({
    queryKey:["staff-pt-fund",actor,club,epoch],retry:false,gcTime:0,refetchOnMount:"always",
    queryFn:async()=>{
      const result=await waitForManualPlayerResponse(Promise.resolve(rpc("staff_pt_fund_list_v1",{p_club_id:club})));
      if(result.error)throw Error("PT_LIST");
      const rows=list.parse(result.data);
      if(rows.actor_id!==actor || rows.club_id!==club || rows.staff.some(s=>s.club_id!==club)
        || new Set(rows.staff.map(s=>s.staff_id)).size!==rows.staff.length)throw Error("PT_SCOPE");
      return rows.staff;
    }
  });

  let pending:Intent|null=null;
  if(saved!==null){
    try{pending=request.parse(JSON.parse(saved))}catch{return <p role="alert">{t("staffFund.invalid")}</p>}
    if(pending.p_actor_id!==actor||pending.p_club_id!==club)return <p role="alert">{t("staffFund.invalid")}</p>;
  }
  const current=query.data?.find(s=>s.staff_id===(pending?.p_staff_id??selected?.staff_id));
  const matches=!!current && current.balance_vnd===(pending?.p_expected_vnd??selected?.balance_vnd)
    && current.accrued_minutes===(pending?.p_expected_minutes??selected?.accrued_minutes);
  const canConfirm=matches && !query.isFetching && !query.isError && (!pending||missing);

  async function submit(checkOnly:boolean){
    if(flight.current || !alive.current || (checkOnly ? !pending : !canConfirm))return;
    flight.current=true; setBusy(true); setNotice(""); setMissing(false);
    try{
      const intent=pending??request.parse({
        p_actor_id:actor,p_club_id:club,p_staff_id:current!.staff_id,p_request_id:crypto.randomUUID(),
        p_expected_vnd:current!.balance_vnd,p_expected_minutes:current!.accrued_minutes,
      });
      const encoded=saved??JSON.stringify(intent);
      if(sessionStorage.getItem(key)!==saved)throw Error("PT_STALE");
      if(!pending){sessionStorage.setItem(key,encoded);setSaved(encoded)}
      if(sessionStorage.getItem(key)!==encoded)throw Error("PT_PENDING");
      const {data,error}=await waitForManualPlayerResponse(Promise.resolve(
        rpc("confirm_staff_pt_cash_v1",{...intent,p_check_only:checkOnly})));
      if(!alive.current)return;
      if(sessionStorage.getItem(key)!==encoded)throw Error("PT_CHANGED");
      if(error){
        if(!pending && ["42501","P0001","22023","P0002"].includes(error.code??"")){
          sessionStorage.removeItem(key);setSaved(null);select(null);setNotice("stale");void query.refetch();return;
        }
        throw Error("PT_CONFIRM");
      }
      if(checkOnly && data===null){setMissing(true);void query.refetch();return}
      const row=receipt.parse(data);
      if(row.actor_id!==actor || row.club_id!==club || row.staff_id!==intent.p_staff_id ||
         row.request_id!==intent.p_request_id || row.amount_vnd!==intent.p_expected_vnd ||
         row.minutes_paid!==intent.p_expected_minutes)throw Error("PT_RECEIPT");
      sessionStorage.removeItem(key);setSaved(null);setPaid(row);select(null);void query.refetch();
    }catch{if(alive.current)setNotice("unknown")}
    finally{flight.current=false;if(alive.current)setBusy(false)}
  }

  const rows=query.data?.filter(s=>s.balance_vnd>0 && s.accrued_minutes>0);
  return <section className="mb-4 space-y-3 rounded-2xl border border-[#b58458]/50 bg-card p-4 text-sm [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal">
    <div className="rounded-xl bg-gradient-to-br from-[#90132a] to-[#460914] p-4 text-[#fff3dc]">
      <h3 className="text-lg font-semibold">{t("staffFund.title")}</h3>
      <p className="mt-1 text-[#f4d59d]">{clubName} · {t("staffFund.source")}</p>
    </div>
    {notice && <p role="alert">{t("staffFund."+notice)}</p>}
    {paid && <p role="status" className="break-all">{t("staffFund.paid")} · {formatVND(paid.amount_vnd)} · {paid.payment_id}</p>}
    {query.isError && <p role="alert">{t("staffFund.invalid")}</p>}
    {pending || selected ? <div className="space-y-3">
      <p className="break-words">{current?.full_name??pending?.p_staff_id??selected?.full_name} · {t("staffFund.minutes",{n:pending?.p_expected_minutes??selected?.accrued_minutes})}</p>
      <strong className="block text-xl tabular-nums">{formatVND(pending?.p_expected_vnd??selected!.balance_vnd)}</strong>
      {pending && <p>{t(missing?"staffFund.missing":"staffFund.unknown")}</p>}
      {!matches && !query.isFetching && <p>{t("staffFund.stale")}</p>}
      <div className="flex flex-wrap gap-2">
        {!pending && <Button variant="outline" disabled={busy} onClick={()=>select(null)}>{t("ptReview.cancel")}</Button>}
        {pending && <Button variant="outline" disabled={busy} onClick={()=>submit(true)}>{t("ptReview.check")}</Button>}
        {(!pending||missing) && <Button disabled={busy||!canConfirm} onClick={()=>submit(false)}>{t(pending?"ptReview.retry":"staffFund.confirm")}</Button>}
      </div>
    </div> : !query.isError && !query.isFetching && rows && (rows.length ? rows.map(s=>
      <div key={s.staff_id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
        <div className="min-w-0 break-words"><b>{s.full_name}</b><p>{t("staffFund.minutes",{n:s.accrued_minutes})} · {formatVND(s.balance_vnd)}</p></div>
        <Button variant="outline" disabled={busy} onClick={()=>{select(s);setNotice("");setPaid(null)}}>{t("staffFund.review")}</Button>
      </div>) : <p>{t("staffFund.empty")}</p>)}
    <Button variant="ghost" disabled={busy||query.isFetching} onClick={()=>query.refetch()}>{t(query.isFetching?"ptReview.checking":"staffFund.refresh")}</Button>
  </section>;
}
