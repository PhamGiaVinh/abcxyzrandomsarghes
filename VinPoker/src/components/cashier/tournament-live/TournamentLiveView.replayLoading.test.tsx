import {render,screen,waitFor,fireEvent,cleanup,act} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {TournamentLiveView} from './TournamentLiveView';

vi.mock('@/lib/featureFlags',async(importOriginal)=>{const original=await importOriginal<typeof import('@/lib/featureFlags')>();return {...original,FEATURES:{...original.FEATURES,publicSpectatorLastHandHistory:true}};});

const publicClock={is_running:false,remaining_seconds:null,current_level:null,small_blind:null,big_blind:null,big_blind_ante:null};
const { tableRead } = vi.hoisted(() => ({ tableRead: vi.fn() }));
const {rpc,hand,target,auth,signals,liveSignals,events,statuses}=vi.hoisted(()=>({
 statuses:[] as ((status:string)=>void)[],
 liveSignals:[] as AbortSignal[],events:[] as ((event?:unknown)=>void)[],signals:[] as AbortSignal[],rpc:vi.fn(),auth:{user:null,isStaffOps:false,isClubAdmin:false},
 target:{handId:'hand',tableId:'table',handNumber:32},
 hand:{hand_id:'hand',hand_number:32,button_seat:2,community_cards:['2c','3d','7s','9c','Kc'],big_blind:200,small_blind:100,ante:0,players:[],actions:[]},
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table: string) => {
  const request = Promise.resolve(tableRead(table));
  const query = Object.assign(request, { select: () => query, eq: () => query, order: () => query, limit: () => query, abortSignal: () => query });
  return query;
},rpc:(...args:unknown[])=>{const result=Promise.resolve(rpc(...args));return Object.assign(result,{abortSignal:(signal:AbortSignal)=>{(args[0]==='get_public_tournament_table_hand_v2'?signals:liveSignals).push(signal);return result;}});},channel:()=>{const c={on:(...args:unknown[])=>{const callback=args.at(-1);if(typeof callback==='function')events.push(callback as ()=>void);return c;},subscribe:(callback:(status:string)=>void)=>{statuses.push(callback);return c;}};return c},removeChannel:vi.fn()}}));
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
vi.mock('./LiveFelt',()=>({LiveFelt:({toActId,hideHoleCards,latestAction,potSize,potBreakdown,seats,showdownPresentation}:{showdownPresentation?:{enabled:boolean};toActId?:string|null;hideHoleCards?:boolean;latestAction?:{action_type:string}|null;potSize?:number;potBreakdown?:unknown;seats?:unknown[]})=> <div data-testid="rendered-felt" data-verified={Boolean(showdownPresentation?.enabled)} data-pot={potSize} data-breakdown={JSON.stringify(potBreakdown)} data-seats={JSON.stringify(seats)} data-actor={toActId??'none'} data-hidden-cards={Boolean(hideHoleCards)} data-action={latestAction?.action_type??'none'}>Hand blinds unavailable</div>,formatStack:String,formatActionLabel:String}));
// Exercise the real parent read/presentation boundary; child completion is held
// explicitly rather than claiming this unit test is browser/DB acceptance.
vi.mock('./HandSelector',()=>({HandSelector:({onSelectHand,replayTargetState,onRetryReplayTarget}:{onSelectHand:(id:string,h:unknown)=>void;replayTargetState:{kind:string};onRetryReplayTarget?:()=>void})=><><p data-testid="target-state">{replayTargetState.kind}</p>{replayTargetState.kind==='query_error'&&<button onClick={onRetryReplayTarget}>Thử tìm lại hand</button>}<button onClick={()=>onSelectHand('hand',hand)}>Deliver replay</button></>}));
vi.mock('./ReplayScrubber',()=>({ReplayScrubber:()=>null}));
afterEach(async()=>{cleanup();await Promise.resolve();rpc.mockReset();signals.length=0;liveSignals.length=0;events.length=0;statuses.length=0;vi.useRealTimers()});
it('carries the frozen public ante through live pot and seat wager projection',async()=>{
 const players=[1,2].map(seat=>({playerId:`p${seat}`,entryNumber:1,seatNumber:seat,name:`TEST ${seat}`,
  startingStack:1000,endingStack:null,holeCards:[],avatarUrl:null}));
 const actions=[['p1','post_sb',100],['p2','post_ante',200],['p2','post_bb',200],['p1','call',100]]
  .map(([playerId,actionType,amount],index)=>({id:`a${index}`,playerId,actionType,amount,order:index+1,entryNumber:1,street:'preflop'}));
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'live',tableId:'table',tableSessionId:'session',hand:{
   id:'live-hand',handNumber:1,buttonSeat:1,status:'in_progress',board:[],pot:600,smallBlind:100,bigBlind:200,
   ante:200,bigBlindAnteOnly:true,players,actions}}:null}));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 const felt=await screen.findByTestId('rendered-felt');
 await waitFor(()=>expect(felt).toHaveAttribute('data-pot','600'));
 expect(JSON.parse(felt.getAttribute('data-breakdown')!)).toMatchObject({totalPot:600,uncalled:null});
 expect(JSON.parse(felt.getAttribute('data-seats')!).find((seat:{player_id:string})=>seat.player_id==='p2'))
  .toMatchObject({current_bet:200,chip_count:600});
});
it.each([false,true])('aborts a held URL replay resolver and rejects its late reply; hand-only=%s',async(handVisibilityOnly)=>{
 let finish!:(value:unknown)=>void;const held=new Promise(resolve=>{finish=resolve;});
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_hand_v2'?held:Promise.resolve({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
 expect(signals).toHaveLength(1);expect(signals[0].aborted).toBe(false);
 await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['visibility'],handVisibilityOnly}}));});
 expect(signals[0].aborted).toBe(true);
 await act(async()=>{finish({data:{id:'hand',tableId:'table',handNumber:32,status:'completed'},error:null});});
 expect(screen.queryByTestId('target-state')?.textContent).not.toBe('resolved');
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
});
it('clears an opened replay immediately on hand withdrawal without reloading the clock',async()=>{
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:
  name==='get_public_tournament_table_hand_v2'?{id:'hand',tableId:'table',handNumber:32,status:'completed'}:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Deliver replay'}));});
 expect(screen.getByTestId('rendered-felt')).toBeInTheDocument();
 const clockReads=rpc.mock.calls.filter(([name])=>name==='get_public_tournament_clock_summary').length;
 await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['visibility'],handVisibilityOnly:true}}));});
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(1600);});
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_clock_summary')).toHaveLength(clockReads);
});

