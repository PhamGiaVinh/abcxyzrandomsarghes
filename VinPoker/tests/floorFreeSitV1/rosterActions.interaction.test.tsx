import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi, describe, expect, it } from "vitest";
import { FloorTableMapPanelV3 } from "@/components/cashier/tournament-live/FloorTableMapPanelV3";
import type { Tournament } from "@/types/tournament";
import { FEATURES } from "@/lib/featureFlags";

const fixture = vi.hoisted(() => ({
  actor: "owner-a",
  supabase: {
    rpc: vi.fn(),
    channel: vi.fn(() => {
      const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
      return channel;
    }),
    removeChannel: vi.fn(async () => "ok"),
  },
  successToast: vi.fn(),
  errorToast: vi.fn(),
  moveDialog: vi.fn(),
  longName: "CODEX_FLOOR_UAT_20260724114346_7ff93193_CASHIER",
  client: {
    enabled: true,
    getTournamentTableRoster: vi.fn(),
    getSeatableEntries: vi.fn(),
    getRestorableEntries: vi.fn(),
    getPendingTrackerMoves: vi.fn(),
    addManualPlayer: vi.fn(),
    getManualPlayerReceipt: vi.fn(),
    getTableControlModeRequest: vi.fn(),
    requestTableControlMode: vi.fn(),
    cancelTableControlModeRequest: vi.fn(),
    movePlayerSeat: vi.fn(),
    queueTrackerMove: vi.fn(),
    cancelPendingTrackerMove: vi.fn(),
    planBreakTable: vi.fn(),
    breakTournamentTable: vi.fn(),
    redrawSeatLockEnabled: true,
    deferredTrackerMoveEnabled: true,
  },
}));

vi.mock("sonner", () => ({ toast: { success: fixture.successToast, error: fixture.errorToast } }));

vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({ useSupabaseClient: () => fixture.supabase }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: fixture.actor } }) }));
vi.mock("@/lib/floorTableControlV3", () => ({ createFloorTableControlV3Client: () => fixture.client }));
vi.mock("@/components/ops/shared/FloorTableRosterIndex", () => ({
  FloorTableRosterIndex: ({ onOpen }: { onOpen: (id: string) => void }) =>
    <button onClick={() => onOpen("table-1")}>Mở Bàn 4</button>,
}));
vi.mock("@/components/ops/shared/FloorSeatRoster", () => ({
  FloorSeatRoster: ({ onSeatTap }: { onSeatTap: (seat: number) => void }) =>
    <button onClick={() => onSeatTap(1)}>Mở Ghế 1</button>,
}));
vi.mock("@/components/cashier/tournament-live/OpenTableDialog", () => ({ OpenTableDialog: () => null }));
vi.mock("@/components/cashier/tournament-live/FloorRedrawWorkspaceV1", () => ({ FloorRedrawWorkspaceV1: () => null }));
vi.mock("@/components/cashier/tournament-live/MovePlayerDialog", () => ({ MovePlayerDialog: (props: {
  open: boolean; entryId: string; actorId: string | null; onMoved: () => void; onSeatVacated?: () => void;
}) => {
  fixture.moveDialog(props);
  return props.open ? <div data-testid="canonical-move-host">{props.actorId}:{props.entryId}
    <button onClick={props.onSeatVacated}>Đã chuyển ghế</button>
    <button onClick={props.onMoved}>Đặt chờ canonical</button></div> : null;
} }));

