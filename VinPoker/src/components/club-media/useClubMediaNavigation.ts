import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {isClubMediaPublicationEnabled} from '@/lib/featureFlags';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {parseClubMediaScope} from './contract';
/** Navigation affordance only. MediaCenter and every write recheck server authority. */
export function useClubMediaNavigation(actorId:string|null,session:{access_token?:string}|null|undefined):boolean{
 const epoch=sessionReadEpoch(session),key=JSON.stringify([actorId,epoch]);
 const [snapshot,setSnapshot]=useState<{key:string;allowed:boolean}|null>(null);
 const enabled=isClubMediaPublicationEnabled();
 useEffect(()=>{
  if(!enabled||!actorId)return;
  let alive=true,inFlight=false;const abort=new AbortController();
  const refresh=async()=>{
   if(inFlight)return;inFlight=true;
   try{const {data,error}=await observeTrackerContextRead(supabase.rpc('get_my_club_media_scope_v1' as never).abortSignal(abort.signal));if(error)throw error;const clubs=parseClubMediaScope(data);if(alive)setSnapshot({key,allowed:clubs.some(c=>c.can_publish||c.can_photos)});}
   catch{if(alive)setSnapshot({key,allowed:false});}finally{inFlight=false;}
  };
  void refresh();window.addEventListener('focus',refresh);
  return()=>{alive=false;abort.abort();window.removeEventListener('focus',refresh);};
 },[actorId,enabled,key]);
 return enabled&&snapshot?.key===key&&snapshot.allowed;
}
