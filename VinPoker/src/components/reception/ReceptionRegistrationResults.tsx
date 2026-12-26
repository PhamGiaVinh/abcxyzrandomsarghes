import MemberHandoffPanel from '@/components/cashier/MemberHandoffPanel';
import ReceptionRegistrationIdentityPanel from './ReceptionRegistrationIdentityPanel';

export type ReceptionRegistration={source_kind:'v04_intent'|'registration';source_id:string;intent_id:string|null;
 registration_id:string|null;club_id:string;tournament_id:string;player_id:string;reference_code:string|null;
 player_name:string|null;tournament_name:string;registered_at:string|null;tournament_start:string|null;
 source_status:string;stage:'waiting'|'registered';accepted:boolean|null;intent_expired?:boolean|null;member_id:string|null;member_card_id:string|null};

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const nullable=(v:unknown)=>v===null||typeof v==='string';
const instant=(v:unknown)=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v));
export function isReceptionRegistration(v:unknown,club:string):v is ReceptionRegistration{
 const r=v as ReceptionRegistration;
 return !!r&&r.club_id===club&&uuid(r.source_id)&&uuid(r.tournament_id)&&uuid(r.player_id)
  &&(r.intent_id===null||uuid(r.intent_id))&&(r.registration_id===null||uuid(r.registration_id))
  &&(r.member_id===null||uuid(r.member_id))&&nullable(r.member_card_id)&&nullable(r.reference_code)&&nullable(r.player_name)
  &&typeof r.tournament_name==='string'&&typeof r.source_status==='string'&&instant(r.registered_at)&&instant(r.tournament_start)
  &&(r.intent_expired==null||(r.source_kind==='v04_intent'&&typeof r.intent_expired==='boolean'))
  &&(r.stage==='waiting'||r.stage==='registered')&&(r.accepted===null||typeof r.accepted==='boolean')
  &&(r.source_kind==='v04_intent'&&r.source_id===r.intent_id&&r.registration_id===null&&r.stage==='waiting'
   ||r.source_kind==='registration'&&r.source_id===r.registration_id);
}

function when(value:string|null){
 return value?new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Chưa có thời điểm';
}
export default function ReceptionRegistrationResults({rows,more,onUnavailable}:{rows:ReceptionRegistration[];more:boolean;onUnavailable?:()=>void}){
 return <div className="space-y-4">
  {(['waiting','registered']as const).map(stage=>{
   const current=rows.filter(row=>row.stage===stage),title=stage==='waiting'?'Hàng chờ đăng ký':'Đã đăng ký';
   return <section key={stage} aria-label={title} className="space-y-3 rounded-xl border border-border bg-card p-4">
    <h2 className="font-semibold">{title}</h2>
    <p className="text-sm text-muted-foreground">{stage==='waiting'
     ?'Chưa hoàn tất thanh toán. Chưa tính là đã đăng ký giải.'
     :'Đã ghi nhận thanh toán cho đăng ký.'}</p>
    {current.length===0?<p className="text-sm text-muted-foreground">Không có kết quả trong nhóm này.</p>
     :<ul className="space-y-3">{current.map(row=><li key={row.source_kind+':'+row.source_id}
      data-source-id={row.source_id} data-player-id={row.player_id} data-intent-id={row.intent_id??undefined}
      data-registration-id={row.registration_id??undefined} className="min-w-0 space-y-1 rounded-lg border border-border p-3 text-sm">
      <h3 className="break-words font-medium">{row.player_name||'Chưa có tên hồ sơ'}</h3>
      <p className="break-words">{row.tournament_name}</p>
      <p className="break-all">Mã yêu cầu: <strong>{row.reference_code??'Chưa có mã tham chiếu'}</strong></p>
      <p className="text-muted-foreground">Giải bắt đầu: {when(row.tournament_start)}</p>
      <p className="text-muted-foreground">Yêu cầu lúc: {when(row.registered_at)}</p>
      {row.stage==='waiting'&&row.intent_expired===true&&<p className="font-medium text-destructive">Yêu cầu đã hết hạn.</p>}
      {row.stage==='waiting'&&!row.intent_expired&&row.accepted===false&&<p className="text-muted-foreground">Khách chưa xác nhận báo giá.</p>}
      {row.member_card_id&&<p className="break-words">Mã thẻ CLB: {row.member_card_id}</p>}
      {row.intent_id&&<MemberHandoffPanel clubId={row.club_id} buyinIntentId={row.intent_id} onUnavailable={onUnavailable}/>}
      {row.intent_id&&<ReceptionRegistrationIdentityPanel clubId={row.club_id} intentId={row.intent_id} playerId={row.player_id} name={row.player_name||'Khách'} onUnavailable={onUnavailable}/>}
     </li>)}</ul>}
   </section>;
  })}
  {more&&<p role="status" className="text-sm text-muted-foreground">Đang hiển thị 30 yêu cầu. Nhập mã yêu cầu hoặc thêm thông tin để tìm chính xác.</p>}
 </div>;
}
