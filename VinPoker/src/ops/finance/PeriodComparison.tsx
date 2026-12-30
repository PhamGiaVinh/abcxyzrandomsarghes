import {useState} from "react";
import {useTranslation} from "react-i18next";
import {ArrowLeftRight, Download} from "lucide-react";
import {useClubFinanceSummary, type ClubFinanceSummary, type FinanceQuery} from "@/hooks/useClubFinanceSummary";
import {assertFinanceCalendarRange} from "@/lib/financeSummaryRead";
import {exportToExcel} from "@/lib/exportExcel";
import {formatVND} from "@/lib/format";
import {Button} from "@/components/ui/button";
import {ReportFreshness} from "./FinanceCards";

const modes = ["previous","weekday","month"] as const;
type Mode = typeof modes[number];
type Props = FinanceQuery & {summary:ClubFinanceSummary; loading:boolean; updatedAt?:number};
const day = 86400000;

export function comparisonWindow(from:string,to:string,mode:Mode) {
  assertFinanceCalendarRange(from,to);
  const start=Date.parse(from+"T00:00:00Z"),end=Date.parse(to+"T00:00:00Z");
  const iso=(n:number)=>new Date(n).toISOString().slice(0,10);
  const days=(end-start)/day+1;
  const shift=mode==="weekday" ? Math.ceil(days/7)*7 : days;
  const last=iso(start-(Number(from.slice(-2))*day));
  const result=mode==="month"
    ? {from:last.slice(0,8)+"01",to:last}
    : {from:iso(start-shift*day),to:iso(end-shift*day)};
  assertFinanceCalendarRange(result.from,result.to);
  return result;
}

type Report=Pick<ClubFinanceSummary,"perClub"|"fnbAvailable"|"net"|"revenue">;
const signature=(s:Report)=>JSON.stringify(s.perClub.map(row=>row.clubId).sort());
function valid(s:Report,club:string) {
  const ids=s.perClub.map(r=>r.clubId);
  if(!s.fnbAvailable || !ids.length || new Set(ids).size!==ids.length ||
    (club!=="all" && (ids.length!==1 || ids[0]!==club)))return false;
  let revenue=0,net=0;
  for(const r of s.perClub) {
    revenue+=r.revenue;
    net+=r.net;
    if(![revenue,net,r.cost,r.net,r.revenue].every(Number.isSafeInteger) || r.revenue-r.cost!==r.net)return false;
  }
  return revenue===s.revenue.total && net===s.net;
}

export function PeriodComparison(props:Props) {
  return <Picker key={JSON.stringify([props.clubFilter,props.from,props.to,signature(props.summary)])} {...props}/>;
}

function Picker(props:Props) {
  const {t}=useTranslation();
  const [mode,setMode]=useState<Mode|null>(null);
  let range;
  try { range=mode && comparisonWindow(props.from,props.to,mode); }
  catch { range=null; }
  return <section className="min-w-0 rounded-xl border border-[#b58458]/40 bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold"><ArrowLeftRight className="size-4"/>{t("compare.title")}</h3>
      <select aria-label={t("compare.title")} className="min-h-11 max-w-full rounded-lg border bg-background px-3 text-base"
        value={mode??""} onChange={e=>setMode(modes.find(m=>m===e.target.value)??null)}>
        <option value="">{t("compare.off")}</option>
        {modes.map(m=><option key={m} value={m}>{t("compare."+m)}</option>)}
      </select>
    </div>
    {mode && (range ? <Comparison key={mode} {...props} reference={range}/> : <p role="alert">{t("compare.invalid")}</p>)}
  </section>;
}

