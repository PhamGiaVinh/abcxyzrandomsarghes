import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { compareEntryTime, summary, type Summary, type Kind } from "./flightEntryContract";
import { FlightEntryDetail } from "./FlightEntryDetail";
import { FEATURES } from "@/lib/featureFlags";
import { MetricValue } from "@/components/ui/MetricValue";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";

type Props = {clubId:string; tournamentId:string; revision:string};

export function FlightEntrySummary(props:Props) {
  return <FlightReadings key={JSON.stringify([props.clubId, props.tournamentId])} {...props}/>;
}

function FlightReadings({clubId,tournamentId,revision}:Props) {
  const client = useSupabaseClient();
  const {t} = useTranslation();
  const [data,setData] = useState<Summary|null|"error">();
  const [syncing,setSyncing] = useState(false);
  const [stale,setStale] = useState(false);
  const refresh = useRef<() => void>();

  // A revenue revision is a refresh hint. A five-second poll must not restart
  // the ten-second deadline or starve a slower flight query.
  useEffect(()=>{
    let active = true;
    let queued = false;
    // Keep the server watermark even while an error hides the last reading.
    let latest: string | undefined;
    let expiry: number | undefined;
    let cancel: (() => void) | undefined;
    const request = () => {
      if (cancel) {
        queued = true;
        return;
      }
      const controller = new AbortController();
      const slow = window.setTimeout(()=>setSyncing(true), 800);
      const deadline = window.setTimeout(()=>{
        controller.abort();
        setData("error");
        finish();
      }, 10000);
      const clear = () => {
        window.clearTimeout(slow);
        window.clearTimeout(deadline);
      };
      cancel = () => { clear(); controller.abort(); };
      function finish() {
        clear();
        cancel = undefined;
        setSyncing(false);
        if (active && queued) {
          queued = false;
          request();
        }
      }

      void (async()=>{
        try {
          const response=await client.rpc("get_flight_entry_summary_v1" as never,
            {p_club_id:clubId,p_tournament_id:tournamentId} as never).abortSignal(controller.signal);
          if(controller.signal.aborted)return;
          if(response.error)throw response.error;
          if(response.data===null){setData(null);return;}
          const value=summary.parse(response.data);
          if(value.clubId!==clubId||value.tournamentId!==tournamentId)throw Error("SCOPE_MISMATCH");
          const order = latest ? compareEntryTime(value.asOf, latest) : 1;
          if (order < 0) return;
          if (order > 0) {
            latest = value.asOf;
            window.clearTimeout(expiry);
            setStale(false);
            expiry = window.setTimeout(()=>setStale(true), 15000);
          }
          setData(value);
        }catch{
          if(!controller.signal.aborted)setData("error");
        }finally{
          if(!controller.signal.aborted)finish();
        }
      })();
    };
    refresh.current = request;
    return () => {
      active = false;
      window.clearTimeout(expiry);
      refresh.current = undefined;
      cancel?.();
    };
  },[client,clubId,tournamentId]);
  useEffect(()=>{ refresh.current?.(); },[client,clubId,tournamentId,revision]);

  const status = (syncing || stale) && <p role="status" className="mt-2 text-sm text-amber-200">
    {t("flightKpi.title")} · {t(stale ? "rakePanel.stale" : "rakePanel.sync")}
  </p>;
  if(data===undefined)return status || null;
  if(data===null)return null;
  if(data==="error"||data.clubId!==clubId||data.tournamentId!==tournamentId)
    return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      {t("flightKpi.unknown")}
      <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-[#ffda94] underline"
        disabled={syncing} onClick={()=>refresh.current?.()}>{t("flightDetail.refresh")}</button>
    </div>;
  return <FlightMetrics key={JSON.stringify([data.eventId,!!data.event])} data={data} status={status} stale={stale}/>;
}

function FlightMetrics({data,status,stale}:{data:Summary;status:React.ReactNode;stale:boolean}) {
  const {t,i18n} = useTranslation();
  const {clubId,tournamentId} = data;
  const [drill, setDrill] = useState<{selected:string|null;kind:Kind}>();
  return <section className="mt-4 space-y-3 border-t border-white/10 pt-4 text-white [overflow-wrap:anywhere]">
    <h3 className="text-sm font-semibold">{t("flightKpi.title")}</h3>
    {status}
    <p className="text-xs text-[#d4bbb1]">{t("flightKpi.scope")} · {new Date(data.asOf).toLocaleTimeString(i18n.language,{timeZone:"Asia/Ho_Chi_Minh"})} · GMT+7</p>
    {(["flight","event"] as const).map(group=>{
      const values=data[group];
      return <div key={group} className="rounded-xl border border-white/10 bg-black/20 p-3">
        <h4 className="text-xs font-semibold text-[#ffda94]">{t("flightKpi."+group)}</h4>
        {!values?<p>{t("flightKpi.unknown")}</p>:<dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["buys","firstEntries","reentries","uniquePlayers"] as const).map(k=>
            <div key={k} className="relative min-h-11 min-w-0"><dt className="text-xs text-[#d4bbb1]">
              {FEATURES.ownerFlightEntryDetail && data.event && k!=="uniquePlayers" ?
                <button type="button" className="text-left underline decoration-[#ffda94]/50 underline-offset-4 after:absolute after:inset-0"
                  aria-label={t("flightKpi."+group)+" · "+t("flightKpi."+k)}
                  onClick={()=>setDrill({selected:group==="flight"?tournamentId:null,
                    kind:k==="buys"?"all":k==="firstEntries"?"first":"again"})}>
                  {t("flightKpi."+k)}
                </button> : t("flightKpi."+k)}
            </dt>
            <dd className="text-xl font-semibold tabular-nums"><MetricValue value={values[k]} live={{amount:values[k], scope:[clubId,tournamentId,data.eventId,group,k,stale].join(":")}}/></dd></div>)}
        </dl>}
      </div>;
    })}
    <p className="text-xs leading-relaxed text-[#d4bbb1]">{t("flightKpi.rule")}</p>
    {FEATURES.ownerFlightEntryDetail && data.event && <FlightEntryDetail key={[clubId,tournamentId,data.eventId].join(":")} scope={data} drill={drill}/>}
  </section>;
}
