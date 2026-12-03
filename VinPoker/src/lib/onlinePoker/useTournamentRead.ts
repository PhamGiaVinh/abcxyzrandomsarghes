import {useCallback,useEffect,useRef,useState} from 'react';
type ReadState<T>={scope:string;status:'loading'|'ready'|'error';data:T|null;code?:string};
/** Shared by Floor index and play-mode reads. Session scope is cache isolation only;
 * the server still authorizes every read. A retired request cannot restore a view. */
export function useTournamentRead<T>(scope:string,read:(signal:AbortSignal)=>Promise<T>,pollMs=5000){
 const [state,setState]=useState<ReadState<T>>({scope,status:'loading',data:null});
 const refreshRef=useRef<()=>void>(()=>{});
 const refresh=useCallback(()=>refreshRef.current(),[]);
 useEffect(()=>{
  let active=true,generation=0,flight:AbortController|null=null;
  const stop=()=>{generation++;flight?.abort();flight=null;};
  const load=async()=>{
   if(!active||document.hidden||!navigator.onLine||flight)return;
   const controller=new AbortController(),epoch=++generation;flight=controller;
   const deadline=setTimeout(()=>controller.abort(),12000);
   try{
    const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
    const data=await Promise.race([read(controller.signal),aborted]);
    if(active&&!document.hidden&&epoch===generation&&!controller.signal.aborted)setState({scope,status:'ready',data});
   }catch(error){
    if(active&&!document.hidden&&epoch===generation)setState({scope,status:'error',data:null,code:typeof error==='object'&&error&&'code'in error?String(error.code):'unavailable'});
   }finally{clearTimeout(deadline);controller.abort();if(flight===controller)flight=null;}
  };
  const reload=()=>{stop();setState({scope,status:'loading',data:null});void load();};
  refreshRef.current=reload;reload();
  const timer=setInterval(()=>void load(),pollMs);
  document.addEventListener('visibilitychange',reload);window.addEventListener('online',reload);window.addEventListener('offline',reload);
  return()=>{active=false;stop();clearInterval(timer);document.removeEventListener('visibilitychange',reload);window.removeEventListener('online',reload);window.removeEventListener('offline',reload);};
 },[scope,read,pollMs]);
 return {...(state.scope===scope?state:{scope,status:'loading' as const,data:null}),refresh};
}
