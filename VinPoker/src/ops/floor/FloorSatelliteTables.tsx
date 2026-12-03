import {useCallback} from 'react';
import {Button} from '@/components/ui/button';
import {useOpsAuth} from '@/ops/auth/OpsAuthProvider';
import {useSupabaseClient,useSupabaseBackendScope} from '@/integrations/supabase/SupabaseClientContext';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {TOURNAMENT_PLAY_UI_ENABLED,readTournamentTables} from '@/lib/onlinePoker/tournamentReads';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';
import FloorSatelliteSetup from './FloorSatelliteSetup';
import {TournamentResultControls} from '@/components/poker/TournamentResultControls';

export default function FloorSatelliteTables({tournamentId,clubId}:{tournamentId:string;clubId:string}){
 const {user,session,loading}=useOpsAuth();const backend=useSupabaseBackendScope();
 if(!TOURNAMENT_PLAY_UI_ENABLED||loading||!user?.id||!session)return null;
 const scope=JSON.stringify([backend,user.id,sessionReadEpoch(session),clubId,tournamentId]);
 return <FloorTableScope key={scope} scope={scope} actorId={user.id} tournamentId={tournamentId} clubId={clubId}/>;
}
function FloorTableScope({scope,actorId,tournamentId,clubId}:{scope:string;actorId:string;tournamentId:string;clubId:string}){
 const client=useSupabaseClient();
 const load=useCallback(async(signal:AbortSignal)=>{
  const result=await readTournamentTables(client,tournamentId,actorId,signal);
  if(result.clubId!==clubId)throw Error('TOURNAMENT_READ_SCOPE_MISMATCH');return result;
 },[client,tournamentId,actorId,clubId]);
 const read=useTournamentRead(scope,load);
 return <section aria-label="Bàn chơi trực tuyến trong giải" className="mb-4 rounded-2xl border border-white/10 bg-[#07100c] p-4 text-white">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Bàn chơi trực tuyến</h2><Button type="button" variant="outline" onClick={read.refresh}>Làm mới danh sách bàn</Button></div>
  {read.status==='loading'&&<p role="status" className="mt-3 text-sm text-muted-foreground">Đang xác minh danh sách bàn…</p>}
  {read.status==='error'&&<p role="alert" className="mt-3 text-sm text-rose-200">Chưa xác minh được bàn và quyền Floor. Hãy kiểm tra kết nối hoặc quyền truy cập rồi làm mới.</p>}
  {read.status==='ready'&&read.data&&(read.data.status==='not_prepared'
   ?<p className="mt-3 text-sm text-muted-foreground">Giải chưa được thiết lập để chơi trên bàn trực tuyến.</p>
   :read.data.tables.length===0?<p className="mt-3 text-sm text-muted-foreground">Chưa có bàn được liên kết.</p>
   :<ul className="mt-3 grid gap-2 sm:grid-cols-2">{read.data.tables.map(table=><li key={table.tableId}><a href={`/poker/table/${table.tableId}`} aria-label={`Mở bàn ${table.tableNumber}`} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-white/10 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"><span className="font-semibold">Bàn {table.tableNumber}</span><span className="text-sm text-muted-foreground">{table.status==='closed'?'Đã đóng':table.status==='paused'?'Tạm dừng':'Mở bàn'}</span></a></li>)}</ul>)}
  <FloorSatelliteSetup scope={scope} actorId={actorId} clubId={clubId} tournamentId={tournamentId}/>
  {read.status==='ready'&&read.data?.status==='prepared'&&<TournamentResultControls scope={scope} actorId={actorId} clubId={clubId} tournamentId={tournamentId}/>}
 </section>;
}
