import { useId, type ReactNode, type CSSProperties } from 'react';
import { formatStack, type LiveFeltProps } from '@/components/cashier/tournament-live/LiveFelt';
import { PokerCard } from '@/components/cashier/tournament-live/PokerVisuals';
import { PlayerSeatPlate, PlayerSeatPortrait } from '@/components/tracker/PlayerSeat';

const outline = 'M5 2 Q2 2 2.5 6 C3.8 19 6.5 31 11.5 39 Q13 42 19 42.5 Q70 45.5 121 42.5 Q127 42 128.5 39 C133.5 31 136.2 19 137.5 6 Q138 2 135 2 Z';

function PlateFrame() {
  const id = useId().replace(/:/g, '');
  return <svg className="lotus-plate-frame" viewBox="0 0 140 46" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id+'edge'} x2=".83" y2="1">
        <stop stopColor="var(--rim-light)"/><stop offset=".26" stopColor="var(--rim-mid)"/>
        <stop offset=".52" stopColor="var(--rim-shade)"/><stop offset=".84" stopColor="var(--rim-mid)"/>
        <stop offset="1" stopColor="var(--rim-light)"/>
      </linearGradient>
      <linearGradient id={id+'face'} x2=".16" y2="1">
        <stop stopColor="#493328"/><stop offset=".24" stopColor="#2c2524"/>
        <stop offset=".55" stopColor="#161617"/><stop offset="1" stopColor="#101014"/>
      </linearGradient>
    </defs>
    <path d={outline} fill={'url(#'+id+'face)'} stroke={'url(#'+id+'edge)'} strokeWidth="2.8"/>
    <path d="M7 5 Q70 3.8 133 5" fill="none" stroke="#fff0c6" strokeOpacity=".5"/>
    <path d="M14 38 Q15 40 22 40.5 Q70 43 118 40.5 Q125 40 126 38" fill="none" stroke="#f8d49d" strokeOpacity=".22"/>
  </svg>;
}

type Seat = LiveFeltProps['seats'][number];

export function LotusPlayerSeat({ seat, style, thumbnail, equity, checkBadge, progress, dealIndex=-1, dealCount=0, speed=1, result, hideCards, hideUnrecorded, formatAmount = formatStack, onSelect, onAmountClick, reveal = false }: {
  equity?: ReactNode;
  checkBadge?: ReactNode;
  progress?: import('@/lib/tracker-poker/spectatorTimeline').SpectatorProgress;
  dealCount?:number;
  dealIndex?:number;
  speed?:number;
  result?: 'winner'|'loser';
  seat: Seat;
  style: CSSProperties;
  thumbnail: boolean;
  hideCards?: boolean;
  hideUnrecorded?: boolean;
  formatAmount?: (amount: number) => string;
  onSelect?: () => void;
  onAmountClick?: () => void;
  reveal?: boolean;
}) {
  const allIn = Boolean(seat.is_all_in && !seat.is_folded);
  const hasPublicCards = Boolean(seat.hole_cards?.some(Boolean));
  const dealt = !hideCards && !seat.is_folded && (!hideUnrecorded || hasPublicCards);
  const expanded = dealt && (allIn || (reveal && hasPublicCards));
  const faceCards = expanded ? seat.hole_cards : undefined;
  const state = seat.is_folded ? 'folded' : allIn ? 'all-in' : 'active';
  return <div className="tilted-seat lotus-seat" data-physical-seat={seat.seat_number}
    data-result={result} data-folded={seat.is_folded || undefined} data-seat-state={state} data-expanded={expanded} style={style}>
    {equity}
    {onSelect && <button type="button" className="lotus-hud-target" onClick={onSelect} aria-label={'Thống kê '+seat.display_name}/>}
    <div className="lotus-seat-crest">
      <div className="lotus-portrait-window">
        <PlayerSeatPortrait name={seat.display_name} photo={seat.avatar_url} seat={seat.seat_number}/>
      </div>
      {dealt && <div className="lotus-hand" role="group" aria-label={faceCards?.some(Boolean) ? 'Bài công khai' : 'Hai lá úp'}>
        {[0, 1].map(i => <span key={i} className="lotus-hand-card" data-arriving={!progress && dealIndex >= 0 || undefined} style={progress ? {
            visibility:progress.kind==='deal' && progress.elapsed < (i*progress.dealSeats.length+progress.dealSeats.indexOf(seat.seat_number))*400+520 ? 'hidden' : undefined,
            transform:progress.kind==='reveal' && progress.playerId===seat.player_id ? 'rotate('+ (i===0?-10:10)+'deg) perspective(350px) rotateY('+Math.max(0,90*(1-progress.elapsed/600))+'deg)' : undefined,
          } : dealIndex >= 0 ? {animationDelay: ((i * dealCount + dealIndex) * 200 / speed + Math.max(80,260 / speed)) + "ms"} : undefined}>
          {faceCards?.[i] ? <PokerCard card={faceCards[i]} style={{width:'100%', height:'100%'}}/>
            : <span className="lotus-card-back" aria-hidden="true"/>}
        </span>)}
      </div>}
      {!thumbnail && state==='active' && checkBadge}
      {!thumbnail && state !== 'active' && <span className="lotus-seat-state">{allIn ? 'ALL IN' : 'FOLD'}</span>}
      {thumbnail && (seat.is_folded || seat.is_all_in || seat.last_action_type) && <span className="lotus-seat-state" data-action={seat.is_folded?'fold':seat.is_all_in?'all_in':seat.last_action_type}>
        {seat.is_folded?'FOLD':seat.is_all_in?'ALL IN':seat.last_action_type?.split('_').join(' ').toUpperCase()}
      </span>}
    </div>
    <div className="lotus-seat-label" data-read-zone="seat">
      {result==='winner' && (seat.net_won ?? 0)>0 && <strong className="lotus-gain">+{formatAmount(seat.net_won!)}</strong>}
      <PlateFrame/>
      <PlayerSeatPlate seat={seat.seat_number} name={seat.display_name} title={seat.display_name + ' · ' + formatAmount(seat.chip_count)} onClick={onAmountClick}>
        <strong className="tracker-seat-stack">{formatAmount(seat.chip_count)}</strong>
      </PlayerSeatPlate>
    </div>
  </div>;
}
