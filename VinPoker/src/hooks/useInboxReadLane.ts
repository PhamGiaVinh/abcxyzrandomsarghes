import {useCallback,useEffect,useRef,useState} from 'react';

/** Read lifecycle only. Inbox owns its data in the keyed actor/session subtree. */
export function useInboxReadLane<T>(scope:string|null,read:(signal:AbortSignal)=>Promise<T>,publish:(value:T)=>void,failed:(reason: "read" | "offline")=>void,
  options?: { resumeOnReturn: boolean; onSuspend?: () => void }){
  const watchConnection = options?.resumeOnReturn ?? false;
  const handlers=useRef({read,publish,failed,options});handlers.current={read,publish,failed,options};
  const [busy,setBusy]=useState(true);
  const refreshRef=useRef<()=>Promise<void>>(()=>Promise.resolve());
  const refresh=useCallback(()=>refreshRef.current(),[]);
  useEffect(()=>{
    if(!scope){setBusy(false);return;}
    let active=true,pending=false,flight:Promise<void>|null=null,controller:AbortController|null=null;
    let away=false, disconnected=!navigator.onLine;
    const unavailable=()=>watchConnection && (away || disconnected || document.visibilityState!=="visible");
    const run=():Promise<void>=>{
      if(!active||unavailable())return Promise.resolve();
      if(flight){pending=true;return flight;}
      const request=new AbortController();controller=request;
      setBusy(true);
      flight=Promise.resolve().then(async()=>{
        let deadline:ReturnType<typeof setTimeout>|undefined;
        const interrupted=new Promise<never>((_,reject)=>{
          request.signal.addEventListener('abort',()=>reject(new Error('inbox_read_cancelled')),{once:true});
          deadline=setTimeout(()=>request.abort(),15_000);
        });
        try{
          if(!active||request.signal.aborted)return;
          const value=await Promise.race([handlers.current.read(request.signal),interrupted]);
          if(active&&!request.signal.aborted)handlers.current.publish(value);
        }catch{
          if(active&&controller===request)handlers.current.failed("read");
        }finally{
          clearTimeout(deadline);request.abort();
          if(controller===request)controller=null;
          if(active)setBusy(false);
        }
      }).finally(()=>{
        flight=null;
        if(pending&&active){pending=false;void run();}
      });
      return flight;
    };
    // Realtime can miss updates while a mobile browser freezes this page.
    // Cancel the whole snapshot, including its secondary profile/message reads.
    const suspend=()=>{
      pending=false;
      controller?.abort();
      controller=null;
      if(disconnected){
        handlers.current.failed("offline");
        setBusy(false);
      }else{
        handlers.current.options?.onSuspend?.();
      }
    };
    const check=()=>{
      if(unavailable())suspend();
      else void run();
    };
    const offline=()=>{disconnected=true;check()};
    const online=()=>{disconnected=false;check()};
    const visibility=()=>{
      disconnected=!navigator.onLine;
      check();
    };
    const hide=()=>{away=true;suspend()};
    const show=(event:PageTransitionEvent)=>{
      if(!away&&!event.persisted)return;
      if(!away)suspend();
      away=false;
      visibility();
    };
    refreshRef.current=run;
    if(watchConnection){
      window.addEventListener("offline",offline);
      window.addEventListener("online",online);
      window.addEventListener("pagehide",hide);
      window.addEventListener("pageshow",show);
      document.addEventListener("visibilitychange",visibility);
    }
    check();
    return ()=>{
      active=false;
      controller?.abort();
      refreshRef.current=()=>Promise.resolve();
      if(watchConnection){
        window.removeEventListener("offline",offline);
        window.removeEventListener("online",online);
        window.removeEventListener("pagehide",hide);
        window.removeEventListener("pageshow",show);
        document.removeEventListener("visibilitychange",visibility);
      }
    };
  },[scope,watchConnection]);
  return {busy,refresh};
}