it.each([false,true])('does not spotlight an actor after a fold has ended betting: folded=%s',async(folded)=>{
 const players=[{playerId:'p1',seatNumber:1,entryNumber:1,name:'PLAYER1',startingStack:58800,endingStack:null,holeCards:[],eliminated:false,avatarUrl:null},
  {playerId:'p2',seatNumber:2,entryNumber:1,name:'PLAYER2',startingStack:1200,endingStack:null,holeCards:[],eliminated:false,avatarUrl:null}];
 const actions=[{id:'sb',playerId:'p2',entryNumber:1,order:1,amount:100,street:'preflop',actionType:'post_sb'},
  {id:'bb',playerId:'p1',entryNumber:1,order:2,amount:200,street:'preflop',actionType:'post_bb'},
  ...(folded?[{id:'fold',playerId:'p2',entryNumber:1,order:3,amount:0,street:'preflop',actionType:'fold'}]:[])];
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:30000,
   is_running:!folded,remaining_seconds:720,current_level:19,small_blind:1750,big_blind:3500,big_blind_ante:450}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'live',tableId:'table',tableSessionId:'session',hand:{
   id:'live-hand',tournamentId:'tour',tableId:'table',tableSessionId:'session',handNumber:38,status:'in_progress',buttonSeat:2,
   board:[],pot:0,smallBlind:100,bigBlind:200,ante:0,levelNumber:1,players,actions,holeCardsPolicy:'recorded'}}:null}));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 await waitFor(()=>expect(screen.getByTestId('rendered-felt')).toHaveAttribute('data-actor',folded?'none':'p2'));
 expect(screen.getByText(/Lv\.19/)).toBeInTheDocument();expect(screen.getByText('12:00')).toBeInTheDocument();
 expect(rpc.mock.calls.some(([name])=>name==='get_tournament_clock')).toBe(false);
 await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['tables']}}));});
 await waitFor(()=>expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_table_live_or_last_hand_v2')).toHaveLength(2));
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_clock_summary')).toHaveLength(1);
 expect(screen.getByText('12:00')).toBeInTheDocument();
});

