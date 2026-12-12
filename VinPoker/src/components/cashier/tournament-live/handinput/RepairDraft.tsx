import {useState} from 'react'
import {previewRepair,type RepairEdit,type RepairInput} from '../../../../../supabase/functions/_shared/trackerEngine/repairPreview'
import type {StandaloneHandInput} from './useStandaloneHandInput'
import {displayCard,RANKS,SUITS} from '@/components/shared/CardSlotPicker'

const moves=['fold','check','call','bet','raise','all_in']
const inputClass='min-h-12 min-w-0 rounded-lg border bg-background px-2'
export function RepairDraft({hook}:{hook:StandaloneHandInput}){
 const [edit,set]=useState<RepairEdit>({})
 const [active,select]=useState<number|null>(null)
 const input:RepairInput={
   button:hook.buttonSeat,sb:hook.deadSb?null:hook.blindSbSeat,bb:hook.blindBbSeat,
   bigBlindAnte:hook.blindLevelSnapshot?.big_blind_ante_only,
   seeds:hook.players.map(({player_id,seat_number,starting_stack})=>({player_id,seat_number,starting_stack})),
   actions:hook.actions.map(a=>({...a,action_amount:a.amount,action_type:a.action_type as RepairInput['actions'][number]['action_type']})),
   board:hook.communityCards.filter(Boolean),shown:Object.values(hook.playerHoleCards).flat().filter(Boolean)
 }
 const result=previewRepair(input,edit)
 const conflict=result.conflict
 const board=edit.board??input.board
 return <section className="space-y-3">
   <h3 className="font-bold">Xem trước bản sửa</h3>
   <p className="text-sm text-amber-200">Chỉ đối chiếu tại máy. Bản nháp chưa thay đổi dữ liệu trên bàn.</p>
   <div className="sticky top-0 z-10 rounded-lg border bg-card p-3 text-sm" role="status">
     <b>SB {result.sb??'—'} · BB {result.bb} · {result.accepted}/{input.actions.length} bước hợp lệ</b>
     {conflict?<p className="text-red-300">{conflict.order!=null?'#'+conflict.order+' · ':''}{conflict.message} {conflict.delta??conflict.expected??''}</p>:
       'pots' in result&&<p>Pot {result.pots.totalPot} · Pot phụ {result.pots.sidePots.length} · Tiếp theo {result.next?hook.playerName(result.next):'—'}</p>}
   </div>
   {hook.actions.map(a=>{
     const n=a.action_order
     return <div key={n} className="rounded-lg border p-2">
       <button type="button" className="w-full min-h-11 text-left" onClick={()=>select(active===n?null:n)}>#{n} · {a.street} · G{a.seat_number} · {edit.types?.[n]??a.action_type} {edit.amounts?.[n]??a.amount}</button>
       {active===n&&<div className="grid grid-cols-2 gap-2">
         <select className={inputClass} aria-label="Hành động" disabled={a.action_type.startsWith('post_')} value={edit.types?.[n]??a.action_type}
           onChange={e=>set({...edit,types:{...edit.types,[n]:e.target.value as RepairInput['actions'][number]['action_type']}})}>
           {(a.action_type.startsWith('post_')?[a.action_type]:moves).map(m=><option key={m}>{m}</option>)}</select>
         <input type="number" min="0" aria-label="Chip thêm" className={inputClass} value={edit.amounts?.[n]??a.amount}
           onChange={e=>set({...edit,amounts:{...edit.amounts,[n]:Number(e.target.value)}})}/>
         <small className="col-span-2">Nhập số chip thêm vào pot.</small>
       </div>}
     </div>
   })}
   <div className="flex flex-wrap gap-1">{board.map((card,i)=><select className={inputClass} aria-label={'Board '+(i+1)} key={i} value={card}
     onChange={e=>set({...edit,board:board.map((c,j)=>i===j?e.target.value:c)})}>
     {RANKS.flatMap(r=>SUITS.map(s=><option key={r+s} value={r+s}>{displayCard(r+s)}</option>))}
   </select>)}</div>
   <h4>Chọn BU</h4><div className="grid grid-cols-5 gap-1">{Array.from({length:hook.maxSeats},(_,i)=>i+1).map(n=>
     <button key={n} type="button" className="min-h-12 rounded-lg border aria-pressed:bg-amber-800" aria-pressed={(edit.button??input.button)===n} onClick={()=>set({...edit,button:n})}>{n}</button>)}</div>
   <h4>Stack đầu ván</h4>
   {input.seeds.map(p=>{
     const after='players' in result?result.players.find(s=>s.player_id===p.player_id):null
     return <label key={p.player_id} className="grid grid-cols-2 items-center gap-1 text-sm">G{p.seat_number} · {p.starting_stack}
       <input className={inputClass} type="number" min="1" value={edit.stacks?.[p.player_id]??p.starting_stack} onChange={e=>set({...edit,stacks:{...edit.stacks,[p.player_id]:Number(e.target.value)}})}/>
       {after&&<small className="col-span-2">Đã cược {after.total_bet} · Còn {after.stack}</small>}
     </label>
   })}
   <button className={inputClass} type="button" onClick={()=>set({})}>Bỏ thay đổi trong bản nháp</button>
 </section>
}
