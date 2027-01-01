import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { parseEntryDetail, sameCounts, continuesEntries, entryBreakdown, entryCheckpoint, type EntryCheckpoint, type EntryDetail, type Kind, type Summary } from "./flightEntryContract";

const button = "min-h-11 rounded-lg px-3 text-sm font-semibold disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffdc98]";
const selectedStyle = "bg-[#8f1627] text-white";
const titles = {all:"flightKpi.buys", first:"flightKpi.firstEntries", again:"flightKpi.reentries"} as const;

// Keep names stable across sorting and paging. The event selector shares the same list.
function flightLabels(flights: EntryDetail["flights"], eventLabel: string) {
  const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase().normalize("NFC");
  const seen = new Set([normalize(eventLabel)]);
  const repeated = new Set<string>();
  const suffixes = new Set<string>();
  const collisions = new Set<string>();
  for (const flight of flights) {
    const name = normalize(flight.name);
    const suffix = flight.id.slice(-8);
    if (seen.has(name)) repeated.add(name);
    if (suffixes.has(suffix)) collisions.add(suffix);
    seen.add(name);
    suffixes.add(suffix);
  }
  return new Map(flights.map(({id, name}) => {
    const suffix = id.slice(-8);
    const label = repeated.has(normalize(name))
      ? name + " · #" + (collisions.has(suffix) ? id : suffix)
      : name;
    return [id, label] as const;
  }));
}

type Drill = { selected:string|null; kind:Kind };
export function FlightEntryDetail({scope,drill}:{scope:Summary;drill?:Drill}){
  const {t}=useTranslation();
  const id=useId();
  const [open,setOpen]=useState(false);
  const [initial,start]=useState<Drill & {visit:number}>();
  const trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!drill)return;
    // Repeated taps on the same KPI must reset filters and pagination too.
    // A background summary refresh keeps the same drill reference.
    start(previous=>({...drill,visit:(previous?.visit??0)+1}));
    setOpen(true);
    trigger.current?.focus({preventScroll:true});
    trigger.current?.scrollIntoView({block:"start"});
  },[drill]);
  useEffect(()=>{
    const close=()=>{if(document.hidden)setOpen(false)};
    document.addEventListener("visibilitychange",close);
    return ()=>document.removeEventListener("visibilitychange",close);
  },[]);
  return <div>
    <button ref={trigger} type="button" aria-controls={id} aria-expanded={open} onClick={()=>{start(undefined);setOpen(!open)}}
      className={button+" flex w-full scroll-mt-20 items-center justify-between gap-2 border border-white/20 text-left text-[#ffda94]"}>
      {t("flightDetail.open")}<ChevronDown aria-hidden className={"size-4 shrink-0 "+(open?"rotate-180":"")}/>
    </button>
    <div id={id}>{open && <DetailPage key={initial?.visit} scope={scope} initial={initial}/>}</div>
  </div>;
}

