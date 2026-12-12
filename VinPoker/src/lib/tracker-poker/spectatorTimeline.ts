import { buildReplayFrames, type ReplayFrame, type ReplayHand } from './replayEngine';

export const RIVER_REVEAL_MS = 5000;
export type SpectatorStepKind = 'start' | 'action' | 'deal' | 'reveal' | 'flop' | 'turn' | 'river' | 'result';
export interface SpectatorStep {
  id: string;
  kind: SpectatorStepKind;
  label: string;
  frame: ReplayFrame;
  before: ReplayFrame;
  duration: number;
  playerId?: string;
  potIndex?: number;
}
export interface SpectatorProgress {
  stepId: string;
  kind: SpectatorStepKind;
  elapsed: number;
  duration: number;
  playerId?: string;
  boardFrom: number;
  animateBoard?: boolean;
  dealSeats: number[];
  complete: boolean;
  potIndex?: number;
}

/** A covering player must have answered the last wager before the board runs out. */
export function isSpectatorAllInRunout(seats: ReplayFrame['seats']): boolean {
  const active = seats.filter(seat => seat.is_active && !seat.is_folded);
  if (active.length < 2 || !active.some(seat => seat.is_all_in)) return false;
  const canAct = active.filter(seat => !seat.is_all_in);
  if (canAct.length === 0) return true;
  if (canAct.length > 1 || active.some(seat => seat.current_bet == null)) return false;
  return canAct[0].current_bet! >= Math.max(...active.map(seat => seat.current_bet!));
}

/** Presentation order for a recorded hand, using its public showdown cards. */
export function buildSpectatorTimeline(hand: ReplayHand): SpectatorStep[] {
  const frames = buildReplayFrames(hand, {trackBets:true});
  const actions = [...hand.actions].sort((a,b) => a.action_order-b.action_order);
  const key = hand.hand_id ?? String(hand.hand_number);
  const final = frames[frames.length-1];
  let current: ReplayFrame = {...frames[0],displayCards:['','','','',''],holeCardsDealt:false};
  const steps: SpectatorStep[] = [];
  const add = (id:string,kind:SpectatorStepKind,label:string,frame:ReplayFrame,duration=2000,playerId?:string,potIndex?:number) => {
    steps.push({id:key+':'+id,kind,label,frame,before:current,duration,playerId,potIndex}); current=frame;
  };
  add('start','start','Bắt đầu ván',current,400);
  let dealt = false;
  const deal = () => {
    if (dealt) return;
    dealt=true;
    add('deal','deal','Chia bài', {...current,holeCardsDealt:true},hand.players.length*800+600);
  };
  const board = (count:number) => {
    for (const [size,street] of [[3,'flop'],[4,'turn'],[5,'river']] as const) {
      if (size>count || current.displayCards.filter(Boolean).length>=size || hand.community_cards.length<size) continue;
      add(street,street,street==='flop'?'Mở flop':street==='turn'?'Mở turn':'Mở river',{
        ...current,currentStreet:street,displayCards:hand.community_cards.map((c,i)=>i<size?c:'').concat(['','','','','']).slice(0,5),
        seats:current.seats.map(s=>({...s,current_bet:0,display_committed_bet:0})),
      }, street === 'river' ? RIVER_REVEAL_MS + 1250 : street === 'turn' ? 2200 : 2700);
    }
  };
  for (let i=0;i<actions.length;i++) {
    const action=actions[i];
    if (!action.action_type.startsWith('post_')) deal();
    const streetCount = action.street==='flop'?3:action.street==='turn'?4:action.street==='river'?5:0;
    board(streetCount);
    const frame = frames[i+1];
    const name=hand.players.find(p=>p.player_id===action.player_id)?.display_name ?? 'Người chơi';
    const labels:Record<string,string>={fold:'fold',call:'call',raise:'raise',bet:'bet',check:'check',all_in:'all-in',post_bb:'đóng BB',post_sb:'đóng SB',post_ante:'đóng ante'};
    add('action:'+(action.action_id ?? action.action_order), 'action',name+' '+(labels[action.action_type]??action.action_type), {
      ...frame, index:Math.min(frame.index, Math.max(0,hand.actions.length-1)),
      displayCards:current.displayCards,currentStreet:current.currentStreet,
      seats:frame.seats.map(s=>({...s,hole_cards:undefined,net_won:null,pot_winner:undefined,hand_rank:null})),
      revealHoleCards:false,showdownResult:null,payoutVerified:false,holeCardsDealt:dealt,
    },2000,action.player_id);
  }
  deal();
  const contenders=current.seats.filter(s=>!s.is_folded);
  // After all decisions, reconstruct a called all-in with the recorded faces up.
  // Streets already played (including side-pot betting) retain their original frames.
  const allInRunout = isSpectatorAllInRunout(current.seats);
  if (!allInRunout && contenders.length > 1) board(hand.community_cards.length);
  for (const seat of final.seats.filter(s=>!s.is_folded && s.hole_cards?.some(Boolean))) {
    add('reveal:'+seat.player_id,'reveal',seat.display_name+' lật '+seat.hole_cards!.join(' '),{
      ...current,seats:current.seats.map(s=>s.player_id===seat.player_id?{...s,hole_cards:seat.hole_cards}:s),
    },1600,seat.player_id);
  }
  if (allInRunout) board(hand.community_cards.length);
  const potCount=Math.max(1,final.potAwards?.length??0);
  for(let i=0;i<potCount;i++) add('result:'+i,'result',potCount>1?(i===0?'Kết quả Main pot':'Kết quả Side pot '+i):'Kết quả ván',{
    ...final,holeCardsDealt:true,displayCards:current.displayCards,
  },4000,undefined,i);
  return steps;
}
