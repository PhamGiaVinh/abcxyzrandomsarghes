import { fireEvent, render, screen, cleanup, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
import {loadTrackerVoiceRuntimeContext} from "@/lib/trackerVoice/api";
import {TrackerPreflight} from "./TrackerPreflight";

vi.mock("@/lib/trackerVoice/api",()=>({loadTrackerVoiceRuntimeContext:vi.fn()}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{trackerVoiceInput:true}}));
afterEach(()=>{cleanup();vi.resetAllMocks()});
const read=vi.mocked(loadTrackerVoiceRuntimeContext);
const runtime={ok:true,can_mint_session:true,read_only:false,correction_pending:false,
  config:{enabled:true,correction_state:"ready"}, active_hand:{hand_id:"h",state_version:"v",status:"in_progress"}} as unknown as Awaited<ReturnType<typeof loadTrackerVoiceRuntimeContext>>;
const hook={tournamentId:"t",tournamentTableId:"table",handId:"h",handStarted:true,actions:[],
  tableContextReadState:"ready",syncPhase:"sent"} as unknown as StandaloneHandInput;
describe("Preflight before using the microphone",()=>{
  it("checks capability without opening a mic or minting a session",async()=>{
    read.mockResolvedValue(runtime);
    render(<TrackerPreflight hook={hook} trackerAllowed/>);
    expect(await screen.findByText("Có thể kết nối Voice")).toBeVisible();
    expect(screen.getByText("Đúng ván đang nhập")).toBeVisible();
    expect(screen.getByRole("button",{name:"Thử mic"})).toBeEnabled();
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith("t","table");
  });
  it("keeps the simulated tablet offline and does not claim live permission",()=>{
    render(<TrackerPreflight hook={hook} trackerAllowed offlinePreview/>);
    expect(read).not.toHaveBeenCalled();
    expect(screen.getByText("Mô phỏng ngoại tuyến")).toBeVisible();
    expect(screen.queryByText("Floor đã cấp quyền")).toBeNull();
  });
  it("probes again after a change of session on the same table",async()=>{
    read.mockResolvedValueOnce(runtime).mockRejectedValueOnce(new Error("session changed"));
    const view=render(<TrackerPreflight hook={{...hook,voiceSessionScope:"a"}} trackerAllowed/>);
    expect(await screen.findByText("Có thể kết nối Voice")).toBeVisible();
    view.rerender(<TrackerPreflight hook={{...hook,voiceSessionScope:"b"}} trackerAllowed/>);
    expect(screen.queryByText("Có thể kết nối Voice")).toBeNull();
    expect(await screen.findByText("Chưa xác minh được")).toBeVisible();
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("keeps local mic test available without tracker permission",()=>{
    render(<TrackerPreflight hook={hook} trackerAllowed={false}/>);
    expect(read).not.toHaveBeenCalled();
    expect(screen.getByText("Chưa có quyền ghi")).toBeVisible();
    expect(screen.getByRole("button",{name:"Thử mic"})).toBeEnabled();
  });
  it("flags another hand and disables readiness when offline",async()=>{
    read.mockResolvedValue(runtime);
    render(<TrackerPreflight hook={{...hook,handId:"other"}} trackerAllowed/>);
    expect(await screen.findByText("Cần đồng bộ lại ván")).toBeVisible();
    expect(screen.queryByText("Có thể kết nối Voice")).toBeNull();
    act(()=>window.dispatchEvent(new Event("offline")));
    expect(screen.getByText("Mất mạng")).toBeVisible();
  });
  it("shows retry on failure and does not claim an active session",async()=>{
    read.mockRejectedValueOnce(new Error("rpc")).mockResolvedValueOnce({...runtime,can_mint_session:false});
    render(<TrackerPreflight hook={hook} trackerAllowed/>);
    expect(await screen.findByText("Chưa xác minh được")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Kiểm tra lại"}));
    expect(await screen.findByText("Voice chưa sẵn sàng")).toBeVisible();
  });
});
