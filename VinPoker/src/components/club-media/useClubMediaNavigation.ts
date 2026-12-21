import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {isClubMediaPublicationEnabled} from '@/lib/featureFlags';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import {parseClubMediaScope} from './contract';
const scopeReaders = new Set<(key:string, allowed:boolean)=>void>();
// Share the active workspace check only with navigation for the same session.
export function reportMediaNavigationScope(key:string, allowed:boolean) {
 for(const receive of scopeReaders) receive(key,allowed);
}
/** Navigation affordance only. MediaCenter and every write recheck server authority. */
export function useClubMediaNavigation(actorId:string|null,session:{access_token?:string}|null|undefined):boolean{
 const epoch=sessionReadEpoch(session),key=JSON.stringify([actorId,epoch]);
 const [snapshot,setSnapshot]=useState<{key:string;allowed:boolean}|null>(null);
 const enabled=isClubMediaPublicationEnabled();
 useEffect(()=>{
  if(!enabled||!actorId)return;
  let pending:AbortController|undefined;
  const refresh=async()=>{
   if(pending||document.visibilityState==='hidden')return;
   const current=new AbortController();
   pending=current;
   try{
    const {data,error}=await observeTrackerContextRead(
     supabase.rpc('get_my_club_media_scope_v1' as never).abortSignal(current.signal)
    );
    if(error)throw error;
    const clubs=parseClubMediaScope(data);
    if(!current.signal.aborted)setSnapshot({key,allowed:clubs.some(c=>c.can_publish||c.can_photos)});
   }catch{
    if(!current.signal.aborted)setSnapshot({key,allowed:false});
   }finally{
    if(pending===current)pending=undefined;
   }
  };
  const receive=(actorKey:string,allowed:boolean)=>{
   if(actorKey!==key || document.visibilityState==='hidden')return;
   pending?.abort();
   pending=undefined;
   setSnapshot(previous=>previous?.key===key && previous.allowed===allowed ? previous : {key,allowed});
  };
  scopeReaders.add(receive);
  const revalidate=()=>{
   pending?.abort();
   pending=undefined;
   setSnapshot(null);
   void refresh();
  };
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)revalidate();};
  void refresh();
  window.addEventListener('focus',refresh);
  window.addEventListener('pageshow',restore);
  document.addEventListener('visibilitychange',revalidate);
  return()=>{
   scopeReaders.delete(receive);
   pending?.abort();
   window.removeEventListener('focus',refresh);
   window.removeEventListener('pageshow',restore);
   document.removeEventListener('visibilitychange',revalidate);
  };
 },[actorId,enabled,key]);
 return enabled&&snapshot?.key===key&&snapshot.allowed;
}