it('rejects malformed public clock fields without displaying a fabricated stopped clock',async()=>{
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{tournament_id:'tour',players_remaining:0,average_stack:0,is_running:'true'}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:null}));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 expect(await screen.findByText('Không xác minh được đồng hồ giải công khai.')).toBeInTheDocument();
 expect(rpc.mock.calls.some(([name])=>name==='get_tournament_clock')).toBe(false);
 expect(screen.queryByText('00:00')).not.toBeInTheDocument();
});

it('removes the previous hand and clock as soon as the viewer switches tournaments', async () => {
  let finishNext!: (result: unknown) => void;
  const next = new Promise(resolve => { finishNext = resolve; });
  rpc.mockImplementation(async (name: string, args: { p_tournament_id: string }) => {
    const tournamentId = args.p_tournament_id;
    if (name === 'get_public_tournament_table_live_or_last_hand_v2') {
      if (tournamentId === 'next') return next;
      return { error: null, data: { access: 'public', state: 'live', tableId: 'table', tableSessionId: 'session', hand: {
        id: 'live-hand', tournamentId, tableId: 'table', tableSessionId: 'session', handNumber: 38,
        status: 'in_progress', buttonSeat: 2, board: [], pot: 0, players: [], actions: [],
      } } };
    }
    return { error: null, data: name === 'get_public_tournament_clock_summary'
      ? [{ ...publicClock, tournament_id: tournamentId, players_remaining: 0, average_stack: 0,
          remaining_seconds: 720, current_level: 19, small_blind: 1750, big_blind: 3500, big_blind_ante: 450 }]
      : null };
  });

  const view = render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" />);
  expect(await screen.findByText(/Lv\.19/)).toBeInTheDocument();
  view.rerender(<TournamentLiveView tournamentId="next" spectator selectedTableIdOverride="other-table" />);
  expect(screen.queryByText(/Lv\.19/)).not.toBeInTheDocument();
  expect(screen.queryByText('Hand #38')).not.toBeInTheDocument();
  await act(async () => finishNext({ error: null, data: {
    access: 'public', state: 'waiting', tableId: 'other-table', tableSessionId: 'next-session', hand: null,
  } }));
  expect(screen.queryByText('Hand #38')).not.toBeInTheDocument();
  expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
});

it('holds a batched all-in and call until the observed new hand has finished dealing', async () => {
  vi.useFakeTimers();
  let started = false;
  const players = [1, 2].map(index => ({ playerId: `p${index}`, seatNumber: index, entryNumber: 1,
    name: `PLAYER${index}`, startingStack: 1000, endingStack: null, holeCards: [], eliminated: false, avatarUrl: null }));
  const actions = [
    { playerId: 'p1', actionType: 'post_sb', amount: 100 },
    { playerId: 'p2', actionType: 'post_bb', amount: 200 },
    { playerId: 'p1', actionType: 'all_in', amount: 900 },
    { playerId: 'p2', actionType: 'call', amount: 800 },
  ].map((action, index) => ({ ...action, id: `action-${index}`, entryNumber: 1, order: index + 1, street: 'preflop' }));
  rpc.mockImplementation(async (name: string) => ({ error: null, data:
    name === 'get_public_tournament_clock_summary'
      ? [{ ...publicClock, tournament_id: 'tour', players_remaining: 2, average_stack: 1000 }]
      : name === 'get_public_tournament_table_live_or_last_hand_v2'
        ? { access: 'public', state: started ? 'live' : 'waiting', tableId: 'table', tableSessionId: 'session',
            hand: started ? { id: 'new-hand', tournamentId: 'tour', tableId: 'table', tableSessionId: 'session',
              handNumber: 51, status: 'in_progress', buttonSeat: 1, board: [], pot: 2000,
              smallBlind: 100, bigBlind: 200, ante: 0, levelNumber: 1, players, actions, holeCardsPolicy: 'recorded' } : null }
        : null }));
  try {
    render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    started = true;
    await act(async () => {
      events.forEach(fn => fn({ payload: { tournamentId: 'tour', components: ['tables'] } }));
      await vi.advanceTimersByTimeAsync(100);
    });
    const felt = screen.getByTestId('rendered-felt');
    expect(felt).toHaveAttribute('data-hidden-cards', 'true');
    expect(felt).toHaveAttribute('data-action', 'post_sb');
    await act(async () => { await vi.advanceTimersByTimeAsync(1400); });
    expect(felt).toHaveAttribute('data-hidden-cards', 'false');
    expect(felt).toHaveAttribute('data-action', 'post_bb');
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(felt).toHaveAttribute('data-action', 'all_in');
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(felt).toHaveAttribute('data-action', 'call');
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});

it('reports a failed hand action read and recovers when a genuinely empty list is returned', async () => {
  const counts = { total_entries: 0, re_entries: 0, remaining: 0, seated: 0, waiting: 0, busted: 0,
    anomaly_entries: 0, anomaly_seats: 0, live_entry_stack: 0, seated_stack: 0, waiting_stack: 0 };
  const participation = { tournament_id: 'tour', average_stack: 0, counts, seats: [], entries: [] };
  rpc.mockImplementation((name: string) => ({ error: null, data: name.startsWith('get_tournament_participation') ? participation : null }));
  let failActions = true;
  tableRead.mockImplementation((table: string) => {
    if (table === 'hand_actions' && failActions) return { error: { message: 'Network unavailable' }, data: null };
    if (table === 'tournament_hands') return { error: null, data: [{ id: 'fresh-hand', hand_number: 51, table_id: 'table',
      status: 'in_progress', button_seat: 1, community_cards: [], pot_size: 0 }] };
    return { error: null, data: [] };
  });
  try {
    render(<TournamentLiveView tournamentId="tour" selectedTableIdOverride="table" />);
    expect(await screen.findByText('Chưa tải được hành động của ván này.')).toBeInTheDocument();
    expect(screen.queryByText('Hand #51')).not.toBeInTheDocument();
    failActions = false;
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Hand #51')).toBeInTheDocument();
  } finally {
    tableRead.mockReset();
  }
});

it('shows a recoverable initial read failure when the transport rejects',async()=>{
 rpc.mockRejectedValue(new Error('TEST live transport offline'));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 expect(await screen.findByText('Không tải được dữ liệu live tracker')).toBeInTheDocument();
 expect(screen.getByText('TEST live transport offline')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Thử lại'})).toBeInTheDocument();
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:null}));
 fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));
 await waitFor(()=>expect(screen.queryByText('TEST live transport offline')).not.toBeInTheDocument());
 // The recovered server state is waiting with no hand, not a populated felt.
 await screen.findByText('Waiting...');
 expect(screen.queryByText('Không tải được dữ liệu live tracker')).not.toBeInTheDocument();
});

