import {useCallback,useId,useState} from 'react';
import {Button} from '@/components/ui/button';
import {useSupabaseClient,useSupabaseBackendScope} from '@/integrations/supabase/SupabaseClientContext';
import {readSetupView,setupIntentKey,type SetupChoices} from '@/lib/onlinePoker/tournamentSetup';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import {useTournamentSetup} from '@/lib/onlinePoker/useTournamentSetup';

const selectClass='mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-[#07100c] px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50';
const phaseLabel={not_prepared:'Chưa thiết lập',prepared:'Đã lưu cấu hình',running:'Đang chạy',paused:'Tạm dừng',awaiting_td:'Chờ TD chốt kết quả',complete:'Đã hoàn tất'};
const operationLabel={prepare:'lưu cấu hình chơi',open_tables:'liên kết bàn chơi',activate:'kích hoạt giải'};
type Props={scope:string;actorId:string;clubId:string;tournamentId:string};
export default function FloorSatelliteSetup(props:Props){
 const backend=useSupabaseBackendScope();
 try{if(!backend)throw Error('SETUP_BACKEND_MISSING');setupIntentKey(props.actorId,backend,props.clubId,props.tournamentId);}
 catch{return <p role="alert" className="mt-3 text-sm text-rose-200">Chưa xác minh được kết nối của thiết lập giải. Hãy tải lại trang trước khi thao tác.</p>;}
 return <FloorSatelliteSetupScope key={JSON.stringify([props.scope,backend,props.actorId,props.clubId,props.tournamentId])} {...props} backend={backend}/>;
}
function FloorSatelliteSetupScope({scope,actorId,clubId,tournamentId,backend}:Props&{backend:string}){
 const client=useSupabaseClient(),field=useId();
 const load=useCallback((signal:AbortSignal)=>readSetupView(client,tournamentId,actorId,clubId,signal),[client,tournamentId,actorId,clubId]);
 const read=useTournamentRead('setup:'+scope,load),v=read.status==='ready'?read.data:null;
 const control=useTournamentSetup(client,v,backend,{actorId,clubId,tournamentId,denied:read.status==='error'},read.refresh);
 const[selection,setSelection]=useState<SetupChoices>({maxSeats:9,anteMode:'big-blind',shortStackPriority:'blinds_first'});
 const locked=control.busy||control.journal.failed||!!control.journal.intent||!v,shown=JSON.stringify(v),noAnteConflict=selection.anteMode==='none'&&!!v?.levels.some(l=>l.ante!=='0');
 const levelsChanged=!!v?.rules&&JSON.stringify(v.rules.levels)!==JSON.stringify(v.levels),displayLevels=v?.rules?.levels??v?.levels??[];
 const prepareReady=!!v&&v.phase==='not_prepared'&&v.levelsReady&&v.liveStatus==='registering'&&!!v.startingStack&&BigInt(v.startingStack)>0n&&v.confirmedEntryCount>=2&&!noAnteConflict;
 return <div aria-label="Thiết lập giải trực tuyến" className="mt-4 border-t border-white/10 pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Thiết lập giải trực tuyến</h3><Button type="button" variant="outline" disabled={control.busy} onClick={read.refresh}>Kiểm tra thiết lập</Button></div>
  {read.status==='loading'&&<p role="status" className="mt-3 text-sm text-muted-foreground">Đang xác minh cấu hình và quyền thao tác…</p>}
  {read.status==='error'&&<p role="alert" className="mt-3 text-sm text-rose-200">Chưa xác minh được thiết lập hoặc quyền Floor. Kiểm tra kết nối và quyền truy cập rồi thử lại.</p>}
  {control.journal.failed&&<p role="alert" className="mt-3 text-sm text-rose-200">Chưa đọc được yêu cầu thiết lập đã lưu. Hãy kiểm tra bộ nhớ trình duyệt trước khi thao tác.</p>}
  {control.journal.intent&&<div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/5 p-3 text-sm text-amber-100"><p>Còn yêu cầu {operationLabel[control.journal.intent.operation]} cần xác minh. Giữ nguyên yêu cầu để kiểm tra kết quả.</p><Button type="button" variant="outline" disabled={control.busy||!v||control.journal.failed} className="mt-2 min-h-11 whitespace-normal" onClick={()=>void control.resume()}>{control.busy?'Đang kiểm tra…':'Kiểm tra yêu cầu thiết lập đã lưu'}</Button></div>}
  {control.issue&&<p role="alert" className="mt-3 text-sm text-amber-100">{control.issue}</p>}
  {control.notice&&<p role="status" className="mt-3 text-sm text-emerald-200">{control.notice}</p>}
  {v&&<>
   <p className="mt-3 text-sm text-muted-foreground">{phaseLabel[v.phase]} · {v.boundTableCount} bàn đã liên kết{v.phase==='not_prepared'?` · ${v.confirmedEntryCount} entry đủ điều kiện`:''}</p>
   {v.rules&&<p className="mt-2 text-sm text-muted-foreground">Đã lưu: {v.rules.maxSeats} ghế · {v.rules.anteMode==='none'?'Không thu ante':'Big blind đóng ante'} · {v.rules.shortStackPriority==='blinds_first'?'Ưu tiên đóng blinds':'Ưu tiên đóng ante'}</p>}
   {levelsChanged&&<p role="alert" className="mt-2 text-sm text-amber-100">Cấu trúc hiện tại khác cấu hình đã lưu. Kiểm tra Đồng hồ & blinds trước khi kích hoạt; cấu hình đã lưu được giữ nguyên.</p>}
   <details className="mt-3 rounded-xl border border-white/10 px-3 py-2"><summary className="min-h-8 cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">{v.rules?'Cấu trúc đã lưu':'Cấu trúc blinds hiện tại'} · {displayLevels.length} mức</summary><div className="overflow-x-auto"><table className="mt-2 w-full text-left text-xs"><caption className="sr-only">Cấu trúc blinds của cấu hình chơi</caption><thead><tr>{['Mức','SB','BB','Ante','Thời lượng'].map(label=><th key={label} className="px-1 py-2 font-medium text-muted-foreground" scope="col">{label}</th>)}</tr></thead><tbody>{displayLevels.map(l=><tr key={l.level} className="border-t border-white/10"><th scope="row" className="px-1 py-2">{l.isBreak?'Nghỉ':l.level}</th><td className="px-1 py-2">{Number(l.smallBlind).toLocaleString('vi-VN')}</td><td className="px-1 py-2">{Number(l.bigBlind).toLocaleString('vi-VN')}</td><td className="px-1 py-2">{Number(l.ante).toLocaleString('vi-VN')}</td><td className="px-1 py-2">{l.durationSeconds/60} phút</td></tr>)}</tbody></table></div></details>
   {v.phase==='not_prepared'&&<form className="mt-3" onSubmit={e=>{e.preventDefault();if(!locked&&prepareReady)void control.begin('prepare',selection,shown);}}>
    <div className="grid gap-3 sm:grid-cols-3">
     <label htmlFor={field+'-seats'} className="text-sm">Số ghế tối đa mỗi bàn<select id={field+'-seats'} className={selectClass} value={selection.maxSeats} disabled={locked} onChange={e=>setSelection(s=>({...s,maxSeats:Number(e.target.value)}))}>{[2,3,4,5,6,7,8,9,10].map(n=><option value={n} key={n}>{n} ghế</option>)}</select></label>
     <label htmlFor={field+'-ante'} className="text-sm">Cách thu ante<select id={field+'-ante'} className={selectClass} value={selection.anteMode} disabled={locked} onChange={e=>setSelection(s=>({...s,anteMode:e.target.value as SetupChoices['anteMode']}))}><option value="big-blind">Big blind đóng ante</option><option value="none">Không thu ante</option></select></label>
     <label htmlFor={field+'-priority'} className="text-sm">Khi stack không đủ<select id={field+'-priority'} className={selectClass} value={selection.shortStackPriority} disabled={locked} onChange={e=>setSelection(s=>({...s,shortStackPriority:e.target.value as SetupChoices['shortStackPriority']}))}><option value="blinds_first">Ưu tiên đóng blinds</option><option value="ante_first">Ưu tiên đóng ante</option></select></label>
    </div>
    <p className="mt-3 text-sm text-muted-foreground">Cấu hình và các entry đủ điều kiện tại lúc lưu được giữ cố định cho giải trực tuyến.</p>
    {!v.levelsReady&&<p className="mt-2 text-sm text-amber-100">Hãy hoàn tất cấu trúc blinds trong Đồng hồ & blinds trước khi lưu.</p>}
    {v.confirmedEntryCount<2&&<p className="mt-2 text-sm text-amber-100">Cần ít nhất hai entry đã xác nhận và hoàn tất thanh toán.</p>}
    {noAnteConflict&&<p role="alert" className="mt-2 text-sm text-amber-100">Cấu trúc giải đang có ante. Hãy chọn cách thu phù hợp hoặc kiểm tra lại cấu trúc blinds.</p>}
    <Button type="submit" className="mt-3 min-h-11" disabled={locked||!prepareReady}>{control.busy?'Đang xác minh…':'Lưu cấu hình chơi'}</Button>
   </form>}
   {v.phase==='prepared'&&v.boundTableCount===0&&<div className="mt-3"><p className="text-sm text-muted-foreground">Liên kết bàn và ghế đã xếp tại Floor để mở đúng bàn chơi của giải.</p>{v.physicalTableCount===0&&<p className="mt-2 text-sm text-amber-100">Hãy mở bàn và xếp ghế tại Floor trước khi liên kết.</p>}<Button type="button" className="mt-3 min-h-11" disabled={locked||v.physicalTableCount===0} onClick={()=>void control.begin('open_tables',undefined,shown)}>Liên kết bàn chơi đã xếp</Button></div>}
   {v.phase==='prepared'&&v.boundTableCount>0&&<div className="mt-3"><p className="text-sm text-muted-foreground">{!v.sourceClosed?'Chốt đăng ký của giải trước khi kích hoạt.':!v.fundingLocked?'Khóa phương án vé đã đủ tài trợ trước khi kích hoạt.':levelsChanged?'Hãy kiểm tra lại cấu trúc blinds đã lưu.':'Bàn đã liên kết, đăng ký đã chốt và phương án vé đã khóa. Kích hoạt sẽ bắt đầu đồng hồ giải.'}</p><Button type="button" className="mt-3 min-h-11" disabled={locked||!v.sourceClosed||!v.fundingLocked||levelsChanged} onClick={()=>void control.begin('activate',undefined,shown)}>Kích hoạt giải trực tuyến</Button></div>}
   <a className="mt-3 inline-flex min-h-11 items-center text-sm text-emerald-200 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300" href={`/ops/floor/tournaments/${tournamentId}/clock?club=${encodeURIComponent(clubId)}`}>Mở Đồng hồ & blinds</a>
  </>}
 </div>;
}
