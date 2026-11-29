import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {parseOpsCapabilityScope,parseOpsGlobalCapability,type OpsClubCapabilityRow} from '@/ops/auth/opsCapabilityContract';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';

export type PayrollClubAuthority={scope:OpsClubCapabilityRow[];isAdmin:boolean};
export const canReadPayrollClub=(authority:PayrollClubAuthority,clubId:string)=>authority.isAdmin
 ||authority.scope.some(r=>r.club_id===clubId&&(r.can_owner||r.can_cashier||r.can_accountant));
const message='Không xác minh được quyền xem bảng lương. Kiểm tra kết nối rồi thử lại.';

/** Caller-bound current roles; no cached Auth flags or global club-admin marker. */
export async function readPayrollClubAuthority(controller=new AbortController(),expected?:{actorId:string;accessToken:string}):Promise<PayrollClubAuthority>{
 try{
  return await observeTrackerContextRead((async()=>{
   const checkSession=async()=>{
    if(!expected)return;
    const result=await supabase.auth.getSession();
    if(result.error||result.data.session?.user.id!==expected.actorId
      ||result.data.session?.access_token!==expected.accessToken||controller.signal.aborted)throw Error(message);
   };
   await checkSession();
   const [local,global]=await Promise.all([
    supabase.rpc('get_my_ops_capability_scope' as never).abortSignal(controller.signal),
    supabase.rpc('get_my_ops_global_capability' as never).abortSignal(controller.signal),
   ]);
   if(local.error||global.error||controller.signal.aborted)throw Error(message);
   await checkSession();
   return {scope:parseOpsCapabilityScope(local.data).sort((a,b)=>a.club_id.localeCompare(b.club_id)),
    isAdmin:parseOpsGlobalCapability(global.data).is_super_admin};
  })());
 }finally{controller.abort();}
}

/** Authority polling stays active while adjustments, exports and payments are open. */
export function usePayrollClubAuthority(actorId:string|null,epoch:number,enabled:boolean){
 const key=JSON.stringify([actorId,epoch]);
 const [state,setState]=useState<{key:string;authority:PayrollClubAuthority|null;error:string|null}>({key:'',authority:null,error:null});
 const retry=useRef<(()=>void)|null>(null);
 const refresh=useCallback(()=>retry.current?.(),[]);
 useEffect(()=>{
  if(!actorId||!enabled){retry.current=null;setState({key:'',authority:null,error:null});return;}
  let alive=true,running=false,timer:number|undefined,controller:AbortController|null=null;
  const check=async()=>{
   if(!alive||running)return;
   running=true;controller=new AbortController();
   try{
    const authority=await readPayrollClubAuthority(controller);
    if(alive)setState(old=>old.key===key&&!old.error&&JSON.stringify(old.authority)===JSON.stringify(authority)?old:{key,authority,error:null});
   }catch{if(alive)setState({key,authority:null,error:message});}
   finally{running=false;controller=null;if(alive)timer=window.setTimeout(()=>void check(),2000);}
  };
  retry.current=()=>{if(!running){window.clearTimeout(timer);void check();}};void check();
  return()=>{alive=false;window.clearTimeout(timer);controller?.abort();retry.current=null;};
 },[actorId,enabled,key]);
 const current=enabled&&state.key===key?state:{authority:null,error:null};
 return {...current,refresh};
}
