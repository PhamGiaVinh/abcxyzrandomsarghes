import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { TextEncoder } from "node:util";
import type { ManualFinishIntent } from "@/lib/trackerManualFinish";

function manualFinishResponse(intent: ManualFinishIntent) {
  mock.handFinished = true;
  const total = intent.payload.players.reduce<number>((sum, row) => sum + (row as { starting_stack: number }).starting_stack, 0);
  return { data: { data: { ok: true, status: "success", hand_id: intent.hand_id,
    actor_id: intent.actor_id, request_id: intent.request_id, intent,
    table_session_id: intent.table_session_id, control_epoch: intent.control_epoch,
    expected_source_revision: intent.source_revision, committed_source_revision: intent.source_revision + 1,
    starting_total: total, ending_total: total } }, error: null };
}

const mock = vi.hoisted(() => ({
  committed: false,
  handFinished: false,
  readError: false,
  readId: "81100000-0000-4000-8000-000000000008",
  metadataSession: "81100000-0000-4000-8000-000000000006" as string | null,
  readback: null as Promise<unknown> | null,
  resume: false,
  paidAnte: 0,
  deferred: false,
  tableReadFails: false,
  manualRevision: 12,
  seatStack: 30000,
  resumeRead: null as Promise<unknown> | null,
  lineageReadFails: false,
  seatReadFails: false,
  seatReadThrows: false,
  seatReadback: null as Promise<unknown> | null,
  lastHandReadback: null as Promise<unknown> | null,
  twoPlayerFold: false,
  activeBetting: false,
  resumeCards: undefined as unknown,
  resumeBoard: [] as unknown,
  resumeCardError: false,
  resumeCardRead: null as Promise<unknown> | null,
  resumeAllIn: false,
  sidepot: false,
  lineageReadback: null as Promise<unknown> | null,
  readFilters: [] as Array<[string, unknown]>,
  invoke: vi.fn(),
  errorToast: vi.fn(),
  successToast: vi.fn(),
  warningToast: vi.fn(),
  heartbeat: vi.fn(),
  displayOutcome: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: mock.errorToast, success: mock.successToast, warning: mock.warningToast, info: vi.fn() } }));
