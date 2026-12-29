import {useCallback,type ReactNode} from 'react';
import {Button} from '@/components/ui/button';
import {supabase} from '@/integrations/supabase/client';
import {readPlayContext,type TournamentPlayContext} from '@/lib/onlinePoker/tournamentReads';
import {useTournamentRead} from '@/lib/onlinePoker/useTournamentRead';

export function OnlinePokerModeGate({tableId,actorId,scope,practice,tournament}:{tableId:string;actorId:string|null;scope:string;practice:ReactNode;tournament:(context:TournamentPlayContext)=>ReactNode}){
 const load=useCallback((signal:AbortSignal)=>readPlayContext(supabase,tableId,actorId,signal),[tableId,actorId]);
 const read=useTournamentRead(scope,load);
 if(read.status==='ready'&&read.data){
  if(read.data.mode==='practice')return <>{practice}</>;
  if(read.data.mode==='tournament')return <>{tournament(read.data)}</>;
  return <main className="mx-auto max-w-lg p-6"><p role="status">Không tìm thấy bàn.</p></main>;
 }
 return <main className="mx-auto flex min-h-[60dvh] max-w-lg flex-col justify-center gap-4 p-6">
  {read.status==='loading'?<p role="status">Đang xác minh bàn và quyền truy cập…</p>:<p role="alert">Chưa xác minh được bàn hoặc quyền truy cập. Hãy kiểm tra kết nối và tài khoản.</p>}
  <Button type="button" onClick={read.refresh}>Kiểm tra lại bàn</Button>
 </main>;
}
