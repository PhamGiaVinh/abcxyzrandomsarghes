import {StreetHistory} from "@/components/cashier/tournament-live/viewer-hub/ViewerActionTimeline";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, ChevronsRight } from 'lucide-react';
import type { ReplayScrubberProps } from '@/components/cashier/tournament-live/ReplayScrubber';
import { buildSpectatorTimeline, type SpectatorStep } from '@/lib/tracker-poker/spectatorTimeline';
import { createReplayRunoutPresentation } from '@/lib/tracker-poker/replayRunoutTimeline';
import { markPokerSoundGesture, playPokerLiveSound, stopTrackerPokerSounds, type PokerLiveSound } from '@/lib/pokerLiveSound';
import { Slider } from '@/components/ui/slider';
import {detectBigBlind} from '@/lib/tracker-poker/replayEngine';
import {formatViewerAmount} from '@/lib/tracker-poker/viewerAmounts';
import './lotusPreview.css';

export function LotusReplayScrubber(props: ReplayScrubberProps) {
  const steps = useMemo(() => buildSpectatorTimeline(props.hand),[props.hand]);
  const [cursor,setCursor] = useState({id:steps[0].id,elapsed:steps[0].duration});
  const [playing,setPlaying] = useState(false);
  const [speed,setSpeed] = useState(1);
  const index = Math.max(0,steps.findIndex(s=>s.id===cursor.id));
  const step=steps[index];
  const elapsed = cursor.id===step.id ? cursor.elapsed : step.duration;
  const elapsedRef=useRef(elapsed);
  elapsedRef.current=elapsed;
  const played=useRef(new Set<string>());
  const lastHand=useRef(props.hand.hand_id);
  const previousSteps=useRef(steps);
  useEffect(() => {
    if (lastHand.current!==props.hand.hand_id || !steps.some(s=>s.id===cursor.id)) {
      const oldIndex=previousSteps.current.findIndex(s=>s.id===cursor.id);
      const preceding=lastHand.current===props.hand.hand_id
        ? previousSteps.current.slice(0,oldIndex).reverse().map(s=>steps.find(next=>next.id===s.id)).find(Boolean) : undefined;
      const target=preceding??steps[0];
      setPlaying(false); setCursor({id:target.id,elapsed:target.duration}); played.current.clear();
    }
    lastHand.current=props.hand.hand_id;
    previousSteps.current=steps;
  },[steps,props.hand.hand_id,cursor.id]);
  useEffect(() => {props.onPlayingChange?.(playing);},[playing,props.onPlayingChange]);
  useEffect(() => {props.onSpeedChange?.(speed/2);},[speed,props.onSpeedChange]);
  useEffect(() => () => {stopTrackerPokerSounds(); props.onRunoutPresentation?.(null);},[props.onRunoutPresentation]);
  useEffect(() => {
    const hide = () => {if(document.hidden){setPlaying(false);stopTrackerPokerSounds();}};
    document.addEventListener('visibilitychange',hide);
    return () => document.removeEventListener('visibilitychange',hide);
  },[]);
  // One clock owns the progress of every card, sound and step. Speed changes retain elapsed time.
  useEffect(() => {
    if(!playing) return;
    let previous=performance.now(),raf=0;
    const tick=(now:number) => {
      const next=Math.min(step.duration,elapsedRef.current+(now-previous)*speed);
      previous=now; elapsedRef.current=next;
      setCursor({id:step.id,elapsed:next});
      if(next>=step.duration){
        if(index===steps.length-1){setPlaying(false);return;}
        setCursor({id:steps[index+1].id,elapsed:0}); elapsedRef.current=0; return;
      }
      raf=requestAnimationFrame(tick);
    };
    raf=requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  },[playing,speed,step.id,step.duration,index,steps]);

  const source=useRef<'playback'|'scrub'|'jump'>('jump');
  const reduced=typeof window!=='undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const visualElapsed=reduced?step.duration:elapsed;
  const complete=visualElapsed>=step.duration;
  const animateBoard = !reduced && source.current === 'playback';
  const frame=useMemo(() => ({...step.frame,spectatorProgress:{
    stepId:step.id,kind:step.kind,elapsed:visualElapsed,duration:step.duration,playerId:step.playerId,
    animateBoard,
    boardFrom:step.before.displayCards.filter(Boolean).length,
    dealSeats:step.frame.seats.filter(s=>s.is_active&&!s.is_folded).map(s=>s.seat_number).sort((a,b)=>a-b),
    complete,potIndex:step.potIndex,
  }}),[step,visualElapsed,complete,animateBoard]);
  const frameCallback=useRef(props.onFrame); frameCallback.current=props.onFrame;
  useEffect(()=>{frameCallback.current(frame,source.current);},[frame]);
  useEffect(()=>{
    props.onRunoutPresentation?.(step.kind==='result'
      ? createReplayRunoutPresentation((props.hand.hand_id??'hand')+':'+props.hand.actions.length+':lotus','static',step.potIndex??0) : null);
  },[step.id,step.kind,step.potIndex,props.hand.hand_id,props.hand.actions.length,props.onRunoutPresentation]);

  const cues=useMemo(() => {
    const list:{at:number;kind:PokerLiveSound}[]=[];
    if(step.kind==='deal') frame.spectatorProgress.dealSeats.forEach((_,i,all)=>[0,1].forEach(round=>list.push({at:(round*all.length+i)*400,kind:'deal_one'})));
    const hasAward=(step.frame.potAwards?.length??0)>0 || props.hand.publicHistoryResult?.recipients.some(r=>r.potAward>0);
    const kind = step.kind==='flop'?'deal_flop':step.kind==='turn'?'deal_turn':step.kind==='river'?'deal_river'
      :step.kind==='reveal'?'showdown':step.kind==='result'&&hasAward?'lotus_pot_award'
      : step.kind==='action' ? step.frame.latestAction?.action_type : null;
    if(kind && ['deal_flop','deal_turn','deal_river','showdown','lotus_pot_award','fold','check','call','bet','raise','all_in','post_sb','post_bb','post_ante'].includes(kind)) list.push({at:step.kind==='result'?840:0,kind:kind as PokerLiveSound});
    return list;
  },[step,frame.spectatorProgress.dealSeats.join(',')]);
  useEffect(()=>{
    if(!playing) return;
    cues.forEach((cue,i)=>{
      const key=step.id+':'+i;
      if(cue.at<=elapsed && !played.current.has(key)){
        played.current.add(key);
        if(!props.soundMuted) playPokerLiveSound(cue.kind,{profile:'tracker',bypassStoredMute:true});
      }
    });
  },[elapsed,playing,cues,step.id,props.soundMuted]);
  useEffect(()=>{if(props.soundMuted)stopTrackerPokerSounds();},[props.soundMuted]);
  const seek=(next:number)=>{
    stopTrackerPokerSounds();setPlaying(false);source.current='scrub';played.current.clear();
    const target=steps[Math.max(0,Math.min(steps.length-1,next))];
    setCursor({id:target.id,elapsed:target.duration});
  };
  const toggle=()=>{
    markPokerSoundGesture('tracker');
    if(playing){setPlaying(false);stopTrackerPokerSounds();return;}
    source.current='playback';
    if(elapsed>=step.duration){
      const next=index===steps.length-1?0:index+1;
      if(next===0)played.current.clear();
      setCursor({id:steps[next].id,elapsed:0});elapsedRef.current=0;
    }
    setPlaying(true);
  };
  const amount=(value:number)=>formatViewerAmount(value,detectBigBlind(props.hand),props.viewerAmountUnit??'chips');
  const refund=props.hand.publicSettlement?.status==='verified'&&props.hand.publicSettlement.pots.length===0
    ? props.hand.publicSettlement.refunds : [];
  const rows=steps.flatMap(s=>{
    const a=s.frame.latestAction;
    return s.kind==='action'&&a?[{actionId:s.id,seatNumber:a.seat_number,playerName:a.display_name,avatarUrl:null,
      street:a.street,actionType:a.action_type,amount:a.action_amount}]:[];
  });
  const shown=frame.spectatorProgress.animateBoard&&!complete?step.before:step.frame;
  return <><section className="lotus-transport" data-testid="replay-action-rail" aria-label="Điều khiển replay">
    <div className="flex items-center justify-between gap-2"><strong aria-live="polite">{step.label}</strong><span data-testid="lotus-step-count">{index}/{steps.length-1}</span></div>
    <div className="flex gap-2 flex-wrap">{steps.filter(s=>['flop','turn','river','result'].includes(s.kind)).map(s=><button key={s.id} onClick={()=>seek(steps.indexOf(s))}>{s.kind==='result'?s.label:s.kind.toUpperCase()}</button>)}</div>
    <Slider aria-label="Tua lại ván" value={[index]} min={0} max={steps.length-1} step={1} onValueChange={v=>seek(v[0])}/>
    <div className="flex items-center gap-2 flex-wrap">
      <button title="Về đầu" aria-label="Về đầu" onClick={()=>seek(0)}><RotateCcw size={18}/></button>
      <button title="Lùi 1 bước" aria-label="Lùi 1 bước" onClick={()=>seek(index-1)}><SkipBack size={18}/></button>
      <button title={playing?'Tạm dừng':'Phát'} aria-label={playing?'Tạm dừng':'Phát'} onClick={toggle}>{playing?<Pause size={18}/>:<Play size={18}/>}</button>
      <button title="Tiến 1 bước" aria-label="Tiến 1 bước" onClick={()=>seek(index+1)}><SkipForward size={18}/></button>
      <button title="Tới cuối (showdown)" aria-label="Tới cuối" onClick={()=>seek(steps.length-1)}><ChevronsRight size={18}/></button>
      <span className="ml-auto">Tốc độ</span>{[1,2].map(s=><button key={s} aria-pressed={s===speed} onClick={()=>setSpeed(s)}>{s}×</button>)}
    </div>
    {step.kind==='result' && <div className="lotus-result-summary">
      {step.frame.seats.filter(s=>s.pot_winner).map(s=><p key={s.player_id}>{s.display_name}{props.showdownPresentation?.winners.find(w=>w.playerId===s.player_id)?.rankingText ? ' · '+props.showdownPresentation.winners.find(w=>w.playerId===s.player_id)!.rankingText : ''}</p>)}
      {props.hand.publicHistoryResult?.status==='verified' && !step.frame.payoutVerified && <div data-testid="replay-history-verified-result">{props.hand.publicHistoryResult.recipients.map(r=><p key={r.playerId}>{r.name} · {r.netDelta>0?'+':''}{amount(r.netDelta)}</p>)}</div>}
      {refund.length>0&&<div data-testid="replay-full-refund">{refund.map(r=><p key={r.playerId}>Hoàn tiền · {props.hand.players.find(p=>p.player_id===r.playerId)?.display_name} · {amount(r.amount)}</p>)}</div>}
    </div>}
  </section>
    <details className="lotus-actions">
      <summary>Lịch sử hành động ({rows.length})</summary>
      <StreetHistory rows={rows} board={shown.displayCards} amount={amount} current={step.id}
        seek={id=>seek(steps.findIndex(s=>s.id===id))}/>
    </details>
  </>;
}