vi.mock("@/lib/tracker-poker/recordedHandDisplayOutcome",()=>({ensureRecordedHandDisplayOutcome:mock.displayOutcome}));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: new Proxy({}, { get: (_, key) => key === "floorDeferredTrackerMoveV1" && mock.deferred }) }));
vi.mock("react-router-dom", () => ({ useSearchParams: () => [new URLSearchParams(), vi.fn()] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: mock.resume ? { id: "81100000-0000-4000-8000-000000000001" } : null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) },
  functions: { invoke: mock.invoke },
  rpc: async (name: string) => {
    if(name==='heartbeat_lock')mock.heartbeat();
    if (name === "get_tracker_hand_input_tables_v4") {
      if (mock.tableReadFails) throw new Error("table metadata unavailable");
      return { data: { ok: true, tables: [{ table_id: "81100000-0000-4000-8000-000000000004", tournament_table_id: "81100000-0000-4000-8000-000000000004",
        table_name: "Test", table_session_id: "81100000-0000-4000-8000-000000000006", control_epoch: 1,
        max_seats: 9, player_count: 1, has_live_hand: true, control_mode: "tracker", can_manual_cards: true }] }, error: null };
    }
    return { data: name === "get_tournament_tables" ? [{ table_id: "81100000-0000-4000-8000-000000000004", table_name: "Test" }] : name === "get_next_hand_number" ? 2 : name === "heartbeat_lock" ? { status: "success", locked_by: "81100000-0000-4000-8000-000000000001" } : null, error: null };
  },
  from: (table: string) => {
    let cols = "";
    const filters:Record<string,unknown>={};
    const result = () => ({ data: mock.paidAnte && table === "tournament_seats"
      ? [1000,1000,200+mock.paidAnte].map((chip_count,i)=>({player_id:"p"+(i+1),entry_number:1,seat_number:i+1,chip_count,player_name:"TEST "+(i+1)}))
      : mock.paidAnte && table === "hand_actions"
      ? [["p2","post_sb",100],["p3","post_ante",mock.paidAnte],["p3","post_bb",200],["p1","raise",500],["p2","call",400],
          ...["flop","turn","river"].flatMap(street=>[["p2","check",0,street],["p1","check",0,street]])]
          .map(([player_id,action_type,action_amount,street="preflop"],i)=>({player_id,action_type,action_amount,street,entry_number:1,action_order:i+1}))
      : mock.paidAnte && table === "tournament_hands" && (cols === "*" || cols.includes("tracker_level_number"))
      ? {tracker_level_number:1,tracker_small_blind:100,tracker_big_blind:200,tracker_bba:200,
          tracker_big_blind_ante_only:true,tracker_sb_position:2,tracker_bb_position:3}
      : table === "tournaments" ? { id: "81100000-0000-4000-8000-000000000002" }
      : table === "tournament_tables" ? (cols.includes("max_seats") ? { max_seats: 9, table_session_id: mock.metadataSession } : [])
      : table === "tournament_seats" ? (mock.twoPlayerFold ? (mock.sidepot?[1,2,3]:[1,2]).map(n=>({player_id:`p${n}`,entry_number:1,seat_number:n,chip_count:mock.sidepot?n*100:30000,player_name:`TEST ${n}`}))
        : [{ player_id: "p1", entry_number: 1, seat_number: 1, chip_count: mock.seatStack, player_name: "TEST" }])
      : table === "hand_actions" ? (mock.sidepot ? [{player_id:"p1",action_type:"post_sb",action_amount:100,action_order:1,street:"preflop"},{player_id:"p2",action_type:"post_bb",action_amount:200,action_order:2,street:"preflop"},{player_id:"p3",action_type:"all_in",action_amount:300,action_order:3,street:"preflop"}] : mock.twoPlayerFold ? [
        {player_id:'p1',action_type:'post_sb',action_amount:100,action_order:1,street:'preflop'},
        {player_id:'p2',action_type:'post_bb',action_amount:200,action_order:2,street:'preflop'},
        ...(mock.resumeAllIn ? [{player_id:'p1',action_type:'all_in',action_amount:29900,action_order:3,street:'preflop'},
          {player_id:'p2',action_type:'all_in',action_amount:29800,action_order:4,street:'preflop'}]
          : !mock.activeBetting ? [{player_id:'p1',action_type:'fold',action_amount:0,action_order:3,street:'preflop'}] : []),
      ] : [])
      : table === "hand_players" ? (mock.resumeCards??(mock.twoPlayerFold?[1,2]:[1]).map(n=>({player_id:`p${n}`,entry_number:1,hole_cards:[]})))
      : table === "tournament_hands" && cols === "id, hand_number" ? (mock.handFinished ? null : { id: "81100000-0000-4000-8000-000000000008", hand_number: 1 })
      : table === "tournament_hands" && cols === "id, button_seat, status, is_voided" ? (mock.handFinished && filters.table_id === "81100000-0000-4000-8000-000000000004"
        ? { id: "81100000-0000-4000-8000-000000000008", button_seat: 1, status: "completed", is_voided: false } : null)
      : table === "tournament_hands" && cols.includes("source_revision") ? { id: "81100000-0000-4000-8000-000000000008", tournament_id: "81100000-0000-4000-8000-000000000002",
        table_id: "81100000-0000-4000-8000-000000000004", tournament_table_id: "81100000-0000-4000-8000-000000000004", table_session_id: "81100000-0000-4000-8000-000000000006",
        source_revision: mock.manualRevision, status: mock.handFinished ? "completed" : "in_progress", is_voided: false }
      : table === "tournament_hands" && cols.includes("is_voided") ? { id: mock.readId, is_voided: mock.committed }
      : table === "tournament_hands" && mock.resume && cols.includes("community_cards") ? { id: "81100000-0000-4000-8000-000000000008", hand_number: 1, table_id: "81100000-0000-4000-8000-000000000004", button_seat: 1, community_cards: mock.resumeBoard,
        // Explicit frozen positions required by the existing resume boundary.
        // Single-seat seam models a dead SB; do not infer unknown legacy blinds.
        tracker_sb_position:mock.paidAnte?2:mock.twoPlayerFold?1:2,tracker_bb_position:mock.paidAnte?3:mock.twoPlayerFold?2:1 }
      : table === "tournament_hands" && mock.resume && (cols === "*" || cols.includes("tracker_level_number")) ? { tracker_level_number: null, tracker_small_blind: null, tracker_big_blind: null, tracker_bba: null }
      : null, error: (cols.includes("is_voided") && mock.readError)
        || (table==='tournament_seats' && mock.seatReadFails) || (table==='hand_players' && mock.resumeCardError)
        || (cols.includes("tracker_sb_position") && mock.lineageReadFails) ? new Error("read unavailable") : null });
    const chain = () => query;
    const query = { select: (value: string) => { cols = value; return query; },
      filter: chain, in: chain, order: chain, limit: chain, maybeSingle: chain, single: chain,
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown): Promise<unknown> => (table==='tournament_seats' && mock.seatReadThrows
        ? Promise.reject(new Error('seat transport rejected')) : table==='hand_players' && mock.resumeCardRead ? mock.resumeCardRead
        : table==='tournament_seats' && mock.seatReadback ? mock.seatReadback
        : cols === "id, button_seat, status, is_voided" && mock.lastHandReadback ? mock.lastHandReadback
        : cols === "id, is_voided" && mock.readback ? mock.readback
        : cols.includes("tracker_sb_position") && mock.lineageReadback ? mock.lineageReadback
        : cols.includes("community_cards") && mock.resumeRead ? mock.resumeRead : Promise.resolve(result())).then(resolve, reject),
      eq: (key: string, value: unknown) => {
      filters[key]=value;
      if (table === "tournament_hands" && cols === "id, is_voided") mock.readFilters.push([key, value]);
      return query;
    } };
    return query;
  },
} }));
import { useStandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
beforeEach(() => { mock.handFinished=false; mock.activeBetting=false; vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("TextEncoder", TextEncoder);
  mock.paidAnte=0;mock.sidepot=false;mock.resumeBoard=[];mock.resumeCards=undefined;mock.resumeCardError=false;mock.resumeCardRead=null;mock.resumeAllIn=false;
  vi.useRealTimers();mock.seatReadback=null;mock.lastHandReadback=null;
  mock.lineageReadFails=false;mock.seatReadFails=false;mock.seatReadThrows=false;mock.twoPlayerFold=false;mock.lineageReadback=null;
  mock.displayOutcome.mockResolvedValue({ok:true,status:'already_verified'}); });

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); mock.committed = false; mock.readError = false; mock.readId = "81100000-0000-4000-8000-000000000008"; mock.readFilters = []; mock.metadataSession = "81100000-0000-4000-8000-000000000006"; mock.readback = null; mock.resume = false; mock.deferred = false; mock.tableReadFails = false; mock.manualRevision = 12; sessionStorage.clear(); localStorage.clear(); mock.seatStack = 30000; mock.resumeRead = null; });
describe("void unknown response through the real controller", () => {
  it.each([100,200])("retains the main pot and side pot when resuming a short BB with %i ante", async ante => {
    mock.resume = mock.twoPlayerFold = mock.deferred = true;
    mock.paidAnte = ante;
    mock.resumeBoard = ["Ah", "5s", "2d", "Jc", "9d"];
    mock.resumeCards = [["Kh","Ks"],["Qh","Qs"],["As","Ad"]].map((hole_cards,i) =>
      ({player_id: "p"+(i+1), entry_number: 1, hole_cards}));
    const {result}=renderHook(()=>useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(()=>expect(result.current.tableLoadState).toBe("ready"));
    await act(async()=>{await result.current.handleTableChange("81100000-0000-4000-8000-000000000004");});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    expect(result.current.reviewPotBreakdown.pots.map(p=>p.amount)).toEqual([600+ante,600]);
    act(()=>result.current.handleAutoSettle());
    expect(result.current.endingStacks).toEqual({p1:1100,p2:500,p3:600+ante});
    expect(result.current.showdownLayers.map(p=>p.winner_player_ids)).toEqual([["p3"],["p1"]]);
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it.each([false,true])('does not replace stacks with a whole-pot split when refund or sidepot exists (sidepot=%s)',async sidepot=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;mock.sidepot=sidepot;
    if(sidepot)mock.resumeCards=[1,2,3].map(n=>({player_id:'p'+n,entry_number:1,hole_cards:[]}));
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    const before={...result.current.endingStacks};
    act(()=>{result.current.handleToggleWinner('p1');});
    act(()=>{result.current.handleConfirmShowdownResult();});
    expect(result.current.endingStacks).toEqual(before);
    expect(mock.errorToast).toHaveBeenCalledWith('Hand có side pot hoặc tiền cược dư. Hãy tự chấm bài hoặc nhập chính xác stack cuối của từng người.');
    expect(mock.invoke).not.toHaveBeenCalled();
  });

  it.each([undefined,{},0,['ZZ','2h','3d'],['As','As','2h'],['As'],['As','Kd'],
    ['As','Kd','Qc','Jh','Ts','9s'],['As',null,'2h','3d'],['']])('blocks unverified persisted board %j before claiming the hand',async board=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;mock.resumeBoard=board;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    expect(result.current.handStarted).toBe(false);expect(result.current.orphanHand).not.toBeNull();
    expect(mock.heartbeat).not.toHaveBeenCalled();expect(mock.invoke).not.toHaveBeenCalled();
  });
  it('restores a valid persisted flop with legacy trailing empty slots without another write',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;mock.resumeBoard=['2h','3d','4c',null,null];
    mock.resumeCards=[{player_id:'p1',entry_number:1,hole_cards:['As','Ad']},{player_id:'p2',entry_number:1,hole_cards:['Ks','Kd']}];
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    expect(result.current.communityCards).toEqual(['2h','3d','4c',null,null]);
    expect(result.current.playerHoleCards).toEqual({p1:['As','Ad'],p2:['Ks','Kd']});
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it('restores persisted hole cards for the exact resumed participation without another write',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    mock.resumeCards=[{player_id:'p1',entry_number:1,hole_cards:['As','Ad']},{player_id:'p2',entry_number:1,hole_cards:['Ks','Kd']}];
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    expect(result.current.playerHoleCards).toEqual({p1:['As','Ad'],p2:['Ks','Kd']});
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it('continues a fully persisted all-in reveal without broadcasting the same cards again',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.resumeAllIn=true;mock.deferred=true;
    mock.resumeCards=[{player_id:'p1',entry_number:1,hole_cards:['As','Ad']},{player_id:'p2',entry_number:1,hole_cards:['Ks','Kd']}];
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    expect(result.current.workflowState).toBe('enter_flop');expect(mock.invoke).not.toHaveBeenCalled();
  });
  it.each(['entry','duplicate','invalid','missing','read_error'])('does not resume or manufacture cards from %s card evidence',async(kind)=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    mock.resumeCards=[{player_id:'p1',entry_number:kind==='entry'?2:1,hole_cards:kind==='invalid'?['ZZ','Ad']:['As','Ad']},
      ...(kind==='missing'?[]:[{player_id:'p2',entry_number:1,hole_cards:kind==='duplicate'?['As','Kd']:['Ks','Kd']}])];
    mock.resumeCardError=kind==='read_error';
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(mock.errorToast).toHaveBeenCalled());
    expect(result.current.handStarted).toBe(false);expect(result.current.playerHoleCards).toEqual({});
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it('discards persisted cards when their resume read completes in a different table scope',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    let complete!:(value:unknown)=>void;mock.resumeCardRead=new Promise(resolve=>{complete=resolve;});
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.orphanHand).not.toBeNull());
    // The new table has no live hand. Do not make both table scopes return the
    // same orphan/card promise (which would model a legitimate second resume).
    mock.handFinished=true;mock.resumeCardRead=null;
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    await act(async()=>{complete({data:[{player_id:'p1',entry_number:1,hole_cards:['As','Ad']},{player_id:'p2',entry_number:1,hole_cards:['Ks','Kd']}],error:null});});
    expect(result.current.playerHoleCards).toEqual({});expect(mock.invoke).not.toHaveBeenCalled();
  });
  it('requires an explicit current-scope all-in confirmation and consumes it only once',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    mock.invoke.mockResolvedValue({data:{status:'success',data:{status:'success',source:'manual',action_id:'action-3',voice_event_id:null}},error:null});
    act(()=>{result.current.handleDockAction('all_in');});
    expect(mock.invoke).not.toHaveBeenCalled();expect(result.current.pendingAllIn?.stack).toBeGreaterThan(0);
    act(()=>{result.current.cancelPendingAllIn();});expect(result.current.pendingAllIn).toBeNull();expect(mock.invoke).not.toHaveBeenCalled();
    act(()=>{result.current.handleDockAction('all_in');});
    await act(async()=>{result.current.confirmPendingAllIn();result.current.confirmPendingAllIn();});
    expect(mock.invoke).toHaveBeenCalledOnce();expect(result.current.pendingAllIn).toBeNull();
    const body=mock.invoke.mock.calls[0][1].body;
    expect(body.action).toBe('record_action');
    expect(body.idempotency_key).toEqual(expect.any(String));
    expect(body.idempotency_key.length).toBeGreaterThan(0);
    expect(body.trace_id).toBe(body.idempotency_key);
    expect(result.current.actionSyncBlocked).toBe(false);
  });
  it('does not send a retained all-in confirmation after switching tables',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    act(()=>{result.current.handleDockAction('all_in');});expect(result.current.pendingAllIn).not.toBeNull();
    const confirmOld=result.current.confirmPendingAllIn;
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    act(()=>{confirmOld();});expect(mock.invoke).not.toHaveBeenCalled();expect(result.current.pendingAllIn).toBeNull();
  });
  it('bounds a hung action without retrying or accepting its late response',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    vi.useFakeTimers();
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');await vi.advanceTimersByTimeAsync(1);});
    expect(result.current.handStarted).toBe(true);
    const before=JSON.stringify({players:result.current.players,actions:result.current.actions});
    let resolve!:(value:unknown)=>void;
    mock.invoke.mockImplementation(()=>new Promise(done=>{resolve=done;}));
    try{
      act(()=>{result.current.handleDockAction('call');result.current.handleDockAction('call');});
      expect(mock.invoke).toHaveBeenCalledTimes(1);
      await act(async()=>{await vi.advanceTimersByTimeAsync(20001);});
      expect(result.current.submitting).toBe(false);
      expect(result.current.actionSyncBlocked).toBe(true);
      expect(JSON.stringify({players:result.current.players,actions:result.current.actions})).toBe(before);
      act(()=>{result.current.handleDockAction('call');});
      expect(mock.invoke).toHaveBeenCalledTimes(1);
      await act(async()=>{resolve({data:{status:'success',data:{status:'success'}},error:null});});
      expect(JSON.stringify({players:result.current.players,actions:result.current.actions})).toBe(before);
      expect(result.current.actionSyncBlocked).toBe(true);
      await act(async()=>{await vi.advanceTimersByTimeAsync(120001);});
      expect(mock.heartbeat.mock.calls.length).toBeGreaterThan(1);
      expect(result.current.actionSyncBlocked).toBe(true);
      expect(mock.invoke).toHaveBeenCalledTimes(1);
    }finally{
      await act(async()=>{resolve({data:null,error:new Error('test cleanup')});});
      vi.useRealTimers();
    }
  });
  it.each([true, false])("updates action state only after confirmed server response (success=%s)", async success => {
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    const before=JSON.stringify({players:result.current.players,actions:result.current.actions});
    let resolve!:(value:unknown)=>void;
    mock.invoke.mockImplementation(()=>new Promise(done=>{resolve=done;}));
    act(()=>{result.current.handleDockAction('call');});
    await waitFor(()=>expect(mock.invoke).toHaveBeenCalledTimes(1));
    expect(JSON.stringify({players:result.current.players,actions:result.current.actions})).toBe(before);
    await act(async()=>{resolve(success ? {data:{status:'success',data:{status:'success',source:'manual',action_id:'action-3',voice_event_id:null}},error:null}
      : {data:null,error:new Error('network unavailable')});});
    if(success) expect(result.current.actions).toHaveLength(3);
    else {
      expect(JSON.stringify({players:result.current.players,actions:result.current.actions})).toBe(before);
      expect(mock.errorToast).toHaveBeenCalled();
    }
  });
  it('reads a real HTTP validation Response without turning a definite reject into unknown action state',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handStarted).toBe(true));
    const before=JSON.stringify({players:result.current.players,actions:result.current.actions});
    const context=new Response(JSON.stringify({error:'Out of turn',code:'OUT_OF_TURN'}),{status:422});
    mock.invoke.mockResolvedValue({data:null,error:{message:'Edge Function returned a non-2xx status code',context}});
    act(()=>{result.current.handleDockAction('call');});
    await waitFor(()=>expect(result.current.submitting).toBe(false));
    expect(mock.invoke).toHaveBeenCalledOnce();expect(result.current.actionSyncBlocked).toBe(false);
    expect(mock.errorToast).toHaveBeenCalledWith('Chưa tới lượt người chơi này.',{description:'Mã lỗi: OUT_OF_TURN'});
    expect(JSON.stringify({players:result.current.players,actions:result.current.actions})).toBe(before);
  });
  it('ignores an action error body that resolves after the table scope changes',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    let finish!:(value:unknown)=>void;const json=vi.fn(()=>new Promise(resolve=>{finish=resolve;}));
    mock.invoke.mockResolvedValue({data:null,error:{message:'HTTP422',context:{json}}});
    act(()=>{result.current.handleDockAction('call');});await waitFor(()=>expect(json).toHaveBeenCalledOnce());
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    mock.errorToast.mockClear();
    await act(async()=>{finish({error:'Out of turn',code:'OUT_OF_TURN'});});
    expect(mock.errorToast).not.toHaveBeenCalled();expect(result.current.tableId).toBe('81100000-0000-4000-8000-000000000005');
  });
  it('bounds a stalled action error body and preserves uncertain-write blocking',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.activeBetting=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    let finish!:(value:unknown)=>void;const json=vi.fn(()=>new Promise(resolve=>{finish=resolve;}));
    mock.invoke.mockResolvedValue({data:null,error:{message:'HTTP failure',context:{json}}});
    vi.useFakeTimers();act(()=>{result.current.handleDockAction('call');});
    await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
    expect(json).toHaveBeenCalledOnce();expect(result.current.submitting).toBe(false);expect(result.current.actionSyncBlocked).toBe(true);
    act(()=>{result.current.handleDockAction('call');});expect(mock.invoke).toHaveBeenCalledOnce();
    await act(async()=>{finish({code:'OUT_OF_TURN'});});expect(result.current.actionSyncBlocked).toBe(true);
  });

  const finishReceipt={ok:true as const,hand_id:'81100000-0000-4000-8000-000000000008',voice_event_id:'voice-test',canonical_receipt_event_id:'receipt-test',
    idempotency_key:'request-test',trace_id:'trace-test',settlement_origin:'engine_fold_win' as const,
    settlement_digest:'a'.repeat(64),state_version_before:'1',state_version_after:'2'};

  it('keeps a persistent reason when a stale finished hand cannot submit again',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.workflowState).toBe('submit_ready'));
    mock.handFinished=true;
    await act(async()=>{await result.current.handleSubmitHand();});
    expect(mock.invoke).not.toHaveBeenCalled();expect(result.current.pendingFinish).toBeNull();
    expect(result.current.syncPhase).toBe('error');
    expect(result.current.syncLabel).toBe('Không xác minh được revision/session của hand; chưa gửi Finish.');
  });

  it('submits the contested pot, excluding an uncalled return, from the same action-derived layers',async()=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.workflowState).toBe('submit_ready'));
    mock.invoke.mockImplementation(async(_name,{body})=>manualFinishResponse(body.finish_intent));
    await act(async()=>{await result.current.handleSubmitHand();});
    const body=mock.invoke.mock.calls.find(([,options])=>options.body.action==='record_manual_hand_v1')?.[1].body;
    expect(body).toBeDefined();
    expect(body.finish_intent.payload.side_pots.reduce((sum:number,p:{amount:number})=>sum+p.amount,0)).toBe(200);
    expect(body.finish_intent.payload.pot_size).toBe(200);
    expect(mock.handFinished).toBe(true);
  });

  it.each(['action_conflict','PAYOUT_POTS_MISMATCH'].flatMap(code=>[[false,false],[false,true],[true,false],[true,true]].map(([prior,http])=>[code,prior,http] as const)))('preserves only previously uncertain Finish intent after %s (prior=%s,http=%s)',async(code,prior,http)=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.workflowState).toBe('submit_ready'));
    let writes=0;
    mock.invoke.mockImplementation(async(_name,{body})=>{
      if(body.action==='get_manual_finish_receipt_v1')return {data:{error:'receipt_not_found'},error:null};
      expect(body.action).toBe('record_manual_hand_v1');writes++;
      return prior&&writes===1?{data:null,error:new Error('response lost')}
        :http?{data:null,error:{context:new Response(JSON.stringify({code,error:code}),{status:409})}}
        :{data:{error:code},error:null};
    });
    await act(async()=>{await result.current.handleSubmitHand();});
    const original=result.current.pendingFinish;
    if(prior){
      expect(original).not.toBeNull();
      await act(async()=>{await result.current.handleSubmitHand();});
      expect(result.current.pendingFinish).toEqual(original);
      expect(writes).toBe(2);
    }else{
      expect(result.current.pendingFinish).toBeNull();expect(writes).toBe(1);
      expect(Array.from({length:localStorage.length},(_,i)=>localStorage.key(i))
        .filter(key=>key?.startsWith('vinpoker:manual-finish:'))).toHaveLength(0);
    }
    expect(result.current.handStarted).toBe(true);
    expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008');
    expect(mock.successToast).not.toHaveBeenCalledWith(expect.stringContaining('Finish'));
  });

  afterEach(()=>{vi.useRealTimers();});

  it.each(['voice','manual'])('finalizes %s canonical Finish when the actual verification pipeline stalls',async(mode)=>{
    const actual=await vi.importActual<typeof import('@/lib/tracker-poker/recordedHandDisplayOutcome')>('@/lib/tracker-poker/recordedHandDisplayOutcome');
    mock.displayOutcome.mockImplementation(actual.ensureRecordedHandDisplayOutcome);
    mock.resume=true;mock.twoPlayerFold=mode==='manual';mock.deferred=mode==='manual';
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008'));
    let resolvePreview!:(value:unknown)=>void;
    const stalledPreview=new Promise(resolve=>{resolvePreview=resolve;});
    mock.invoke.mockClear();
    mock.invoke.mockImplementation(async(name,{body})=>{
      if(name==='tournament-live-update'){
        expect(body.action).toBe('record_manual_hand_v1');return manualFinishResponse(body.finish_intent);
      }
      expect(name).toBe('tournament-historical-settlement');expect(body.mode).toBe('preview');
      return stalledPreview;
    });
    vi.useFakeTimers();let settled=false;
    let pending!:Promise<unknown>;
    act(()=>{pending=(mode==='voice'?result.current.applyVoiceFinishReceipt(finishReceipt):result.current.handleSubmitHand())
      .then(value=>{settled=true;return value;});});
    await act(async()=>{await vi.advanceTimersByTimeAsync(10_001);});
    expect(settled).toBe(true);await pending;
    expect(result.current.handId).toBeNull();expect(result.current.handStarted).toBe(false);
    expect(result.current.lastHandId).toBe('81100000-0000-4000-8000-000000000008');expect(mock.warningToast).toHaveBeenCalled();
    const callCount=mode==='manual'?2:1;
    expect(mock.invoke).toHaveBeenCalledTimes(callCount);
    await act(async()=>{resolvePreview({data:{ok:true},error:null});await vi.advanceTimersByTimeAsync(20_000);});
    expect(mock.invoke).toHaveBeenCalledTimes(callCount);
  });

  it.each(['reject','timeout'])('blocks initial last-hand %s without first-hand fallback',async(mode)=>{
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    let resolveRead!:(value:unknown)=>void;
    mock.lastHandReadback=mode==='reject'?Promise.reject(new Error('transport unavailable'))
      :new Promise(resolve=>{resolveRead=resolve;});
    vi.useFakeTimers();
    let settled=false;
    let pending!:Promise<unknown>;
    act(()=>{pending=result.current.handleTableChange('81100000-0000-4000-8000-000000000004').then(value=>{settled=true;return value;});});
    await act(async()=>{await vi.advanceTimersByTimeAsync(10_001);});
    expect(settled).toBe(true);await pending;
    expect(result.current.tableId).toBe('');expect(result.current.blindLineageUnavailable).toBe(true);
    await act(async()=>{await result.current.handleStartHand();});
    expect(mock.invoke).not.toHaveBeenCalled();
    vi.useRealTimers();mock.lastHandReadback=null;
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    if(mode==='timeout')await act(async()=>{resolveRead({data:{id:'stale-hand',status:'completed'},error:null});});
    expect(result.current.tableId).toBe('81100000-0000-4000-8000-000000000005');expect(result.current.lastHandId).toBeNull();
    expect(result.current.blindLineageUnavailable).toBe(false);
  });

  it.each(['voice_seats','voice_lineage','manual_seats','manual_lineage'])('bounds %s after committed Finish and ignores its late result',async(mode)=>{
    mock.resume=true;mock.twoPlayerFold=mode.startsWith('manual');mock.deferred=mode.startsWith('manual');
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008'));
    let resolveRead!:(value:unknown)=>void;
    const suspended=new Promise(resolve=>{resolveRead=resolve;});
    const suspend=()=>{if(mode.endsWith('seats'))mock.seatReadback=suspended;else mock.lineageReadback=suspended;};
    mock.invoke.mockClear();
    mock.invoke.mockImplementation(async(_name,{body})=>{suspend();return manualFinishResponse(body.finish_intent);});
    vi.useFakeTimers();
    let settled=false;
    let pending!:Promise<unknown>;
    act(()=>{
      if(mode.startsWith('voice'))suspend();
      pending=(mode.startsWith('voice')?result.current.applyVoiceFinishReceipt(finishReceipt):result.current.handleSubmitHand())
        .then(value=>{settled=true;return value;});
    });
    await act(async()=>{await vi.advanceTimersByTimeAsync(30_000);});
    expect(settled).toBe(true);
    await pending;
    expect(result.current.handId).toBeNull();expect(result.current.lastHandId).toBe('81100000-0000-4000-8000-000000000008');
    expect(result.current.blindLineageUnavailable).toBe(true);
    expect(mock.invoke).toHaveBeenCalledTimes(mode.startsWith('manual')?1:0);
    vi.useRealTimers();mock.seatReadback=null;mock.lineageReadback=null;mock.resume=false;
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    await act(async()=>{resolveRead({data:[],error:null});await Promise.resolve();});
    expect(result.current.tableId).toBe('81100000-0000-4000-8000-000000000005');expect(result.current.lastHandId).toBeNull();
    expect(result.current.blindLineageUnavailable).toBe(false);
  });

  it.each(['lineage','seats','seat_reject'])('keeps a committed Voice Finish final when its %s read fails, without another writer',async(read)=>{
    mock.resume=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008'));
    mock.invoke.mockClear();mock.lineageReadFails=read==='lineage';mock.seatReadFails=read==='seats';mock.seatReadThrows=read==='seat_reject';
    await act(async()=>{expect(await result.current.applyVoiceFinishReceipt(finishReceipt)).toBe(true);});
    expect(result.current.handId).toBeNull();expect(result.current.handStarted).toBe(false);
    expect(result.current.lastHandId).toBe('81100000-0000-4000-8000-000000000008');expect(result.current.blindLineageUnavailable).toBe(true);
    expect(result.current.buttonConfirmed).toBe(false);
    expect(mock.warningToast).toHaveBeenCalledWith(expect.stringContaining('Hand đã lưu'));
    await act(async()=>{await result.current.handleStartHand();});
    expect(mock.invoke).not.toHaveBeenCalled();
    mock.lineageReadFails=false;mock.seatReadFails=false;mock.seatReadThrows=false;
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    expect(result.current.blindLineageUnavailable).toBe(false);
  });

  it.each(['lineage','seats','seat_reject'])('does not retry a committed manual Finish when the next %s read fails',async(read)=>{
    mock.resume=true;mock.twoPlayerFold=true;mock.deferred=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.workflowState).toBe('submit_ready'));
    mock.invoke.mockImplementation(async(_name,{body})=>{
      expect(body.action).toBe('record_manual_hand_v1');mock.lineageReadFails=read==='lineage';mock.seatReadFails=read==='seats';mock.seatReadThrows=read==='seat_reject';
      return manualFinishResponse(body.finish_intent);
    });
    await act(async()=>{await result.current.handleSubmitHand();});
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    expect(result.current.handId).toBeNull();expect(result.current.handStarted).toBe(false);
    expect(result.current.lastHandId).toBe('81100000-0000-4000-8000-000000000008');expect(result.current.blindLineageUnavailable).toBe(true);
    expect(result.current.buttonConfirmed).toBe(false);
    await act(async()=>{await result.current.handleSubmitHand();await result.current.handleStartHand();});
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });

  it('discards an old committed-finish follow-up read after changing tables',async()=>{
    mock.resume=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008'));
    let resolveRead!:(value:unknown)=>void;
    mock.lineageReadback=new Promise(resolve=>{resolveRead=resolve;});
    let pending!:Promise<boolean>;
    act(()=>{pending=result.current.applyVoiceFinishReceipt(finishReceipt);});
    await waitFor(()=>expect(mock.displayOutcome).toHaveBeenCalled());
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000005');});
    mock.warningToast.mockClear();
    await act(async()=>{resolveRead({data:null,error:new Error('late lineage read error')});await pending;});
    expect(result.current.tableId).toBe('81100000-0000-4000-8000-000000000005');expect(result.current.blindLineageUnavailable).toBe(false);
    expect(result.current.lastHandId).toBeNull();expect(mock.warningToast).not.toHaveBeenCalled();
  });

  it('returns to table selection instead of treating a failed previous-hand query as first-hand evidence',async()=>{
    mock.readError=true;
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    expect(result.current.tableId).toBe('');expect(result.current.blindLineageUnavailable).toBe(true);
    expect(result.current.tableSelectionNotice).toContain('lịch sử blind');
    expect(result.current.orphanHand).toBeNull();expect(mock.invoke).not.toHaveBeenCalled();
  });
  it("does not label an edited draft revealed when the original manual payload commits", async () => {
    mock.resume = true;
    mock.deferred = true;
    let respond!: (value: unknown) => void;
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.successToast.mockClear(); // Ignore the already-completed resume toast.
    mock.invoke.mockImplementation(() => new Promise(resolve => { respond = resolve; }));
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleShowHoleCards(); });
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledTimes(1));
    const body = mock.invoke.mock.calls[0][1].body;
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Jh", "Js"] }); });
    mock.manualRevision = 14;
    await act(async () => {
      respond({ data: { status: "success", data: { status: "success", request_key: body.request_id,
        hand_id: "81100000-0000-4000-8000-000000000008", table_session_id: "81100000-0000-4000-8000-000000000006", control_epoch: 1, expected_source_revision: 12,
        committed_source_revision: 14, entry_count: 1 } }, error: null });
      await pending;
    });
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(result.current.playerHoleCards).toEqual({ p1: ["Jh", "Js"] });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
  it("does not dispatch manual cards when recovery metadata cannot persist, including after remount", async () => {
    mock.resume = true;
    mock.deferred = true;
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    try {
      for (let mount = 0; mount < 2; mount++) {
        const { result, unmount } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
        await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
        await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
        await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
        await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
        mock.successToast.mockClear(); // Resume is not the reveal under test.
        await act(async () => { await result.current.handleShowHoleCards(); });
        expect(mock.invoke).not.toHaveBeenCalled();
        expect(mock.successToast).not.toHaveBeenCalled();
        expect(mock.errorToast).toHaveBeenCalled();
        unmount();
      }
    } finally { storage.mockRestore(); }
  });
  it.each(["same-instance", "remount"])("reconciles an unknown manual response with the original request before another writer after %s", async (recovery) => {
    mock.resume = true;
    mock.deferred = true;
    const { result, unmount } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.invoke.mockImplementation(async (_name, { body }) => {
      if (body.action === "get_manual_card_receipt_v1") return { data: { status: "success", data: {
        status: "committed", request_key: body.request_id, hand_id: "81100000-0000-4000-8000-000000000008", table_session_id: "81100000-0000-4000-8000-000000000006",
        control_epoch: 1, expected_source_revision: 12, committed_source_revision: 14,
        entry_count: 1, request_hash: "a".repeat(64),
      } }, error: null };
      mock.manualRevision = 14;
      return { data: null, error: new Error("lost response after synthetic commit") };
    });
    await act(async () => { await result.current.handleShowHoleCards(); });
    const first = mock.invoke.mock.calls[0][1].body;
    expect(first).toMatchObject({ action: "show_manual_cards_v1", table_session_id: "81100000-0000-4000-8000-000000000006",
      control_epoch: 1, expected_source_revision: 12, request_id: expect.any(String) });
    let recovered = result;
    if (recovery === "remount") {
      unmount();
      recovered = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002")).result;
      await waitFor(() => expect(recovered.current.tableLoadState).toBe("ready"));
      await act(async () => { await recovered.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
      await waitFor(() => expect(recovered.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
      await act(async () => { recovered.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    }
    await act(async () => { await recovered.current.handleShowHoleCards(); });
    expect(mock.invoke.mock.calls.filter(([, { body }]) => body.action === "show_manual_cards_v1")).toHaveLength(1);
    const lookups = mock.invoke.mock.calls.filter(([, { body }]) => body.action === "get_manual_card_receipt_v1");
    expect(lookups).toHaveLength(1);
    expect(lookups[0][1].body).toMatchObject({ request_id: first.request_id,
      expected_source_revision: 12, player_hole_cards: first.player_hole_cards });
  });
  it("does not change pending reveal identity when verified table metadata becomes unavailable", async () => {
    mock.resume = true;
    mock.deferred = true;
    const responders: Array<(value: unknown) => void> = [];
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.invoke.mockImplementation(() => new Promise((resolve) => { responders.push(resolve); }));
    let first!: Promise<void>;
    act(() => { first = result.current.handleShowHoleCards(); });
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledTimes(1));
    mock.tableReadFails = true;
    act(() => { result.current.retryTableLoad(); });
    await waitFor(() => expect(result.current.tableLoadState).toBe("error"));
    expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008");
    let second!: Promise<void>;
    act(() => { second = result.current.handleShowHoleCards(); });
    const callsWhileMetadataUnavailable = responders.length;
    await act(async () => {
      for (const respond of responders) respond({ data: { status: "success",
        data: { status: "success", entry_count: 1 } }, error: null });
      await Promise.all([first, second]);
    });
    expect(callsWhileMetadataUnavailable).toBe(1);
  });
  it.each([
    ["tournament", "cards", "success"], ["unmount", "cards", "success"],
    ["tournament", "runout", "success"], ["unmount", "runout", "success"],
    ["tournament", "cards", "error"], ["unmount", "cards", "error"],
  ])("discards delayed manual response after %s changes through %s (%s)", async (change, handler, outcome) => {
    mock.resume = true;
    let respond!: (value: unknown) => void;
    const { result, rerender, unmount } = renderHook(({ tour }) => useStandaloneHandInput(tour),
      { initialProps: { tour: "81100000-0000-4000-8000-000000000002" } });
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    let pending!: Promise<void>;
    act(() => { pending = handler === "runout"
      ? result.current.handleRevealRunout() : result.current.handleShowHoleCards(); });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    if (change === "tournament") rerender({ tour: "81100000-0000-4000-8000-000000000003" });
    else unmount();
    mock.successToast.mockClear();
    mock.errorToast.mockClear();
    await act(async () => {
      respond(outcome === "success"
        ? { data: { status: "success", data: { status: "success", entry_count: 1 } }, error: null }
        : { data: null, error: new Error("late network failure") });
      await pending;
    });
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(mock.errorToast).not.toHaveBeenCalled();
  });
  it("reports revealed manual cards only for the full canonical batch", async () => {
    mock.resume = true;
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.successToast.mockClear();
    mock.errorToast.mockClear();
    mock.invoke.mockResolvedValue({ data: { status: "success", data: { status: "success", entry_count: 1 } }, error: null });
    await act(async () => { await result.current.handleShowHoleCards(); });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    expect(mock.successToast).toHaveBeenCalledWith("Hole cards revealed");
    expect(mock.errorToast).not.toHaveBeenCalled();
  });
  it("does not send a second manual card mutation while the first is pending", async () => {
    mock.resume = true;
    const responders: Array<(value: unknown) => void> = [];
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.invoke.mockImplementation(() => new Promise((resolve) => { responders.push(resolve); }));
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = result.current.handleShowHoleCards(); second = result.current.handleShowHoleCards(); });
    const invocations = mock.invoke.mock.calls.length;
    // Resolve every issued promise even on the buggy baseline, so the RED is
    // the duplicate-mutation assertion, not an unfinished test timeout.
    await act(async () => {
      for (const respond of responders) {
        respond({ data: { status: "success", data: { status: "success", entry_count: 1 } }, error: null });
      }
      await Promise.all([first, second]);
    });
    expect(invocations).toBe(1);
  });
  it.each(["new_session", "same_session"])("preserves pending manual ownership when reloading %s", async (reload) => {
    mock.resume = true;
    const responders: Array<(value: unknown) => void> = [];
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.invoke.mockImplementation(() => new Promise((resolve) => { responders.push(resolve); }));
    let oldRequest!: Promise<void>;
    act(() => { oldRequest = result.current.handleShowHoleCards(); });
    if (reload === "new_session") mock.metadataSession = "sessionB";
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Jh", "Js"] }); });
    let freshRequest!: Promise<void>;
    act(() => { freshRequest = result.current.handleShowHoleCards(); });
    const countBeforeOldCompletion = responders.length;
    mock.successToast.mockClear();
    await act(async () => {
      responders[0]({ data: { status: "success", data: { status: "success", entry_count: 1 } }, error: null });
      await oldRequest;
    });
    const freshBusyAfterOldFinally = result.current.submitting;
    const staleSuccessCount = mock.successToast.mock.calls.length;
    let thirdRequest!: Promise<void>;
    act(() => { thirdRequest = result.current.handleShowHoleCards(); });
    const countWhileFreshPending = responders.length;
    await act(async () => {
      for (const respond of responders.slice(1)) {
        respond({ data: { status: "success", data: { status: "success", entry_count: 1 } }, error: null });
      }
      await Promise.all([freshRequest, thirdRequest]);
    });
    expect(countBeforeOldCompletion).toBe(reload === "new_session" ? 2 : 1);
    if (reload === "new_session") expect(freshBusyAfterOldFinally).toBe(true);
    expect(staleSuccessCount).toBe(0);
    expect(countWhileFreshPending).toBe(2);
    expect(result.current.submitting).toBe(false);
  });
  it.each([
    { status: "success", data: { error: "hand_not_found" } },
    { status: "success", data: { error: "lock_lost" } },
    { status: "success", data: null },
    { status: "success", data: { status: "success", entry_count: 0 } },
  ])("does not report manual cards revealed for an unconfirmed canonical result %j", async (payload) => {
    mock.resume = true;
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { result.current.setPlayerHoleCards({ p1: ["Qh", "Qs"] }); });
    mock.successToast.mockClear();
    mock.errorToast.mockClear();
    mock.invoke.mockResolvedValue({ data: payload, error: null });
    await act(async () => { await result.current.handleShowHoleCards(); });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(mock.errorToast).toHaveBeenCalledTimes(1);
    expect(result.current.submitting).toBe(false);
  });
  it("does not offer or resume a legacy orphan when the current session is unknown", async () => {
    mock.metadataSession = null;
    mock.resume = true;
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    expect(result.current.orphanHand).toBeNull();
    await act(async () => { expect(await result.current.handleContinueOrphan()).toBe(false); });
    expect(result.current.handId).toBeNull();
    expect(mock.invoke).not.toHaveBeenCalled();
  });
  it("releases old void busy state immediately when tournament changes", async () => {
    let respond!: (value: unknown) => void;
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const { result, rerender } = renderHook(({ tour }) => useStandaloneHandInput(tour), { initialProps: { tour: "81100000-0000-4000-8000-000000000002" } });
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    expect(result.current.submitting).toBe(true);
    rerender({ tour: "81100000-0000-4000-8000-000000000003" });
    expect(result.current.submitting).toBe(false);
    await act(async () => { respond({ data: null, error: new Error("old response") }); await pending; });
  });
  it("same table reloaded into a new session discards the old confirmed response", async () => {
    let respond!: (value: unknown) => void;
    mock.metadataSession = "sessionA";
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    mock.metadataSession = "sessionB";
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await act(async () => { respond({ data: { status: "success", data: { status: "success" } }, error: null }); await pending; });
    expect(result.current.orphanHand?.id).toBe("81100000-0000-4000-8000-000000000008");
    expect(mock.successToast).not.toHaveBeenCalled();
  });
  it("old void finally cannot clear a new table's pending resume", async () => {
    let rejectRead!: (error: Error) => void;
    let finishResume!: (value: unknown) => void;
    mock.readback = new Promise((_, reject) => { rejectRead = reject; });
    mock.invoke.mockResolvedValue({ data: null, error: new Error("lost response") });
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    await waitFor(() => expect(mock.readFilters.length).toBeGreaterThan(0));
    mock.resumeRead = new Promise((resolve) => { finishResume = resolve; });
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000005"); });
    await waitFor(() => expect(result.current.submitting).toBe(true));
    mock.errorToast.mockClear();
    await act(async () => { rejectRead(new Error("late read failure")); await pending; });
    expect(result.current.submitting).toBe(true);
    expect(mock.errorToast).not.toHaveBeenCalled();
    await act(async () => { finishResume({ data: null, error: new Error("fixture resume end") }); });
  });
  it.each(["confirmed", "recovered"])("normal void %s clears hand and uses the correct stack path", async (mode) => {
    mock.resume = true;
    vi.stubGlobal("confirm", () => true);
    mock.invoke.mockImplementation(async () => {
      mock.committed = true;
      mock.resume = false;
      mock.seatStack = 31000;
      return mode === "confirmed"
        ? { data: { status: "success", data: { status: "success" } }, error: null }
        : { data: null, error: new Error("lost response") };
    });
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.handId).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { await result.current.handleVoid(); });
    expect(mock.invoke).not.toHaveBeenCalled();
    await act(async () => { await result.current.confirmPendingVoid(); });
    expect(result.current.handId).toBeNull();
    expect(result.current.submitting).toBe(false);
    expect(result.current.players[0].current_stack).toBe(mode === "confirmed" ? 30000 : 31000);
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
  it('requests an accessible scope-bound Void confirmation without contacting the server',async()=>{
    mock.resume=true;vi.stubGlobal('confirm',()=>true);
    const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await waitFor(()=>expect(result.current.handId).toBe('81100000-0000-4000-8000-000000000008'));
    mock.invoke.mockClear();await act(async()=>{await result.current.handleVoid();});
    expect(mock.invoke).not.toHaveBeenCalled();expect(result.current.pendingVoid?.handId).toBe(result.current.handId);
  });
  it('retires a Void confirmation when the operator changes tables',async()=>{
    mock.resume=true;const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});
    await act(async()=>{await result.current.handleVoid();});const oldConfirm=result.current.confirmPendingVoid;
    await act(async()=>{await result.current.handleTableChange('');});mock.invoke.mockClear();
    await act(async()=>{await oldConfirm();});expect(mock.invoke).not.toHaveBeenCalled();expect(result.current.pendingVoid).toBeNull();
  });
  it('withdraws Void without a write and consumes a double confirmation only once',async()=>{
    mock.resume=true;const {result}=renderHook(()=>useStandaloneHandInput('81100000-0000-4000-8000-000000000002'));
    await waitFor(()=>expect(result.current.tableLoadState).toBe('ready'));
    await act(async()=>{await result.current.handleTableChange('81100000-0000-4000-8000-000000000004');});mock.invoke.mockClear();
    await act(async()=>{await result.current.handleVoid();result.current.cancelPendingVoid();});
    expect(result.current.pendingVoid).toBeNull();expect(mock.invoke).not.toHaveBeenCalled();
    mock.invoke.mockResolvedValue({data:{status:'success',data:{status:'success'}},error:null});
    await act(async()=>{await result.current.handleVoid();});
    await act(async()=>{await Promise.all([result.current.confirmPendingVoid(),result.current.confirmPendingVoid()]);});
    expect(mock.invoke).toHaveBeenCalledTimes(1);expect(result.current.handId).toBeNull();
  });
  it.each(["table", "tournament", "unmount"])("fences a rejected readback after %s changes", async (change) => {
    let rejectRead!: (error: Error) => void;
    mock.readback = new Promise((_, reject) => { rejectRead = reject; });
    mock.invoke.mockResolvedValue({ data: null, error: new Error("lost response") });
    const { result, rerender, unmount } = renderHook(({ tour }) => useStandaloneHandInput(tour), { initialProps: { tour: "81100000-0000-4000-8000-000000000002" } });
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    await waitFor(() => expect(mock.readFilters.length).toBeGreaterThan(0));
    if (change === "table") await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000005"); });
    else if (change === "tournament") rerender({ tour: "81100000-0000-4000-8000-000000000003" });
    else unmount();
    mock.errorToast.mockClear();
    await act(async () => { rejectRead(new Error("late read failure")); await pending; });
    expect(mock.errorToast).not.toHaveBeenCalled();
    if (change === "table") expect(result.current.orphanHand?.id).toBe("81100000-0000-4000-8000-000000000008");
  });
  it("keeps the metadata-only known session in the recovery query", async () => {
    mock.metadataSession = "81100000-0000-4000-8000-000000000006";
    mock.committed = true;
    mock.invoke.mockResolvedValue({ data: null, error: new Error("lost response") });
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await act(async () => { await result.current.handleVoidOrphan(); });
    expect(mock.readFilters).toContainEqual(["table_session_id", "81100000-0000-4000-8000-000000000006"]);
  });
  it.each(["returned_error", "thrown_error"])("reconciles committed orphan void with %s without another mutation", async (mode) => {
    mock.invoke.mockImplementation(async () => {
      mock.committed = true;
      if (mode === "thrown_error") throw new Error("response lost after commit");
      return { data: null, error: new Error("response lost after commit") };
    });
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await waitFor(() => expect(result.current.orphanHand?.id).toBe("81100000-0000-4000-8000-000000000008"));
    await act(async () => { await result.current.handleVoidOrphan(); });
    expect(mock.committed).toBe(true);
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    expect(mock.invoke.mock.calls[0][1].body.hand_id).toBe("81100000-0000-4000-8000-000000000008");
    expect(result.current.orphanHand).toBeNull();
    expect(mock.readFilters).toEqual([["id", "81100000-0000-4000-8000-000000000008"], ["tournament_id", "81100000-0000-4000-8000-000000000002"], ["table_id", "81100000-0000-4000-8000-000000000004"],
      ["table_session_id", "81100000-0000-4000-8000-000000000006"]]);
  });
  it.each(["not_committed", "read_error", "wrong_hand", "nested_denial", "unknown_success"])("does not claim success for %s", async (mode) => {
    mock.invoke.mockImplementation(async () => {
      mock.committed = ["read_error", "wrong_hand"].includes(mode);
      mock.readError = mode === "read_error";
      mock.readId = mode === "wrong_hand" ? "other-hand" : "81100000-0000-4000-8000-000000000008";
      if (mode === "nested_denial") return { data: { status: "success", data: { error: "actor_not_allowed" } }, error: null };
      if (mode === "unknown_success") return { data: null, error: null };
      return { data: null, error: new Error("response lost") };
    });
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    await act(async () => { await result.current.handleVoidOrphan(); });
    expect(result.current.orphanHand?.id).toBe("81100000-0000-4000-8000-000000000008");
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(mock.errorToast).toHaveBeenCalled();
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
  it("discards a late response after tournament changes", async () => {
    let respond!: (value: unknown) => void;
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const { result, rerender } = renderHook(({ tour }) => useStandaloneHandInput(tour), { initialProps: { tour: "81100000-0000-4000-8000-000000000002" } });
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    rerender({ tour: "81100000-0000-4000-8000-000000000003" });
    await act(async () => { respond({ data: { ok: true }, error: null }); await pending; });
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
  it("does not send a second void while the first response is pending", async () => {
    let respond!: (value: unknown) => void;
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = result.current.handleVoidOrphan(); second = result.current.handleVoidOrphan(); });
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    await act(async () => { respond({ data: { ok: true }, error: null }); await Promise.all([first, second]); });
  });
  it("does not clear the new table's orphan when an old table response arrives", async () => {
    let respond!: (value: unknown) => void;
    mock.invoke.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const { result } = renderHook(() => useStandaloneHandInput("81100000-0000-4000-8000-000000000002"));
    await waitFor(() => expect(result.current.tableLoadState).toBe("ready"));
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000004"); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.handleVoidOrphan(); });
    await act(async () => { await result.current.handleTableChange("81100000-0000-4000-8000-000000000005"); });
    await act(async () => { respond({ data: { status: "success", data: { status: "success" } }, error: null }); await pending; });
    expect(result.current.tableId).toBe("81100000-0000-4000-8000-000000000005");
    expect(result.current.orphanHand?.id).toBe("81100000-0000-4000-8000-000000000008");
    expect(mock.successToast).not.toHaveBeenCalled();
    expect(mock.invoke).toHaveBeenCalledTimes(1);
  });
});
