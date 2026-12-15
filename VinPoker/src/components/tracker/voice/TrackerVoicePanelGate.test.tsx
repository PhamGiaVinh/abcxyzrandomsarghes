import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";

import type { StandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
import type { TrackerVoiceRuntimeContext } from "@/lib/trackerVoice";
import { isTrackerVoiceUiEnabled } from "@/lib/trackerVoice/uiGate";

const loadRuntime = vi.fn();
const auth = vi.hoisted(() => ({ user: { id: "actor-a" } as {id:string}|null, loading: false }));
const panelCleanup = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({useAuth: () => auth}));

vi.mock("@/lib/trackerVoice", () => ({
  loadTrackerVoiceRuntimeContext: (...args: unknown[]) => loadRuntime(...args),
}));
vi.mock("./TrackerVoicePanel", () => ({
  TrackerVoicePanel: function VoicePanel() {
    useEffect(() => () => panelCleanup(), []);
    return <p>Voice panel ready</p>;
  },
}));

import { TrackerVoicePanelGate } from "./TrackerVoicePanelGate";

function runtimeFixture(overrides: Partial<TrackerVoiceRuntimeContext> = {}): TrackerVoiceRuntimeContext {
  return {
    ok: true,
    can_mint_session: true,
    read_only: false,
    correction_pending: false,
    config: {
      enabled: true,
      configured_mode: "shadow",
      provider_model: "gemini-3.1-flash-live-preview",
      spoken_amount_unit: 1,
      amount_unit_confirmed: false,
      provider_confidence_threshold: null,
      server_auto_allowed: false,
      correction_state: "ready",
    },
    active_hand: null,
    ...overrides,
  };
}

function hookFixture(tournamentTableId = "table-1"): StandaloneHandInput {
  return {
    tournamentId: "tournament-1",
    tournamentTableId,
  } as unknown as StandaloneHandInput;
}

afterEach(() => { cleanup(); vi.useRealTimers(); });
beforeEach(() => {loadRuntime.mockReset();panelCleanup.mockReset();auth.user={id:"actor-a"};auth.loading=false;});

describe("isTrackerVoiceUiEnabled", () => {
  it("only opens the Voice surface for a server-enabled writable assignment", () => {
    expect(isTrackerVoiceUiEnabled(runtimeFixture())).toBe(true);
    expect(isTrackerVoiceUiEnabled(runtimeFixture({ read_only: true }))).toBe(false);
    expect(isTrackerVoiceUiEnabled(runtimeFixture({ ok: false }))).toBe(false);
  });

  it("keeps disabled and malformed server contexts hidden", () => {
    expect(isTrackerVoiceUiEnabled(runtimeFixture({
      config: { ...runtimeFixture().config, enabled: false },
    }))).toBe(false);
    expect(isTrackerVoiceUiEnabled(null)).toBe(false);
  });
});

