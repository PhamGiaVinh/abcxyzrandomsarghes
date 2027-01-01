import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  MockRealtimeTranscriptionProvider,
  type CommitVoiceHoleCardsInput,
  type TrackerVoiceRuntimeContext,
  type ValidatedVoiceEventReceipt,
} from "@/lib/trackerVoice";
import type { StandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
import { ACTION_AUTO_COMMIT_MS, TrackerVoicePanel } from "./TrackerVoicePanel";
import type { TrackerVoiceDiagnosticSnapshot } from "./TrackerVoicePanel";
type VoicePanelProps = ComponentProps<typeof TrackerVoicePanel>;

function hookFixture(): StandaloneHandInput {
  return {
    tournamentId: "tournament-1",
    tableId: "physical-table-1",
    tournamentTableId: "canonical-table-1",
    handId: "hand-1",
    currentStreet: "flop",
    workflowState: "flop_action",
    actorPlayer: {
    player_id: "player-a",
    display_name: "Player A",
    seat_number: 3,
    entry_number: 1,
    current_stack: 10_000,
      current_bet: 1_000,
    },
    actorViewData: {
      toCall: 1_000,
      minRaiseTo: 4_000,
      legal: { fold: true, check: false, call: true, bet: false, raise: true, allIn: true },
    },
    handStarted: true,
    showActionStep: true,
    isReadOnly: false,
    actionSyncBlocked: false,
  } as unknown as StandaloneHandInput;
}

const runtimeFixture: TrackerVoiceRuntimeContext = {
  ok: true,
  can_mint_session: true,
  read_only: false,
  correction_pending: false,
  config: {
    enabled: true,
    configured_mode: "assist",
    provider_model: "gpt-live-transcribe",
    spoken_amount_unit: 1,
    amount_unit_confirmed: false,
    provider_confidence_threshold: null,
    server_auto_allowed: false,
    correction_state: "ready",
  },
  active_hand: {
    hand_id: "hand-1",
    hand_number: 1,
    status: "in_progress",
    state_version: "a".repeat(64),
  },
};

const handsFreeRuntimeFixture: TrackerVoiceRuntimeContext = {
  ...runtimeFixture,
  config: { ...runtimeFixture.config, server_auto_allowed: true },
};

const validatedReceipt: ValidatedVoiceEventReceipt = {
  ok: true,
  voice_event_id: "voice-event-1",
  idempotency_key: "voice:request-1",
  trace_id: "voice-trace:request-1",
  state_version: "a".repeat(64),
  execution_mode: "shadow",
  execution_result: "validated",
  correction_pending: false,
  alert_id: null,
};

const renderPanel = (
  hook = hookFixture(),
  provider = new MockRealtimeTranscriptionProvider(),
  validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => validatedReceipt),
) => ({
  provider,
  validateEventOverride,
  view: render(
    <TrackerVoicePanel
      hook={hook}
      providerOverride={provider}
      runtimeOverride={runtimeFixture}
      validateEventOverride={validateEventOverride}
    />,
  ),
});

