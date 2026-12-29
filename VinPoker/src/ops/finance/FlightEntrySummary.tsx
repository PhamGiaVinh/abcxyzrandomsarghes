import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { summary, type Summary, type Kind } from "./flightEntryContract";
import { FlightEntryDetail } from "./FlightEntryDetail";
import { FEATURES } from "@/lib/featureFlags";
import { MetricValue } from "@/components/ui/MetricValue";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";

type Props = {clubId:string; tournamentId:string; revision:string};

export function FlightEntrySummary({clubId,tournamentId,revision}:Props) {
  const client = useSupabaseClient();
  const {t,i18n} = useTranslation();
  const [drill, setDrill] = useState<{selected:string|null;kind:Kind}>();
  const [data,setData] = useState<Summary|null|"error">();
  useEffect(()=>{
    const abort=new AbortController();
    const timeout=setTimeout(()=>{abort.abort();setData("error");},10000);
    void (async()=>{
      try {
        const response=await client.rpc("get_flight_entry_summary_v1" as never,
          {p_club_id:clubId,p_tournament_id:tournamentId} as never).abortSignal(abort.signal);
        if(abort.signal.aborted)return;
        if(response.error)throw response.error;
        if(response.data===null){setData(null);return;}
        const value=summary.parse(response.data);
        if(value.clubId!==clubId||value.tournamentId!==tournamentId)throw Error("SCOPE_MISMATCH");
        setData(previous => previous && previous !== "error" &&
          previous.clubId === clubId && previous.tournamentId === tournamentId &&
          Date.parse(previous.asOf) > Date.parse(value.asOf) ? previous : value);
      }catch{
        if(!abort.signal.aborted)setData("error");
      }finally{clearTimeout(timeout);}
    })();
    return ()=>{clearTimeout(timeout);abort.abort();};
  },[client,clubId,tournamentId,revision]);
  if(data===null||data===undefined)return null;
  if(data==="error"||data.clubId!==clubId||data.tournamentId!==tournamentId)
    return <p role="alert">{t("flightKpi.unknown")}</p>;
  return <section className="mt-4 space-y-3 border-t border-white/10 pt-4 text-white">
    <h3 className="text-sm font-semibold">{t("flightKpi.title")}</h3>
    <p className="text-xs text-[#d4bbb1]">{t("flightKpi.scope")} · {new Date(data.asOf).toLocaleTimeString(i18n.language,{timeZone:"Asia/Ho_Chi_Minh"})} · GMT+7</p>
    {(["flight","event"] as const).map(group=>{
      const values=data[group];
      return <div key={group} className="rounded-xl border border-white/10 bg-black/20 p-3">
        <h4 className="text-xs font-semibold text-[#ffda94]">{t("flightKpi."+group)}</h4>
        {!values?<p>{t("flightKpi.unknown")}</p>:<dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["buys","firstEntries","reentries","uniquePlayers"] as const).map(k=>
            <div key={k} className="relative min-w-0"><dt className="text-xs text-[#d4bbb1]">
              {FEATURES.ownerFlightEntryDetail && data.event && k!=="uniquePlayers" ?
                <button type="button" className="text-left underline decoration-[#ffda94]/50 underline-offset-4 after:absolute after:inset-0"
                  aria-label={t("flightKpi."+group)+" · "+t("flightKpi."+k)}
                  onClick={()=>setDrill({selected:group==="flight"?tournamentId:null,
                    kind:k==="buys"?"all":k==="firstEntries"?"first":"again"})}>
                  {t("flightKpi."+k)}
                </button> : t("flightKpi."+k)}
            </dt>
            <dd className="text-xl font-semibold tabular-nums"><MetricValue value={values[k]} live={{amount:values[k], scope:[clubId,tournamentId,data.eventId,group,k].join(":")}}/></dd></div>)}
        </dl>}
      </div>;
    })}
    {FEATURES.ownerFlightEntryDetail && data.event && <FlightEntryDetail key={[clubId,tournamentId,data.eventId].join(":")} scope={data} drill={drill}/>}
  </section>;
}
