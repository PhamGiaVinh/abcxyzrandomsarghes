import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { MetricValue } from "@/components/ui/MetricValue";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const totals = z.object({
  buys: count, firstEntries: count, reentries: count, uniquePlayers: count,
}).refine(v => v.firstEntries + v.reentries === v.buys && v.uniquePlayers <= v.buys);
const summary = z.object({
  clubId:z.string().uuid(), tournamentId:z.string().uuid(), eventId:z.string().uuid(),
  asOf:z.string().datetime({offset:true}), flight:totals.nullable(), event:totals.nullable(),
}).refine(({flight,event}) => !event || (!!flight && event.firstEntries>=flight.firstEntries
  && event.reentries>=flight.reentries && event.uniquePlayers>=flight.uniquePlayers));

type Props = {clubId:string; tournamentId:string; revision:string};
type Summary = z.infer<typeof summary>;

export function FlightEntrySummary({clubId,tournamentId,revision}:Props) {
  const client = useSupabaseClient();
  const {t,i18n} = useTranslation();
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
  return <section className="mt-4 space-y-3 border-t border-white/10 pt-4">
    <h3 className="text-sm font-semibold">{t("flightKpi.title")}</h3>
    <p className="text-xs text-[#d4bbb1]">{t("flightKpi.scope")} · {new Date(data.asOf).toLocaleTimeString(i18n.language)}</p>
    {(["flight","event"] as const).map(group=>{
      const values=data[group];
      return <div key={group} className="rounded-xl border border-white/10 bg-black/20 p-3">
        <h4 className="text-xs font-semibold text-[#ffda94]">{t("flightKpi."+group)}</h4>
        {!values?<p>{t("flightKpi.unknown")}</p>:<dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["buys","firstEntries","reentries","uniquePlayers"] as const).map(k=>
            <div key={k}><dt className="text-xs text-[#d4bbb1]">{t("flightKpi."+k)}</dt>
            <dd className="text-xl font-semibold tabular-nums"><MetricValue value={values[k]} live={{amount:values[k], scope:[clubId,tournamentId,data.eventId,group,k].join(":")}}/></dd></div>)}
        </dl>}
      </div>;
    })}
  </section>;
}
