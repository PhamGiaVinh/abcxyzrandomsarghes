import {z} from 'zod';
import {EXPENSE_CATEGORIES,type ExpenseCategory} from './types';

const uuid=z.string().uuid(),revision=z.number().int().positive().safe();
const category=z.enum(EXPENSE_CATEGORIES as [ExpenseCategory,...ExpenseCategory[]]);
const timestamp=z.string().datetime({offset:true});
const state=z.enum(['submitted','needs_info','rejected','approved','recorded']);
const fields={category,amountVnd:z.number().int().positive().safe(),incurredAt:timestamp,description:z.string().trim().min(1).max(2000)};
export const expenseCommand=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('submit'),...fields}).strict(),
 z.object({kind:z.literal('resubmit'),requestId:uuid,expectedRevision:revision,...fields}).strict(),
 z.object({kind:z.literal('review'),requestId:uuid,expectedRevision:revision,decision:z.enum(['approved','rejected','needs_info']),reason:z.string().trim().max(2000)}).strict(),
 z.object({kind:z.literal('record'),requestId:uuid,expectedRevision:revision,paymentSource:z.enum(['cash','bank']),confirmedPaid:z.literal(true)}).strict(),
]).refine(c=>c.kind!=='review'||c.decision==='approved'||c.reason.length>0);
export type ExpenseCommand=z.infer<typeof expenseCommand>;
export const expensePending=z.object({version:z.literal(1),actor:uuid,club:uuid,requestId:uuid,intentId:uuid,command:expenseCommand}).strict()
 .refine(i=>i.command.kind==='submit'?i.requestId===i.intentId:i.command.requestId===i.requestId);
export type ExpensePending=z.infer<typeof expensePending>;
export const expenseRequest=z.object({id:uuid,club_id:uuid,submitted_by:uuid,category,amount_vnd:z.number().int().positive().safe(),
 incurred_at:timestamp,description:z.string().min(1).max(2000),state,revision,created_at:timestamp,recorded_expense_id:uuid.nullable()}).strict()
 .refine(r=>(r.state==='recorded')===(r.recorded_expense_id!==null));
export const expenseReceipt=z.object({status:z.literal('ok'),request_id:uuid,state,revision,idempotent:z.boolean(),expense_id:uuid.optional()}).strict()
 .refine(r=>(r.state==='recorded')===(r.expense_id!==undefined));
const scope={actor_id:uuid,club_id:uuid,can_review:z.boolean()};
export const expenseList=z.object({kind:z.literal('club_expense_requests_v1'),...scope,rows:z.array(expenseRequest).max(100),
 has_more:z.boolean(),next_cursor:z.object({created_at:timestamp,id:uuid}).strict().nullable()}).strict().refine(p=>{
 const last=p.rows.at(-1);
 return new Set(p.rows.map(r=>r.id)).size===p.rows.length&&p.rows.every(r=>r.club_id===p.club_id)
  &&(p.has_more?!!last&&p.next_cursor?.id===last.id&&p.next_cursor.created_at===last.created_at:p.next_cursor===null);
});
const event=z.object({revision,actor_id:uuid,action:z.enum(['submitted','approved','rejected','needs_info','resubmitted','recorded']),
 created_at:timestamp,reason:z.string().max(2000).nullable(),snapshot:z.object({category,amount_vnd:z.number().int().positive().safe(),
 incurred_at:timestamp,description:z.string().min(1).max(2000),state,revision,recorded_expense_id:uuid.nullable()}).strict()}).strict();
export const expenseDetail=z.object({kind:z.literal('club_expense_request_v1'),...scope,request:expenseRequest.nullable(),events:z.array(event).max(100),
 events_has_more:z.boolean(),next_before_revision:revision.nullable(),intent_receipt:expenseReceipt.nullable(),intent_observed:z.boolean()}).strict().refine(p=>{
 if(p.intent_observed!==(p.intent_receipt!==null))return false;
 if(!p.request)return p.events.length===0&&!p.events_has_more&&p.next_before_revision===null&&p.intent_receipt===null;
 return p.request.club_id===p.club_id&&(!p.intent_receipt||p.intent_receipt.request_id===p.request.id)
  &&p.events.every((e,i)=>e.revision<=p.request!.revision&&e.snapshot.revision===e.revision&&(i===0||p.events[i-1].revision>e.revision))
  &&(p.events_has_more?p.events.length>0&&p.next_before_revision===p.events.at(-1)!.revision:p.next_before_revision===null);
});
export function expectedReceipt(data:unknown,intent:ExpensePending){
 const r=expenseReceipt.parse(data),c=intent.command;
 const expectedState=c.kind==='review'?c.decision:c.kind==='record'?'recorded':'submitted';
 if(r.request_id!==intent.requestId||r.revision!==(c.kind==='submit'?1:c.expectedRevision+1)||r.state!==expectedState)throw Error('EXPENSE_RECEIPT_MISMATCH');
 return r;
}
export function expenseRpc(intent:ExpensePending){
 const c=intent.command;
 const args={p_club_id:intent.club,p_request_id:intent.requestId};
 const form=c.kind==='submit'||c.kind==='resubmit'?{p_category:c.category,p_amount_vnd:c.amountVnd,p_incurred_at:c.incurredAt,p_description:c.description}:{};
 if(c.kind==='submit')return {name:'submit_club_expense_request_v1',args:{...args,...form}};
 const transition={...args,p_expected_revision:c.expectedRevision,p_intent_id:intent.intentId};
 if(c.kind==='resubmit')return {name:'resubmit_club_expense_request_v1',args:{...transition,...form}};
 if(c.kind==='review')return {name:'review_club_expense_request_v1',args:{...transition,p_decision:c.decision,p_reason:c.reason}};
 return {name:'record_approved_club_expense_v1',args:{...transition,p_payment_source:c.paymentSource,p_confirmed_paid:c.confirmedPaid}};
}