describe("TrackerVoicePanel", () => {
  function wagerPanel(potSize = 40_000, stack = 200_000, raise = false) {
    const provider = new MockRealtimeTranscriptionProvider();
    const runtime = {...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
    const base = hookFixture();
    const write = vi.fn(async () => true);
    const validate = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) =>
      ({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
    const panel = (seat: number) => <TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,potSize,
      actorPlayer:{...base.actorPlayer!,seat_number:seat, current_stack:stack, current_bet:raise ? 200 : 0},
      actorViewData:{...base.actorViewData!, toCall:raise ? 200 : 0, minRaiseTo:raise ? 600 : 200,
        legal:{...base.actorViewData!.legal,bet:!raise,raise,check:!raise,call:raise}},
      handleVoiceAction:write,
    } as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>;
    const view = render(panel(4));
    let seq = 0;
    const say = (s: string) => act(() => provider.emit(s, {id:"wager-"+(++seq),final:true}));
    return {provider, write, validate, say, changeTurn:()=>view.rerender(panel(5))};
  }

  it("shows Call rather than Raise on a seat mismatch, then records only the confirmed reread",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try{
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const base=hookFixture();
      const write=vi.fn(async()=>true);
      const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
      render(<TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,potSize:6000,
        players:[base.actorPlayer!,{...base.actorPlayer!,seat_number:4,player_id:"p4"}],
        handleVoiceAction:write} as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      let seq=0;
      const say=(text:string)=>act(()=>provider.emit(text,{final:true,id:"call-"+(++seq)}));
      say("seat 4 call 2000");
      await screen.findByText("Ghế 3 Call hai nghìn đúng không?");
      say("không xác nhận");
      say("xác nhận");
      expect(validate).not.toHaveBeenCalled();
      say("ghế 3 call 2000");
      await screen.findByText("Ghế 3 Call hai nghìn đúng không?");
      say("xác nhận");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({actor:expect.objectContaining({seatNumber:3}),expectedActionAmount:1000}),expect.anything());
      expect(validate).toHaveBeenCalledOnce();
    }finally{vi.unstubAllEnvs();}
  });

  it("V3 reads back an unusual wager before accepting one standalone confirmation", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write, validate, say} = wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("4 bet 160000");
      await screen.findByText(/Ghế 4, vui lòng đọc lại/);
      say("xác nhận");
      say("seat 5 bet 160000");
      expect(validate).not.toHaveBeenCalled();
      say("seat 4 bet 160.000");
      await screen.findByRole("button",{name:/Xác nhận 160.000/});
      say("không xác nhận");
      say("tiếp tục");
      say("xác nhận");
      expect(validate).not.toHaveBeenCalled();
      say("4 bet 160000");
      await screen.findByRole("button",{name:/Xác nhận 160.000/});
      say("xác nhận");
      say("xác nhận");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledOnce();
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:160000}),expect.anything());
    } finally { vi.unstubAllEnvs(); }
  });

  it("V3 drops the old suffix when the dealer corrects an unusual bet", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write, validate, say} = wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("4 bet 160000 5 call 6 fold");
      await screen.findByText(/Ghế 4, vui lòng đọc lại/);
      say("4 bet 1600");
      const confirm = await screen.findByRole("button",{name:/Xác nhận 1.600/});
      expect(validate).not.toHaveBeenCalled();
      fireEvent.click(confirm);
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:1600}),expect.anything());
      expect(screen.queryByText(/seat 5 call/)).toBeNull();
      expect(screen.queryByText(/seat 6 fold/)).toBeNull();
    } finally { vi.unstubAllEnvs(); }
  });

  it("V3 resolves an impossible raise with one explicit replacement and no duplicate",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write, validate, say} = wagerPanel(800,29100,true);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("raise 400k");
      say("seat 4 raise 1600");
      say("seat four raise 1600");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledOnce();
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:1400}),expect.anything());
    } finally { vi.unstubAllEnvs(); }
  });
  it("V3 replaces consecutive rejected raises only for the active seat",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write,say}=wagerPanel(2100,28900,true);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("seat four raise 10");
      say("seat four raise 90");
      expect(write).not.toHaveBeenCalled();
      say("seat four raise 30000");
      await screen.findByText(/Cần đọc lại/);
      expect(write).not.toHaveBeenCalled();
      say("seat four raise 3000");
      await screen.findByRole("button",{name:/Xác nhận 3.000/});
      expect(write).not.toHaveBeenCalled();
      say("xác nhận");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:2800}),expect.anything());
    } finally {vi.unstubAllEnvs();}
  });

  it("asks about two legal totals below the three-pot threshold before writing",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write,validate,say}=wagerPanel(1000,30000);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("seat 4 bet 2600");
      await screen.findByText(/2.600 hoặc 260 chip/);
      expect(validate).not.toHaveBeenCalled();
      say("seat 4 bet 260");
      await screen.findByRole("button",{name:/Xác nhận 260/});
      expect(write).not.toHaveBeenCalled();
      say("xác nhận");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:260}),expect.anything());
    } finally {vi.unstubAllEnvs();}
  });

  it.each(["check","fold","bet 12000","all in","call"])("V3 confirms before binding occupied seat four %s to the current seat three",async action=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const base=hookFixture();
      const write=vi.fn(async()=>true);
      const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
      const actorPlayer={...base.actorPlayer!,seat_number:3,current_stack:63100,current_bet:0};
      render(<TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,potSize:16700,
        currentStreet:"river",workflowState:"river_action",actorPlayer,players:[actorPlayer,{...actorPlayer,player_id:"p4",seat_number:4}],
        actorViewData:{...base.actorViewData!,toCall:action==="call"?200:0,minRaiseTo:200,legal:{...base.actorViewData!.legal,fold:true,allIn:true,bet:action!=="call",raise:false,check:action!=="call",call:action==="call"}},
        handleVoiceAction:write,
      } as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("seat four "+action,{final:true,id:"misheard"}));
      await screen.findByText(/Chờ xác nhận/);
      expect(validate).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      act(()=>provider.emit("xác nhận",{final:true,id:"dealer-confirm"}));
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({actor:expect.objectContaining({seatNumber:3})}),expect.anything());
      expect(validate).toHaveBeenCalledWith(expect.objectContaining({turnActorSeat:3,seatConfirmed:true,finalTranscript:"seat four "+action}));
    } finally {vi.unstubAllEnvs();}
  });

  it.each([["sửa preflop, seat 5 call",""],["sửa preflop","seat 5 call"]])("routes %s to repair instead of the next player",async(first,second)=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const current=vi.fn(()=>true);
      const validate=vi.fn();
      render(<TrackerVoicePanel compact turnAssist confirmOnly hook={{...hookFixture(),voiceRepair:{current}}}
        providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      await act(async()=>provider.emit(first,{final:true,id:"edit"}));
      if(second)await act(async()=>provider.emit(second,{final:true,id:"edit2"}));
      expect(current).toHaveBeenCalledWith(expect.objectContaining({seat:5,street:"preflop",type:"call"}));
      expect(validate).not.toHaveBeenCalled();
    }finally{vi.unstubAllEnvs();}
  });

  it("does not redirect a folded seat call to the next player before a spoken correction",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const current=vi.fn(()=>true),validate=vi.fn();
      const base=hookFixture();
      const hook={...base,voiceRepair:{current},players:[base.actorPlayer!,{...base.actorPlayer!,seat_number:5}],
        actions:[{seat_number:5,player_id:"p5",display_name:"Five",amount:0,action_type:"fold",street:"preflop",action_order:1}]} as StandaloneHandInput;
      render(<TrackerVoicePanel compact turnAssist confirmOnly hook={hook}
        providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      await act(async()=>provider.emit("seat five call",{final:true,id:"held"}));
      await screen.findByText(/đã Fold/);
      expect(screen.queryByText("Ghế 3 Call đúng không?")).toBeTruthy();
      expect(validate).not.toHaveBeenCalled();
      await act(async()=>provider.emit("sửa preflop seat five call",{final:true,id:"repair"}));
      expect(current).toHaveBeenCalledOnce();
      expect(validate).not.toHaveBeenCalled();
    }finally{vi.unstubAllEnvs();}
  });

  it("V3 confirms before resolving empty seat nine to seat five after broken retries",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const base=hookFixture();
      const write=vi.fn(async()=>true);
      const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
      const actorPlayer={...base.actorPlayer!,seat_number:5,current_stack:63100,current_bet:0};
      render(<TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,potSize:16700,
        currentStreet:"river",workflowState:"river_action",actorPlayer,players:[actorPlayer,{...actorPlayer,player_id:"p4",seat_number:4}],
        actorViewData:{...base.actorViewData!,toCall:0,minRaiseTo:200,legal:{...base.actorViewData!.legal,bet:true,raise:false,check:true,call:false}},
        handleVoiceAction:write,
      } as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      for(const [i,text] of ["seat five bet 12.0","seat five bet 120","seat five bet 12.0"].entries())
        await act(async()=>{provider.emit(text,{final:true,id:"bad"+i});});
      expect(write).not.toHaveBeenCalled();
      act(()=>provider.emit("seat nine bet 12000 chip",{final:true,id:"good"}));
      await screen.findByText(/Chờ xác nhận/);
      expect(validate).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      act(()=>provider.emit("xác nhận",{final:true,id:"dealer-confirm"}));
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({actor:expect.objectContaining({seatNumber:5}),expectedActionAmount:12000}),expect.anything());
      expect(validate).toHaveBeenCalledOnce();
    } finally {vi.unstubAllEnvs();}
  });

  it("drops a late V3 final before entering the next seat queue", async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {provider,validate,say,changeTurn}=wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("check",{id:"partial",final:false}));
      changeTurn();
      say("check");
      await screen.findByText(/Lượt đã thay đổi/);
      expect(validate).not.toHaveBeenCalled();
      say("check");
      await waitFor(()=>expect(validate).toHaveBeenCalledOnce());
    } finally { vi.unstubAllEnvs(); }
  });
  it("V3 cancels a pending readback when the actor changes", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {validate, say, changeTurn} = wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("4 bet 160000");
      await screen.findByText(/Ghế 4, vui lòng đọc lại/);
      say("4 bet 160000");
      await screen.findByRole("button",{name:/Xác nhận 160.000/});
      changeTurn();
      say("xác nhận");
      expect(screen.queryByRole("button",{name:/Xác nhận 160.000/})).toBeNull();
      expect(validate).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });
  it("V3 lets the dealer select and discard the rejected wager without undoing saved actions", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {validate, say} = wagerPanel(800,29100,true);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("raise 400k");
      fireEvent.click(await screen.findByRole("checkbox",{name:/Chọn lệnh raise 400k/}));
      fireEvent.click(screen.getByRole("button",{name:/Hủy 1 lệnh đã chọn/}));
      expect(screen.queryByText(/raise 400k/)).toBeNull();
      expect(validate).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it("V3 preserves the raw utterance for Edge when inferring 30000",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {write, validate, say} = wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("bet 30");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledWith(expect.objectContaining({finalTranscript:"bet 30",contextualWager:true}));
      expect(write).toHaveBeenCalledWith(expect.objectContaining({expectedActionAmount:30000}),expect.anything());
    } finally { vi.unstubAllEnvs(); }
  });
  it("lets an explicit UAT runtime and provider reach the microphone permission seam", async () => {
    const hook = hookFixture() as StandaloneHandInput & { tournamentTableId?: string };
    delete hook.tournamentTableId;
    renderPanel(hook, new MockRealtimeTranscriptionProvider());

    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));

    expect(await screen.findByText("Microphone đã kết nối")).toBeInTheDocument();
    expect(screen.queryByText(/canonical cho Voice/)).not.toBeInTheDocument();
  });

  it("turns only a final transcript into a Shadow proposal", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => validatedReceipt);
    render(
      <TrackerVoicePanel
        hook={hookFixture()}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        validateEventOverride={validateEventOverride}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("raise", { final: false, id: "partial" }));
    expect(screen.queryByText(/Player A · raise/)).not.toBeInTheDocument();
    act(() => provider.emit("seat three raise 6k", { final: true, id: "final" }));
    expect(await screen.findByText("Player A · raise tới 6.000")).toBeInTheDocument();
    expect(await screen.findByText("Shadow hợp lệ, không gọi server và chưa ghi action.")).toBeInTheDocument();
    expect(validateEventOverride).not.toHaveBeenCalled();
    expect(screen.getByText(/Auto bị khóa/)).toBeInTheDocument();
  });

  it("shows the authoritative total for a spoken all-in amount", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    renderPanel(hookFixture(), provider);

    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three all in 11.000", { final: true, id: "all-in-amount" }));

    expect(await screen.findByText("Player A · all_in tới 11.000")).toBeInTheDocument();
    expect(screen.getByText("Shadow hợp lệ, không gọi server và chưa ghi action.")).toBeInTheDocument();
  });

  it("discards a split Raise amount when the original player's turn has ended", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const original = hookFixture();
    const hookForNextActor = {
      ...original, actorPlayer: { ...original.actorPlayer!, player_id: "player-b", seat_number: 4, display_name: "Player B" },
    } as StandaloneHandInput;
    const panel = (hook: StandaloneHandInput) => <TrackerVoicePanel hook={hook} providerOverride={provider} runtimeOverride={runtimeFixture} />;
    const view = render(panel(original));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("raise", { final: true, id: "generic-prefix" }));
    await screen.findByText("Đã nhận lệnh Raise/Bet, đang chờ số chip.");
    view.rerender(panel(hookForNextActor));
    act(() => provider.emit("4 nghìn", { final: true, id: "late-amount" }));
    expect(await screen.findByText("Lượt đã thay đổi. Hãy đọc lại cho ghế đang hành động.")).toBeInTheDocument();
    expect(screen.queryByText(/Player B · raise/)).not.toBeInTheDocument();
    act(() => provider.emit("seat four fold", { final: true, id: "new-turn" }));
    expect(await screen.findByText("Player B · fold")).toBeInTheDocument();
  });

  it("joins one VAD-split Raise prefix with the immediately following amount final", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const snapshots: TrackerVoiceDiagnosticSnapshot[] = [];
    const hook = {
      ...hookFixture(),
      actorPlayer: {
        ...hookFixture().actorPlayer,
        current_stack: 2_000_000,
      },
      actorViewData: {
        ...hookFixture().actorViewData,
        minRaiseTo: 4_000,
      },
    } as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        onDiagnosticSnapshot={(snapshot) => snapshots.push(snapshot)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three raise", { final: true, id: "raise-prefix" }));
    expect(await screen.findByText("Đã nhận lệnh Raise/Bet, đang chờ số chip.")).toBeInTheDocument();
    expect(screen.queryByText(/Player A · raise tới/)).not.toBeInTheDocument();

    act(() => provider.emit("1 triệu 750 nghìn", { final: true, id: "raise-amount" }));
    expect(await screen.findByText("Player A · raise tới 1.750.000")).toBeInTheDocument();
    await waitFor(() => expect(snapshots.some((snapshot) => (
      snapshot.finalTranscript === "seat three raise 1 triệu 750 nghìn"
      && snapshot.proposal?.ok
    ))).toBe(true));
  });

  it("keeps an amount-only final fail-closed without an immediately preceding action prefix", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    renderPanel(hookFixture(), provider);

    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("1 triệu 750 nghìn", { final: true, id: "amount-only" }));

    expect(await screen.findByText("Chưa nhận ra một lệnh Voice duy nhất.")).toBeInTheDocument();
    expect(screen.queryByText(/Player A · raise tới/)).not.toBeInTheDocument();
  });

  it("keeps a Board transcript as a draft until the Dealer confirms one atomic receipt", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const applyVoiceBoardReceipt = vi.fn(() => true);
    const commitBoardOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["commitBoardOverride"]>>[0]) => ({
      ok: true as const,
      voice_event_id: "voice-board-1",
      canonical_receipt_event_id: "board-receipt-1",
      idempotency_key: "voice:request-1",
      trace_id: "voice-trace:request-1",
      street: "flop" as const,
      previous_board: [],
      community_cards: ["Ah", "5s", "2d"],
      state_version_before: "a".repeat(64),
      state_version_after: "b".repeat(64),
    }));
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => ({
      ...validatedReceipt,
      execution_mode: "assist" as const,
      voice_event_id: "voice-board-1",
    }));
    const hook = {
      ...hookFixture(),
      currentStreet: "flop",
      workflowState: "enter_flop",
      showActionStep: false,
      persistedBoardCount: 0,
      communityCards: [null, null, null, null, null],
      applyVoiceBoardReceipt,
    } as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        validateEventOverride={validateEventOverride}
        commitBoardOverride={commitBoardOverride}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("Flop ace hearts five spades two diamonds", { final: true, id: "board-final" }));

    expect(await screen.findByText("CẦN CHẠM XÁC NHẬN · CHƯA GHI BOARD")).toBeInTheDocument();
    expect(applyVoiceBoardReceipt).not.toHaveBeenCalled();
    expect(commitBoardOverride).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận Flop" }));
    await waitFor(() => expect(commitBoardOverride).toHaveBeenCalledOnce());
    expect(commitBoardOverride.mock.calls[0][0].canonicalRequest).toMatchObject({
      intentDomain: "board",
      payload: { cumulativeCards: ["Ah", "5s", "2d"], expectedExistingBoardCount: 0 },
    });
    expect(applyVoiceBoardReceipt).toHaveBeenCalledOnce();
  });

  it.each([["sửa turn át tép"],["sửa turn","át tép"]])("routes spoken board correction %s safely",async(first,second)=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const base=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      const saveBoardDraft=vi.fn(async()=>true),repair=vi.fn(),validate=vi.fn();
      render(<TrackerVoicePanel compact confirmOnly turnAssist hook={{...base,
        workflowState:"turn_action",currentStreet:"turn",showActionStep:true,
        persistedBoardCount:4,communityCards:["Kh","Js","Qh","2h",null],saveBoardDraft,voiceRepair:{current:repair},
      } as StandaloneHandInput} providerOverride={provider} runtimeOverride={{...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}}} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit(first,{id:"fix",final:true}));
      if(second) act(()=>provider.emit(second,{id:"card",final:true}));
      const confirm=await screen.findByRole("button",{name:/Xác nhận sửa board/});
      expect(saveBoardDraft).not.toHaveBeenCalled();
      await act(async()=>{fireEvent.click(confirm)});
      expect(saveBoardDraft).toHaveBeenCalledOnce();
      expect(saveBoardDraft).toHaveBeenCalledWith(["Kh","Js","Qh","Ac"]);
      expect(repair).not.toHaveBeenCalled();
      expect(validate).not.toHaveBeenCalled();
    } finally {vi.unstubAllEnvs()}
  });
  it("V3 keeps a saved turn and resumes queued seat five check only on explicit discard",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const base=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const write=vi.fn(async()=>true);
      const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
      render(<TrackerVoicePanel compact confirmOnly turnAssist hook={{...base,
        workflowState:"turn_action",currentStreet:"turn",showActionStep:true,
        persistedBoardCount:4,communityCards:["Kh","Js","Qh","2h",null],
        actorPlayer:{...base.actorPlayer!,seat_number:5},handleVoiceAction:write,
        actorViewData:{...base.actorViewData!,toCall:0,legal:{...base.actorViewData!.legal,call:false,check:true}},
      } as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("turn là lá K cơ",{id:"turn-repeat",final:true}));
      await screen.findByText(/Turn đã lưu 2♥/);
      expect(screen.queryByRole("button",{name:/Giữ 2♥/})).toBeNull();
      act(()=>provider.emit("Seat five check. Seat eight check. river rô",{id:"checks",final:true}));
      const discard=await screen.findByRole("button",{name:/Giữ 2♥/});
      expect(validate).not.toHaveBeenCalled();
      act(()=>discard.click());
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(write).toHaveBeenCalledWith(expect.objectContaining({actor:expect.objectContaining({seatNumber:5})}),expect.anything());
    } finally {vi.unstubAllEnvs()}
  });
  it("V3 waits for a persisted flop before the first check",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const base=hookFixture();
      const write=vi.fn(async()=>true);
      const applied=vi.fn(()=>{
        view.rerender(panel(true));
        return true;
      });
      const validate=vi.fn(async ({providerEventId}:{providerEventId:string})=>({
        ...validatedReceipt,voice_event_id:providerEventId,turn_assist:true,execution_mode:"assist" as const,
      }));
      const panel=(open:boolean)=><TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,
        workflowState:open?"flop_action":"enter_flop", showActionStep:open,
        persistedBoardCount:open?3:0, communityCards:open?["Ah","5s","2d",null,null]:[null,null,null,null,null],
        actorViewData:{...base.actorViewData!,toCall:0,legal:{...base.actorViewData!.legal,call:false,check:true}},
        applyVoiceBoardReceipt:applied,handleVoiceAction:write,
      } as StandaloneHandInput} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}
        commitBoardOverride={async input=>({ok:true,voice_event_id:input.voiceEventId,canonical_receipt_event_id:"board",
          idempotency_key:input.idempotencyKey,trace_id:input.traceId,street:"flop",previous_board:[],
          community_cards:["Ah","5s","2d"],state_version_before:"a".repeat(64),state_version_after:"b".repeat(64)})}/>;
      const view=render(panel(false));
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("flop át cơ năm bích hai rô check",{id:"street",final:true}));
      await waitFor(()=>expect(applied).toHaveBeenCalledOnce());
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledTimes(2);
    } finally {vi.unstubAllEnvs()}
  });

  it("V3 retries only rejected validation and drains the four folds after blinds", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const base=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      let count=0, stale=true;
      const version=()=> (stale?"a":String(count+1)).repeat(64);
      const load=async()=>({...handsFreeRuntimeFixture,
        active_hand:{...handsFreeRuntimeFixture.active_hand!,state_version:version()},
        config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}});
      const validate=vi.fn(async ({providerEventId,expectedStateVersion}:{providerEventId:string;expectedStateVersion:string})=>{
        if(stale){
          stale=false;
          throw Object.assign(new Error("stale"),{code:"STALE_STATE_VERSION",status:422});
        }
        expect(expectedStateVersion).toBe(version());
        return {...validatedReceipt,state_version:version(),voice_event_id:providerEventId,turn_assist:true,execution_mode:"assist" as const};
      });
      const write=vi.fn(async (p:Parameters<StandaloneHandInput["handleVoiceAction"]>[0])=>{
        count++;
        view.rerender(panel());
        return true;
      });
      const panel=()=> <TrackerVoicePanel compact confirmOnly turnAssist hook={{...base,
        actions:Array.from({length:count},(_,i)=>({action_order:i+1})) as StandaloneHandInput["actions"],
        actorPlayer:{...base.actorPlayer!,seat_number:[4,5,7,8,1][count],player_id:"p"+count},
        handleVoiceAction:write,
      }} providerOverride={provider} loadRuntimeOverride={load} validateEventOverride={validate}/>;
      const view=render(panel());
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("seat four fold seat five fold seat seven fold seat eight fold",{id:"four",final:true}));
      await waitFor(()=>expect(write.mock.calls.map(([p])=>p.actor.seatNumber)).toEqual([4,5,7,8]));
      expect(validate).toHaveBeenCalledTimes(5);
      expect(validate.mock.calls[0][0].providerEventId).toBe(validate.mock.calls[1][0].providerEventId);
    } finally {vi.unstubAllEnvs()}
  });

  it.each(["stale twice","timeout","different hand"])("V3 stops without writing on %s", async scenario => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const base=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      const write=vi.fn();
      const validate=vi.fn(async ()=>{
        if(scenario==="timeout") throw new Error("timeout");
        throw Object.assign(new Error("stale"),{code:"STALE_STATE_VERSION",status:422});
      });
      const load=async()=>({...handsFreeRuntimeFixture,
        active_hand:{...handsFreeRuntimeFixture.active_hand!,
          hand_id:scenario==="different hand" && validate.mock.calls.length ? "hand-2" : "hand-1",
          state_version:(validate.mock.calls.length?"b":"a").repeat(64)},
        config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}});
      render(<TrackerVoicePanel compact confirmOnly turnAssist hook={{...base,handleVoiceAction:write}}
        providerOverride={provider} loadRuntimeOverride={load} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("fold fold",{id:"bad",final:true}));
      await waitFor(()=>expect(validate).toHaveBeenCalledTimes(scenario==="stale twice"?2:1));
      if(scenario==="stale twice") await screen.findByText(/Chưa đồng bộ được lượt/);
      expect(write).not.toHaveBeenCalled();
    } finally {vi.unstubAllEnvs()}
  });

  it.each(["ghế số năm fold.","5 fold","năm fold"])("V3 fixes a blocked seat 4 fold by reading %s without tapping Edit", async correction=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const base=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const write=vi.fn(async()=>true);
      const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
      render(<TrackerVoicePanel compact confirmOnly turnAssist hook={{...base,
        actorPlayer:{...base.actorPlayer!,seat_number:5},handleVoiceAction:write,
      }} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>);
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("seat 4 fold",{id:"wrong",final:true}));
      await screen.findByRole("button",{name:"Sửa lệnh"});
      expect(validate).not.toHaveBeenCalled();
      act(()=>provider.emit(correction,{id:"fix",final:true}));
      expect(screen.queryByRole("button",{name:"Tiếp tục"})).toBeNull();
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledOnce();
      expect(write).toHaveBeenCalledWith(expect.objectContaining({actor:expect.objectContaining({seatNumber:5})}),expect.anything());
    } finally {vi.unstubAllEnvs()}
  });

  it("V3 holds a corrected action with queued followers until explicit resume",async()=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const {say,validate,write}=wagerPanel();
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      say("seat 1 check seat 5 fold");
      await screen.findByRole("button",{name:"Sửa lệnh"});
      say("seat 4 check");
      await screen.findByRole("button",{name:"Tiếp tục"});
      expect(validate).not.toHaveBeenCalled();
      say("tiếp tục");
      await waitFor(()=>expect(write).toHaveBeenCalledOnce());
      expect(validate).toHaveBeenCalledOnce();
    } finally {vi.unstubAllEnvs();}
  });

  it("V3 processes repeated folds only after each confirmed turn", async () => {
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
      const hook=hookFixture();
      const provider=new MockRealtimeTranscriptionProvider();
      const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
      const validate=vi.fn(async ({providerEventId}:{providerEventId:string})=>({
        ...validatedReceipt,voice_event_id:providerEventId,turn_assist:true,execution_mode:"assist" as const,
      }));
      let release!:()=>void;
      const waiting=new Promise<void>(resolve=>{release=resolve});
      let count=0;
      const write=vi.fn(async (p:Parameters<StandaloneHandInput["handleVoiceAction"]>[0])=>{
        if(!count)await waiting;
        count++;
        view.rerender(panel());
        return true;
      });
      const panel=()=> <TrackerVoicePanel compact confirmOnly turnAssist hook={{...hook,
        actions:Array.from({length:count},(_,i)=>({action_order:i+1})) as StandaloneHandInput["actions"],
        actorPlayer:{...hook.actorPlayer!,seat_number:3+count,player_id:"p"+count},
        handleVoiceAction:write,
      }} providerOverride={provider} runtimeOverride={runtime} validateEventOverride={validate}/>;
      const view=render(panel());
      await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
      act(()=>provider.emit("fold fold",{id:"two",final:true}));
      await waitFor(()=>expect(write).toHaveBeenCalledTimes(1));
      act(()=>provider.emit("fold",{id:"three",final:true}));
      expect(validate).toHaveBeenCalledTimes(1);
      release();
      await waitFor(()=>expect(write.mock.calls.map(([p])=>p.actor.seatNumber)).toEqual([3,4,5]));
      expect(new Set(validate.mock.calls.map(([p])=>p.providerEventId)).size).toBe(3);
    } finally {vi.unstubAllEnvs()}
  });

  it.each(["raise 400", "seat three raise 400"])("uses the verified tablet turn once for %s", async (text) => {
    const hook = hookFixture();
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async () => true);
    const validate = vi.fn(async () => ({ ...validatedReceipt, turn_assist: true, execution_mode: "assist" as const }));
    render(<TrackerVoicePanel compact confirmOnly turnAssist
      hook={{ ...hook, handleVoiceAction,
        actorPlayer: { ...hook.actorPlayer!, current_bet: 0 },
        actorViewData: { ...hook.actorViewData!, toCall: 200, minRaiseTo: 400 } }}
      providerOverride={provider}
      runtimeOverride={{ ...handsFreeRuntimeFixture, config: { ...handsFreeRuntimeFixture.config, amount_unit_confirmed: true } }}
      validateEventOverride={validate} />);
    await screen.findByText(/Microphone đã kết nối/, { selector: "summary" });
    act(() => provider.emit("seat four raise 400", { final: true, id: "wrong" }));
    await screen.findByText(/Đang tới Ghế 3/);
    expect(validate).not.toHaveBeenCalled();
    act(() => provider.emit(text, { final: true, id: "valid" }));
    await screen.findByRole("timer");
    expect(validate).toHaveBeenCalledWith(expect.objectContaining({ turnAssist: true, finalTranscript: text }));
    expect(handleVoiceAction).not.toHaveBeenCalled();
    await waitFor(() => expect(handleVoiceAction).toHaveBeenCalledOnce());
    expect(handleVoiceAction).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalAction: "raise", betToTotal: 400, currentActorSeatNumber: 3 }),
      expect.objectContaining({ turnAssist: true }),
    );
  });

  it("auto-commits a validated Assist action after the visible 1.8-second countdown", async () => {
    expect(ACTION_AUTO_COMMIT_MS).toBe(1_800);
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    render(
      <TrackerVoicePanel
        hook={{ ...hookFixture(), handleVoiceAction }}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        validateEventOverride={vi.fn(async () => ({ ...validatedReceipt, execution_mode: "assist" as const }))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three call", { final: true, id: "hands-free-countdown" }));

    expect(await screen.findByRole("timer", { name: "Đếm ngược tự ghi action" })).toBeInTheDocument();
    expect(handleVoiceAction).not.toHaveBeenCalled();
    await waitFor(() => expect(handleVoiceAction).toHaveBeenCalledOnce(), { timeout: 3_000 });
    expect(await screen.findByText(/Máy chủ đã xác nhận lưu/)).toBeInTheDocument();
  });

  it("commits the pending action before accepting the next spoken poker action", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    const validateEventOverride = vi.fn(async (input) => ({
      ...validatedReceipt,
      voice_event_id: `voice-${input.finalTranscript}`,
      execution_mode: "assist" as const,
    }));
    render(
      <TrackerVoicePanel
        hook={{ ...hookFixture(), handleVoiceAction }}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        validateEventOverride={validateEventOverride}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three call", { final: true, id: "hands-free-first" }));
    await screen.findByRole("timer", { name: "Đếm ngược tự ghi action" });

    act(() => provider.emit("seat three fold", { final: true, id: "hands-free-next" }));
    await waitFor(() => expect(handleVoiceAction).toHaveBeenCalledOnce());
    await waitFor(() => expect(validateEventOverride).toHaveBeenCalledTimes(2));
    expect(validateEventOverride.mock.calls[1][0].finalTranscript).toBe("seat three fold");
  });

  it("cancels the pending hands-free action when Dealer says Báo sai", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    render(
      <TrackerVoicePanel
        hook={{ ...hookFixture(), handleVoiceAction }}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        validateEventOverride={vi.fn(async () => ({ ...validatedReceipt, execution_mode: "assist" as const }))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three call", { final: true, id: "hands-free-cancel" }));
    await screen.findByRole("timer", { name: "Đếm ngược tự ghi action" });

    act(() => provider.emit("báo sai", { final: true, id: "hands-free-report-wrong" }));
    await waitFor(() => expect(screen.queryByRole("timer", { name: "Đếm ngược tự ghi action" })).not.toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, ACTION_AUTO_COMMIT_MS + 100));
    expect(handleVoiceAction).not.toHaveBeenCalled();
  }, 8_000);

  it("does not fast-commit the pending action for a seatless next command", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    render(
      <TrackerVoicePanel
        hook={{ ...hookFixture(), handleVoiceAction }}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        validateEventOverride={vi.fn(async () => ({ ...validatedReceipt, execution_mode: "assist" as const }))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three call", { final: true, id: "hands-free-seat-bound" }));
    await screen.findByRole("timer", { name: "Đếm ngược tự ghi action" });

    act(() => provider.emit("call", { final: true, id: "hands-free-seatless-next" }));
    expect(await screen.findByText("Action kế tiếp phải đọc rõ Ghế. Action đang chờ vẫn tiếp tục đếm ngược.")).toBeInTheDocument();
    expect(handleVoiceAction).not.toHaveBeenCalled();
    act(() => provider.emit("báo sai", { final: true, id: "hands-free-seatless-cancel" }));
    await waitFor(() => expect(screen.queryByRole("timer", { name: "Đếm ngược tự ghi action" })).not.toBeInTheDocument());
    expect(handleVoiceAction).not.toHaveBeenCalled();
  });

  it.each([false, true])("auto-commits a validated Board through the existing atomic writer (tablet %s)", async (tablet) => {
    const provider = new MockRealtimeTranscriptionProvider();
    const applyVoiceBoardReceipt = vi.fn(() => true);
    const commitBoardOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["commitBoardOverride"]>>[0]) => ({
      ok: true as const,
      voice_event_id: "voice-board-auto",
      canonical_receipt_event_id: "board-receipt-auto",
      idempotency_key: "voice:board-auto",
      trace_id: "voice-trace:board-auto",
      street: "flop" as const,
      previous_board: [],
      community_cards: ["Ah", "5s", "2d"],
      state_version_before: "a".repeat(64),
      state_version_after: "b".repeat(64),
    }));
    const hook = {
      ...hookFixture(),
      currentStreet: "flop",
      workflowState: "enter_flop",
      showActionStep: false,
      persistedBoardCount: 0,
      communityCards: [null, null, null, null, null],
      applyVoiceBoardReceipt,
    } as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        compact={tablet} confirmOnly={tablet} turnAssist={tablet} hook={hook}
        providerOverride={provider}
        runtimeOverride={{...handsFreeRuntimeFixture, config:{...handsFreeRuntimeFixture.config, amount_unit_confirmed:true}}}
        validateEventOverride={vi.fn(async () => ({
          ...validatedReceipt, turn_assist: tablet,
          execution_mode: "assist" as const,
          voice_event_id: "voice-board-auto",
        }))}
        commitBoardOverride={commitBoardOverride}
      />,
    );
    if (!tablet) {
      fireEvent.click(screen.getByRole("button", { name: "assist" }));
      fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
      await screen.findByText("Microphone đã kết nối");
    } else {
      await screen.findByText(/Microphone đã kết nối/, { selector: "summary" });
    }
    act(() => provider.emit("flop át cơ năm bích hai rô", { final: true, id: "board-auto" }));

    await waitFor(() => expect(commitBoardOverride).toHaveBeenCalledOnce());
    expect(commitBoardOverride.mock.calls[0][0].autoBoardVersion).toBe(tablet ? validatedReceipt.state_version : undefined);
    expect(applyVoiceBoardReceipt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Xác nhận Flop" })).not.toBeInTheDocument();
  });

  it("offers a manual retry when hands-free Board commit fails", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const commitBoardOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["commitBoardOverride"]>>[0]) => {
      throw new Error("Board writer unavailable");
    });
    const hook = {
      ...hookFixture(),
      currentStreet: "flop",
      workflowState: "enter_flop",
      showActionStep: false,
      persistedBoardCount: 0,
      communityCards: [null, null, null, null, null],
    } as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        validateEventOverride={vi.fn(async () => ({
          ...validatedReceipt,
          execution_mode: "assist" as const,
          voice_event_id: "voice-board-retry",
        }))}
        commitBoardOverride={commitBoardOverride}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("flop át cơ năm bích hai rô", { final: true, id: "board-retry" }));

    expect(await screen.findByText("Board writer unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xác nhận Flop" })).toBeInTheDocument();
  });

  it("keeps the canonical runout workflow after hole cards reveal moves the UI to flop entry", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => ({
      ...validatedReceipt,
      execution_mode: "assist" as const,
      voice_event_id: "voice-runout-flop",
    }));
    const hook = {
      ...hookFixture(),
      currentStreet: "flop",
      workflowState: "enter_flop",
      allInRunout: true,
      showActionStep: false,
      persistedBoardCount: 0,
      communityCards: [null, null, null, null, null],
    } as StandaloneHandInput;

    renderPanel(hook, provider, validateEventOverride);
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("flop 4 cơ 5 bích 6 tép", { final: true, id: "runout-flop-final" }));

    expect(await screen.findByRole("button", { name: "Xác nhận Flop" })).toBeInTheDocument();
    await waitFor(() => expect(validateEventOverride).toHaveBeenCalledOnce());
    expect(validateEventOverride.mock.calls[0][0].canonicalRequest).toMatchObject({
      intentDomain: "board",
      envelope: {
        expectedWorkflowState: "runout_reveal",
        expectedStreet: "flop",
      },
      payload: {
        newCards: ["4h", "5s", "6c"],
        cumulativeCards: ["4h", "5s", "6c"],
      },
    });
  });

  it("keeps Hole Cards speech outside generic diagnostics until the Dealer confirms", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const applyVoiceHoleCardsReceipt = vi.fn(() => true);
    const commitHoleCardsOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["commitHoleCardsOverride"]>>[0]) => ({
      ok: true as const,
      voice_event_id: "voice-hole-8",
      canonical_receipt_event_id: "hole-receipt-8",
      idempotency_key: "voice:hole-8",
      trace_id: "voice-trace:hole-8",
      seat_number: 8,
      player_id: "player-eight",
      entry_number: 2,
      redacted: true as const,
      state_version_before: "a".repeat(64),
      state_version_after: "b".repeat(64),
    }));
    const snapshots: TrackerVoiceDiagnosticSnapshot[] = [];
    const hook = {
      ...hookFixture(),
      workflowState: "runout_reveal",
      showActionStep: false,
      players: [
        { player_id: "player-eight", display_name: "Player Eight", seat_number: 8, entry_number: 2 },
        { player_id: "player-nine", display_name: "Player Nine", seat_number: 9, entry_number: 1 },
      ],
      playerHoleCards: {},
      applyVoiceHoleCardsReceipt,
    } as unknown as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        commitHoleCardsOverride={commitHoleCardsOverride}
        onDiagnosticSnapshot={(snapshot) => snapshots.push(snapshot)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("ace hearts ace spades", { final: true, id: "private-hole-8" }));

    expect(await screen.findByTestId("voice-private-hole-cards-proposal")).toBeInTheDocument();
    expect(screen.getByText("A♥")).toBeInTheDocument();
    expect(screen.getByText("A♠")).toBeInTheDocument();
    expect(screen.queryByText("ace hearts ace spades")).not.toBeInTheDocument();
    expect(snapshots.some((snapshot) => (
      snapshot.finalTranscript === "ace hearts ace spades"
      || JSON.stringify(snapshot.proposal).includes("ace hearts")
    ))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận bài Ghế 8" }));
    await waitFor(() => expect(commitHoleCardsOverride).toHaveBeenCalledOnce());
    expect(commitHoleCardsOverride.mock.calls[0][0]).toMatchObject({
      finalTranscript: "ace hearts ace spades",
      canonicalRequest: {
        intentDomain: "hole_cards",
        payload: { seatNumber: 8, expectedPlayerId: "player-eight", expectedEntryNumber: 2, cards: ["Ah", "As"] },
      },
    });
    expect(applyVoiceHoleCardsReceipt).toHaveBeenCalledWith(expect.objectContaining({
      playerId: "player-eight",
      entryNumber: 2,
      cards: ["Ah", "As"],
    }));
    expect(await screen.findByText("Đã xác nhận bài Ghế 8")).toBeInTheDocument();
    expect(screen.queryByTestId("voice-private-hole-cards-proposal")).not.toBeInTheDocument();
  });

  it("accepts either explicit runout seat first and commits each confirmed hand separately", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const applyVoiceHoleCardsReceipt = vi.fn(() => true);
    const commitHoleCardsOverride = vi.fn(async (input: CommitVoiceHoleCardsInput) => {
      if (input.canonicalRequest.intentDomain !== "hole_cards") throw new Error("unexpected domain");
      const payload = input.canonicalRequest.payload;
      return {
        ok: true as const,
        voice_event_id: `voice-hole-${payload.seatNumber}`,
        canonical_receipt_event_id: `hole-receipt-${payload.seatNumber}`,
        idempotency_key: input.idempotencyKey,
        trace_id: input.traceId,
        seat_number: payload.seatNumber,
        player_id: payload.expectedPlayerId,
        entry_number: payload.expectedEntryNumber,
        redacted: true as const,
        state_version_before: "a".repeat(64),
        state_version_after: "b".repeat(64),
      };
    });
    const hook = {
      ...hookFixture(),
      workflowState: "runout_reveal",
      showActionStep: false,
      players: [
        { player_id: "player-eight", display_name: "Player Eight", seat_number: 8, entry_number: 2 },
        { player_id: "player-nine", display_name: "Player Nine", seat_number: 9, entry_number: 1 },
      ],
      playerHoleCards: {},
      applyVoiceHoleCardsReceipt,
    } as unknown as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        commitHoleCardsOverride={commitHoleCardsOverride}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");

    act(() => provider.emit("Ghế 9 cầm Q dô Q tép", { final: true, id: "private-hole-9" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận bài Ghế 9" }));
    expect(await screen.findByText("Đã xác nhận bài Ghế 9")).toBeInTheDocument();

    act(() => provider.emit("Ghế 8 có K bích K cơ", { final: true, id: "private-hole-8" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận bài Ghế 8" }));
    expect(await screen.findByText("Đã xác nhận bài Ghế 8")).toBeInTheDocument();

    expect(commitHoleCardsOverride).toHaveBeenCalledTimes(2);
    expect(commitHoleCardsOverride.mock.calls.map(([input]) => (
      input.canonicalRequest.intentDomain === "hole_cards" ? input.canonicalRequest.payload.seatNumber : null
    ))).toEqual([9, 8]);
    expect(applyVoiceHoleCardsReceipt).toHaveBeenCalledTimes(2);
  });

  it("queues either runout seat order and commits both after one spoken xác nhận", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const applyVoiceHoleCardsReceipt = vi.fn(() => true);
    const commitHoleCardsOverride = vi.fn(async (input: CommitVoiceHoleCardsInput) => {
      if (input.canonicalRequest.intentDomain !== "hole_cards") throw new Error("unexpected domain");
      const payload = input.canonicalRequest.payload;
      const stateVersionAfter = payload.seatNumber === 9 ? "b".repeat(64) : "c".repeat(64);
      return {
        ok: true as const,
        voice_event_id: `voice-hole-${payload.seatNumber}`,
        canonical_receipt_event_id: `hole-receipt-${payload.seatNumber}`,
        idempotency_key: input.idempotencyKey,
        trace_id: input.traceId,
        seat_number: payload.seatNumber,
        player_id: payload.expectedPlayerId,
        entry_number: payload.expectedEntryNumber,
        redacted: true as const,
        state_version_before: input.expectedStateVersion,
        state_version_after: stateVersionAfter,
      };
    });
    const hook = {
      ...hookFixture(),
      workflowState: "runout_reveal",
      showActionStep: false,
      players: [
        { player_id: "player-eight", display_name: "Player Eight", seat_number: 8, entry_number: 2 },
        { player_id: "player-nine", display_name: "Player Nine", seat_number: 9, entry_number: 1 },
      ],
      playerHoleCards: {},
      applyVoiceHoleCardsReceipt,
    } as unknown as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        hook={hook}
        providerOverride={provider}
        runtimeOverride={handsFreeRuntimeFixture}
        commitHoleCardsOverride={commitHoleCardsOverride}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");

    act(() => provider.emit("Ghế 9 cầm Q dô Q tép", { final: true, id: "queue-hole-9" }));
    expect(await screen.findByRole("button", { name: "Xác nhận bài Ghế 9" })).toBeInTheDocument();
    act(() => provider.emit("Ghế 8 có K bích K cơ", { final: true, id: "queue-hole-8" }));
    expect(await screen.findByRole("button", { name: "Xác nhận 2 ghế" })).toBeInTheDocument();
    act(() => provider.emit("xác nhận", { final: true, id: "queue-confirm" }));

    await waitFor(() => expect(commitHoleCardsOverride).toHaveBeenCalledTimes(2));
    expect(commitHoleCardsOverride.mock.calls[0][0]).toMatchObject({ expectedStateVersion: "a".repeat(64) });
    expect(commitHoleCardsOverride.mock.calls[1][0]).toMatchObject({ expectedStateVersion: "b".repeat(64) });
    expect(applyVoiceHoleCardsReceipt).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("voice-private-hole-cards-proposal")).not.toBeInTheDocument();
  });

  it.each([true,false])("V3 takes clockwise pairs during first receipt (single utterance %s)",async(single)=>{
    vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
    try {
    let ack!:(saved:boolean)=>void;
    const provider = new MockRealtimeTranscriptionProvider();
    const runtime = {...runtimeFixture, config: {...runtimeFixture.config, amount_unit_confirmed: true, server_auto_allowed: true}};
    const setPlayerHoleCards = vi.fn();
    const revealVoiceShowdown = vi.fn(async (_id: string, _cards: string[]) => true).mockImplementationOnce(()=>new Promise<boolean>(resolve=>{ack=resolve;}));
    const hook = {...hookFixture(), revealVoiceShowdown, currentStreet: "showdown", workflowState: "showdown_input",
      showActionStep: false, setPlayerHoleCards, playerHoleCards: {}, muckedPlayerIds: new Set(["p4"]),
      communityCards: ["2d","3d","4d","Ts","6d"],
      buttonSeat: 2, actions:[{street:"river",action_type:"bet",seat_number:8,action_order:1}], players: [7,8].map(n => ({player_id: "p"+n, seat_number: n, is_folded: n === 5})),
    } as unknown as StandaloneHandInput;
    render(<TrackerVoicePanel compact turnAssist confirmOnly hook={hook} providerOverride={provider} runtimeOverride={runtime}/>);
    await screen.findByText(/Microphone đã kết nối/, {selector:"summary"});
    expect(screen.getByText(/Ghế 7 · Đọc hai lá/)).toBeInTheDocument();
    const say=(text:string)=>provider.emit(text,{final:true,id:text});
    await act(async()=>{say("ghế 8 át rô năm cơ");});
    expect(revealVoiceShowdown).not.toHaveBeenCalled();
    act(()=>{say(single?"ghế 7 Azo năm cơ, ghế 8 K bích Q cơ":"ghế 7 Azo năm cơ");});
    await waitFor(()=>expect(revealVoiceShowdown.mock.calls).toEqual([["p7",["Ad","5h"]]]));
    if(!single)act(()=>{say("K bích Q cơ");});
    expect(revealVoiceShowdown).toHaveBeenCalledTimes(1);
    await act(async()=>ack(true));
    await waitFor(()=>expect(revealVoiceShowdown.mock.calls[1]).toEqual(["p8",["Ks","Qh"]]));
    }finally{vi.unstubAllEnvs();}
  });

  it("publishes each eligible showdown pair before finish and never includes another draft", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const runtime = {...runtimeFixture, config: {...runtimeFixture.config, amount_unit_confirmed: true, server_auto_allowed: true}};
    const setPlayerHoleCards = vi.fn();
    const revealVoiceShowdown = vi.fn(async (_id: string, _cards: string[]) => true);
    const hook = {...hookFixture(), revealVoiceShowdown, currentStreet: "showdown", workflowState: "showdown_input",
      showActionStep: false, setPlayerHoleCards, playerHoleCards: {}, muckedPlayerIds: new Set(["p4"]),
      communityCards: ["2d","3d","4d","5d","6d"],
      buttonSeat: 2, players: [3,4,5,6].map(n => ({player_id: "p"+n, seat_number: n, is_folded: n === 5})),
    } as unknown as StandaloneHandInput;
    render(<TrackerVoicePanel compact turnAssist confirmOnly hook={hook} providerOverride={provider} runtimeOverride={runtime}/>);
    await screen.findByText(/Microphone đã kết nối/, {selector:"summary"});
    expect(screen.getByText(/Ghế 3 · Đọc hai lá/)).toBeInTheDocument();
    for (const text of ["ghế 4 át bích K cơ", "ghế 5 át bích K cơ", "ghế 3 hai rô K cơ"]) {
      await act(async () => { provider.emit(text, {final:true,id:text}); });
      expect(setPlayerHoleCards).not.toHaveBeenCalled();
    }
    act(() => provider.emit("át bích K cơ", {final:true,id:"first-reveal"}));
    await waitFor(() => expect(setPlayerHoleCards).toHaveBeenCalledTimes(1));
    expect(revealVoiceShowdown.mock.calls).toEqual([["p3", ["As","Kh"]]]);
    const update = setPlayerHoleCards.mock.calls[0][0];
    expect(update({})).toEqual({p3:["As","Kh"]});
    expect(update({p3:["Ac",null]})).toEqual({p3:["Ac",null]});
    expect(update({p2:["As","Jh"]})).toEqual({p2:["As","Jh"]});
    act(() => provider.emit("ghế 6 át tép K rô", {final:true,id:"explicit-seat"}));
    await waitFor(() => expect(setPlayerHoleCards).toHaveBeenCalledTimes(2));
    expect(revealVoiceShowdown.mock.calls[1]).toEqual(["p6", ["Ac","Kd"]]);
    expect(setPlayerHoleCards.mock.calls[1][0]({})).toEqual({p6:["Ac","Kd"]});
  });

  it("mucks only an explicit hidden showdown seat once",async()=>{
    const provider=new MockRealtimeTranscriptionProvider();
    const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
    const muck=vi.fn();
    const hook={...hookFixture(),workflowState:"showdown_input",showActionStep:false,
      currentStreet:"showdown",communityCards:["Kh","Js","Qh","2h","8d"],
      players:[{player_id:"p8",seat_number:8,is_folded:false},{player_id:"p5",seat_number:5,is_folded:false}],
      playerHoleCards:{p5:["Ah","Jh"]},muckedPlayerIds:new Set<string>(),handleVoiceMuck:muck,
    } as unknown as StandaloneHandInput;
    render(<TrackerVoicePanel compact turnAssist confirmOnly hook={hook} providerOverride={provider} runtimeOverride={runtime}/>);
    await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
    act(()=>provider.emit("ghế 5 úp bài",{id:"shown",final:true}));
    expect(muck).not.toHaveBeenCalled();
    act(()=>provider.emit("Ghế 8 úp bài.",{id:"muck",final:true}));
    await waitFor(()=>expect(muck).toHaveBeenCalledWith("p8"));
    expect(muck).toHaveBeenCalledOnce();
  });

  it.each(["bắt đầu hand số 7","bắt đầu hand tiếp theo"])("rejects a wrong numbered hand and starts the displayed setup from live mic: %s", async start => {
    const provider = new MockRealtimeTranscriptionProvider();
    const requestVoiceStart = vi.fn();
    const hook = {...hookFixture(),handId:null,handNumber:7,handStarted:false,requestVoiceStart};
    const runtime = {...runtimeFixture,active_hand:null,config:{...runtimeFixture.config,amount_unit_confirmed:true,server_auto_allowed:true}};
    render(<TrackerVoicePanel compact turnAssist confirmOnly hook={hook} providerOverride={provider} runtimeOverride={runtime}/>);
    await screen.findByText(/Microphone đã kết nối/, {selector:"summary"});
    await act(async()=>{provider.emit("bắt đầu hand số 8",{final:true,id:"wrong"});});
    expect(requestVoiceStart).not.toHaveBeenCalled();
    act(()=>provider.emit(start,{final:true,id:"start"}));
    await waitFor(()=>expect(requestVoiceStart).toHaveBeenCalledWith(7));
  });

  it.each(["manual", "spoken", "paired", "next"])("commits Finish once with %s confirmation", async (variant) => {
    const spoken = variant !== "manual";
    const provider = new MockRealtimeTranscriptionProvider();
    const runtime: TrackerVoiceRuntimeContext = {
      ...runtimeFixture,
      config: {...runtimeFixture.config, amount_unit_confirmed: spoken, server_auto_allowed: spoken},
      active_hand: { ...runtimeFixture.active_hand },
    };
    const applyVoiceFinishReceipt = vi.fn(async () => true);
    const prepareFinishOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["prepareFinishOverride"]>>[0]) => ({
      ok: true as const,
      settlement_origin: "engine_showdown" as const,
      settlement_digest: "b".repeat(64),
      state_version: "a".repeat(64),
      summary: {
        winners: [{ player_id: "player-a", seat_number: 3, player_name: "Player A", amount: 20_000 }],
        pots: [{ kind: "main" as const, amount: 20_000, winner_ids: ["player-a"] }],
        ending_stacks: [{ player_id: "player-a", seat_number: 3, amount: 20_000 }],
        conservation_total: 20_000,
      },
    }));
    const commitFinishOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["commitFinishOverride"]>>[0]) => {
      runtime.active_hand = null;
      return {
        ok: true as const,
        voice_event_id: "voice-finish-1",
        canonical_receipt_event_id: "finish-receipt-1",
        idempotency_key: "voice:finish-1",
        trace_id: "voice-trace:finish-1",
        settlement_origin: "engine_showdown" as const,
        settlement_digest: "b".repeat(64),
        state_version_before: "a".repeat(64),
        state_version_after: "c".repeat(64),
        hand_id: "hand-1",
      };
    });
    let acknowledge!: (ok: boolean) => void;
    const revealVoiceShowdown = vi.fn(() => new Promise<boolean>(resolve => { acknowledge = resolve; }));
    const hook = {
      ...hookFixture(),
      players: [{player_id:"p3", seat_number:3, is_folded:false}, ...(variant==="next" ? [{player_id:"p8",seat_number:8,is_folded:false}] : [])],
      playerHoleCards: {}, muckedPlayerIds: new Set<string>(variant==="next" ? ["p8"] : []),
      communityCards: ["2d","3d","4d","5d","6d"],
      revealVoiceShowdown, setPlayerHoleCards: vi.fn(),
      currentStreet: "showdown",
      handNumber: 1,
      workflowState: spoken ? "showdown_input" : "submit_ready",
      showActionStep: false,
      applyVoiceFinishReceipt,
    } as unknown as StandaloneHandInput;
    render(
      <TrackerVoicePanel
        compact={spoken} turnAssist={spoken} confirmOnly={spoken} hook={hook}
        providerOverride={provider}
        runtimeOverride={runtime}
        prepareFinishOverride={prepareFinishOverride}
        commitFinishOverride={commitFinishOverride}
      />,
    );

    if (spoken) {
      await screen.findByText(/Microphone đã kết nối/, { selector: "summary" });
      act(() => provider.emit("ghế 3 J bích Q bích", {final:true, id:"last-reveal"}));
      await waitFor(() => expect(revealVoiceShowdown).toHaveBeenCalledWith("p3", ["Js","Qs"]));
      await act(async () => { provider.emit(variant === "next" ? "kết thúc ván, bắt đầu hand tiếp theo" : variant === "paired" ? "kết thúc ván số 1, bắt đầu hand số 2" : "kết thúc ván", { final: true, id: "finish-spoken" }); });
      expect(prepareFinishOverride).not.toHaveBeenCalled();
      await act(async () => { acknowledge(true); });
    } else {
      fireEvent.click(screen.getByRole("button", { name: "assist" }));
      fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
      await screen.findByText("Microphone đã kết nối");
      act(() => provider.emit("kết thúc hand", { final: true, id: "finish-final" }));

      expect(await screen.findByTestId("voice-finish-proposal")).toBeInTheDocument();
      expect(screen.getByText("CHƯA LƯU HAND")).toBeInTheDocument();
      expect(screen.getByText(/Ending stack: Ghế 3 20\.000/)).toBeInTheDocument();
      expect(commitFinishOverride).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "XÁC NHẬN LƯU HAND" }));
    }
    await waitFor(() => expect(commitFinishOverride).toHaveBeenCalledOnce());
    expect(commitFinishOverride.mock.calls[0][0].canonicalRequest).toMatchObject({
      intentDomain: "finish_hand",
      payload: { settlementOrigin: "engine_showdown", settlementDigest: "b".repeat(64) },
    });
    if (variant==="next") {
      expect(prepareFinishOverride.mock.calls[0][0].muckedSeats).toEqual([8]);
      expect(commitFinishOverride.mock.calls[0][0].muckedSeats).toEqual([8]);
    }
    expect(applyVoiceFinishReceipt).toHaveBeenCalledWith(expect.objectContaining({ hand_id: "hand-1" }), ...(variant === "paired" || variant === "next" ? [2] : []));
  });

  it("keys each diagnostic proposal to its own final transcript", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const snapshots: TrackerVoiceDiagnosticSnapshot[] = [];
    render(
      <TrackerVoicePanel
        hook={hookFixture()}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        validateEventOverride={vi.fn(async () => validatedReceipt)}
        onDiagnosticSnapshot={(snapshot) => snapshots.push(snapshot)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");

    act(() => provider.emit("seat three fold", { final: true, id: "final-fold" }));
    await waitFor(() => expect(snapshots.some((snapshot) => (
      snapshot.finalProviderEventId === "final-fold"
      && snapshot.proposalProviderEventId === "final-fold"
      && snapshot.proposal?.command && "kind" in snapshot.proposal.command && snapshot.proposal.command.kind === "fold"
    ))).toBe(true));

    act(() => provider.emit("seat number five call", { final: true, id: "final-seat-five" }));
    await waitFor(() => expect(snapshots.some((snapshot) => (
      snapshot.finalProviderEventId === "final-seat-five"
      && snapshot.proposalProviderEventId === "final-seat-five"
      && snapshot.proposal?.command && "kind" in snapshot.proposal.command && snapshot.proposal.command.kind === "call"
    ))).toBe(true));

    expect(snapshots.some((snapshot) => (
      snapshot.finalProviderEventId === "final-seat-five"
      && snapshot.proposalProviderEventId === "final-fold"
    ))).toBe(false);
    expect(await screen.findByText("Đang tới Ghế 3. Hãy đọc lại action cho Ghế 3.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xác nhận action" })).not.toBeInTheDocument();
  });

  it("fails closed when the actor changes before proposal validation", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const hook = hookFixture();
    const { view } = renderPanel(hook, provider);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    view.rerender(
      <TrackerVoicePanel
        hook={{ ...hook, actorPlayer: null, actorViewData: null }}
        providerOverride={provider}
        runtimeOverride={runtimeFixture}
        validateEventOverride={vi.fn(async () => validatedReceipt)}
      />,
    );
    act(() => provider.emit("call", { final: true }));
    expect(await screen.findByText("Chưa xác định được người đang tới lượt.")).toBeInTheDocument();
  });

  it("starts once on entering tablet mic mode and stops on exit", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const connect = vi.spyOn(provider, "connect");
    const disconnect = vi.spyOn(provider, "disconnect");
    const panel = <TrackerVoicePanel compact confirmOnly hook={hookFixture()} providerOverride={provider} runtimeOverride={runtimeFixture} />;
    const view = render(panel);
    await waitFor(() => expect(connect).toHaveBeenCalledOnce());
    view.rerender(panel);
    expect(connect).toHaveBeenCalledOnce();
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("disconnects the provider on unmount", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const disconnect = vi.spyOn(provider, "disconnect");
    const { view } = renderPanel(hookFixture(), provider);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await waitFor(() => expect(screen.getByText("Microphone đã kết nối")).toBeInTheDocument());
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("keeps timed capture alive across six manual writes",async()=>{
    const generation={current:0};
    const hook={...hookFixture(),manualActionGenerationRef:generation};
    const provider=Object.assign(new MockRealtimeTranscriptionProvider(),{advanceCapture:vi.fn(()=>true)});
    const connect=vi.spyOn(provider,"connect");
    const validate=vi.fn(async()=>validatedReceipt);
    const panel=(submitting=false)=><TrackerVoicePanel compact hook={{...hook,submitting}} providerOverride={provider}
      runtimeOverride={runtimeFixture} validateEventOverride={validate}/>;
    const view=render(panel());
    fireEvent.click(screen.getByRole("button",{name:"Cho phép microphone"}));
    await screen.findByText("Microphone đã kết nối");
    for(let n=0;n<6;n++){
      generation.current++;
      view.rerender(panel(true));
      act(()=>provider.emit("call",{final:true,id:"old"+n}));
      view.rerender(panel());
    }
    expect(validate).not.toHaveBeenCalled();
    expect(provider.advanceCapture).toHaveBeenCalledTimes(6);
    expect(connect).toHaveBeenCalledOnce();
    act(()=>provider.emit("seat three call",{final:true,id:"fresh"}));
    await screen.findByRole("button",{name:"Xác nhận action"});
    expect(validate).toHaveBeenCalledOnce();
  });
  it("discards the old audio segment after a manual write and keeps listening for the next turn", async () => {
    const generation = { current: 0 };
    const hook = { ...hookFixture(), manualActionGenerationRef: generation };
    const provider = new MockRealtimeTranscriptionProvider();
    const connect = vi.spyOn(provider, "connect");
    const validate = vi.fn(async () => validatedReceipt);
    const props = { compact: true, providerOverride: provider, runtimeOverride: runtimeFixture, validateEventOverride: validate };
    const { rerender } = render(<TrackerVoicePanel hook={hook} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
    const oldSegment = connect.mock.calls[0][0];
    act(() => provider.emit("seat three call", { final: true, id: "pending" }));
    await screen.findByRole("button", { name: "Xác nhận action" });
    const late = { providerEventId: "late", transcript: "call", isFinal: true, capturedAt: new Date().toISOString() };
    generation.current++;
    act(() => oldSegment.onTranscript(late));
    rerender(<TrackerVoicePanel hook={{ ...hook, submitting: true }} {...props} />);
    expect(screen.queryByRole("button", { name: "Xác nhận action" })).toBeNull();
    expect(connect).toHaveBeenCalledTimes(1);
    rerender(<TrackerVoicePanel hook={hook} {...props} />);
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    act(() => oldSegment.onTranscript(late));
    expect(validate).toHaveBeenCalledTimes(1);
    act(() => provider.emit("seat three call", { final: true, id: "next" }));
    await screen.findByRole("button", { name: "Xác nhận action" });
    expect(validate).toHaveBeenCalledTimes(2);
  });

  it("pauses a capable provider without treating its final-transcript flush as a disconnect", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const pause = vi.spyOn(provider, "pause");
    const disconnect = vi.spyOn(provider, "disconnect");
    renderPanel(hookFixture(), provider);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");

    fireEvent.click(screen.getByRole("button", { name: "Tạm dừng Voice" }));

    expect(await screen.findByText("Voice đã tạm dừng an toàn")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tiếp tục Voice" })).toBeInTheDocument();
    expect(pause).toHaveBeenCalledOnce();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("commits a spoken fold as fold once through the canonical Assist hook", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    const hook = { ...hookFixture(), handleVoiceAction };
    const receipt = { ...validatedReceipt, execution_mode: "assist" as const };
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => receipt);
    renderPanel(hook, provider, validateEventOverride);
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three fold", { final: true, id: "assist-final" }));
    const confirm = await screen.findByRole("button", { name: "Xác nhận action" });
    fireEvent.click(confirm);
    expect(await screen.findByText(/Máy chủ đã xác nhận lưu/)).toBeInTheDocument();
    expect(handleVoiceAction).toHaveBeenCalledOnce();
    expect(handleVoiceAction.mock.calls[0][0]).toMatchObject({
      canonicalAction: "fold",
      actor: { playerId: "player-a", seatNumber: 3 },
    });
    expect(handleVoiceAction.mock.calls[0][1]).toMatchObject({
      source: "voice",
      tournamentTableId: "canonical-table-1",
      voiceEventId: "voice-event-1",
      expectedStateVersion: "a".repeat(64),
    });
    expect(validateEventOverride.mock.calls[0][0].canonicalRequest).toMatchObject({
      intentDomain: "action",
      payload: {
        canonicalAction: "fold",
        actorPlayerId: "player-a",
        entryNumber: 1,
        seatNumber: 3,
      },
    });
  });

  it("refreshes the authoritative state version before validating the next Assist transcript", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const stateAfterPriorAction = "c".repeat(64);
    const initialRuntime = {
      ...runtimeFixture,
      active_hand: { ...runtimeFixture.active_hand },
    };
    const refreshedRuntime = {
      ...runtimeFixture,
      active_hand: {
        ...runtimeFixture.active_hand,
        state_version: stateAfterPriorAction,
      },
    };
    const loadRuntimeOverride = vi.fn()
      .mockResolvedValueOnce(initialRuntime)
      .mockResolvedValueOnce({...runtimeFixture,active_hand:{...runtimeFixture.active_hand,state_version:"b".repeat(64)}})
      .mockResolvedValue(refreshedRuntime);
    const validateEventOverride = vi.fn(async (input) => ({
      ...validatedReceipt,
      state_version: input.expectedStateVersion,
      execution_mode: "assist" as const,
    }));

    render(
      <TrackerVoicePanel
        hook={hookFixture()}
        providerOverride={provider}
        loadRuntimeOverride={loadRuntimeOverride}
        validateEventOverride={validateEventOverride}
      />,
    );

    const assist = screen.getByRole("button", { name: "assist" });
    await waitFor(() => expect(assist).toBeEnabled());
    fireEvent.click(assist);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    expect(loadRuntimeOverride).toHaveBeenCalledTimes(2); // mount + connection authority check
    act(() => provider.emit("seat three call", { final: true, id: "after-prior-action" }));

    await screen.findByRole("button", { name: "Xác nhận action" });
    expect(loadRuntimeOverride).toHaveBeenCalledTimes(3); // final transcript must read newer state
    expect(validateEventOverride).toHaveBeenCalledWith(expect.objectContaining({
      expectedStateVersion: stateAfterPriorAction,
    }));
  });

  it("single-flights two rapid Assist confirmations", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    let resolveCommit: ((value: boolean) => void) | null = null;
    const handleVoiceAction = vi.fn(() => new Promise<boolean>((resolve) => {
      resolveCommit = resolve;
    }));
    const hook = { ...hookFixture(), handleVoiceAction };
    renderPanel(hook, provider, vi.fn(async () => ({ ...validatedReceipt, execution_mode: "assist" as const })));
    fireEvent.click(screen.getByRole("button", { name: "assist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("seat three call", { final: true, id: "assist-race" }));
    const confirm = await screen.findByRole("button", { name: "Xác nhận action" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(handleVoiceAction).toHaveBeenCalledOnce();
    resolveCommit?.(true);
    expect(await screen.findByText(/Máy chủ đã xác nhận lưu/)).toBeInTheDocument();
  });

  it("deduplicates duplicate provider completion callbacks", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => validatedReceipt);
    renderPanel(hookFixture(), provider, validateEventOverride);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => {
      provider.emit("seat three call", { final: true, id: "same-provider-item" });
      provider.emit("seat three call", { final: true, id: "same-provider-item" });
    });
    await screen.findByText("Shadow hợp lệ, không gọi server và chưa ghi action.");
    expect(validateEventOverride).not.toHaveBeenCalled();
  });

  it("buffers during correction and revalidates in Assist after Floor resolves", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    const hook = { ...hookFixture(), handleVoiceAction };
    const validateEventOverride = vi.fn(async (input) => {
      if (input.finalTranscript.includes("sai")) {
        return {
          ...validatedReceipt,
          execution_result: "alert_opened" as const,
          correction_pending: true,
          alert_id: "floor-alert-1",
        };
      }
      return {
        ...validatedReceipt,
        voice_event_id: "voice-event-buffered",
        execution_mode: "assist" as const,
      };
    });
    renderPanel(hook, provider, validateEventOverride);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");

    act(() => provider.emit("báo sai action", { final: true, id: "wrong-action" }));
    expect(await screen.findByText("Alert đã vào hàng đợi Floor.")).toBeInTheDocument();

    act(() => provider.emit("seat three call", { final: true, id: "buffered-call" }));
    expect(await screen.findByText("1 transcript đang chờ Floor")).toBeInTheDocument();
    expect(validateEventOverride).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại sau khi Floor sửa" }));
    const confirm = await screen.findByRole("button", { name: "Xác nhận action" });
    expect(validateEventOverride).toHaveBeenCalledTimes(2);
    expect(validateEventOverride.mock.calls[1][0]).toMatchObject({
      finalTranscript: "seat three call",
      executionMode: "assist",
    });
    fireEvent.click(confirm);
    expect(await screen.findByText(/Máy chủ đã xác nhận lưu/)).toBeInTheDocument();
    expect(handleVoiceAction).toHaveBeenCalledOnce();
  });

  it("lets Dealer discard buffered speech without writing an action", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    const validateEventOverride = vi.fn(async (_input: Parameters<NonNullable<VoicePanelProps["validateEventOverride"]>>[0]) => ({
      ...validatedReceipt,
      execution_result: "alert_opened" as const,
      correction_pending: true,
      alert_id: "floor-alert-1",
    }));
    renderPanel({ ...hookFixture(), handleVoiceAction }, provider, validateEventOverride);
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emit("báo sai action", { final: true, id: "wrong-action-discard" }));
    expect(await screen.findByText("Alert đã vào hàng đợi Floor.")).toBeInTheDocument();
    act(() => provider.emit("seat three call", { final: true, id: "buffered-discard" }));
    expect(await screen.findByText("1 transcript đang chờ Floor")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ transcript chờ" }));
    expect(screen.queryByText("1 transcript đang chờ Floor")).not.toBeInTheDocument();
    expect(validateEventOverride).toHaveBeenCalledOnce();
    expect(handleVoiceAction).not.toHaveBeenCalled();
  });

  it("shows the live RMS meter and enables the bounded iPad mic test", async () => {
    const provider = new MockRealtimeTranscriptionProvider();
    const validate = vi.fn();
    renderPanel(hookFixture(), provider,validate);
    expect(screen.getByRole("button", { name: "Kiểm tra mic 30 giây" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cho phép microphone" }));
    await screen.findByText("Microphone đã kết nối");
    act(() => provider.emitLevel(0.4));
    expect(screen.getByRole("meter", { name: "Mức tín hiệu microphone" })).toHaveAttribute("aria-valuenow", "40");
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra mic 30 giây" }));
    act(()=>provider.emit("Ghế năm raise hai nghìn năm trăm",{final:true,id:"trial"}));
    expect(await screen.findByText(/2.500 · Chỉ thử/)).toBeInTheDocument();
    expect(validate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Đang test 30s/ })).toBeDisabled();
    expect(screen.getByText("30s")).toBeInTheDocument();
  });

  it("keeps wrong-action reporting unavailable until server correction-pending is proven", () => {
    const validateEventOverride = vi.fn();
    const handleVoiceAction = vi.fn(async (..._args: Parameters<NonNullable<StandaloneHandInput["handleVoiceAction"]>>) => true);
    renderPanel({ ...hookFixture(), handleVoiceAction }, new MockRealtimeTranscriptionProvider(), validateEventOverride);

    expect(screen.getByRole("button", { name: "Báo sai action (chưa khả dụng)" })).toBeDisabled();
    expect(validateEventOverride).not.toHaveBeenCalled();
    expect(handleVoiceAction).not.toHaveBeenCalled();
  });

  it("keeps fallback controls on the existing manual action handler", () => {
    const handleDockAction = vi.fn();
    renderPanel({ ...hookFixture(), handleDockAction });

    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    expect(handleDockAction).toHaveBeenCalledWith("call", undefined);
  });

  it.each([
    { handStarted: false },
    { showActionStep: false, workflowState: "setup_blinds" },
    { showActionStep: false, workflowState: "enter_flop" },
    { submitting: true },
    { actionSyncBlocked: true },
    { isReadOnly: true },
  ])("blocks manual fallback outside an available action step: %j", (state) => {
    const handleDockAction = vi.fn();
    renderPanel({ ...hookFixture(), ...state, handleDockAction } as StandaloneHandInput);
    for (const name of ["Fold", "Check", "Call", "Bet", "Raise", "All-in"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(handleDockAction).not.toHaveBeenCalled();
  });
});


describe('Voice split amounts across interrupted capture',()=>{
 it.each(['paused','recovering','offline','error'] as const)('does not join a pre-interruption Raise to an amount after %s',async(status)=>{
  const provider=new MockRealtimeTranscriptionProvider();
  let handlers:Parameters<typeof provider.connect>[0]|undefined;
  const connect=provider.connect.bind(provider);
  vi.spyOn(provider,'connect').mockImplementation(async(next)=>{handlers=next;await connect(next);});
  const validate=vi.fn(async()=>validatedReceipt);
  renderPanel(hookFixture(),provider,validate);
  fireEvent.click(screen.getByRole('button',{name:'Cho phép microphone'}));
  await screen.findByText('Microphone đã kết nối');
  act(()=>provider.emit('seat three raise',{final:true,id:'before-gap'}));
  await screen.findByText('Đã nhận lệnh Raise/Bet, đang chờ số chip.');
  act(()=>{handlers!.onStatus(status);handlers!.onStatus('listening');});
  act(()=>provider.emit('6000',{final:true,id:'after-gap'}));
  await screen.findByText('Chưa nhận ra một lệnh Voice duy nhất.');
  expect(screen.queryByText('Player A · raise tới 6.000')).not.toBeInTheDocument();
  expect(validate).not.toHaveBeenCalled();
 });
});

describe("Voice V4 final safety before routing",()=>{
  it.each(["ghế 3 đừng call","không"])("does not validate a final stripped of %s",async draft=>{
    const provider=new MockRealtimeTranscriptionProvider();
    const validate=vi.fn(async()=>validatedReceipt);
    render(<TrackerVoicePanel compact hook={hookFixture()} providerOverride={provider} runtimeOverride={runtimeFixture} validateEventOverride={validate}/>);
    fireEvent.click(screen.getByRole("button",{name:"Cho phép microphone"}));
    await screen.findByText("Microphone đã kết nối");
    act(()=>provider.emit(draft,{final:false}));
    act(()=>provider.emit("seat three call"));
    expect(validate).not.toHaveBeenCalled();
    await screen.findByText(/Chưa chắc lời dealer/);
    act(()=>provider.emit("seat three call"));
    await screen.findByRole("button",{name:"Xác nhận action"});
    expect(validate).toHaveBeenCalledOnce();
  });
});

it("batches six rapid untimed manual turns into one fresh Voice connection",async()=>{
  const generation={current:0},provider=new MockRealtimeTranscriptionProvider();
  const connect=vi.spyOn(provider,"connect");
  const view=()=> <TrackerVoicePanel compact hook={{...hookFixture(),manualActionGenerationRef:generation}}
    providerOverride={provider} runtimeOverride={runtimeFixture}/>;
  const page=render(view());
  fireEvent.click(screen.getByRole("button",{name:"Cho phép microphone"}));
  await screen.findByText("Microphone đã kết nối");
  for(let n=0;n<6;n++){
    generation.current++;
    await act(async()=>{page.rerender(view())});
  }
  await waitFor(()=>expect(connect).toHaveBeenCalledTimes(2));
  await screen.findByText("Microphone đã kết nối");
});

it("holds conflicting Call/Fold until the dealer explicitly rereads and confirms the active seat",async()=>{
  vi.stubEnv("VITE_TRACKER_VOICE_V3","true");
  try{
    const provider=new MockRealtimeTranscriptionProvider();
    const runtime={...handsFreeRuntimeFixture,config:{...handsFreeRuntimeFixture.config,amount_unit_confirmed:true}};
    const validate=vi.fn(async()=>({...validatedReceipt,turn_assist:true,execution_mode:"assist" as const}));
    const base=hookFixture();
    render(<TrackerVoicePanel compact turnAssist confirmOnly hook={{...base,potSize:6000,
      players:[base.actorPlayer!,{...base.actorPlayer!,seat_number:4,player_id:"p4"}],
      handleVoiceAction:vi.fn(async()=>true)} as StandaloneHandInput} providerOverride={provider}
      runtimeOverride={runtime} validateEventOverride={validate}/>);
    await screen.findByText(/Microphone đã kết nối/,{selector:"summary"});
    act(()=>provider.emit("ghế 3 call",{final:false}));
    act(()=>provider.emit("ghế 3 fold"));
    await screen.findByText("Ghế 3, vui lòng đọc lại hành động.");
    act(()=>provider.emit("xác nhận"));
    expect(validate).not.toHaveBeenCalled();
    act(()=>provider.emit("ghế 3 call"));
    await screen.findByText("Ghế 3 Call đúng không?");
    expect(validate).not.toHaveBeenCalled();
    act(()=>provider.emit("xác nhận"));
    await waitFor(()=>expect(validate).toHaveBeenCalledOnce());
    expect(JSON.stringify(validate.mock.calls)).not.toMatch(/fold/i);
  }finally{vi.unstubAllEnvs()}
});