describe("TrackerVoicePanelGate", () => {
  for (const change of ["actor", "logout", "loading"]) it(`removes the previous actor Voice surface on ${change}`, async () => {
    loadRuntime.mockResolvedValueOnce(runtimeFixture()).mockImplementation(() => new Promise(() => {}));
    const view=render(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(await screen.findByText("Voice panel ready")).toBeTruthy();
    if(change==="actor") auth.user={id:"actor-b"};
    if(change==="logout") auth.user=null;
    if(change==="loading") auth.loading=true;
    view.rerender(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(screen.queryByText("Voice panel ready")).toBeNull();
    expect(panelCleanup).toHaveBeenCalledTimes(1);
    expect(loadRuntime).toHaveBeenCalledTimes(change==="actor"?2:1);
  });

  it("ignores an actor A runtime response after actor B is verified", async () => {
    let resolveA!: (value:TrackerVoiceRuntimeContext)=>void;
    loadRuntime.mockImplementationOnce(()=>new Promise(resolve=>{resolveA=resolve;})).mockResolvedValueOnce(runtimeFixture());
    const view=render(<TrackerVoicePanelGate hook={hookFixture()} />);
    auth.user={id:"actor-b"};
    view.rerender(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(await screen.findByText("Voice panel ready")).toBeTruthy();
    await act(async()=>resolveA(runtimeFixture({read_only:true})));
    expect(screen.getByText("Voice panel ready")).toBeTruthy();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
  });

  it("unblocks a hung runtime read and ignores its late response after explicit retry", async () => {
    vi.useFakeTimers();
    let complete!: (value: TrackerVoiceRuntimeContext) => void;
    loadRuntime.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValueOnce(runtimeFixture());
    render(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(screen.getByText("Chưa kiểm tra được quyền Voice. Hãy thử lại.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeEnabled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Thử lại" })); });
    expect(screen.getByText("Voice panel ready")).toBeInTheDocument();
    await act(async () => { complete(runtimeFixture({ read_only: true })); });
    expect(screen.getByText("Voice panel ready")).toBeInTheDocument();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
  });

  it("does not let a previous table timeout hide a newer verified Voice surface", async () => {
    vi.useFakeTimers();
    loadRuntime.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(runtimeFixture());
    const view = render(<TrackerVoicePanelGate hook={hookFixture("table-old")} />);
    view.rerender(<TrackerVoicePanelGate hook={hookFixture("table-new")} />);
    await act(async () => {});
    expect(screen.getByText("Voice panel ready")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(screen.getByText("Voice panel ready")).toBeInTheDocument();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
  });

  it("shows a safe assignment reason and retries into the Voice panel", async () => {
    loadRuntime
      .mockRejectedValueOnce(new Error("dealer_assignment_missing"))
      .mockResolvedValueOnce(runtimeFixture());

    render(<TrackerVoicePanelGate hook={hookFixture()} compact />);

    expect(await screen.findByText("Tài khoản này không phải Dealer đang được phân công cho bàn.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Voice panel ready")).toBeTruthy();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
  });

  it("ignores a late response from the previous table context", async () => {
    let resolveFirst: ((value: TrackerVoiceRuntimeContext) => void) | undefined;
    loadRuntime
      .mockImplementationOnce(() => new Promise<TrackerVoiceRuntimeContext>((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValueOnce(runtimeFixture());

    const { rerender } = render(<TrackerVoicePanelGate hook={hookFixture("table-1")} />);
    rerender(<TrackerVoicePanelGate hook={hookFixture("table-2")} />);

    expect(await screen.findByText("Voice panel ready")).toBeTruthy();
    resolveFirst?.(runtimeFixture({ read_only: true }));

    await waitFor(() => {
      expect(screen.getByText("Voice panel ready")).toBeTruthy();
    });
    expect(loadRuntime).toHaveBeenNthCalledWith(1, "tournament-1", "table-1");
    expect(loadRuntime).toHaveBeenNthCalledWith(2, "tournament-1", "table-2");
  });

  it("explains why a working device cannot start recognition on an unconfigured table",async()=>{
    const runtime=runtimeFixture();
    loadRuntime.mockResolvedValueOnce({...runtime,read_only:true,can_mint_session:false,config:{...runtime.config,enabled:false}});
    render(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(await screen.findByText(/Mic \+ tay chưa bật/)).toBeVisible();
  });
  it("refreshes on focus without polling", async () => {
    loadRuntime
      .mockRejectedValueOnce(new Error("voice_config_stale"))
      .mockResolvedValueOnce(runtimeFixture());

    render(<TrackerVoicePanelGate hook={hookFixture()} />);
    expect(await screen.findByText("Voice chưa được duyệt cho đúng phiên Tracker hiện tại.")).toBeTruthy();

    fireEvent.focus(window);
    expect(await screen.findByText("Voice panel ready")).toBeTruthy();
    expect(loadRuntime).toHaveBeenCalledTimes(2);
  });
});