const metrics=[["revenue","income"],["cost","expense"],["net","net"]] as const;
function Comparison({summary,from,to,clubFilter,loading,updatedAt,reference}:Props & {reference:{from:string;to:string}}) {
  const {t,i18n}=useTranslation();
  const prior=useClubFinanceSummary({...reference,clubFilter});
  const [filter,setFilter]=useState("");
  const before=prior.summary;
  if(prior.error || (!before && !prior.loading))return <p role="alert">{t("compare.invalid")}</p>;
  if(!before)return <p role="status">{t("liveFinance.sync")}</p>;
  if(!valid(summary,clubFilter) || !valid(before,clubFilter) || signature(summary)!==signature(before))
    return <p role="alert" className="mt-3 text-sm">{t("compare.invalid")}</p>;
  const previous=new Map(before.perClub.map(r=>[r.clubId,r]));
  const rows=summary.perClub.filter(r=>!filter||r.clubId===filter).flatMap(r=>metrics.map(([key,label])=>{
    const old=previous.get(r.clubId)![key];
    return {club:r.name,id:r.clubId,label:t("liveFinance."+label),key,old,current:r[key],change:r[key]-old};
  }));
  if(!rows.length || rows.some(r=>!Number.isSafeInteger(r.change)))return <p role="alert">{t("compare.invalid")}</p>;
  const date=new Intl.DateTimeFormat(i18n.language,{dateStyle:"medium",timeZone:"UTC"});
  const period=(a:string,b:string)=>date.format(new Date(a))+" – "+date.format(new Date(b));
  const primary=period(from,to),secondary=period(reference.from,reference.to);
  const canExport=()=>!loading && !prior.loading && navigator.onLine && [updatedAt,prior.updatedAt].every(v=>v!==undefined && Date.now()-v<15000);
  const download=()=>{
    if(!canExport())return;
    exportToExcel(rows,[
      {header:t("compare.club"),get:r=>r.club},{header:"ID",get:r=>r.id},
      {header:t("compare.metric"),get:r=>r.label},
      {header:secondary+" (VND)",get:r=>r.old},{header:primary+" (VND)",get:r=>r.current},
      {header:t("compare.delta")+" (VND)",get:r=>r.change}
    ],"VBacker_"+from+"_"+to+"_vs_"+reference.from+"_"+reference.to,"VBacker");
  };
  return <div className="mt-3 space-y-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="space-y-1">
        <p><span className="mr-2 inline-block size-2 rounded-full bg-[#b5142a]"/>{primary}</p>
        <p><span className="mr-2 inline-block size-2 rounded-full bg-[#cb9c57]"/>{secondary}</p>
        <ReportFreshness loading={prior.loading||loading} updatedAt={prior.updatedAt && updatedAt ? Math.min(prior.updatedAt,updatedAt) : undefined}/>
      </div>
      <Button variant="outline" className="min-h-11" disabled={!canExport()} onClick={download}><Download className="mr-2 size-4"/>{t("compare.export")}</Button>
    </div>
    {summary.perClub.length>1 && <select className="min-h-11 max-w-full rounded-lg border bg-background px-3 text-base"
      aria-label={t("compare.club")} value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="">{t("compare.all")}</option>
      {summary.perClub.map(c=><option value={c.clubId} key={c.clubId}>{c.name}</option>)}
    </select>}
    <div className="grid min-w-0 gap-3 md:grid-cols-3">
      {rows.map(({club,id,label,key,current,old,change})=>{
        const min=Math.min(0,current,old),span=Math.max(0,current,old)-min;
        return <div className="min-w-0 rounded-lg border border-border p-3 tabular-nums [overflow-wrap:anywhere]" key={id+key}>
          <p className="text-xs text-muted-foreground">{club}</p>
          <h4 className="mb-2 font-semibold">{label}</h4>
          {[current,old].map((value,i)=><div key={i} title={i?secondary:primary} className="mb-2">
            <span className="sr-only">{i?secondary:primary} </span>
            <span className={i?"text-muted-foreground":"text-base font-semibold"}>{formatVND(value)}</span>
            <div aria-hidden className="relative mt-1 h-2 rounded bg-muted">
              {span>0 && <><div className={i?"h-full rounded bg-[#cb9c57]":"h-full rounded bg-[#b5142a]"}
                style={{marginLeft:(Math.min(value,0)-min)/span*100+"%",width:Math.abs(value)/span*100+"%"}}/>
                <div className="absolute -top-0.5 h-3 w-px bg-foreground/60" style={{left:-min/span*100+"%"}}/></>}
            </div>
          </div>)}
          <p className="mt-3 border-t pt-2">{t("compare.delta")} <b>{change>0?"+":""}{formatVND(change)}</b></p>
        </div>;
      })}
    </div>
  </div>;
}
