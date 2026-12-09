import {useEffect,useRef,useState,type ReactNode} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {useFnbMenu} from '@/hooks/useFnbMenu';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {parseFnbPendingAmendmentQuote,type FnbPendingAmendmentIntent} from '@/lib/fnbPendingAmendmentIntent';
import {canonicalVoiceJson} from '@/lib/trackerVoice/canonicalRequest';
import {mapFnbError} from '@/lib/fnbErrors';
import {formatVND} from '@/lib/format';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

type Draft=Pick<FnbPendingAmendmentIntent,'orderId'|'quoteHash'|'expectedRevision'|'lines'>;
type Rpc=(name:string,args:Record<string,unknown>)=>{setHeader:(name:string,value:string)=>PromiseLike<{data:unknown;error:{code?:string;message?:string}|null}>};
type Props={actorId:string;clubId:string;orderId:string;accessToken:string;busy:boolean;locked:boolean;notice:string|null;recovery:ReactNode;
 onSubmit:(draft:Draft)=>void;onClose:()=>void;onUnavailable:()=>void};
export function FnbPendingAmendmentDialog({actorId,clubId,orderId,accessToken,busy,locked,notice,recovery,onSubmit,onClose,onUnavailable}:Props){
 const menu=useFnbMenu(clubId),[quote,setQuote]=useState<ReturnType<typeof parseFnbPendingAmendmentQuote>|null>(null),[lines,setLines]=useState<{id:string;quantity:string}[]>([]),[selected,setSelected]=useState('');
 const [loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[reload,setReload]=useState(0),callbacks=useRef({onUnavailable});callbacks.current={onUnavailable};
 useEffect(()=>{
  let current=true;setLoading(true);setError(null);setQuote(null);setLines([]);setSelected('');
  void(async()=>{try{
   const {data,error}=await waitForManualPlayerResponse((supabase.rpc as unknown as Rpc)('fnb_get_pending_amendment_quote_v1',{p_order_id:orderId}).setHeader('Authorization',`Bearer ${accessToken}`));
   if(!current)return;if(error)throw error;
   const fresh=parseFnbPendingAmendmentQuote(data,{actorId,clubId,orderId});setQuote(fresh);setLines(fresh.quote.items.map(l=>({id:l.menu_item_id,quantity:String(l.qty)})));
  }catch(cause){if(current){
   if(cause&&typeof cause==='object'&&['42501','PT403','PGRST301','PGRST302'].includes(String((cause as {code?:string}).code)))callbacks.current.onUnavailable();
   setError(mapFnbError(cause instanceof Error?cause.message==='FNB_AMEND_NOT_EDITABLE'?cause.message:'FNB_AMEND_READ_UNAVAILABLE':cause as {message?:string}));
  }}finally{if(current)setLoading(false);}})();
  return()=>{current=false;};
 },[actorId,clubId,orderId,accessToken,reload]);
 const items=(menu.data?.items??[]).filter(m=>m.club_id===clubId&&m.is_active),available=items.filter(m=>!lines.some(l=>l.id===m.id));
 const valid=lines.length>0&&lines.every(l=>Number.isSafeInteger(Number(l.quantity))&&Number(l.quantity)>0&&Number(l.quantity)<=2147483647);
 const desired=lines.map(l=>({menu_item_id:l.id,qty:Number(l.quantity)})),sort=(a:{menu_item_id:string},b:{menu_item_id:string})=>a.menu_item_id.localeCompare(b.menu_item_id);
 const changed=!!quote&&canonicalVoiceJson([...desired].sort(sort))!==canonicalVoiceJson(quote.quote.items.map(l=>({menu_item_id:l.menu_item_id,qty:l.qty})).sort(sort));
 const disabled=busy||locked||loading||!quote||!!error;
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="max-h-[90dvh] overflow-y-auto border-border bg-card text-foreground sm:max-w-xl">
  <DialogHeader><DialogTitle>Sửa món chưa thu</DialogTitle><DialogDescription>Lưu thay đổi trên cùng đơn. Sau khi lưu, mở Thu tiền để xác nhận báo giá mới.</DialogDescription></DialogHeader>
  {notice&&<p role="alert" className="text-sm text-destructive">{notice}</p>}{recovery}
  {loading&&<p role="status" className="text-sm text-muted-foreground">Đang tải đơn hiện tại…</p>}
  {error&&<div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p><Button variant="outline" className="min-h-11" disabled={busy||locked} onClick={()=>setReload(n=>n+1)}>Tải lại đơn để sửa</Button></div>}
  {quote&&<>
   <div className="min-w-0 space-y-1 text-sm"><p className="break-words">{quote.quote.customer_name||'Khách lẻ'}</p><p className="text-muted-foreground">Báo giá đang có: <span className="font-mono text-foreground">{formatVND(quote.quote.subtotal_vnd)}</span></p></div>
   <fieldset disabled={disabled} className="min-w-0 space-y-3">
    {lines.map((line,index)=>{const name=quote.quote.items.find(l=>l.menu_item_id===line.id)?.name_snapshot??items.find(m=>m.id===line.id)?.name??'Món đã chọn';return <div key={line.id} className="grid min-w-0 grid-cols-[1fr_5rem] gap-2 rounded-lg border border-border p-3">
     <label className="min-w-0 break-words text-sm" htmlFor={'amend-qty-'+line.id}>{name}</label><Input id={'amend-qty-'+line.id} aria-label={`Số lượng món ${index+1}: ${name}`} type="number" inputMode="numeric" min={1} max={2147483647} step={1} value={line.quantity} onChange={e=>setLines(current=>current.map(l=>l.id===line.id?{...l,quantity:e.target.value}:l))} className="min-h-11"/>
     <Button variant="outline" className="col-span-2 min-h-11 justify-self-end" aria-label={`Bỏ món ${index+1}: ${name}`} onClick={()=>setLines(current=>current.filter(l=>l.id!==line.id))}>Bỏ món</Button>
    </div>;})}
    {!lines.length&&<p role="status" className="text-sm text-muted-foreground">Chọn ít nhất một món để lưu.</p>}
    {menu.isError?<div role="alert" className="space-y-2 text-sm text-destructive"><p>Chưa tải được thực đơn để thêm món.</p><Button variant="outline" className="min-h-11" onClick={()=>void menu.refetch()}>Tải lại thực đơn</Button></div>:<div className="flex flex-wrap items-end gap-2">
     <label className="min-w-0 flex-1 space-y-1 text-sm">Món cần thêm<select aria-label="Món cần thêm" className="min-h-11 w-full rounded-md border border-border bg-background px-2" value={selected} disabled={disabled||menu.isLoading} onChange={e=>setSelected(e.target.value)}>
      <option value="">{menu.isLoading?'Đang tải thực đơn…':'Chọn món'}</option>{available.map(m=><option key={m.id} value={m.id}>{m.name} · {formatVND(m.price_vnd)}</option>)}
     </select></label><Button variant="outline" className="min-h-11" disabled={disabled||!available.some(m=>m.id===selected)} onClick={()=>{if(available.some(m=>m.id===selected)){setLines(current=>[...current,{id:selected,quantity:'1'}]);setSelected('');}}}>Thêm món</Button>
    </div>}
   </fieldset>
  </>}
  <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>Để sau</Button><Button className="min-h-11" disabled={disabled||!valid||!changed} onClick={()=>{if(quote&&valid&&changed&&!disabled)onSubmit({orderId,quoteHash:quote.quote.quote_hash,expectedRevision:quote.amendment_revision,lines:desired});}}>Lưu sửa món</Button></div>
 </DialogContent></Dialog>;
}