it('does not present an empty live felt while the selected replay payload is pending',async()=>{
 rpc.mockImplementation(async(name:string)=>({error:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:
  name==='get_public_tournament_table_hand_v2'?{id:'hand',tableId:'table',handNumber:32,status:'completed'}:null}));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await screen.findByRole('button',{name:'Deliver replay'});
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
 expect(screen.getByText('Replay chưa sẵn sàng')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Deliver replay'}));
 await waitFor(()=>expect(screen.getByTestId('rendered-felt')).toBeInTheDocument());
 expect(screen.queryByText('Replay chưa sẵn sàng')).not.toBeInTheDocument();
});

it('bounds a hung replay target, rejects its late result, and retries the same target explicitly',async()=>{
 let resolve!:(value:unknown)=>void;const held=new Promise(done=>{resolve=done;});let hold=true;
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_hand_v2'&&hold?held:Promise.resolve({error:null,data:
 name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
 name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:
 name==='get_public_tournament_table_hand_v2'?{id:'hand',tableId:'table',handNumber:32,status:'completed'}:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
 expect(screen.getByTestId('target-state')).toHaveTextContent('query_error');
 expect(signals).toHaveLength(1);expect(signals[0].aborted).toBe(true);
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
 await act(async()=>{resolve({data:{id:'hand',tableId:'table',handNumber:32,status:'completed'},error:null});});
 expect(screen.getByTestId('target-state')).toHaveTextContent('query_error');hold=false;
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Thử tìm lại hand'}));});
 expect(screen.getByTestId('target-state')).toHaveTextContent('resolved');
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_table_hand_v2')).toHaveLength(2);
});
it('turns a rejected replay target read into a recoverable query error',async()=>{
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_hand_v2'?Promise.reject(new Error('offline target')):Promise.resolve({error:null,data:name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:null}));
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await waitFor(()=>expect(screen.getByTestId('target-state')).toHaveTextContent('query_error'));
 expect(screen.getByRole('button',{name:'Thử tìm lại hand'})).toBeInTheDocument();
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();expect(signals[0].aborted).toBe(true);
});
it('aborts an owned replay target read when its viewer unmounts',async()=>{
 rpc.mockImplementation(()=>new Promise(()=>{}));
 const view=render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 expect(signals).toHaveLength(1);view.unmount();expect(signals[0].aborted).toBe(true);
});

it('ends initial viewer loading when a core public read never settles',async()=>{
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_live_or_last_hand_v2'?new Promise(()=>{}):Promise.resolve({data:name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:null,error:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
 expect(screen.getByText('Không tải được dữ liệu live tracker')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Thử lại'})).toBeInTheDocument();
 expect(screen.getByText('Chưa tải được dữ liệu bàn trong thời gian chờ. Hãy thử lại.')).toBeInTheDocument();
 expect(liveSignals.length).toBeGreaterThan(0);expect(liveSignals.every(s=>s.aborted)).toBe(true);
});
it('shares an ongoing initial read with realtime refresh bursts instead of superseding it',async()=>{
 rpc.mockImplementation(()=>new Promise(()=>{}));vi.useFakeTimers();
 render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 await act(async()=>{events.forEach(fn=>{const event={payload:{tournamentId:'tour',components:['tables']}};fn(event);fn(event);fn(event);});await vi.advanceTimersByTimeAsync(1001);});
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_table_live_or_last_hand_v2')).toHaveLength(1);
});
it('recovers the core read explicitly after timeout and never publishes its late response',async()=>{
 let done!:(v:unknown)=>void;const held=new Promise(resolve=>{done=resolve;});let hold=true;
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_live_or_last_hand_v2'&&hold?held:Promise.resolve({error:null,data:name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});hold=false;
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));});
 expect(screen.getByText('Waiting...')).toBeInTheDocument();
 await act(async()=>{done({data:{access:'revoked'},error:null});});
 expect(screen.getByText('Waiting...')).toBeInTheDocument();expect(screen.queryByText('Không tải được dữ liệu live tracker')).not.toBeInTheDocument();
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_table_live_or_last_hand_v2')).toHaveLength(2);
});
it('aborts the current core read when the viewer unmounts',()=>{
 rpc.mockImplementation(()=>new Promise(()=>{}));const view=render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 expect(liveSignals).toHaveLength(1);expect(rpc.mock.calls.some(([name])=>name==='get_tournament_clock')).toBe(false);
 view.unmount();expect(liveSignals.every(signal=>signal.aborted)).toBe(true);
});
it('requires a fresh access read on reconnect and rejects the pre-disconnect public reply',async()=>{
 vi.spyOn(Math,'random').mockReturnValue(.99);
 let finish!:(value:unknown)=>void;const held=new Promise(resolve=>{finish=resolve;});let calls=0;
 rpc.mockImplementation((name:string)=>name==='get_public_tournament_table_live_or_last_hand_v2'&&++calls===1?held:Promise.resolve({error:null,data:
 name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'revoked'}:
 name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
 await act(async()=>{statuses.forEach(fn=>{fn('SUBSCRIBED');fn('CHANNEL_ERROR');fn('SUBSCRIBED');});await vi.advanceTimersByTimeAsync(2201);});
 expect(rpc.mock.calls.filter(([name])=>name==='get_public_tournament_table_live_or_last_hand_v2')).toHaveLength(2);
 expect(screen.getByText('Bàn này không còn được công khai.')).toBeInTheDocument();
 await act(async()=>{finish({error:null,data:{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}});});
 expect(screen.getByText('Bàn này không còn được công khai.')).toBeInTheDocument();expect(screen.queryByText('Waiting...')).not.toBeInTheDocument();
});
it.each([false,true])('clears an already displayed hand after denial even with a summary failure=%s',async(summaryFailure)=>{
 let revoked=false;
 rpc.mockImplementation(async(name:string)=>({error:revoked&&summaryFailure&&name==='get_public_tournament_clock_summary'?{message:'summary unavailable'}:null,data:
  name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:0,average_stack:0}]:
  name==='get_public_tournament_table_live_or_last_hand_v2'?(revoked?{access:'revoked'}:{access:'public',state:'waiting',tableId:'table',tableSessionId:'session',hand:null}):
  name==='get_public_tournament_table_hand_v2'?{id:'hand',tableId:'table',handNumber:32,status:'completed'}:null}));
 vi.useFakeTimers();render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" initialReplayTarget={target}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Deliver replay'}));});
 expect(screen.getByTestId('rendered-felt')).toBeInTheDocument();revoked=true;
 await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['clock']}}));await vi.advanceTimersByTimeAsync(1001);});
 expect(screen.queryByTestId('rendered-felt')).not.toBeInTheDocument();
 expect(screen.getByText('Bàn này không còn được công khai.')).toBeInTheDocument();
});

