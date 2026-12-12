import {useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties} from 'react';
import type {LiveFeltProps} from '@/components/cashier/tournament-live/LiveFelt';
import {PokerCard} from '@/components/cashier/tournament-live/PokerVisuals';
import {TableMotionLayer} from '@/components/cashier/tournament-live/TableMotionLayer';
import {TableLogo} from '../TableIdentity';
import {LotusSurface, LotusSeal, LotusBetChip, LotusChips} from './LotusArtwork';
import {LotusPlayerSeat} from './LotusPlayerSeat';
import {tiltedTableLayout, at, lotusIdentity} from './tiltedTableLayout';
import type {TableMotionEvent} from '@/lib/tracker-poker/tableMotion';
import {POT_AWARD_TRAVEL_MS} from '@/lib/tracker-poker/replayRunoutTimeline';
import './tiltedTablePreview.css';
import './lotusPreview.css';

export function LotusTable({data, formatAmount, pot, thumbnail=false, showChips=(data.potSize ?? 0)>0, winnerSeats=[], collectFrom=[]}: {
 data: LiveFeltProps; formatAmount:(amount:number)=>string; pot:ReactNode; thumbnail?:boolean;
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
 const layout=tiltedTableLayout(width,thumbnail,'lotus');
 const cardWidth=thumbnail?15:layout.narrow?Math.min(32,width*.059):Math.min(60,width*.052);
 const seats=Object.fromEntries(Object.entries(layout.seats).map(([id,p])=>[id,{l:p.x,t:p.y}]));
 const button= data.buttonSeat!=null?layout.dealer[data.buttonSeat]:null;
 const runout=data.replayRunoutPresentation;
 const award=runout?.phase==='pot_award' && data.showdownPresentation?.enabled
   ? data.showdownPresentation.potLayers[runout.potAwardIndex??0] : null;
 const motionKey=data.motionHandKey??(award?runout!.key:null);
 const orderedEvents=useMemo(() => (data.motionEvents ?? []).map(event => event.kind === "deal_hole"
   ? {...event, seatNumbers: [...event.seatNumbers].sort((a,b) => a-b)} : event), [data.motionEvents]);
 const awards:TableMotionEvent[]=award&&motionKey?[{
   id:runout!.key+':award:'+(runout!.potAwardIndex??0),handId:motionKey,kind:'pot_award',
   awards:[{potIndex:runout!.potAwardIndex??0,amount:award.amount,
     winnerSeatNumbers:data.seats.filter(s=>award.winnerPlayerIds.includes(s.player_id)).map(s=>s.seat_number)}],
 }]:[];
 return <div ref={ref} className="tilted-scene" data-skin="lotus" data-detail={thumbnail?'thumbnail':'full'}
   data-lotus-table style={{height:layout.h,'--pod-width':layout.pod+'px'} as CSSProperties}>
   <LotusSurface/>
   {data.motionEnabled&&collectFrom.map(n=>layout.bets[n]&&<span key={n} className="lotus-chip-collect" aria-hidden="true" style={{
     ...at(layout.bets[n]),
     '--flight-x':(layout.pot.x-layout.bets[n].x)*width/100+'px',
     '--flight-y':(layout.pot.y-layout.bets[n].y)*layout.h/100+'px',
   } as CSSProperties}><LotusBetChip/></span>)}
   {flight!=null&&layout.seats[flight]&&layout.bets[flight]&&<span key={data.chipPush?.nonce} className="lotus-chip-flight" aria-hidden="true" style={{
     ...at(layout.seats[flight]),
     '--flight-x':(layout.bets[flight].x-layout.seats[flight].x)*width/100+'px',
     '--flight-y':(layout.bets[flight].y-layout.seats[flight].y)*layout.h/100+'px',
   } as CSSProperties}><LotusBetChip/></span>}
   {winnerSeats.map(n=>layout.seats[n]&&<span key={n} className="lotus-winner-ring" aria-hidden="true" style={at(layout.seats[n])}/>)}
   {pulse!=null&&layout.seats[pulse]&&<span className="lotus-all-in-pulse" aria-hidden="true" style={at(layout.seats[pulse])}/>}
   <div className="tilted-logo" style={at(lotusIdentity.wordmark)}><TableLogo url={data.appearance?.logoUrl}/></div>
   <div className="tilted-board" data-read-zone="board" style={at(layout.board)}>
     {data.displayCards.map((card,i)=>card?<PokerCard key={i} card={card} style={{width:cardWidth,height:cardWidth*1.4}}/>:null)}
   </div>
   <div className="tilted-pot" data-read-zone="pot" style={at(layout.pot)}>{showChips && <LotusChips side="left"/>}{pot}</div>
   {data.seats.map(seat=>layout.seats[seat.seat_number]&&<LotusPlayerSeat key={seat.seat_number} seat={seat}
     dealIndex={dealSeats?.indexOf(seat.seat_number) ?? -1} dealCount={dealSeats?.length ?? 0} speed={data.motionSpeed}
     result={winnerSeats.length ? winnerSeats.includes(seat.seat_number) ? 'winner' : 'loser' : undefined}
     style={at(layout.seats[seat.seat_number])} thumbnail={thumbnail} reveal
     hideCards={data.hideHoleCards || (thumbnail && seat.is_folded == null)} hideUnrecorded={data.hideUnrecordedHoleCards}
     formatAmount={formatAmount} onSelect={data.onSeatClick?()=>data.onSeatClick!(seat.seat_number):undefined}
     onAmountClick={data.onAmountClick}/>)}
   {button&&<div className="lotus-dealer" role="img" aria-label={'Nút dealer, ghế '+data.buttonSeat}
     style={at(button)}><LotusSeal/></div>}
   {!thumbnail&&data.seats.map(seat=>{
     const bet=seat.display_committed_bet??seat.current_bet??0;
     const point=layout.bets[seat.seat_number];
     return bet>0&&point?<div key={seat.seat_number} className="tilted-bet" data-read-zone="bet" style={at(point)}>
       <LotusBetChip/><span>{formatAmount(bet)}</span>
     </div>:null;
   })}
   {!thumbnail&&<TableMotionLayer key={award?awards[0]?.id:motionKey} onDealSeats={setDealSeats} awardTravelMs={POT_AWARD_TRAVEL_MS} enabled={!!data.motionEnabled} handKey={motionKey}
     events={runout?awards:orderedEvents} seatPositions={seats} potPosition={{l:layout.pot.x,t:layout.pot.y}}
     aspectRatio={width/layout.h} speed={award?1:data.motionSpeed} dealSound={data.dealSound}/>}
 </div>;
}