function setup(options: { pendingNetworkFailure?: boolean; pendingMove?: boolean; staleReason?: string | null; rosterError?:boolean; emptyRoster?:boolean; tournamentStatus?:Tournament['status'] } = {}) {
  vi.clearAllMocks();
  sessionStorage.clear();
  fixture.actor = "owner-a";
  fixture.client.getTournamentTableRoster.mockResolvedValue({ ok: true, data: [{
    tournamentId: "tour-1", tournamentTableId: "table-1", gameTableId: "physical-1",
    tableNumber: 4, tableName: "Bàn 4", tableSessionId: "session-1",
    sessionRevision: 3, controlMode: "manual", controlEpoch: 1,
    maxSeats: 9, tournamentTableStatus: "active", sessionClosedAt: null,
    activeDealerAssignmentId: null, seatLocks: [], seats: [{
      seatNumber: 1, entryId: "entry-1", playerId: "player-1",
      displayName: fixture.longName, entryNo: 1, chipCount: 30_000_000, isActive: true, integrityStatus: "valid",
    }],
  }, {
    tournamentId: "tour-1", tournamentTableId: "table-2", gameTableId: "physical-2",
    tableNumber: 5, tableName: "Bàn 5", tableSessionId: "session-2",
    sessionRevision: 4, controlMode: "tracker", controlEpoch: 1,
    maxSeats: 9, tournamentTableStatus: "active", sessionClosedAt: null,
    activeDealerAssignmentId: null, seatLocks: [], seats: [],
  }] });
  fixture.client.getSeatableEntries.mockResolvedValue({ ok: true, data: [] });
  fixture.client.getRestorableEntries.mockResolvedValue({ ok: true, data: [] });
  fixture.client.getTableControlModeRequest.mockResolvedValue({ ok: true, data: { request: null } });
  fixture.client.requestTableControlMode.mockResolvedValue({ ok: true, data: { outcome: "applied" } });
  fixture.client.cancelTableControlModeRequest.mockResolvedValue({ ok: true, data: { outcome: "cancelled" } });
  if (options.pendingNetworkFailure) fixture.client.getPendingTrackerMoves.mockRejectedValue(new Error("offline"));
  else fixture.client.getPendingTrackerMoves.mockResolvedValue({ ok: true, data: options.pendingMove || options.staleReason !== undefined ? [{
    pendingMoveId: "pending-1", entryId: "entry-1", sourceTournamentTableId: "table-1",
    destinationTournamentTableId: "table-2", destinationSeatNumber: 2, status: options.staleReason !== undefined ? "stale" : "pending",
    resolutionReason: options.staleReason ?? null, requestedAt: "2026-10-16T00:00:00Z",
  }] : [] });
  fixture.client.planBreakTable.mockResolvedValue({ ok: true, data: {
    planHash: "plan-hash-1", complete: true,
    sourceTournamentTableId: "table-1", sourceTableNumber: 4, expectedRevision: 3,
    moves: [{
      entryId: "entry-1", playerName: fixture.longName, sourceSeatNumber: 1,
      destinationTournamentTableId: "table-2", destinationTableNumber: 5,
      destinationSeatNumber: 2, transferMode: "after_current_hand",
    }],
  } });
  fixture.client.breakTournamentTable.mockResolvedValue({ ok: true, data: { ok: true, break_pending: true } });
  if(options.rosterError)fixture.client.getTournamentTableRoster.mockResolvedValue({ok:false,error:'TEST_ROSTER_UNAVAILABLE'});
  else if(options.emptyRoster)fixture.client.getTournamentTableRoster.mockResolvedValue({ok:true,data:[]});
  return render(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1",status:options.tournamentStatus } as Tournament} refreshTrigger={0} />);
}

it.each(['completed','cancelled'] as const)('does not invite opening a table in a %s tournament',async status=>{
  setup({emptyRoster:true,tournamentStatus:status});
  expect(await screen.findByText('Giải đã kết thúc hoặc bị hủy. Chỉ xem trạng thái bàn; không mở bàn, xếp chỗ hoặc redraw.')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Mở bàn',exact:true})).toBeNull();
  expect(screen.queryByRole('button',{name:'Redraw',exact:true})).toBeNull();
  expect(screen.queryByText(/Chọn “Mở bàn”/)).toBeNull();
  expect(fixture.supabase.rpc).not.toHaveBeenCalled();
});

it('keeps opening available for a live tournament and retires it when the same tour closes',async()=>{
  const view=setup({emptyRoster:true,tournamentStatus:'live'});
  await screen.findByText(/^Chưa có bàn đang hoạt động/);
  expect(screen.getByRole('button',{name:'Mở bàn',exact:true})).toBeEnabled();
  view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{id:'tour-1',status:'completed'} as Tournament} refreshTrigger={0}/>);
  expect(screen.queryByRole('button',{name:'Mở bàn',exact:true})).toBeNull();
  expect(screen.queryByRole('button',{name:'Redraw',exact:true})).toBeNull();
  expect(screen.queryByText(/Chọn “Mở bàn”/)).toBeNull();
});

it('does not describe an unavailable roster as no active tables',async()=>{
 setup({rosterError:true});
 expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh sách bàn');
 expect(screen.queryByText(/^Chưa có bàn đang hoạt động/)).toBeNull();
});
it('still explains a genuinely empty roster after a successful read',async()=>{
 setup({emptyRoster:true});
 expect(await screen.findByText(/^Chưa có bàn đang hoạt động/)).toBeInTheDocument();
 expect(screen.queryByRole('alert')).toBeNull();
});

