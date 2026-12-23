import { StrictMode } from 'react';
import {render,screen,waitFor,fireEvent,cleanup,act} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {TournamentLiveView} from './TournamentLiveView';

const publicClock={is_running:false,remaining_seconds:null,current_level:null,small_blind:null,big_blind:null,big_blind_ante:null};
vi.mock('@/lib/featureFlags',async(importOriginal)=>{const original=await importOriginal<typeof import('@/lib/featureFlags')>();return {...original,FEATURES:{...original.FEATURES,publicSpectatorLastHandHistory:true}};});
const {rpc,target,auth,signals,liveSignals,events,statuses}=vi.hoisted(()=>({
 statuses:[] as ((status:string)=>void)[],
 liveSignals:[] as AbortSignal[],events:[] as ((event?:unknown)=>void)[],signals:[] as AbortSignal[],rpc:vi.fn(),auth:{user:null,isStaffOps:false,isClubAdmin:false},
 target:{handId:'hand',tableId:'table',handNumber:32},
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{const result=Promise.resolve(rpc(...args));return Object.assign(result,{abortSignal:(signal:AbortSignal)=>{(args[0]==='get_public_tournament_table_hand_v2'?signals:liveSignals).push(signal);return result;}});},channel:()=>{const c={on:(...args:unknown[])=>{const callback=args.at(-1);if(typeof callback==='function')events.push(callback as ()=>void);return c;},subscribe:(callback:(status:string)=>void)=>{statuses.push(callback);return c;}};return c},removeChannel:vi.fn()}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>auth}));
vi.mock('@/lib/publicTableTransport',()=>({readPublicTableRequest:async(_url:string,_key:string,tour:string,table:string,signal:AbortSignal,_send:typeof fetch,mode?:string)=>{
 liveSignals.push(signal);
 const result=await rpc('get_public_tournament_table_live_or_last_hand_v2',{p_tournament_id:tour,p_tournament_table_id:table});
 if(mode!=='table-clock'||result.error)return result;
 if(result.data?.access!=='public')return {data:{table:result.data,clock:[]},error:null};
 const clock=await rpc('get_public_tournament_clock_summary',{p_tournament_id:tour});
 return clock.error?clock:{data:{table:result.data,clock:clock.data},error:null};
}}));
vi.mock('@/components/tracker/useTournamentTableAppearance',()=>({useTournamentTableAppearance:()=>({data:undefined})}));
vi.mock('@/components/td-ai/TdAiAssistantPanel',()=>({TdAiAssistantPanel:()=>null}));
vi.mock('@/lib/tracker-poker/useTrackerRunoutSounds',()=>({useTrackerRunoutSounds:()=>{}}));
vi.mock('@/lib/pokerLiveSound',async(importOriginal)=>({...await importOriginal<typeof import('@/lib/pokerLiveSound')>(),playPokerLiveSound:vi.fn(),markPokerSoundGesture:vi.fn()}));
vi.mock('./LiveFelt',()=>({LiveFelt:({toActId,chipPush,spectatorProgress,latestAction}:{toActId?:string|null;chipPush?:{seatNumber:number}|null;spectatorProgress?:{kind:string};latestAction?:{seat_number:number}})=> <div data-testid="rendered-felt" data-chip-seat={(spectatorProgress?.kind==='action'?latestAction?.seat_number:chipPush?.seatNumber)??'none'} data-actor={toActId??'none'}>Hand blinds unavailable</div>,formatStack:String,formatActionLabel:String}));