it.each([false, true])('reads verified completion on opening last hand; observed live=%s', async (observed) => {
  let completed = !observed;
  const players = [1, 2].map(seat => ({playerId:`p${seat}`,entryNumber:1,seatNumber:seat,name:`TEST ${seat}`,
    startingStack:1000,endingStack:seat===1?1200:800,holeCards:[],avatarUrl:null}));
  const actions = [{id:'a1',playerId:'p1',entryNumber:1,street:'preflop',actionType:'post_sb',amount:200,order:1},
    {id:'a2',playerId:'p2',entryNumber:1,street:'preflop',actionType:'post_bb',amount:200,order:2},
    {id:'a3',playerId:'p2',entryNumber:1,street:'preflop',actionType:'fold',amount:0,order:3}];
  const settlement={schemaVersion:'settlement-outcome-v1',status:'verified',players:[
    {playerId:'p1',potAward:400,refund:0,netDelta:200},{playerId:'p2',potAward:0,refund:0,netDelta:-200}],
    pots:[{potId:'main-0',kind:'main',amount:400,winnerIds:['p1'],allocations:[{potId:'main-0',winnerId:'p1',amount:400}]}],refunds:[],handRanks:[]};
  rpc.mockImplementation(async(name:string)=>({error:null,data:
    name==='get_public_tournament_clock_summary'?[{...publicClock,tournament_id:'tour',players_remaining:2,average_stack:1000}]:
    name==='get_public_tournament_settlement'?settlement:
    name==='get_public_tournament_table_live_or_last_hand_v2'?{access:'public',state:completed?'last_completed':'live',tableId:'table',tableSessionId:'session',hand:{
      id:'settled-hand',tournamentId:'tour',tableId:'table',tableSessionId:'session',handNumber:2,buttonSeat:1,status:completed?'completed':'in_progress',board:[],pot:400,
      smallBlind:100,bigBlind:200,ante:0,players,actions}}:null}));
  render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table"/>);
  await screen.findByTestId('rendered-felt');
  if(observed){
    completed=true;
    await act(async()=>{events.forEach(fn=>fn({payload:{tournamentId:'tour',components:['tables']}}));});
  }
  await waitFor(()=>expect(screen.getByTestId('rendered-felt')).toHaveAttribute('data-verified','true'));
  expect(rpc.mock.calls.some(([name,args])=>name==='get_public_tournament_settlement'&&args.p_hand_id==='settled-hand')).toBe(true);
});

