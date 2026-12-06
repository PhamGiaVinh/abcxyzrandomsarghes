import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import type {Json} from '@/integrations/supabase/types';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {parseFnbPrintConfig,validFnbPrintCopies,type FnbPrintCopy} from '@/lib/fnbPrintConfig';

const rpc=supabase.rpc.bind(supabase) as unknown as(name:string,args:Record<string,Json>)=>PromiseLike<{data:unknown;error:unknown}>;
type State={scope:string;copies:FnbPrintCopy[];revision:number;canConfigure:boolean;loading:boolean;saving:boolean;dirty:boolean;error:string|null;blocked:boolean};
export function useFnbPrintConfiguration(actor:string,club:string,defaults:FnbPrintCopy[]){
 const [point,setPoint]=useState('counter'),scope=JSON.stringify([actor,club,point]);
 const defaultRef=useRef(defaults);defaultRef.current=defaults;
 const initial=():State=>({scope,copies:defaultRef.current,revision:0,canConfigure:false,loading:true,saving:false,dirty:true,error:null,blocked:true});
 const [state,setState]=useState<State>(initial),lifetime=useRef<object|null>(null),busy=useRef(false),readEpoch=useRef(0);
 const args=useCallback(()=>({p_club_id:club,p_point:point,p_expected_actor:actor}),[actor,club,point]);
 const read=useCallback(async()=>{const r=await waitForManualPlayerResponse(rpc('fnb_get_print_config_v1',args()));if(r.error)throw Error('fnbPrintConfig.loadError');return parseFnbPrintConfig(r.data,actor,club,point);},[args,actor,club,point]);
 const load=useCallback(async(token:object)=>{
  const epoch=++readEpoch.current;
  setState(old=>old.scope===scope?{...old,loading:true,blocked:true,error:null}:{scope,copies:defaultRef.current,revision:0,canConfigure:false,loading:true,saving:false,dirty:true,error:null,blocked:true});
  try{const config=await read();if(lifetime.current!==token||readEpoch.current!==epoch)return;
   setState({scope,copies:config.revision?config.copies:defaultRef.current,revision:config.revision,canConfigure:config.can_configure,loading:false,saving:false,dirty:config.revision===0,error:null,blocked:false});
  }catch{if(lifetime.current===token&&readEpoch.current===epoch)setState(old=>({...old,scope,loading:false,saving:false,error:'fnbPrintConfig.loadError',canConfigure:false,blocked:true}));}
 },[read,scope]);
 useEffect(()=>{const token={};lifetime.current=token;busy.current=false;void load(token);return()=>{if(lifetime.current===token)lifetime.current=null};},[load]);
 const reload=async()=>{const token=lifetime.current;if(token&&!busy.current)await load(token)};
 const edit=(copies:FnbPrintCopy[])=>{if(busy.current)return;setState(old=>old.scope===scope&&old.canConfigure&&!old.loading&&!old.blocked?{...old,copies,dirty:true}:old)};
 const save=async()=>{
  const token=lifetime.current;if(!token||busy.current||state.scope!==scope||!state.canConfigure||state.loading||state.blocked||!state.dirty)return;
  if(!validFnbPrintCopies(state.copies)){setState(old=>({...old,error:'fnbPrintConfig.invalid'}));return;}
  busy.current=true;setState(old=>({...old,saving:true,error:null}));
  try{const r=await waitForManualPlayerResponse(rpc('fnb_save_print_config_v1',{...args(),p_expected_revision:state.revision,p_copies:state.copies.map(c=>({...c}))}));if(lifetime.current!==token)return;
   const data=r.data as {ok?:unknown;error?:unknown}|null;
   if(data?.error==='FNB_PRINT_CONFIG_REVISION_CONFLICT'){setState(old=>({...old,saving:false,blocked:true,error:'fnbPrintConfig.conflict'}));return;}
   if(r.error||data?.ok!==true)throw Error('save unknown');
   await load(token);
  }catch{if(lifetime.current===token)setState(old=>({...old,saving:false,blocked:true,error:'fnbPrintConfig.saveUnknown'}));}
  finally{if(lifetime.current===token)busy.current=false;}
 };
 const ready=state.scope===scope&&!state.loading&&!state.saving&&!state.dirty&&!state.error&&!state.blocked&&state.revision>0;
 const verify=async()=>{const token=lifetime.current,epoch=readEpoch.current;if(!ready||!token)return false;try{const current=await read();if(lifetime.current!==token||readEpoch.current!==epoch)return false;
  if(current.revision!==state.revision||JSON.stringify(current.copies)!==JSON.stringify(state.copies)){setState(old=>({...old,blocked:true,error:'fnbPrintConfig.changed'}));return false;}return true;
 }catch{if(lifetime.current===token&&readEpoch.current===epoch)setState(old=>({...old,blocked:true,canConfigure:false,error:'fnbPrintConfig.loadError'}));return false;}};
 return {...state,copies:state.scope===scope?state.copies:defaults,loading:state.scope!==scope||state.loading,ready,missing:!state.loading&&state.revision===0,point,setPoint,edit,save,reload,verify};
}