// Keep both HandSelector and ReplayScrubber real: the earlier parent tests
// deliberately mock child completion and cannot cover this async boundary.
beforeEach(()=>vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}}));
afterEach(()=>{cleanup();rpc.mockReset();signals.length=0;liveSignals.length=0;events.length=0;statuses.length=0;vi.unstubAllGlobals();});
it.each(['waiting','closed','inactive','last_completed'])('opens an explicitly scoped replay on a %s table while the unrelated live catalog is not prepared',async state=>{
 const payload={id:'hand',tableId:'table',handNumber:32,status:'completed',buttonSeat:1,board:[],pot:300,smallBlind:100,bigBlind:200,ante:0,
  players:[{playerId:'p1',seatNumber:1,name:'PLAYER1',startingStack:1000,endingStack:null,holeCards:[]},{playerId:'p2',seatNumber:2,name:'PLAYER2',startingStack:1000,endingStack:null,holeCards:[]}],
  actions:[{id:'sb',playerId:'p1',street:'preflop',actionType:'post_sb',amount:100,order:1},{id:'bb',playerId:'p2',street:'preflop',actionType:'post_bb',amount:200,order:2},{id:'fold',playerId:'p1',street:'preflop',actionType:'fold',amount:0,order:3}]};
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_table_hand_v2'?payload:
  name==='get_public_tournament_settlement'?null:
  name==='get_public_tournament_table_history_v2'?{access:'public',items:[],nextCursor:null}:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state,tableId:'table',tableSessionId:'session',hand:state==='last_completed'?payload:null}:
  name==='get_public_tournament_viewer_snapshot_v2'?{ok:true,access:'preparing',tournamentId:'tour',sections:{}}:null}));
 // LiveHub supplies a replay target, with no independent live-table override.
 render(<StrictMode><TournamentLiveView tournamentId="tour" spectator initialReplayTarget={target}/></StrictMode>);
 const rail=await screen.findByTestId('replay-action-rail');expect(rail).toBeVisible();
 const slider=screen.getByRole('slider',{name:'Tua lại ván'});expect(slider).toHaveAttribute('aria-valuemax','5');
 fireEvent.click(screen.getByTitle('Tiến 1 bước',{exact:true}));await waitFor(()=>expect(slider).toHaveAttribute('aria-valuenow','1'));
 if(state==='last_completed'){
  fireEvent.click(screen.getByTitle('Phát',{exact:true}));
  await waitFor(()=>expect(screen.getByTestId('rendered-felt')).toHaveAttribute('data-chip-seat','2'),{timeout:2500});
 }
 if(state==='last_completed'){
  fireEvent.click(screen.getByRole('button',{name:'Xem trực tiếp'}));
  expect(screen.queryByTestId('replay-action-rail')).not.toBeInTheDocument();
  state='closed';
  await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['tables']}}));});
  expect(await screen.findByText('Phiên bàn đã đóng',{}, {timeout:3000})).toBeVisible();
  expect(screen.queryByTestId('replay-action-rail')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Phát lại'}));
  expect(await screen.findByTestId('replay-action-rail')).toBeVisible();
 }
});
it('retains an authoritative access denial on the replay target table',async()=>{
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'revoked'}:
  name==='get_public_tournament_table_hand_v2'?{id:'hand',tableId:'table',handNumber:32,status:'completed'}:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]:null}));
 render(<StrictMode><TournamentLiveView tournamentId="tour" spectator initialReplayTarget={target}/></StrictMode>);
 expect(await screen.findByText('Bàn này không còn được công khai.')).toBeInTheDocument();
 expect(screen.queryByTestId('replay-action-rail')).not.toBeInTheDocument();
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
});
it('keeps a new replay table when the old target response arrives late',async()=>{
 let finishOld!:(value:unknown)=>void;const heldOld=new Promise(resolve=>{finishOld=resolve;});
 const next={handId:'hand-next',tableId:'table-next',handNumber:33};
 const payload={id:next.handId,tableId:next.tableId,handNumber:33,status:'completed',buttonSeat:1,board:[],pot:300,smallBlind:100,bigBlind:200,ante:0,
  players:[{playerId:'p1',seatNumber:1,name:'PLAYER1',startingStack:1000,endingStack:null,holeCards:[]},{playerId:'p2',seatNumber:2,name:'PLAYER2',startingStack:1000,endingStack:null,holeCards:[]}],
  actions:[{id:'sb',playerId:'p1',street:'preflop',actionType:'post_sb',amount:100,order:1},{id:'bb',playerId:'p2',street:'preflop',actionType:'post_bb',amount:200,order:2},{id:'fold',playerId:'p1',street:'preflop',actionType:'fold',amount:0,order:3}]};
 rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{
  if(name==='get_public_tournament_table_hand_v2'&&args.p_hand_id==='hand')return heldOld;
  return Promise.resolve({error:null,data:
   name==='get_public_tournament_table_hand_v2'?payload:
   name==='get_public_tournament_table_history_v2'?{access:'public',items:[],nextCursor:null}:
   name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]:
   name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'closed',tableId:args.p_tournament_table_id,tableSessionId:'session',hand:null}:null});
 });
 const view=render(<TournamentLiveView tournamentId="tour" spectator initialReplayTarget={target}/>);
 await waitFor(()=>expect(signals).toHaveLength(1));const oldSignal=signals[0];
 view.rerender(<TournamentLiveView tournamentId="tour" spectator initialReplayTarget={next}/>);
 await screen.findByTestId('replay-action-rail');expect(screen.getByText('Hand #33')).toBeInTheDocument();
 expect(oldSignal.aborted).toBe(true);
 await act(async()=>{finishOld({error:null,data:{...payload,id:'hand',tableId:'table',handNumber:32}});});
 expect(screen.getByTestId('replay-action-rail')).toBeVisible();expect(screen.getByText('Hand #33')).toBeInTheDocument();
 expect(screen.queryByText('Hand #32')).not.toBeInTheDocument();
});
it.each(['hand-first','settlement-first'] as const)('finishes exact replay across a table hint with %s responses',async(order)=>{
 let finishHand!:(value:unknown)=>void,finishSettlement!:(value:unknown)=>void;
 const heldHand=new Promise(resolve=>{finishHand=resolve;}),heldSettlement=new Promise(resolve=>{finishSettlement=resolve;});
 const payload={id:'hand',tableId:'table',handNumber:32,status:'completed',buttonSeat:1,board:[],pot:300,smallBlind:100,bigBlind:200,ante:0,
  players:[{playerId:'p1',seatNumber:1,name:'PLAYER1',startingStack:1000,endingStack:null,holeCards:[]},{playerId:'p2',seatNumber:2,name:'PLAYER2',startingStack:1000,endingStack:null,holeCards:[]}],
  actions:[{id:'sb',playerId:'p1',street:'preflop',actionType:'post_sb',amount:100,order:1},{id:'bb',playerId:'p2',street:'preflop',actionType:'post_bb',amount:200,order:2},{id:'fold',playerId:'p1',street:'preflop',actionType:'fold',amount:0,order:3}]};
 let handReads=0;
 rpc.mockImplementation((name:string)=>{
  if(name==='get_public_tournament_table_hand_v2'){handReads++;return handReads<=2?Promise.resolve({error:null,data:payload}):heldHand;}
  if(name==='get_public_tournament_settlement')return heldSettlement;
  if(name==='get_public_tournament_table_history_v2')return Promise.resolve({error:null,data:{access:'public',items:[],nextCursor:null}});
  if(name==='get_public_tournament_clock_summary')return Promise.resolve({error:null,data:[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]});
  if(name==='get_public_tournament_table_live_or_last_hand_v2')return Promise.resolve({error:null,data:{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}});
  return Promise.resolve({error:null,data:null});
 });
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await waitFor(()=>expect(rpc.mock.calls.some(([name])=>name==='get_public_tournament_settlement')).toBe(true));
 expect(screen.queryByTestId('replay-action-rail')).not.toBeInTheDocument();
 await act(async()=>{if(order==='hand-first')finishHand({error:null,data:payload});else finishSettlement({error:null,data:null});});
 await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['tables']}}));});
 expect(screen.queryByTestId('replay-action-rail')).not.toBeInTheDocument();
 await act(async()=>{if(order==='hand-first')finishSettlement({error:null,data:null});else finishHand({error:null,data:payload});});
 const rail=await screen.findByTestId('replay-action-rail');expect(rail).toBeVisible();
 const slider=screen.getByRole('slider',{name:'Tua lại ván'});expect(slider).toHaveAttribute('aria-valuemax','5');
 fireEvent.click(screen.getByTitle('Tiến 1 bước',{exact:true}));await waitFor(()=>expect(slider).toHaveAttribute('aria-valuenow','1'));
});