function DetailPage({scope,initial}:{scope:Summary;initial?:Drill}){
  const client=useSupabaseClient();
  const {t,i18n}=useTranslation();
  const [selected,setSelected]=useState<string|null>(initial?.selected??null);
  const [kind,setKind]=useState<Kind>(initial?.kind??"all");
  const [cursors,setCursors]=useState<EntryCheckpoint[]>([]);
  const [breakdown,setBreakdown]=useState("");
  const [attempt,reload]=useState(0);
  const [result,setResult]=useState<{key:string;value:EntryDetail|null|"changed"}>();
  const {clubId,tournamentId,eventId}=scope;
  const before=cursors.at(-1);
  const requestKey=JSON.stringify([clubId,tournamentId,eventId,selected,kind,before?.id,before?.created,attempt]);
  // A five-second KPI poll should not reset a user's filters or refetch every open page.
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      controller.abort();
      setResult({key:requestKey,value:null});
    },12000);
    void (async()=>{
      try{
        const {data,error}=await client.rpc("get_flight_entry_detail_v1" as never,{
          p_club_id:clubId,p_tournament_id:tournamentId,p_event_id:eventId,p_flight_id:selected,
          p_kind:kind,p_before_time:before?.created??null,p_before_id:before?.id??null,
        } as never).abortSignal(controller.signal);
        if(controller.signal.aborted)return;
        if(error)throw error;
        const value=parseEntryDetail(data,{clubId,tournamentId,eventId},selected,kind,before);
        setResult({key:requestKey,value:continuesEntries(value,cursors,breakdown)?value:"changed"});
      }catch{
        if(!controller.signal.aborted)setResult({key:requestKey,value:null});
      }finally{clearTimeout(timer)}
    })();
    return ()=>{clearTimeout(timer);controller.abort()};
  },[client,clubId,tournamentId,eventId,selected,kind,before,requestKey,cursors,breakdown]);
  const data=result?.key===requestKey?result.value:undefined;
  const headingId=useId();
  const heading=useRef<HTMLHeadingElement>(null);
  const moveToResults=useRef<ScrollLogicalPosition>();
  useLayoutEffect(()=>{
    if(data===undefined || !moveToResults.current)return;
    const block=moveToResults.current;
    moveToResults.current=undefined;
    // A delayed response must not steal focus from another control.
    if(document.activeElement!==document.body || !heading.current)return;
    heading.current.focus({preventScroll:true});
    heading.current.scrollIntoView({block});
  },[data]);
  const reset=()=>{moveToResults.current="nearest";setCursors([]);reload(n=>n+1)};
  const refresh=<button type="button" className={button+" flex items-center gap-1.5 text-[#ffda94]"} onClick={reset}>
    <RefreshCw className="size-4" aria-hidden/>{t("flightDetail.refresh")}</button>;
  if(data===undefined)return <p role="status" className="py-4 text-sm">{t("flightDetail.loading")}</p>;
  if(data==="changed")return <div role="alert" className="py-3 text-sm text-amber-200 [overflow-wrap:anywhere]">
    {t("flightDetail.restart")}{refresh}
  </div>;
  if(!data)return <div role="alert" className="py-3 text-sm">{t("flightKpi.unknown")}{refresh}</div>;
  const stale=!sameCounts(scope.event!,data.summary.event!)||!sameCounts(scope.flight!,data.summary.flight!);
  const names=flightLabels(data.flights,t("flightKpi.event"));
  const last=data.rows.at(-1);
  const money=new Intl.NumberFormat(i18n.language,{style:"currency",currency:"VND",maximumFractionDigits:0});
  const date=new Intl.DateTimeFormat(i18n.language,{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"});
  const change=(id:string|null,filter:Kind)=>{setSelected(id);setKind(filter);reset()};
  const offset=cursors.reduce((sum,page)=>sum+page.rows.length,0);
  const paginated=cursors.length>0 || data.more;
  const range=data.rows.length===1 ? String(offset+1) : (offset+1)+"–"+(offset+data.rows.length);
  const scopeLabel=selected?names.get(selected):t("flightKpi.event");
  const eventBuys=data.summary.event!.buys;
  return <div className="mt-2 min-w-0 space-y-3 text-sm text-white">
    <div className="flex flex-wrap items-center justify-between text-xs text-[#d4bbb1]">
      <time dateTime={data.summary.asOf}>{date.format(new Date(data.summary.asOf))} · GMT+7</time>{refresh}
    </div>
    {stale && <p role="status" className="rounded-lg border border-amber-300/50 p-2 text-amber-200">{t("flightDetail.changed")}</p>}
    <div className="divide-y divide-white/10 rounded-xl border border-white/15 bg-black/15">
      {[{...data.summary.event!,id:null,name:t("flightKpi.event")},...data.flights].map(f=>
        <button type="button" key={f.id??"event"} aria-pressed={selected===f.id}
          className={"block w-full rounded-lg px-3 py-2 text-left "+(selected===f.id?selectedStyle:"hover:bg-white/5")}
          onClick={()=>change(f.id,kind)}>
          <span className="flex items-baseline justify-between gap-3 font-semibold">
            <span className="min-w-0 [overflow-wrap:anywhere]">{f.id ? names.get(f.id) : f.name}</span>
            <span className="max-w-[48%] text-right tabular-nums [overflow-wrap:anywhere]">{t("flightKpi.buys")} {f.buys}</span>
          </span>
          <span aria-hidden="true" className="my-2 flex h-1.5 overflow-hidden rounded-full bg-black/40">
            {eventBuys>0 && <>
              <span className="bg-[#ffda94]" style={{width:(100*f.firstEntries/eventBuys)+"%"}}/>
              <span className="bg-[#ff8392]" style={{width:(100*f.reentries/eventBuys)+"%"}}/>
            </>}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
            <span><span aria-hidden="true" className="me-1 inline-block size-2 rounded-full bg-[#ffda94]"/>{t("flightKpi.firstEntries")} {f.firstEntries}</span>
            <span><span aria-hidden="true" className="me-1 inline-block size-2 rounded-full bg-[#ff8392]"/>{t("flightKpi.reentries")} {f.reentries}</span>
            <span>{t("flightKpi.uniquePlayers")} {f.uniquePlayers}</span>
          </span>
        </button>)}
    </div>
    <div className="flex flex-wrap gap-1 rounded-xl bg-black/25 p-1">
      {(["all","first","again"] as const).map(filter=><button type="button" key={filter}
        className={button+" flex-1 "+(kind===filter?selectedStyle:"")} aria-pressed={kind===filter}
        onClick={()=>change(selected,filter)}>{t(titles[filter])}</button>)}
    </div>
    <p className="text-xs text-[#d4bbb1]">{t("flightDetail.scope")}</p>
    <h5 id={headingId} ref={heading} tabIndex={-1}
      className="scroll-mt-24 space-y-1 rounded-lg border-s-2 border-[#ffda94] bg-black/20 px-3 py-2 text-sm font-semibold text-[#ffda94] [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffda94]">
      <span className="block">{scopeLabel} · {t(titles[kind])}</span>
      <span className="flex flex-wrap justify-between gap-x-2 text-xs font-normal tabular-nums text-white">
        <span>{t("flightDetail.records")} · {paginated ? range+" / "+data.count : data.count}</span>
        {paginated && <span>{t("flightDetail.page")} {cursors.length+1}</span>}
      </span>
    </h5>
    <ol aria-labelledby={headingId} start={offset+1} className="divide-y divide-white/10">
      {data.rows.map(row=><li key={row.id} className="space-y-1 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <strong className="[overflow-wrap:anywhere]">{row.code}</strong>
          <span className="tabular-nums [overflow-wrap:anywhere]">{money.format(BigInt(row.pay))}</span>
        </div>
        <p className="text-xs [overflow-wrap:anywhere]">{names.get(row.flight)} · {t(row.again?titles.again:titles.first)}</p>
        <time className="text-xs text-[#d4bbb1]" dateTime={row.created}>{date.format(new Date(row.created))} · GMT+7</time>
      </li>)}
    </ol>
    {!data.rows.length && <p role="status">{t("flightDetail.empty")}</p>}
    {paginated && <div className="flex flex-wrap justify-between">
      <button className={button} disabled={!cursors.length} type="button" onClick={()=>{moveToResults.current="start";setCursors(cursors.slice(0,-1))}}>{t("flightDetail.prev")}</button>
      <button className={button} type="button" disabled={!data.more||!last} onClick={()=>{
        if(!last||!data.more)return;
        moveToResults.current="start";
        if(!cursors.length)setBreakdown(entryBreakdown(data));
        setCursors([...cursors,entryCheckpoint(data)]);
      }}>{t("flightDetail.next")}</button>
    </div>}
  </div>;
}