it('hides the old tournament clock on rejoin until the delayed metadata read completes', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(.99);
  vi.useFakeTimers();
  let level = 1;
  rpc.mockImplementation(async (name: string) => ({ error: null, data:
    name === 'get_public_tournament_table_live_or_last_hand_v2'
      ? { access: 'public', state: 'live', tableId: 'table', tableSessionId: 'session', hand: {
          id: 'hand-' + level, tournamentId: 'tour', tableId: 'table', tableSessionId: 'session',
          handNumber: level, levelNumber: level, smallBlind: 100 * level, bigBlind: 200 * level,
          status: 'in_progress', buttonSeat: 2, board: [], pot: 0, players: [], actions: [],
        } }
      : name === 'get_public_tournament_clock_summary'
        ? [{ ...publicClock, tournament_id: 'tour', players_remaining: 0, average_stack: 0,
            remaining_seconds: 720, current_level: level, small_blind: 100 * level, big_blind: 200 * level }]
        : null }));
  render(<TournamentLiveView tournamentId="tour" spectator selectedTableIdOverride="table" />);
  await act(async () => {
    statuses.forEach(fn => fn('SUBSCRIBED'));
    await vi.advanceTimersByTimeAsync(2500);
  });
  expect(screen.getByText(/Lv\.1 /)).toBeInTheDocument();
  level = 2;
  await act(async () => {
    statuses.forEach(fn => { fn('CHANNEL_ERROR'); fn('SUBSCRIBED'); });
    await vi.advanceTimersByTimeAsync(2500);
  });
  expect(screen.getByText('Hand #2')).toBeInTheDocument();
  expect(screen.queryByText(/Lv\.1 /)).not.toBeInTheDocument();
  expect(screen.queryByText('12:00')).not.toBeInTheDocument();
  await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
  expect(screen.getByText(/Lv\.2 /)).toBeInTheDocument();
});
