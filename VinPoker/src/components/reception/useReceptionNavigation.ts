import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';

/** Navigation affordance only; the desk and every RPC still check current authority. */
export function useReceptionNavigation(actorId:string|null,session:{access_token?:string}|null|undefined):boolean{
 const key=JSON.stringify([actorId,sessionReadEpoch(session)]),hasSession=!!session?.access_token;
 const enabled=import.meta.env.VITE_RECEPTION_DESK_V1==='true';
 const [snapshot,setSnapshot]=useState<{key:string;allowed:boolean}|null>(null);
 useEffect(()=>{
  if(!enabled||!actorId||!hasSession)return;
  let alive=true,inFlight=false;const abort=new AbortController();
  const refresh=async()=>{
   if(inFlight)return;inFlight=true;
   try{
    const {data,error}=await observeTrackerContextRead(supabase.rpc('reception_club_scope_v1' as never).abortSignal(abort.signal));
    const scope:unknown=data; // Pending RPC is deliberately absent from generated production types.
    if(error||!Array.isArray(scope)||!scope.every(c=>c&&typeof c.club_id==='string'&&typeof c.club_name==='string'&&typeof c.can_manage_staff==='boolean'))throw Error('scope_unavailable');
    if(alive)setSnapshot({key,allowed:scope.length>0});
   }catch{if(alive)setSnapshot({key,allowed:false});}finally{inFlight=false;}
  };
  void refresh();window.addEventListener('focus',refresh);
  return()=>{alive=false;abort.abort();window.removeEventListener('focus',refresh);};
 },[actorId,key,hasSession,enabled]);
 return enabled&&hasSession&&snapshot?.key===key&&snapshot.allowed;
}
