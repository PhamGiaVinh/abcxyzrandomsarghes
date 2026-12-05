import {useEffect,useMemo,useReducer,useRef} from 'react';
import {useInfiniteQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {expenseCommand,expensePending,expenseList,expenseDetail,expectedReceipt,expenseRpc,type ExpenseCommand,type ExpensePending} from '@/lib/clubExpenses/requests';

const unknown='Chưa xác minh được kết quả. Giữ nguyên thao tác và kiểm tra lại trước khi gửi mới.';
type Response={data:unknown;error:{code?:string}|null};
type RpcRequest=PromiseLike<Response>&{abortSignal:(signal:AbortSignal)=>RpcRequest;setHeader:(name:string,value:string)=>RpcRequest};
// New source RPCs await migration promotion; this cast does not grant authority.
const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:object)=>RpcRequest;
async function bounded<T>(request:PromiseLike<T>):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([Promise.resolve(request),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(unknown)),20_000);})]);}
 finally{clearTimeout(timer);}
}
export function useExpenseRequests(clubId:string|null,requestId:string|null=null,requested=true){
 const {user,session,loading}=useAuth(),epoch=sessionReadEpoch(session),client=useQueryClient();
 const scope=JSON.stringify([user?.id,epoch,clubId,loading,requested]);
 const context=useMemo(()=>({scope}),[scope]),active=useRef<typeof context|null>(context);active.current=context;
 const selected=useRef(requestId);selected.current=requestId;
 useEffect(()=>{active.current=context;return()=>{if(active.current===context)active.current=null;};},[context]);
 const enabled=requested&&!loading&&!!user?.id&&!!session?.access_token&&!!clubId;
 const flight=useRef(false),[,redraw]=useReducer((n:number)=>n+1,0);
 const store=useMemo(()=>({key:`vinpoker:expense-proposal:v1:${user?.id??''}:${clubId??''}`,intent:null as ExpensePending|null}),[user?.id,clubId]);
 const assertScope=()=>{if(!enabled||active.current!==context)throw Error('Phiên hoặc CLB đã thay đổi. Vui lòng tải lại.');};
 // A shared SDK session may change before React has committed its new context.
 // Keep the request on the exact session whose actor owns the durable intent.
 const send=(name:string,args:object)=>{assertScope();return rpc(name,args).setHeader('Authorization',`Bearer ${session!.access_token}`);};
 const readIntent=()=>{
  const raw=sessionStorage.getItem(store.key);
  if(raw===null)return null;
  const value=expensePending.parse(JSON.parse(raw));
  if(value.actor!==user?.id||value.club!==clubId)throw Error(unknown);
  return value;
 };
 let pending:ExpensePending|null=null,storageError=false;
 if(enabled){try{pending=readIntent();store.intent=pending;}catch{storageError=true;}}
 const verifyScope=(packet:{actor_id?:unknown;club_id?:unknown})=>{assertScope();if(packet.actor_id!==user!.id||packet.club_id!==clubId)throw Error('EXPENSE_READ_SCOPE_MISMATCH');};
 const list=useInfiniteQuery({
  queryKey:['expenseRequests','list',user?.id,epoch,clubId],enabled,retry:false,initialPageParam:null as {created_at:string;id:string}|null,
  refetchInterval:5_000,refetchOnWindowFocus:'always',refetchOnReconnect:'always',
  queryFn:async({pageParam,signal})=>{
   assertScope();const r=await bounded(send('list_club_expense_requests_v1',{p_club_id:clubId,p_limit:30,p_before_created_at:pageParam?.created_at??null,p_before_id:pageParam?.id??null}).abortSignal(signal));
   assertScope();if(r.error)throw Error('Không tải được đề nghị.');const data=expenseList.parse(r.data);verifyScope(data);return data;
  },getNextPageParam:page=>page.next_cursor??undefined,
 });
 const detail=useInfiniteQuery({
  queryKey:['expenseRequests','detail',user?.id,epoch,clubId,requestId],enabled:enabled&&!!requestId,retry:false,
  initialPageParam:null as {before:number;expected:number}|null,refetchInterval:5_000,refetchOnWindowFocus:'always',refetchOnReconnect:'always',
  queryFn:async({pageParam,signal})=>{
   assertScope();const r=await bounded(send('get_club_expense_request_v1',{p_club_id:clubId,p_request_id:requestId,p_limit:50,p_before_revision:pageParam?.before??null,p_expected_revision:pageParam?.expected??null}).abortSignal(signal));
   assertScope();if(r.error)throw Error('Không xác minh được đề nghị.');const data=expenseDetail.parse(r.data);verifyScope(data);
   if(data.request&&data.request.id!==requestId)throw Error('EXPENSE_READ_SCOPE_MISMATCH');return data;
  },getNextPageParam:page=>page.events_has_more&&page.request?{before:page.next_before_revision!,expected:page.request.revision}:undefined,
 });
 const verified=enabled&&!detail.isError?detail.data?.pages[0]:undefined;
 const currentDetail=useRef(verified);currentDetail.current=verified;
 const refresh=()=>{void client.invalidateQueries({queryKey:['expenseRequests']});void client.invalidateQueries({queryKey:['clubExpenses']});};
 const finish=(intent:ExpensePending,data:unknown)=>{
  assertScope();const receipt=expectedReceipt(data,intent),raw=sessionStorage.getItem(store.key);
  if(raw!==null&&raw!==JSON.stringify(intent))throw Error(unknown);
  sessionStorage.removeItem(store.key);if(sessionStorage.getItem(store.key)!==null)throw Error(unknown);
  store.intent=null;redraw();refresh();return receipt;
 };
 const mutation=useMutation({retry:false,mutationFn:async(input?:ExpenseCommand)=>{
  assertScope();if(flight.current)throw Error('Đang xác minh thao tác trước.');
  let intent:ExpensePending|null=null,fresh=false;
  try{
   intent=readIntent();const command=input===undefined?intent?.command:expenseCommand.parse(input);
   if(!command)throw Error('Chưa có thao tác để thử lại.');
   if(input!==undefined&&command.kind!=='submit'){
    if(selected.current!==command.requestId||requestId!==command.requestId)throw Error(unknown);
    if(!intent){const view=currentDetail.current;
     if(!view?.request||view.request.id!==command.requestId||view.request.revision!==command.expectedRevision
       ||(command.kind==='review'&&!view.can_review))throw Error(unknown);
    }
   }
   if(intent&&JSON.stringify(intent.command)!==JSON.stringify(command))throw Error(unknown);
   fresh=!intent;
   if(!intent){const id=crypto.randomUUID();intent=expensePending.parse({version:1,actor:user!.id,club:clubId,requestId:command.kind==='submit'?id:command.requestId,intentId:id,command});}
   const text=JSON.stringify(intent);sessionStorage.setItem(store.key,text);if(sessionStorage.getItem(store.key)!==text)throw Error(unknown);
   store.intent=intent;flight.current=true;redraw();
   const call=expenseRpc(intent),r=await bounded(send(call.name,call.args));assertScope();
   if(input!==undefined&&command.kind!=='submit'&&selected.current!==intent.requestId)throw Error(unknown);
   if(r.error){
    if(fresh&&['22023','22P02','22003','23503','23514','40001','PT409'].includes(r.error.code??'')){
     if(sessionStorage.getItem(store.key)===text)sessionStorage.removeItem(store.key);store.intent=null;redraw();refresh();
    }
    throw Error(r.error.code==='42501'?'Phiên hoặc quyền đã thay đổi. Đăng nhập lại để kiểm tra kết quả.':unknown);
   }
   return finish(intent,r.data);
  }catch(error){if(error instanceof Error&&error.message.startsWith('Phiên'))throw error;throw Error(unknown);}
  finally{flight.current=false;}
 }});
 const reconcile=async()=>{
  assertScope();if(flight.current)throw Error('Đang xác minh thao tác trước.');
  const intent=readIntent();if(!intent)return null;
  flight.current=true;
  try{
   const r=await bounded(send('get_club_expense_request_v1',{p_club_id:clubId,p_request_id:intent.requestId,p_intent_id:intent.intentId}));assertScope();
   if(r.error)throw Error(unknown);const data=expenseDetail.parse(r.data);verifyScope(data);
   if(data.request&&data.request.id!==intent.requestId)throw Error(unknown);
   return data.intent_receipt?finish(intent,data.intent_receipt):null;
  }finally{flight.current=false;}
 };
 return {list:{...list,data:enabled&&!list.isError?list.data:undefined},detail:{...detail,data:enabled&&!detail.isError?detail.data:undefined},
  pending:enabled?pending:null,storageError:enabled&&storageError,isPending:mutation.isPending,error:mutation.error,
  contextKey:scope,execute:(input?:ExpenseCommand)=>{try{assertScope();return mutation.mutateAsync(input);}catch(e){return Promise.reject(e);}},reconcile,refresh};
}
