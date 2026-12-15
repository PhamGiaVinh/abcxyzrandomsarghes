import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties} from 'react';
import type {LiveFeltProps} from '@/components/cashier/tournament-live/LiveFelt';
import {TableMotionLayer} from '@/components/cashier/tournament-live/TableMotionLayer';
import {TableLogo} from '../TableIdentity';
import {LotusSurface, LotusSeal, LotusBetChip, LotusChips} from './LotusArtwork';
import {LotusPlayerSeat} from './LotusPlayerSeat';
import {tiltedTableLayout, at, type Point} from './tiltedTableLayout';
import type {TableMotionEvent} from '@/lib/tracker-poker/tableMotion';
import {LotusBoardCard, lotusBoardTiming, useLotusLiveBoard} from './LotusBoardCard';
import {useSpectatorEquity} from './useSpectatorEquity';
import {LotusEquity} from './LotusEquity';
import {type EquityInput} from '@/lib/poker/spectatorEquity';
import {POT_AWARD_TRAVEL_MS} from '@/lib/tracker-poker/replayRunoutTimeline';
import {isSpectatorAllInRunout} from '@/lib/tracker-poker/spectatorTimeline';
import './tiltedTablePreview.css';
import './lotusPreview.css';

export function LotusTable({data, formatAmount, pot, potLayers, thumbnail=false, showChips=(data.potSize ?? 0)>0, winnerSeats=[], collectFrom=[]}: {
 data: LiveFeltProps; formatAmount:(amount:number)=>string; pot:ReactNode; thumbnail?:boolean;
 potLayers?: ReadonlyArray<{amount:number}>;
 showChips?:boolean;
 winnerSeats?:number[];
 collectFrom?:number[];
}) {
 const ref=useRef<HTMLDivElement>(null);
 const [width,setWidth]=useState(300);
 const [pulse,setPulse]=useState<number|null>(null);
 const [flight,setFlight]=useState<number|null>(null);
 const previousChip=useRef(data.chipPush?.nonce);
 useEffect(()=>{
   const chip=data.chipPush;
   const previous=previousChip.current;
   previousChip.current=chip?.nonce;
   if (!data.motionEnabled || !chip || chip.nonce===previous || document.hidden) return;
   setFlight(chip.seatNumber);
   if(chip.kind==='all_in')setPulse(chip.seatNumber);
   const timer=window.setTimeout(()=>{setPulse(null);setFlight(null);},300);
   return ()=>{window.clearTimeout(timer);};
 },[data.chipPush?.nonce,data.motionEnabled,data.motionHandKey]);
 useEffect(()=>{setPulse(null);setFlight(null);},[data.motionHandKey,data.motionEnabled]);
 useEffect(()=>{
   const hide=()=>{if(document.hidden){setPulse(null);setFlight(null);}};
   document.addEventListener('visibilitychange',hide);
   return ()=>document.removeEventListener('visibilitychange',hide);
 },[]);
 useEffect(()=>{
   const el=ref.current;
   if(!el || typeof ResizeObserver==='undefined')return;
   const observer=new ResizeObserver(()=>setWidth(el.clientWidth));
   observer.observe(el);setWidth(el.clientWidth);
   return ()=>observer.disconnect();
 },[]);
 const [dealSeats,setDealSeats]=useState<readonly number[] | null>(null);
 const [chosenPot,setSelectedPot]=useState(0);
 const selectedPot = chosenPot < (potLayers?.length ?? 1) ? chosenPot : 0;
 useEffect(()=>setSelectedPot(0),[data.motionHandKey,data.handNumber]);
 const progress=data.spectatorProgress;
 const layout=tiltedTableLayout(width,thumbnail,'lotus',potLayers?.length);
 const cardWidth=layout.narrow?Math.min(40,width*.07):Math.min(76,width*.06);
 const seats=Object.fromEntries(Object.entries(layout.seats).map(([id,p])=>[id,{l:p.x,t:p.y}]));
 const button= data.buttonSeat!=null?layout.dealer[data.buttonSeat]:null;
 const runout=data.replayRunoutPresentation;
 const count=data.displayCards.filter(Boolean).length;
 const revealingHoleCards = progress?.kind === 'reveal' && progress.elapsed < 600;
 const equityInput=useMemo<EquityInput|null>(()=>{
   const active=data.seats.filter(s=>!s.is_folded && s.is_active);
   if (thumbnail || !isSpectatorAllInRunout(data.seats) || progress?.kind === 'result'
     || (!progress && runout && count === 5) || revealingHoleCards) return null;
   const ids=data.potBreakdown?.pots[selectedPot]?.eligible_player_ids ?? (selectedPot===0?active.map(s=>s.player_id):[]);
   const eligible=active.filter(s=>ids.includes(s.player_id));
   if(eligible.length<2 || eligible.some(s=>s.hole_cards?.filter(Boolean).length!==2))return null;
   const players=data.seats.filter(s=>s.hole_cards?.filter(Boolean).length===2).map(s=>({id:s.player_id,cards:s.hole_cards!}));
   const knownDead=data.seats.filter(s=>s.hole_cards?.filter(Boolean).length===1).flatMap(s=>s.hole_cards!.filter(Boolean));
   return {players,eligibleIds:ids,knownDead,board:data.displayCards.filter(Boolean)};
 },[data.seats,data.displayCards,data.potBreakdown,selectedPot,progress?.kind,revealingHoleCards,thumbnail,runout,count]);
 const liveBoard = useLotusLiveBoard(data.displayCards, data.motionHandKey,
   !progress && !thumbnail && !runout && !!data.motionEnabled);
 const replayBoard = progress?.animateBoard && ['flop','turn','river'].includes(progress.kind)
   ? {from:progress.boardFrom,elapsed:progress.elapsed} : null;
 const boardMotion = replayBoard ?? liveBoard;
 const boardFrom = boardMotion?.from;
 const timing = lotusBoardTiming(count);
 const revealing = !!boardMotion && boardMotion.elapsed < timing.duration + (count - boardMotion.from - 1) * timing.stagger;
 const nextOdds = useSpectatorEquity(equityInput);
 const previousBoard = useMemo(() => equityInput && boardFrom != null && (revealing || !nextOdds)
   ? {...equityInput,board:equityInput.board.slice(0,boardFrom)} : null,
 [equityInput,boardFrom,revealing,nextOdds]);
 const previousOdds = useSpectatorEquity(previousBoard);
 const odds = revealing ? previousOdds : nextOdds ?? previousOdds;
 const equityStreet = previousBoard?.board.length ?? count;
 // Resolve the whole wager (including its formatted label) before placing BU.
 const [betPoints,setBetPoints]=useState<Record<number,Point>>({});
 useLayoutEffect(()=>{
   const el=ref.current;
   if(!el||!layout.narrow)return;
   const scene=el.getBoundingClientRect();
   if(!scene.width||!scene.height)return;
   const blocked=[...el.querySelectorAll('[data-read-zone]:not(.tilted-bet),.lotus-hand,.lotus-equity,.lotus-seat-state,.tilted-logo')].map(n=>n.getBoundingClientRect());
   const next:Record<number,Point>={};
   for(const bet of el.querySelectorAll<HTMLElement>('[data-bet-seat]')){
     const n=Number(bet.dataset.betSeat), base=layout.bets[n];
     if(!base)continue;
     const {width:w,height:h}=bet.getBoundingClientRect();
     let best=Infinity, chosen=base;
     for(let dx=-12;dx<=12;dx++)for(let dy=-14;dy<=14;dy++){
       const score=dx*dx*2+dy*dy;
       if(score>=best)continue;
       const x=base.x+dx,y=base.y+dy;
       // Inscribed rounded felt, inside the raised gold rail.
       const edgeX=Math.max(0,Math.abs(x-50)+50*w/scene.width-19);
       if((edgeX/24)**2+((Math.abs(y-50)+50*h/scene.height)/24)**2>1)continue;
       const left=scene.left+x*scene.width/100-w/2,top=scene.top+y*scene.height/100-h/2;
       if(blocked.some(b=>left+w+2>b.left&&left-2<b.right&&top+h+2>b.top&&top-2<b.bottom))continue;
       best=score;chosen={x,y};
     }
     next[n]=chosen;
     blocked.push(new DOMRect(scene.left+chosen.x*scene.width/100-w/2,scene.top+chosen.y*scene.height/100-h/2,w,h));
   }
   if(JSON.stringify(next)!==JSON.stringify(betPoints))setBetPoints(next);
 });
 const bets=layout.narrow?{...layout.bets,...betPoints}:layout.bets;
 const [dealerPoint,setDealerPoint]=useState<{x:number;y:number}|null>(null);
 useLayoutEffect(()=>{
   const el=ref.current,marker=el?.querySelector('.lotus-dealer');
   if(!el||!marker||!button){setDealerPoint(null);return;}
   let active=true;
   const place=()=>{
   if(!active)return;
   const scene=el.getBoundingClientRect(),size=marker.getBoundingClientRect();
   const obstacles=[...el.querySelectorAll('[data-read-zone],.lotus-hand,.lotus-hand-card,.lotus-equity,.lotus-seat-state,.tilted-logo')].map(n=>n.getBoundingClientRect());
   const physicalSeat = layout.seats[data.buttonSeat!];
   const otherSeats = Object.values(layout.seats).filter(seat => seat !== physicalSeat);
   const distance = (x:number, y:number, seat:Point) =>
     ((x-seat.x)*scene.width)**2 + ((y-seat.y)*scene.height)**2;
   let next = button, nearest = Infinity;
   for (let x=10; x<=90; x++) for (let y=24; y<=80; y++) {
     if (((x-50)/42)**2+((y-51)/30)**2 > .89) continue;
     const toAnchor = distance(x,y,button);
     if (toAnchor >= nearest) continue;
     const toSeat = distance(x,y,physicalSeat);
     // Leave a margin at seat boundaries for fractional CSS pixels.
     if (otherSeats.some(seat => distance(x,y,seat) <= toSeat * 1.02)) continue;
     const cx=scene.left+x*scene.width/100, cy=scene.top+y*scene.height/100;
     if (obstacles.some(r => cx+size.width/2+1.5 >= r.left && cx-size.width/2-1.5 <= r.right
       && cy+size.height/2+1.5 >= r.top && cy-size.height/2-1.5 <= r.bottom)) continue;
     next={x,y}; nearest=toAnchor;
   }
   setDealerPoint(previous=>previous?.x===next.x&&previous?.y===next.y?previous:next);
   };
   place();
   el.addEventListener('load',place,true);
   void document.fonts?.ready.then(place);
   const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(place):null;
   el.querySelectorAll('.lotus-hand-card,.lotus-equity,.tilted-logo,[data-read-zone]').forEach(node=>observer?.observe(node));
   const changes = new MutationObserver(place);
   changes.observe(el, {subtree:true,childList:true,characterData:true,attributeFilter:['data-seat-state','data-expanded']});
   return ()=>{active=false;changes.disconnect();observer?.disconnect();el.removeEventListener('load',place,true);};
 },[data.buttonSeat,width,layout.h,selectedPot,odds,progress?.stepId]);
 const award=runout?.phase==='pot_award' && data.showdownPresentation?.enabled
   ? data.showdownPresentation.potLayers[runout.potAwardIndex??0] : null;
 const motionKey=data.motionHandKey??(award?runout!.key:null);
 const orderedEvents = useMemo(() => (data.motionEvents ?? [])
   .filter(event => event.kind !== 'board_reveal')
   .map(event => event.kind === 'deal_hole'
     ? {...event, seatNumbers: [...event.seatNumbers].sort((a,b) => a-b)} : event), [data.motionEvents]);
 const awards:TableMotionEvent[]=award&&motionKey?[{
   id:runout!.key+':award:'+(runout!.potAwardIndex??0),handId:motionKey,kind:'pot_award',
   awards:[{potIndex:runout!.potAwardIndex??0,amount:award.amount,
     winnerSeatNumbers:data.seats.filter(s=>award.winnerPlayerIds.includes(s.player_id)).map(s=>s.seat_number)}],
 }]:[];
 return <div ref={ref} className="tilted-scene" data-skin="lotus" data-detail={thumbnail?'thumbnail':'full'}
   data-lotus-table style={{height:layout.h,'--pod-width':layout.pod+'px'} as CSSProperties}>
   <LotusSurface/>
   {progress?.kind==='action' && progress.elapsed<600 && data.latestAction && ['post_sb','post_bb','post_ante','call','bet','raise','all_in'].includes(data.latestAction.action_type) && (()=>{
     const n=data.latestAction.seat_number,from=layout.seats[n];
     const target=data.latestAction.action_type==='post_ante'?layout.pot:bets[n];
     if(!from||!target)return null;
     const fraction=progress.elapsed/600;
     return <span className="lotus-award-flight" style={at({x:from.x+(target.x-from.x)*fraction,y:from.y+(target.y-from.y)*fraction})}><LotusBetChip/></span>;
   })()}
   {progress?.kind==='result' && progress.elapsed < 840 && data.showdownPresentation?.enabled && data.showdownPresentation.potLayers[progress.potIndex??0]?.winnerPlayerIds.map(id=>{
     const seat=data.seats.find(s=>s.player_id===id),target=seat?layout.seats[seat.seat_number]:null;
     if(!target)return null;
     const fraction=Math.min(1,progress.elapsed/840);
     return <span className="lotus-award-flight" key={id} style={{...at({x:layout.pot.x+(target.x-layout.pot.x)*fraction,y:layout.pot.y+(target.y-layout.pot.y)*fraction})}}><LotusBetChip/></span>;
   })}
   {progress?.kind==='deal' && !progress.complete && [0,1].flatMap(round=>progress.dealSeats.map((n,i)=>{
     const time=progress.elapsed-(round*progress.dealSeats.length+i)*400;
     const target=layout.seats[n];
     if(time<0||time>520||!target)return null;
     const fraction=time/520;
     return <span key={round+'-'+n} aria-hidden="true" className="lotus-flying-card" style={{left:(50+(target.x-50)*fraction)+'%',top:(50+(target.y-50)*fraction)+'%'}}><span className="lotus-card-back"/></span>;
   }))}
   {data.motionEnabled&&collectFrom.map(n=>bets[n]&&<span key={n} className="lotus-chip-collect" aria-hidden="true" style={{
     ...at(bets[n]),
     '--flight-x':(layout.pot.x-bets[n].x)*width/100+'px',
     '--flight-y':(layout.pot.y-bets[n].y)*layout.h/100+'px',
   } as CSSProperties}><LotusBetChip/></span>)}
   {flight!=null&&layout.seats[flight]&&bets[flight]&&<span key={data.chipPush?.nonce} className="lotus-chip-flight" aria-hidden="true" style={{
     ...at(layout.seats[flight]),
     '--flight-x':(bets[flight].x-layout.seats[flight].x)*width/100+'px',
     '--flight-y':(bets[flight].y-layout.seats[flight].y)*layout.h/100+'px',
   } as CSSProperties}><LotusBetChip/></span>}
   {winnerSeats.map(n=>layout.seats[n]&&<span key={n} className="lotus-winner-ring" aria-hidden="true" style={at(layout.seats[n])}/>)}
   {pulse!=null&&layout.seats[pulse]&&<span className="lotus-all-in-pulse" aria-hidden="true" style={at(layout.seats[pulse])}/>}
   <div className="tilted-logo" style={at(layout.logo)}>
     <TableLogo url={data.appearance?.logoUrl} wordmark="Variance"/>
   </div>
   <div className="tilted-board" data-read-zone="board" style={at(layout.board)}>
     {data.displayCards.map((card,i)=>{
       if(!card)return null;
       const elapsed = boardMotion && i >= boardMotion.from
         ? boardMotion.elapsed - (i - boardMotion.from) * timing.stagger : undefined;
       return <LotusBoardCard key={i} card={card} width={cardWidth} elapsed={elapsed}
         duration={timing.duration} peel={i===4}/>;
     })}
   </div>
   <div className="tilted-pot" data-read-zone="pot" style={at(layout.pot)}>
     {potLayers && potLayers.length > 1 ? <div className="lotus-pot-groups">
       {potLayers.map((layer,i)=><button type="button" key={i} className="lotus-pot-group"
         aria-label={(i===0?'Main pot':'Side pot '+i)+' · '+formatAmount(layer.amount)} aria-pressed={selectedPot===i}
         onClick={()=>{if (i===selectedPot) data.onAmountClick?.(); else setSelectedPot(i);}}>
         <LotusChips side={i===0?'left':'right'}/><strong>{formatAmount(layer.amount)}</strong>
       </button>)}
     </div> : <>{showChips && <LotusChips side="left"/>}{pot}</>}
   </div>
   {data.seats.map(seat=>layout.seats[seat.seat_number]&&<LotusPlayerSeat key={seat.seat_number} seat={seat}
     checkBadge={progress
       ? progress.kind==='action' && data.latestAction?.action_type==='check' && progress.playerId===seat.player_id &&
         (!progress.animateBoard || progress.elapsed<1200) &&
         <span className="lotus-check" style={{opacity:progress.animateBoard?Math.min(1,(1200-progress.elapsed)/220):1}}>CHECK</span>
       : data.checkCue?.seat===seat.seat_number && <span key={data.checkCue.key} className="lotus-check live">CHECK</span>}
     progress={progress}
     equity={equityInput?.eligibleIds.includes(seat.player_id)?<LotusEquity row={odds?.rows.find(r=>r.id===seat.player_id)} approximate={odds?.approximate} pending={!odds} street={equityStreet}/>:undefined}
     dealIndex={dealSeats?.indexOf(seat.seat_number) ?? -1} dealCount={dealSeats?.length ?? 0} speed={data.motionSpeed}
     result={winnerSeats.length ? winnerSeats.includes(seat.seat_number) ? 'winner' : 'loser' : undefined}
     style={at(layout.seats[seat.seat_number])} thumbnail={thumbnail} reveal
     hideCards={data.hideHoleCards || (thumbnail && seat.is_folded == null)} hideUnrecorded={data.hideUnrecordedHoleCards}
     formatAmount={formatAmount} onSelect={data.onSeatClick?()=>data.onSeatClick!(seat.seat_number):undefined}
     onAmountClick={data.onAmountClick}/>)}
   {button&&<div className="lotus-dealer" role="img" aria-label={'Nút dealer, ghế '+data.buttonSeat}
     style={at(dealerPoint??button)}><LotusSeal/></div>}
   {!thumbnail&&data.seats.map(seat=>{
     const bet=seat.display_committed_bet??seat.current_bet??0;
     const point=bets[seat.seat_number];
     return bet>0&&point?<div key={seat.seat_number} className="tilted-bet" data-bet-seat={seat.seat_number} data-read-zone="bet" style={at(point)}>
       <LotusBetChip/><span>{formatAmount(bet)}</span>
     </div>:null;
   })}
   {!thumbnail&&!progress&&<TableMotionLayer key={award?awards[0]?.id:motionKey} onDealSeats={setDealSeats} awardTravelMs={POT_AWARD_TRAVEL_MS} enabled={!!data.motionEnabled} handKey={motionKey}
     events={runout?awards:orderedEvents} seatPositions={seats} potPosition={{l:layout.pot.x,t:layout.pot.y}}
     aspectRatio={width/layout.h} speed={award?1:data.motionSpeed} dealSound={data.dealSound}/>}
 </div>;
}
