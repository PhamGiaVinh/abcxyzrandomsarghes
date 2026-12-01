import { useEffect, useRef, useState } from "react";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { assertMutationOk, OPS_FLOOR_REFUND_CLEARANCE_ENABLED } from "@/ops/opsMutations";
import { useTournamentOps } from "@/ops/workspace/TournamentOpsProvider";
import {useOpsAuth} from '@/ops/auth/OpsAuthProvider';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';

type RefundRow = {
  id: string; registration_id: string; player_name: string; reference_code: string;
  amount: number; reason: string; status: "requested" | "floor_cleared";
};

export default function FloorRefundClearance() {
  const {user,session,loading}=useOpsAuth();const {snapshot}=useTournamentOps();
  if(!OPS_FLOOR_REFUND_CLEARANCE_ENABLED||loading||!user?.id||!session?.access_token)return null;
  return <FloorRefundScope key={JSON.stringify([user.id,sessionReadEpoch(session),snapshot.clubId,snapshot.tournamentId])} actorId={user.id} clubId={snapshot.clubId} tournamentId={snapshot.tournamentId}/>;
}
function FloorRefundScope({actorId,clubId,tournamentId}:{actorId:string;clubId:string;tournamentId:string}) {
  const client = useSupabaseClient();
  const [rows, setRows] = useState<RefundRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const alive=useRef(false),mutation=useRef<AbortController|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;mutation.current?.abort();};},[]);

  useEffect(() => {
    let active = true,generation=0,flight:AbortController|null=null;
    const stop=()=>{generation++;flight?.abort();flight=null;};
    const load = async () => {
      if(!active||document.hidden||flight)return;const controller=new AbortController(),epoch=++generation;flight=controller;
      try{
        const {data,error:rpcError}=await observeTrackerContextRead(client.rpc('cashier_floor_refunds_v1' as never,{p_tournament_id:tournamentId} as never).abortSignal(controller.signal));
        if(!active||document.hidden||epoch!==generation)return;
        const result=data as unknown as {ok:boolean;actor_id?:string;club_id?:string;tournament_id?:string;rows?:RefundRow[]};
        if(rpcError||!result?.ok||result.actor_id!==actorId||result.club_id!==clubId||result.tournament_id!==tournamentId||!Array.isArray(result.rows)||!result.rows.every(validRefundRow))throw Error('unverified');
        setRows(result.rows);setError(null);
      }catch{if(active&&!document.hidden&&epoch===generation){setRows([]);setError('Chưa xác minh được quyền và yêu cầu hoàn tiền. Hãy kiểm tra lại kết nối hoặc quyền Floor.');}}
      finally{controller.abort();if(flight===controller)flight=null;}
    };
    const refresh=()=>{stop();setRows([]);setError(null);if(!document.hidden)void load();};
    void load();
    const timer = window.setInterval(() => { void load(); }, 2000);
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return () => { active = false;stop();window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh); };
  }, [client, actorId,clubId,tournamentId, revision]);
  return <section className="mt-5 rounded-2xl border border-amber-300/20 bg-[#101810] p-4">
    <h2 className="text-lg font-semibold text-white">Yêu cầu hoàn buy-in · Floor</h2>
    <p className="mt-1 text-xs text-[#a9baae]">Xử lý chip và kết thúc lượt bằng công cụ Floor trước. Nút này chỉ xác nhận điều kiện; thu ngân chi tiền ở quầy.</p>
    {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
    {!rows.length ? <p className="mt-3 text-sm text-[#a9baae]">Không có yêu cầu đang chờ.</p> :
      <div className="mt-3 space-y-2">{rows.map((row) => <article key={row.id} className="rounded-xl border border-white/10 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{row.player_name}</strong>
          <span>{new Intl.NumberFormat("vi-VN").format(row.amount)} VND</span></div>
        <p className="mt-1 break-all font-mono text-xs text-[#a9baae]">{row.reference_code}</p>
        <p className="mt-2 text-[#cbd6cc]">{row.reason}</p>
        {row.status === "requested" ? <button type="button" disabled={busyId !== null}
          onClick={async () => {
            if (!window.confirm(`Floor đã xử lý chip và kết thúc lượt của ${row.player_name}?`)) return;
            if(document.hidden||mutation.current)return;
            const controller=new AbortController();mutation.current=controller;setBusyId(row.id);setError(null);
            const deadline=setTimeout(()=>controller.abort(),15000);
            try {
              const { data, error: rpcError } = await client.rpc("cashier_floor_clear_refund_v1" as never, {
                p_refund_id: row.id,
              } as never).abortSignal(controller.signal);
              if(!alive.current||document.hidden)return;
              assertMutationOk(data,rpcError);
            } catch {
              if(alive.current&&!document.hidden)setError('Chưa xác minh được kết quả xác nhận. Hệ thống sẽ đọc lại; không tự gửi lại thao tác.');
            } finally {
              clearTimeout(deadline);controller.abort();if(mutation.current===controller)mutation.current=null;
              if(alive.current){setBusyId(null);setRevision(v=>v+1);}
            }
          }} className="mt-3 min-h-11 rounded-lg border border-amber-300/40 px-4 font-semibold text-amber-200 disabled:opacity-40">
          Đã xử lý chip/lượt · xác nhận cho thu ngân</button>
          : <p className="mt-3 text-emerald-200">Đã thông qua · chờ thu ngân ghi nhận chi hoàn</p>}
      </article>)}</div>}
  </section>;
}

function validRefundRow(row:RefundRow):boolean{
 const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 return !!row&&typeof row==='object'&&uuid(row.id)&&uuid(row.registration_id)&&Number.isSafeInteger(row.amount)&&row.amount>0
  &&typeof row.player_name==='string'&&typeof row.reference_code==='string'&&typeof row.reason==='string'&&['requested','floor_cleared'].includes(row.status);
}
