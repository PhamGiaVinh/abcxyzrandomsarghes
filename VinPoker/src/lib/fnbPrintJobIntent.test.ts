import {beforeEach,expect,it} from 'vitest';
import {parsePrintJobReceipt,parsePrintHistory,printJournalKey,readPrintJournal,persistPrintJournal,readPrintObservation,persistPrintObservation,matchPrintIntent,type PrintIntent} from './fnbPrintJobIntent';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={actorId:id(1),clubId:id(2),orderId:id(3),point:'counter',backend:'http://127.0.0.1:5620'},intent:PrintIntent={...scope,requestId:id(4),configRevision:1,copyNumbers:[1,2],originalJobId:null};
const copies=[1,2].map(number=>({number,name:'Liên '+number,destination:'Quầy',printer_label:null}));
const raw=()=>({ok:true,job:{id:id(5),club_id:scope.clubId,order_id:scope.orderId,point:'counter',request_id:intent.requestId,created_by:scope.actorId,created_at:'2026-12-06T00:00:00Z',original_job_id:null,copy_numbers:[1,2],config_snapshot:{point:'counter',revision:1,copies},receipt_snapshot:{order_id:scope.orderId,club_id:scope.clubId,club_name:'CLB TEST',reference:null,paid_at:'2026-12-06T00:00:00Z',table_label:null,customer_name:'<img src=x>',payment_method:'cash',complimentary:false,total:100000,items:[{id:id(6),name:'Món TEST',quantity:1,unit_price:100000}]}},events:[]});
beforeEach(()=>localStorage.clear());
it('decodes frozen job receipt and binds it to the original request without client money calculation',()=>{
 const receipt=parsePrintJobReceipt(raw(),scope,intent.requestId);expect(receipt.job?.receipt.total).toBe(100000);expect(receipt.job?.receipt.customerName).toBe('<img src=x>');expect(matchPrintIntent(receipt.job!,intent)).toBe(true);
 expect(matchPrintIntent(receipt.job!,{...intent,copyNumbers:[2]})).toBe(false);
});
it('rejects wrong club/order/point/request and malformed selected copies',()=>{
 for(const patch of [{club_id:id(9)},{order_id:id(9)},{point:'other'},{request_id:id(9)},{copy_numbers:[2,1]},{copy_numbers:[1,1]},{copy_numbers:[3]}]){const value=raw();Object.assign(value.job,patch);expect(()=>parsePrintJobReceipt(value,scope,intent.requestId)).toThrow();}
});
it('distinguishes verified absence from failed/malformed history',()=>{
 expect(parsePrintJobReceipt({ok:true,job:null,events:[]},scope,intent.requestId).job).toBeNull();
 for(const value of [{ok:false,job:null,events:[]},{ok:true,job:null,events:[{}]},{error:'unavailable'}])expect(()=>parsePrintJobReceipt(value,scope)).toThrow();
 expect(parsePrintHistory({ok:true,jobs:[raw()]},scope)).toHaveLength(1);expect(()=>parsePrintHistory({ok:true,jobs:[raw(),raw()]},scope)).toThrow();
});
it('validates event scope and sequence instead of treating an authorization as paper output',()=>{
 const value:Record<string,unknown>=raw();const event={id:id(7),job_id:id(5),club_id:scope.clubId,event_request_id:id(8),reported_by:scope.actorId,event_type:'dispatch_authorized',copy_number:0,reason:null,created_at:'2026-12-06T00:01:00Z'};value.events=[event];expect(parsePrintJobReceipt(value,scope).events[0].type).toBe('dispatch_authorized');
 for(const patch of [{club_id:id(9)},{job_id:id(9)},{reported_by:id(9)},{event_type:'paper_confirmed',copy_number:1},{copy_number:1}]){value.events=[{...event,...patch}];expect(()=>parsePrintJobReceipt(value,scope)).toThrow();}
});
it('persists exact scoped nonce before writes and refuses overwrite/regression or another backend',()=>{
 persistPrintJournal(localStorage,intent,'creating');expect(readPrintJournal(localStorage,scope)?.intent).toEqual(intent);
 expect(()=>persistPrintJournal(localStorage,{...intent,requestId:id(9)},'creating')).toThrow();persistPrintJournal(localStorage,intent,'may_have_printed');expect(()=>persistPrintJournal(localStorage,intent,'created')).toThrow();
 expect(readPrintJournal(localStorage,{...scope,backend:'http://127.0.0.1:5621'})).toBeNull();persistPrintJournal(localStorage,intent,'settled');expect(()=>persistPrintJournal(localStorage,intent,'creating')).toThrow();
 persistPrintJournal(localStorage,{...intent,requestId:id(9)},'creating');expect(readPrintJournal(localStorage,scope)?.intent.requestId).toBe(id(9));
});
it('fails closed for corrupt journal, secret-bearing backend URL or failed storage echo',()=>{
 localStorage.setItem(printJournalKey(scope),'{}');expect(()=>readPrintJournal(localStorage,scope)).toThrow();expect(()=>printJournalKey({...scope,backend:'https://user:pass@example.test'})).toThrow();
 expect(()=>persistPrintJournal({getItem:()=>null,setItem:()=>{}},intent,'creating')).toThrow();
});
it('observation retry retains its key and can never be interpreted as another print request',()=>{
 const event={...scope,requestId:id(10),jobId:id(5),jobRequestId:intent.requestId,event:'browser_dialog_opened' as const,copyNumber:null,reason:null};persistPrintObservation(localStorage,event);expect(readPrintObservation(localStorage,scope)?.intent).toEqual(event);expect(()=>persistPrintObservation(localStorage,{...event,requestId:id(11)})).toThrow();persistPrintObservation(localStorage,event,true);persistPrintObservation(localStorage,{...event,requestId:id(11),event:'paper_confirmed',copyNumber:1});expect(readPrintJournal(localStorage,scope)).toBeNull();
});