it("offers a manual participant on an empty canonical seat with the exact session tuple", async () => {
  setup();
  const roster = (await fixture.client.getTournamentTableRoster()).data;
  fixture.client.getTournamentTableRoster.mockResolvedValue({ ok: true, data: [{ ...roster[0], seats: [] }, roster[1]] });
  fixture.client.addManualPlayer.mockResolvedValue({ ok: false, error: "network" });
  fireEvent.click(await screen.findByRole("button", { name: "Mở Bàn 4" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mở Ghế 1" }));
  fireEvent.click(await screen.findByRole("button", { name: "Thêm người mới" }));
  fireEvent.change(await screen.findByLabelText("Tên người chơi"), { target: { value: "TEST Walk-in" } });
  fireEvent.click(screen.getByRole("button", { name: "Thêm người" }));
  await waitFor(() => expect(fixture.client.addManualPlayer).toHaveBeenCalledWith(expect.objectContaining({
    actorId: "owner-a", tournamentId: "tour-1", tableId: "table-1", sessionId: "session-1", seat: 1, revision: 3, epoch: 1,
  })));
});

async function openTableSheet() {
  const open = await screen.findByRole("button", { name: "Mở Bàn 4" });
  await act(async () => { fireEvent.click(open); });
  await screen.findByRole("button", { name: /(?:Manual Floor|Live Tracker).*Đổi chế độ/ });
}
async function selectTrackerMode() {
  const picker = await screen.findByTestId("floor-table-control-mode-tracker");
  await waitFor(() => expect(picker).not.toBeDisabled());
  await act(async () => { fireEvent.click(picker); });
}
async function submitMode() {
  let confirm = screen.queryByRole("button", { name: "Xác nhận đổi chế độ" });
  if (!confirm) {
    const save = screen.getByTestId("floor-table-control-mode-save");
    await waitFor(() => expect(save).not.toBeDisabled());
    await act(async () => { fireEvent.click(save); });
    confirm = await screen.findByRole("button", { name: "Xác nhận đổi chế độ" });
  }
  await waitFor(() => expect(confirm).not.toBeDisabled());
  await act(async () => { fireEvent.click(confirm!); });
}

describe("Floor roster mobile actions", () => {
  it.each(["apply_sqlstate_P0001", "control_mode_changed", null])("shows prior move reason %s without directing another seat change", async (reason) => {
    const view = setup({ staleReason: reason });
    try {
      await openTableSheet();fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      expect(await screen.findByText("Yêu cầu chuyển trước không còn hợp lệ. Kiểm tra ghế hiện tại trước khi tạo yêu cầu mới.")).toBeInTheDocument();
      if(reason)expect(screen.getByText(`Lý do: ${reason}`)).toBeInTheDocument();
      expect(screen.queryByText(/Hãy tải lại và chọn ghế mới/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Hủy chuyển", exact: true })).toBeNull();
      expect(fixture.client.cancelPendingTrackerMove).not.toHaveBeenCalled();expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
  it("does not announce cancellation or retry when its result cannot be verified", async () => {
    const view = setup({ pendingMove: true });
    fixture.client.cancelPendingTrackerMove.mockResolvedValue({ ok: false, error: "V3_CANCEL_PENDING_MOVE_RESPONSE_MALFORMED" });
    try {
      await openTableSheet();fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(await screen.findByRole("button", { name: "Hủy chuyển", exact: true }));
      await waitFor(() => expect(fixture.errorToast).toHaveBeenCalledWith("Chưa xác nhận được kết quả hủy chuyển. Hãy kiểm tra trạng thái ghế sau khi tải lại; không tự gửi lại yêu cầu."));
      expect(fixture.successToast).not.toHaveBeenCalled();expect(fixture.client.cancelPendingTrackerMove).toHaveBeenCalledTimes(1);
    } finally { view.unmount(); }
  });
  it.each([
    ["cancelled", "Đã hủy chuyển sau ván."],
    ["applied", "Người chơi đã chuyển ghế trước khi hủy. Không có thao tác hủy mới."],
    ["stale", "Yêu cầu chuyển đã hết hiệu lực. Không có thao tác hủy mới."],
  ])("reports the actual %s cancellation outcome instead of inventing a cancellation", async (status, message) => {
    const view = setup({ pendingMove: true });
    fixture.client.cancelPendingTrackerMove.mockResolvedValue({ ok: true, data: { ok: true, status, already_resolved: status !== "cancelled" } });
    try {
      await openTableSheet();fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(await screen.findByRole("button", { name: "Hủy chuyển", exact: true }));
      await waitFor(() => expect(fixture.successToast).toHaveBeenCalledWith(message));
      expect(fixture.client.cancelPendingTrackerMove).toHaveBeenCalledExactlyOnceWith("pending-1");
      expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();expect(fixture.client.queueTrackerMove).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
  it("allows the table toolbar to wrap inside narrow Floor cards", async () => {
    const redrawEnabled = FEATURES.floorRedrawSeatLockV1;
    FEATURES.floorRedrawSeatLockV1 = true;
    const view = setup();
    try {
      await screen.findByRole("button", { name: "Mở Bàn 4" });
      const open = screen.getByRole("button", { name: "Mở bàn", exact: true });
      const toolbar = open.parentElement!;
      expect(toolbar).toHaveClass("flex", "flex-wrap", "gap-2");
      expect(within(toolbar).getByRole("button", { name: "Redraw", exact: true })).toBeEnabled();
      expect(within(toolbar).getByRole("button", { name: "Làm mới", exact: true })).toBeEnabled();
    } finally { view.unmount(); FEATURES.floorRedrawSeatLockV1 = redrawEnabled; }
  });

  it("does not expose mutation controls for invalid participation even if a stale seat selection arrives", async () => {
    const view = setup();
    try {
      const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial, data: initial.data.map(
        (table: { seats: object[] }) => ({ ...table, seats: table.seats.map((seat) => ({ ...seat, integrityStatus: "invalid_participation" })) }),
      ) });
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      expect(screen.getByText(/Dữ liệu người chơi, phiên bàn hoặc chip chưa khớp/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Chuyển người" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Rời ghế" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Loại khỏi giải" })).toBeNull();
      expect(fixture.supabase.rpc).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
  it.each(["free-sit", "close", "break"])("invalidates the %s confirmation instead of adopting a newer revision", async (operation) => {
    const view = setup();
    try {
      if (operation === "close") {
        const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
        fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial, data: initial.data.map(
          (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1" ? { ...table, seats: [] } : table,
        ) });
      }
      await openTableSheet();
      const confirmName = operation === "free-sit" ? "Xác nhận rời ghế"
        : operation === "close" ? "Xác nhận đóng bàn" : "Xác nhận đóng & chuyển";
      if (operation === "free-sit") {
        fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
        fireEvent.click(screen.getByRole("button", { name: "Rời ghế" }));
      } else fireEvent.click(screen.getByRole("button", { name: operation === "close" ? "Đóng bàn trống" : "Đóng & chuyển người" }));
      await screen.findByRole("button", { name: confirmName });
      const roster = await fixture.client.getTournamentTableRoster.mock.results.at(-1)!.value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1" ? { ...table, sessionRevision: 9 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await waitFor(() => expect(screen.queryByRole("button", { name: confirmName })).toBeNull());
      await screen.findByText(/Revision 9 · epoch 1/);
      expect(screen.queryByRole("button", { name: confirmName })).toBeNull();
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
      expect(fixture.supabase.rpc).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it.each(["session", "epoch"])("drops an open move intent on %s replacement", async (boundary) => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
      expect(screen.getByTestId("canonical-move-host")).toBeTruthy();
      const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, tableSessionId: boundary === "session" ? "new-session" : "session-1",
            sessionRevision: 9, controlEpoch: 4 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await waitFor(() => expect(screen.queryByTestId("canonical-move-host")).toBeNull());
      expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
      expect(fixture.client.queueTrackerMove).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("discards a break preview delivered after session replacement", async () => {
    const view = setup();
    try {
      const plan = await fixture.client.planBreakTable.getMockImplementation()!();
      let resolvePlan!: (value: unknown) => void;
      fixture.client.planBreakTable.mockImplementationOnce(() => new Promise((resolve) => { resolvePlan = resolve; }));
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Đóng & chuyển người" }));
      await waitFor(() => expect(fixture.client.planBreakTable).toHaveBeenCalledTimes(1));
      const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, tableSessionId: "new-session", sessionRevision: 9, controlEpoch: 4 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await screen.findByText(/Revision 9 · epoch 4/);
      await act(async () => resolvePlan(plan));
      expect(screen.queryByRole("button", { name: "Xác nhận đóng & chuyển" })).toBeNull();
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it.each(["session", "epoch"])("invalidates an open bust confirmation when the table %s changes", async (boundary) => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Loại khỏi giải" }));
      expect(screen.getByRole("button", { name: "Xác nhận loại" })).toBeTruthy();
      const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, tableSessionId: boundary === "session" ? "new-session" : "session-1",
            sessionRevision: 9, controlEpoch: 4 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await waitFor(() => expect(screen.queryByRole("button", { name: "Xác nhận loại" })).toBeNull());
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("refreshes mode after pending completes while the table sheet is closed", async () => {
    const view = setup();
    try {
      fixture.client.getTableControlModeRequest.mockResolvedValue({ ok: true, data: {
        request: { id: "mode-pending", target_mode: "tracker", blockers: ["active_hand"] },
      } });
      await openTableSheet();
      await waitFor(() => expect(fixture.client.getTournamentTableRoster).toHaveBeenCalledTimes(3));
      fireEvent.click(screen.getByRole("button", { name: "Đóng danh sách bàn" }));
      const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, controlMode: "tracker", sessionRevision: 8, controlEpoch: 2 } : table,
      ) });
      fixture.client.getTableControlModeRequest.mockResolvedValue({ ok: true, data: { request: null } });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Mở Bàn 4" })); });
      await screen.findByText(/Revision 8 · epoch 2/);
      expect(screen.getByRole("button", { name: /Live Tracker.*Đổi chế độ/ })).toBeTruthy();
      expect(fixture.client.requestTableControlMode).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("removes the old table's writers immediately when tournament scope changes", async () => {
    const view = setup();
    let finish!: (value: unknown) => void;
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fixture.client.getTournamentTableRoster.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-2" } as Tournament} refreshTrigger={0} />);
      expect(screen.queryByRole("button", { name: "Mở Ghế 1" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Chuyển người" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Đóng & chuyển người" })).toBeNull();
      expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
    } finally {
      if (finish) await act(async () => { finish({ ok: true, data: [] }); });
      view.unmount();
    }
  });

  it.each(["manual", "tracker"])("reconciles the same immutable mode intent after response loss and a real remount with server mode %s", async (serverMode) => {
    sessionStorage.clear();
    const view = setup();
    let remounted: ReturnType<typeof render> | undefined;
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      await selectTrackerMode();
      fixture.client.requestTableControlMode.mockRejectedValueOnce(new Error("response lost after commit"));
      await submitMode();
      await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByRole("button", { name: "Xác nhận đổi chế độ" })).not.toBeDisabled());
      const original = fixture.client.requestTableControlMode.mock.calls[0][0];
      view.unmount();
      if (serverMode === "tracker") {
        const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
        fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster, data: roster.data.map(
          (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
            ? { ...table, controlMode: "tracker", sessionRevision: 8, controlEpoch: 2 } : table,
        ) });
      }
      // Do not call setup: preserve storage, server mocks and transport history.
      remounted = render(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={0} />);
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: /(?:Manual Floor|Live Tracker).*Đổi chế độ/ }));
      await submitMode();
      await waitFor(() => expect(fixture.client.requestTableControlMode).toHaveBeenCalledTimes(2));
      expect(fixture.client.requestTableControlMode.mock.calls[1][0]).toEqual(original);
    } finally { view.unmount(); remounted?.unmount(); sessionStorage.clear(); }
  });

  it("does not announce success for an unknown mode mutation outcome", async () => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      await selectTrackerMode();
      fixture.client.requestTableControlMode.mockResolvedValueOnce({ ok: true, data: { outcome: "unknown" } });
      await submitMode();
      await waitFor(() => expect(fixture.client.requestTableControlMode).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
      expect(fixture.successToast).not.toHaveBeenCalled();
      expect(fixture.errorToast).toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it.each(["pending", "closed", "wrong-session"])("validates a %s break receipt before announcing closure", async (outcome) => {
    const view = setup();
    try {
      fixture.client.breakTournamentTable.mockResolvedValue({ ok: true, data: {
        ok: true, tournament_table_id: "table-1",
        table_session_id: outcome === "wrong-session" ? "old-session" : "session-1",
        closed: outcome === "closed", break_pending: outcome !== "closed",
        moved_count: outcome === "closed" ? 1 : 0, pending_count: outcome === "closed" ? 0 : 1,
      } });
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Đóng & chuyển người" }));
      const confirm = await screen.findByRole("button", { name: "Xác nhận đóng & chuyển" });
      await waitFor(() => expect(confirm).not.toBeDisabled());
      fireEvent.click(confirm);
      await waitFor(() => expect(fixture.client.breakTournamentTable).toHaveBeenCalledTimes(1));
      if (outcome === "wrong-session") {
        await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
        expect(screen.getByRole("button", { name: "Xác nhận đóng & chuyển" })).not.toBeDisabled();
        expect(fixture.successToast).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(fixture.successToast).toHaveBeenCalledWith(outcome === "pending"
          ? "Đã lưu yêu cầu chuyển người. Bàn còn mở đến khi các lượt chuyển hoàn tất."
          : "Đã đóng và chuyển người chơi."));
      }
    } finally { view.unmount(); }
  });

  it("ignores an earlier actor's delayed roster after the account changes", async () => {
    const view = setup();
    try {
      await openTableSheet();
      await screen.findByText(/Revision 3 · epoch 1/);
      const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      let finishOld!: (value: typeof initial) => void;
      fixture.client.getTournamentTableRoster.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial, data: initial.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, sessionRevision: 11, controlEpoch: 4 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-b" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await openTableSheet();
      await screen.findByText(/Revision 11 · epoch 4/);
      await act(async () => { finishOld(initial); });
      expect(screen.getByText(/Revision 11 · epoch 4/)).toBeTruthy();
      expect(screen.queryByText(/Revision 3 · epoch 1/)).toBeNull();
    } finally { view.unmount(); }
  });

  it("does not reload roster on repeated null mode polls without an observed pending request", async () => {
    let poll: (() => void) | undefined;
    const interval = vi.spyOn(window, "setInterval").mockImplementation((callback, delay) => {
      if (delay === 4000 && typeof callback === "function") poll = callback as () => void;
      return 123;
    });
    const view = setup();
    try {
      await openTableSheet();
      await waitFor(() => expect(fixture.client.getTableControlModeRequest).toHaveBeenCalledTimes(1));
      await act(async () => { poll!(); });
      await act(async () => { poll!(); });
      expect(fixture.client.getTournamentTableRoster).toHaveBeenCalledTimes(2);
    } finally { view.unmount(); interval.mockRestore(); }
  });

  it("does not overwrite a newer roster with a delayed earlier refresh", async () => {
    const view = setup();
    try {
      await openTableSheet();
      await screen.findByText(/Revision 3 · epoch 1/);
      const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      let finishOld!: (value: typeof initial) => void;
      fixture.client.getTournamentTableRoster.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial, data: initial.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, sessionRevision: 9, controlEpoch: 3 } : table,
      ) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={2} />);
      await screen.findByText(/Revision 9 · epoch 3/);
      await act(async () => { finishOld(initial); });
      expect(screen.getByText(/Revision 9 · epoch 3/)).toBeTruthy();
      expect(screen.queryByText(/Revision 3 · epoch 1/)).toBeNull();
    } finally { view.unmount(); }
  });

  it.each(["open", "closed", "refresh-error"])("refreshes canonical roster at the hand boundary with picker %s", async (state) => {
    let poll: (() => void) | undefined;
    const interval = vi.spyOn(window, "setInterval").mockImplementation((callback, delay) => {
      if (delay === 4000 && typeof callback === "function") poll = callback as () => void;
      return 123;
    });
    const view = setup();
    try {
      fixture.client.getTableControlModeRequest.mockResolvedValue({ ok: true, data: {
        request: { id: "mode-request-1", target_mode: "tracker", blockers: ["active_hand"] },
      } });
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      await waitFor(() => expect(fixture.client.getTournamentTableRoster).toHaveBeenCalledTimes(3));
      if (state === "closed") fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial, data: initial.data.map(
        (table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, controlMode: "tracker", sessionRevision: 4, controlEpoch: 2 } : table,
      ) });
      fixture.client.getTableControlModeRequest.mockResolvedValue({ ok: true, data: { request: null } });
      if (state === "refresh-error") fixture.client.getTournamentTableRoster.mockRejectedValueOnce(new Error("offline"));
      expect(poll).toBeDefined();
      await act(async () => { poll!(); });
      if (state === "refresh-error") {
        await screen.findAllByText(/Không tải được danh sách bàn/);
        await act(async () => { poll!(); });
      }
      await screen.findByText(/Revision 4 · epoch 2/);
      expect(screen.getByRole("button", { name: /Live Tracker.*Đổi chế độ/ })).toBeTruthy();
    } finally {
      view.unmount();
      interval.mockRestore();
    }
  });

  it.each(["session", "actor"])("does not reuse another %s's unknown-outcome intent", async (scope) => {
    const view = setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
    await selectTrackerMode();
    fixture.client.requestTableControlMode.mockRejectedValueOnce(new Error("response lost"));
    await submitMode();
    await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Xác nhận đổi chế độ" })).not.toBeDisabled());
    const original = fixture.client.requestTableControlMode.mock.calls[0][0];
    if (scope === "session") {
      const roster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...roster,
        data: roster.data.map((table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, tableSessionId: "session-reopened", sessionRevision: 9, controlEpoch: 3 } : table),
      });
    }
    fixture.actor = scope === "actor" ? "owner-b" : "owner-a";
    view.rerender(<FloorTableMapPanelV3 actorId={scope === "actor" ? "owner-b" : "owner-a"}
      tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
    if (scope === "session") {
      await screen.findByText(/Revision 9 · epoch 3/);
      fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      await selectTrackerMode();
    }
    if (scope === "actor") {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
      await selectTrackerMode();
    }
    await submitMode();
    await waitFor(() => expect(fixture.client.requestTableControlMode).toHaveBeenCalledTimes(2));
    const retry = fixture.client.requestTableControlMode.mock.calls[1][0];
    expect(retry.requestId).not.toBe(original.requestId);
    if (scope === "session") expect(retry).toMatchObject({ tableSessionId: "session-reopened", expectedRevision: 9, expectedEpoch: 3 });
  });

  it.each(["network", "malformed", "backend"])("retains the exact retry intent after an ambiguous %s failure", async (failure) => {
    const view = setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
    await selectTrackerMode();
    const initialRoster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
    fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initialRoster,
      data: initialRoster.data.map((table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
        ? { ...table, sessionRevision: 8, controlEpoch: 2 } : table),
    });
    if (failure === "network") fixture.client.requestTableControlMode.mockRejectedValueOnce(new Error("response lost"));
    else fixture.client.requestTableControlMode.mockResolvedValueOnce({ ok: false,
      error: failure === "malformed" ? "V3_MUTATION_RESPONSE_MALFORMED" : "Failed to fetch" });
    await submitMode();
    await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
    // Refresh may supply newer fences, but receipt replay must keep old bytes.
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
    await screen.findByText(/Revision 8 · epoch 2/);
    await waitFor(() => expect(screen.getByTestId("floor-table-control-mode-save")).not.toBeDisabled());
    const firstIntent = fixture.client.requestTableControlMode.mock.calls[0][0];
    await submitMode();
    await waitFor(() => expect(fixture.client.requestTableControlMode).toHaveBeenCalledTimes(2));
    expect(fixture.client.requestTableControlMode.mock.calls[1][0]).toEqual(firstIntent);
  });

  it("uses fresh fences for an explicit retry after a definitive stale rejection", async () => {
    setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: /Manual Floor.*Đổi chế độ/ }));
    await selectTrackerMode();
    const initialRoster = await fixture.client.getTournamentTableRoster.mock.results[0].value;
    fixture.client.getTournamentTableRoster.mockResolvedValue({
      ...initialRoster,
      data: initialRoster.data.map((table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
        ? { ...table, sessionRevision: 8, controlEpoch: 2 } : table),
    });
    fixture.client.requestTableControlMode.mockResolvedValueOnce({ ok: false, error: "STALE_STATE" });
    await submitMode();
    await waitFor(() => expect(fixture.errorToast).toHaveBeenCalled());
    await screen.findByText(/Revision 8 · epoch 2/);
    await selectTrackerMode();
    const firstIntent = fixture.client.requestTableControlMode.mock.calls[0][0];
    await submitMode();
    await waitFor(() => expect(fixture.client.requestTableControlMode).toHaveBeenCalledTimes(2));
    const secondIntent = fixture.client.requestTableControlMode.mock.calls[1][0];
    expect(secondIntent).toMatchObject({ expectedRevision: 8, expectedEpoch: 2, tableSessionId: "session-1", controlMode: "tracker" });
    expect(secondIntent.requestId).not.toBe(firstIntent.requestId);
  });

  it("hands the scoped entry to the canonical dialog instead of inline legacy writers", async () => {
    setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
    expect(screen.queryByLabelText("Bàn đích")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
    expect(screen.getByTestId("canonical-move-host")).toHaveTextContent("owner-a:entry-1");
    expect(fixture.moveDialog).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: "owner-a",
      tournamentId: "tour-1", entryId: "entry-1", currentTournamentTableId: "table-1", currentSeatNumber: 1 }));
    expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
    expect(fixture.client.queueTrackerMove).not.toHaveBeenCalled();
  });

  it("keeps long names inside Vietnamese action dialogs", async () => {
    setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Loại khỏi giải" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(fixture.longName).className).toContain("break-all");
    expect(dialog.className).toContain("operations-typography");
    expect(dialog.className).toContain("w-[calc(100vw-2rem)]");
    fireEvent.click(within(dialog).getByRole("button", { name: "Giữ người chơi" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Rời ghế" }));
    expect(within(screen.getByRole("alertdialog")).getByText(/giữ nguyên chip và trở về danh sách chờ/)).toBeTruthy();
  });

  it("refreshes and displays the reserved seat after the canonical dialog acknowledges pending", async () => {
    setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
    fixture.client.getPendingTrackerMoves.mockResolvedValue({ ok: true, data: [{
      pendingMoveId: "pending-1", entryId: "entry-1", sourceTournamentTableId: "table-1",
      destinationTournamentTableId: "table-2", destinationSeatNumber: 2,
      status: "pending", resolutionReason: null, requestedAt: "2026-09-24T00:00:00Z",
    }] });
    fireEvent.click(within(screen.getByTestId("canonical-move-host")).getByRole("button", { name: "Đặt chờ canonical", hidden: true }));
    expect(fixture.client.queueTrackerMove).not.toHaveBeenCalled();
    expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
    expect(await screen.findByText("Chờ hết ván · Bàn 5 · Ghế 2")).toBeTruthy();
  });

  it("keeps the result dialog mounted when the moved player leaves the source roster", async () => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
      const initial = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ...initial,
        data: initial.data.map((table: { tournamentTableId: string }) => table.tournamentTableId === "table-1"
          ? { ...table, seats: [] } : table) });
      fireEvent.click(within(screen.getByTestId("canonical-move-host")).getByRole("button", { name: "Đặt chờ canonical", hidden: true }));
      await waitFor(() => expect(fixture.client.getTournamentTableRoster).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(screen.queryByLabelText("Thao tác người chơi")).toBeNull());
      expect(screen.getByTestId("canonical-move-host")).toHaveTextContent("owner-a:entry-1");
    } finally { view.unmount(); }
  });
  it("drops the source selection on a verified move before the next roster arrives", async () => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
      const host = screen.getByTestId("canonical-move-host");
      expect(screen.getByLabelText("Thao tác người chơi")).toBeInTheDocument();
      fireEvent.click(within(host).getByRole("button", { name: "Đã chuyển ghế", hidden: true }));
      expect(screen.queryByLabelText("Thao tác người chơi")).toBeNull();
      expect(host).toHaveTextContent("owner-a:entry-1");
    } finally { view.unmount(); }
  });
  it("does not carry an open move dialog across an actor change", async () => {
    const view = setup();
    try {
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Mở Ghế 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Chuyển người" }));
      expect(screen.getByTestId("canonical-move-host")).toHaveTextContent("owner-a:entry-1");
      view.rerender(<FloorTableMapPanelV3 actorId="owner-b" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={0} />);
      expect(screen.queryByTestId("canonical-move-host")).toBeNull();
      expect(fixture.client.movePlayerSeat).not.toHaveBeenCalled();
      expect(fixture.client.queueTrackerMove).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
  it("keeps the roster usable when a secondary request fails", async () => {
    setup({ pendingNetworkFailure: true });
    expect(await screen.findByRole("button", { name: "Mở Bàn 4" })).toBeTruthy();
    expect(screen.getByText(/Danh sách bàn vẫn hiển thị/)).toBeTruthy();
    await openTableSheet();
    expect(screen.getByRole("button", { name: "Mở Ghế 1" })).toBeTruthy();
  });

  it("previews 12 to 11 without releasing a dealer and invalidates when seat 100 arrives", async () => {
    const view = setup();
    try {
      const { data: [source, destination] } = await fixture.client.getTournamentTableRoster.mock.results[0].value;
      const seat = (n: number, seatNumber: number) => ({
        ...source.seats[0], seatNumber, entryId: "entry-" + n + "-" + seatNumber, playerId: "player-" + n + "-" + seatNumber,
      });
      const others = Array.from({ length: 11 }, (_, i) => ({
        ...destination, tableNumber: i + 5, tableName: "Bàn " + (i + 5),
        tournamentTableId: "table-" + (i + 2), gameTableId: "physical-" + (i + 2), tableSessionId: "session-" + (i + 2),
        seats: Array.from({ length: 9 }, (_, j) => seat(i, j + 1)).filter(row => i !== 0 || row.seatNumber !== 2),
      }));
      const data = [{ ...source, activeDealerAssignmentId: "serving" }, ...others];
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ok: true, data });
      await openTableSheet();
      fireEvent.click(screen.getByRole("button", { name: "Đóng & chuyển người" }));
      expect(await screen.findByText("12 bàn đang mở · 99 người đã có ghế")).toBeVisible();
      expect(screen.getByText(/Dự kiến còn 11 bàn/)).toBeVisible();
      expect(screen.getByText(/Dealer vẫn ở bàn/)).toBeVisible();
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
      fixture.client.getTournamentTableRoster.mockResolvedValue({ ok: true, data: data.map(row =>
        row.tableNumber === 5 ? { ...row, seats: [...row.seats, seat(0, 2)], sessionRevision: 5 } : row) });
      view.rerender(<FloorTableMapPanelV3 actorId="owner-a" tournament={{ id: "tour-1" } as Tournament} refreshTrigger={1} />);
      await waitFor(() => expect(screen.queryByText(/Dự kiến còn 11 bàn/)).toBeNull());
      expect(screen.queryByRole("button", { name: "Xác nhận đóng & chuyển" })).toBeNull();
      expect(fixture.client.breakTournamentTable).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });

  it("shows the server break plan before allowing a close", async () => {
    setup();
    await openTableSheet();
    fireEvent.click(screen.getByRole("button", { name: "Đóng & chuyển người" }));
    expect(await screen.findByText(/Bàn 5 · Ghế 2/)).toBeTruthy();
    expect(screen.getByText("Chuyển sau ván")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đóng & chuyển" }));
    await waitFor(() => expect(fixture.client.breakTournamentTable).toHaveBeenCalledWith(expect.objectContaining({
      tournamentTableId: "table-1",
      planHash: "plan-hash-1",
    })));
  });
});

describe("roster refresh on open", () => {
  it.each(["covered", "later", "failed", "partial", "slow"])("handles a %s live hint", async (scenario) => {
    const view = setup();
    const open = await screen.findByRole("button", { name: "Mở Bàn 4" });
    const listeners = fixture.supabase.channel.mock.results.flatMap(({ value }) => value.on.mock.calls);
    const change = listeners.find(([kind]: unknown[]) => kind === "postgres_changes")?.[2];
    expect(change).toBeTypeOf("function");
    const read = fixture.client.getTournamentTableRoster;
    const initial = read.mock.calls.length;
    vi.useFakeTimers();
    try {
      let finish: () => void = () => {};
      if (scenario === "slow") {
        const first = await read.mock.results[0].value;
        read.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(first); }));
      }
      if (scenario === "partial") fixture.client.getPendingTrackerMoves.mockResolvedValueOnce({ ok: false, error: "offline" });
      if (scenario === "failed") read.mockResolvedValueOnce({ ok: false, error: "offline" });
      act(() => change());
      await act(async () => {
        fireEvent.click(open);
        if (scenario === "later") change();
      });
      expect(read).toHaveBeenCalledTimes(initial + 1);
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      expect(read).toHaveBeenCalledTimes(initial + (scenario === "covered" ? 1 : 2));
      await act(async () => { finish(); });
      if (scenario !== "failed") expect(screen.getByRole("button", { name: "Đóng danh sách bàn" })).toBeVisible();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});
