import {useCallback,useEffect,useMemo,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {startLiveReportRefresh} from '@/lib/liveReportRefresh';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';

export type TournamentRegistrationState='loading'|'open'|'closed'|'unavailable';

/** UI guidance from explicit server metadata; financial RPCs remain authoritative. */
export function useTournamentRegistrationGate(client:Pick<SupabaseClient,'from'>,tournamentId:string,enabled=true,sessionScope?:unknown){
 const [revision,setRevision]=useState(0);
 const context=useMemo(()=>({}),[client,tournamentId,enabled,sessionScope,revision]);
 const [snapshot,setSnapshot]=useState<{context:object;state:TournamentRegistrationState}|null>(null);
 const refresh=useCallback(()=>setRevision(v=>v+1),[]);
 useEffect(()=>{
  if(!enabled)return;
  let current=true;let controller:AbortController|undefined;
  const read=async()=>{
   const request=new AbortController();controller=request;
   try{
    const {data,error}=await waitForManualPlayerResponse(client.from('tournaments')
     .select('id,status,live_status,registration_closed_at,deleted_at').eq('id',tournamentId).abortSignal(request.signal).maybeSingle());
    if(!current)return;
    const stamp=(v:unknown)=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v));
    if(error||!data||data.id!==tournamentId||typeof data.status!=='string'||!data.status
     ||!(data.live_status===null||typeof data.live_status==='string')||!stamp(data.registration_closed_at)||!stamp(data.deleted_at))throw Error('unverified_registration_window');
    const closed=data.registration_closed_at!==null||data.live_status==='finished'
     ||['completed','cancelled'].includes(data.status)||data.deleted_at!==null;
    setSnapshot({context,state:closed?'closed':'open'});
   }catch{if(current)setSnapshot({context,state:'unavailable'});}
   finally{request.abort();}
  };
  const stop=startLiveReportRefresh(read,10000);
  return()=>{current=false;stop();controller?.abort();};
 },[client,tournamentId,enabled,context]);
 return {state:snapshot?.context===context?snapshot.state:'loading' as TournamentRegistrationState,refresh};
}
