import {useEffect, useState} from "react";
import type {StandaloneHandInput} from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
import {FEATURES} from "@/lib/featureFlags";
import {waitForManualPlayerResponse} from "@/lib/floorManualPlayerIntent";
import {loadTrackerVoiceRuntimeContext} from "@/lib/trackerVoice/api";
import {isTrackerVoiceUiEnabled} from "@/lib/trackerVoice/uiGate";
import {DeviceMeter} from "./DeviceMeter";

type Probe = {scope:string; runtime:Awaited<ReturnType<typeof loadTrackerVoiceRuntimeContext>> | null; ms:number};

// Diagnostic only. Never acquire a lease, mint a token or start capture here.
export function TrackerPreflight({hook,trackerAllowed,offlinePreview=false}:{hook:StandaloneHandInput;trackerAllowed:boolean;offlinePreview?:boolean}){
  const [request,setRequest]=useState(0);
  const [online,setOnline]=useState(navigator.onLine);
  const [probe,setProbe]=useState<Probe|null>(null);
  const [slow,setSlow]=useState(false);
  const {tournamentId,tournamentTableId,handId,handStarted}=hook;
  const allowed=!offlinePreview && trackerAllowed && !hook.isReadOnly;
  const scope=JSON.stringify([tournamentId,tournamentTableId,handId,handStarted,hook.voiceSessionScope,request]);
  useEffect(()=>{
    const lost=()=>{setOnline(false);setProbe(null)};
    const retry=()=>{setOnline(true);setRequest(i=>i+1)};
    window.addEventListener("online",retry);
    window.addEventListener("offline",lost);
    return ()=>{
      window.removeEventListener("online",retry);
      window.removeEventListener("offline",lost);
    };
  },[]);
  useEffect(()=>{
    setProbe(null);
    if(!allowed || !online || !tournamentTableId || !tournamentId)return;
    let live=true;
    const start=performance.now();
    void waitForManualPlayerResponse(loadTrackerVoiceRuntimeContext(tournamentId,tournamentTableId))
      .catch(()=>null).then(runtime=>{
        if(live)setProbe({scope,runtime,ms:Math.round(performance.now()-start)});
      });
    return ()=>{live=false};
  },[scope,allowed,online,tournamentId,tournamentTableId]);
  useEffect(()=>{
    let last=performance.now(),delays=0,count=0,frame=0;
    setSlow(false);
    const sample=(now:number)=>{
      if(document.hidden)return;
      if(now-last>150) delays++;
      last=now;
      if(++count<30)frame=requestAnimationFrame(sample);
      else setSlow(delays>=2);
    };
    frame=requestAnimationFrame(sample);
    return ()=>cancelAnimationFrame(frame);
  },[request]);

  const result=allowed && online && probe?.scope===scope ? probe : null;
  const runtime=result?.runtime;
  const blocked=hook.actionSyncBlocked || hook.submitting || hook.orphanHand ||
    hook.tableContextReadState!=="ready" || ["uncertain","sending","error"].includes(hook.syncPhase);
  const matches=!!runtime && !blocked && (handStarted
    ? !!handId && runtime.active_hand?.hand_id===handId && runtime.active_hand.status==="in_progress"
    : !runtime.active_hand);
  const ready=matches && FEATURES.trackerVoiceInput && isTrackerVoiceUiEnabled(runtime)
    && runtime?.can_mint_session && !runtime.correction_pending && runtime.config.correction_state==="ready";
  const checks=[
    ["Máy chủ", offlinePreview?"Mô phỏng ngoại tuyến":!online?"Mất mạng":!allowed?"Chưa kiểm tra":!result?"Đang kiểm tra…":
      runtime?"Phản hồi "+result.ms+" ms":"Chưa xác minh được",!!runtime],
    ["Quyền giữ bàn",offlinePreview?"Chưa xác minh":allowed?"Floor đã cấp quyền":"Chưa có quyền ghi",allowed],
    ["Trạng thái ván",matches?(handStarted?"Đúng ván đang nhập":"Chưa có ván đang chạy"):
      runtime?"Cần đồng bộ lại ván":"Chưa đối chiếu",matches],
    ["Nhận diện",ready?"Có thể kết nối Voice":"Voice chưa sẵn sàng",ready],
  ] as const;
  return <section className="my-2 rounded-xl border border-amber-600/40 bg-[#210406] p-3 text-[#fff1dc]" aria-label="Kiểm tra trước khi nhập">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">Kiểm tra bàn · {hook.tableName ?? "Tracker"}</h2>
      <button type="button" className="min-h-12 rounded-lg border border-amber-500/50 px-4" onClick={()=>setRequest(i=>i+1)}>Kiểm tra lại</button>
    </div>
    <dl className="my-2 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4" aria-live="polite">
      {checks.map(([label,value,ok])=><div key={label}>
        <dt className="text-amber-100/75">{label}</dt>
        <dd className={ok?"font-semibold text-[#91ef85]":"font-semibold text-amber-300"}>{value}</dd>
      </div>)}
    </dl>
    {slow && <p role="status" className="text-amber-300">Màn hình đang phản hồi chậm. Đóng bớt ứng dụng rồi kiểm tra lại.</p>}
    <DeviceMeter/>
  </section>;
}
