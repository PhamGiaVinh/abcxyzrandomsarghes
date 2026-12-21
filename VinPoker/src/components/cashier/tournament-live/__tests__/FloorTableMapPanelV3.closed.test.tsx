import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Tournament } from "@/types/tournament";
const state = vi.hoisted(() => ({ roster: vi.fn(), entries: vi.fn(), restorable: vi.fn(), moves: vi.fn(), redraw: vi.fn(), close: vi.fn(), bust: vi.fn() }));
type LiveChannel = { changes: { table: string; filter: string; read: () => void }[]; status?: (value: string) => void; ready?: (value: { extension: string; status: string }) => void;
  on: (kind: string, filter: { table: string; filter: string }, read: () => void) => LiveChannel;
  subscribe: (status: (value: string) => void) => LiveChannel };
const live = vi.hoisted(() => ({ channels: [] as LiveChannel[] }));
const broadcasts = vi.hoisted(() => ({ entries: [] as { tournamentId: string; receive: (event: { reason: string; components: string[] }) => void; unsubscribe: ReturnType<typeof vi.fn> }[] }));
vi.mock("../viewer-hub/publicTournamentRealtime", () => ({ observePublicTournament: vi.fn((_client, tournamentId, receive) => {
  const entry = { tournamentId, receive, unsubscribe: vi.fn() }; broadcasts.entries.push(entry);return { unsubscribe: entry.unsubscribe };
}) }));
const client = { rpc: vi.fn(), removeChannel: vi.fn(async () => "ok"), channel: vi.fn(() => {
  const channel: LiveChannel = { changes: [],
    on(kind, filter, read) { if (kind === "system") channel.ready = read as unknown as LiveChannel["ready"]; else channel.changes.push({ ...filter, read }); return channel; },
    subscribe(status) { channel.status = status; return channel; } };
  live.channels.push(channel); return channel;
}) };
const v3 = { enabled: true, redrawSeatLockEnabled: true, fastBustEnabled: false, bustSeatExact: state.bust, getTournamentTableRoster: state.roster,
  getSeatableEntries: state.entries, getRestorableEntries: state.restorable, getPendingTrackerMoves: state.moves, closeTournamentTable: state.close };
vi.mock("@/integrations/supabase/SupabaseClientContext", () => ({ useSupabaseClient: () => client }));
vi.mock("@/lib/floorTableControlV3", () => ({ createFloorTableControlV3Client: () => v3 }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { floorRedrawSeatLockV1: true, floorTableControlV3: false, trackerHandInputConsole: true } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "floor" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("../OpenTableDialog", () => ({ OpenTableDialog: ({ open }: { open: boolean }) => open ? <div role="dialog">Open fixture</div> : null }));
vi.mock("../FloorRedrawWorkspaceV1", () => ({ FloorRedrawWorkspaceV1: (props: unknown) => { state.redraw(props); return null; } }));
vi.mock("../RestoreBustDialog", () => ({ RestoreBustDialog: () => null }));
vi.mock("../AddPlayerDialog", () => ({ AddPlayerDialog: () => null }));
vi.mock("../MovePlayerDialog", () => ({ MovePlayerDialog: () => null }));
import { FloorTableMapPanelV3 } from "../FloorTableMapPanelV3";
import { FloorTableMapPanel } from "../FloorTableMapPanel";
const tour = (status: string) => ({ id: "tour", name: "TEST", status } as Tournament);
beforeEach(() => { for (const method of Object.values(state)) method.mockReset().mockResolvedValue({ ok: true, data: [] });
  v3.fastBustEnabled = false;
  live.channels.length = 0; broadcasts.entries.length = 0; client.channel.mockClear(); client.removeChannel.mockClear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
it("passes the shell identity to redraw and retires an open dialog when the session changes", async () => {
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  fireEvent.click(await screen.findByRole("button", { name: "Mở bàn" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(state.redraw).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: "floor", sessionEpoch: 1 }));
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={2} refreshTrigger={0} />);
  await screen.findByRole("button", { name: "Mở bàn" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(state.redraw).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: "floor", sessionEpoch: 2 }));
});
it("does not supply a redraw actor without a ready shell session", async () => {
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  await screen.findByRole("button", { name: "Mở bàn" });
  expect(state.redraw).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: undefined, sessionEpoch: undefined }));
});
it.each(["completed", "finished", "cancelled"])("keeps %s read-only with the V3 operation flag off", async status => {
  render(<FloorTableMapPanel tournament={tour(status)} refreshTrigger={0} />);
  await screen.findByText("Không còn phiên bàn đang hoạt động.");
  expect(screen.queryByRole("button", { name: "Mở bàn" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Redraw" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Chọn “Mở bàn”/)).not.toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByText("Không còn phiên bàn đang hoạt động.");expect(state.roster).toHaveBeenCalledTimes(2);
});
it("preserves the live open dialog and removes it when the same tournament closes", async () => {
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  const open = await screen.findByRole("button", { name: "Mở bàn" });fireEvent.click(open);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  view.rerender(<FloorTableMapPanelV3 tournament={tour("completed")} actorId="floor" refreshTrigger={0} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();expect(screen.queryByRole("button", { name: "Mở bàn" })).not.toBeInTheDocument();
  await screen.findByText("Không còn phiên bàn đang hoạt động.");
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  await screen.findByText(/Chưa có bàn đang hoạt động/);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("shows a failed roster read as error rather than verified zero active sessions", async () => {
  state.roster.mockResolvedValue({ ok: false, error: "STALE_STATE" });
  render(<FloorTableMapPanelV3 tournament={tour("completed")} actorId="floor" refreshTrigger={0} />);
  await screen.findByRole("alert");expect(screen.queryByText("Không còn phiên bàn đang hoạt động.")).not.toBeInTheDocument();
});
it("keeps unexpected active sessions visible for inspection without write controls", async () => {
  state.roster.mockResolvedValue({ ok: true, data: [{ tournamentTableId: "table", tableNumber: 3, tableName: "TEST table", seats: [], seatLocks: [], maxSeats: 9 }] });
  render(<FloorTableMapPanelV3 tournament={tour("completed")} actorId="floor" refreshTrigger={0} />);
  await screen.findByRole("alert");expect(screen.getByText(/Bàn 3 · TEST table/)).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

const table = (number: number) => ({ tournamentTableId: `table-${number}`, gameTableId: `asset-${number}`,
  tableNumber: number, tableName: `TEST table ${number}`, tableSessionId: `session-${number}`, sessionRevision: 1,
  controlEpoch: 1, controlMode: "manual", tournamentTableStatus: "active", sessionClosedAt: null,
  activeDealerAssignmentId: null, seats: [], seatLocks: [], maxSeats: 9 });

it("opens the dealer map and links only tracker tables to their physical table setup", async () => {
  state.roster.mockResolvedValue({ ok: true, data: [table(1), { ...table(99), controlMode: "tracker" }] });
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  expect(await screen.findByRole("link", { name: "Bản đồ bàn Live Tracker" }))
    .toHaveAttribute("href", "/tracker/hand-input?tournament=tour");
  fireEvent.click(screen.getByRole("button", { name: /Bàn 99/ }));
  expect(await screen.findByRole("link", { name: "Vào Live Tracker" }))
    .toHaveAttribute("href", "/tracker/hand-input?tournament=tour&table=asset-99");
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.click(await screen.findByRole("button", { name: /Bàn 1\b/ }));
  await screen.findByRole("dialog", { name: /Bàn 1\b/ });
  expect(screen.queryByRole("link", { name: "Vào Live Tracker" })).toBeNull();
});

it.each(["missing_entry", "valid"] as const)("releases consecutive %s seats and opens empty-table close without secondary lists", async (integrityStatus) => {
  v3.fastBustEnabled = true;
  const orphan = integrityStatus === "missing_entry";
  const seats = [1, 2].map(n => {
    const entryId = orphan ? null : `entry-${n}`;
    return { seatId: `seat-${n}`, seatEntryId: entryId, seatNumber: n, entryId,
      playerId: `player-${n}`, displayName: `Player ${n}`, entryNo: orphan ? null : 1, chipCount: orphan ? 1000 : 0,
      integrityStatus, isActive: true };
  });
  const current = { ...table(1), seats };
  let resolveRoster!: (value: unknown) => void;
  state.roster.mockImplementation(() => current.sessionRevision === 1
    ? Promise.resolve({ ok: true, data: [{ ...current }] })
    : new Promise(resolve => { resolveRoster = resolve; }));
  // These lists are unrelated to removing an exact occupant or closing an empty table.
  state.restorable.mockImplementation(() => new Promise(() => {}));
  state.bust.mockImplementation(async ({ seatId }: { seatId: string }) => {
    current.seats = current.seats.filter(s => s.seatId !== seatId);
    current.sessionRevision++;
    return { ok: true, data: { outcome: orphan ? "orphan_seat_released" : "busted", revision: current.sessionRevision } };
  });
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  fireEvent.click(await screen.findByTestId("floor-table-roster-card"));
  for (const n of [1, 2]) {
    const row = await screen.findByTestId(`floor-seat-row-${n}`);
    expect(row).toBeEnabled(); fireEvent.click(row);
    fireEvent.click(await screen.findByRole("button", { name: orphan ? "Loại / giải phóng ghế" : "Loại khỏi giải" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận loại" }));
    await waitFor(() => expect(state.bust).toHaveBeenCalledTimes(n));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Xác nhận loại" })).not.toBeInTheDocument());
  }
  expect(state.bust.mock.calls.map(([args]) => args.seatId)).toEqual(["seat-1", "seat-2"]);
  expect(state.bust.mock.calls.map(([args]) => args.seatEntryId)).toEqual(orphan ? [null, null] : ["entry-1", "entry-2"]);
  expect(screen.getByRole("button", { name: "Đóng bàn trống" })).toBeDisabled();
  await act(async () => { resolveRoster({ ok: true, data: [{ ...current }] }); });
  const close = screen.getByRole("button", { name: "Đóng bàn trống" });
  expect(close).toBeEnabled();
  fireEvent.click(close);
  expect(await screen.findByRole("heading", { name: "Đóng bàn trống?" })).toBeInTheDocument();
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={1} />);
  expect(screen.getByRole("button", { name: "Xác nhận đóng bàn" })).toBeDisabled();
  expect(state.close).not.toHaveBeenCalled();
  await act(async () => { resolveRoster({ ok: true, data: [{ ...current, sessionRevision: 4 }] }); });
  state.close.mockResolvedValue({ ok: false, error: "test_no_close_side_effect" });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Xác nhận đóng bàn" })); });
  expect(state.close).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4 }));
});

it("keeps an exact bust confirmation during refresh and guards repeated clicks", async () => {
  v3.fastBustEnabled = true;
  const seat = { seatId: "seat-1", seatEntryId: "entry", seatNumber: 1, entryId: "entry", playerId: "player",
    displayName: "Player", entryNo: 1, chipCount: 1000, integrityStatus: "valid", isActive: true };
  const current = { ...table(1), controlMode: "tracker", seats: [seat] };
  state.roster.mockResolvedValue({ ok: true, data: [current] });
  let finish!: (value: unknown) => void;
  state.bust.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  fireEvent.click(await screen.findByTestId("floor-table-roster-card"));
  fireEvent.click(await screen.findByTestId("floor-seat-row-1"));
  fireEvent.click(screen.getByRole("button", { name: "Loại khỏi giải" }));
  expect(await screen.findByRole("button", { name: "Xác nhận loại" })).toBeEnabled();
  // Unrelated table revision/slow list must not dismiss this exact-seat intent.
  state.roster.mockResolvedValue({ ok: true, data: [{ ...current, sessionRevision: 2 }] });
  state.restorable.mockImplementation(() => new Promise(() => {}));
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={1} />);
  await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(3));
  const confirm = screen.getByRole("button", { name: "Xác nhận loại" });
  fireEvent.click(confirm); fireEvent.click(confirm);
  expect(screen.getByRole("button", { name: "Đang xử lý…" })).toBeDisabled();
  expect(confirm).toHaveAttribute("aria-busy", "true");
  expect(state.bust).toHaveBeenCalledTimes(1);
  await act(async () => { finish({ ok: false, error: "seat_identity_changed" }); });
});
it("isolates readable hints, skips private table_sessions and coalesces roster refreshes", async () => {
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  await screen.findByText(/Chưa có bàn đang hoạt động/);
  expect(live.channels.map(channel => channel.changes.map(change => change.table))).toEqual([
    ["tournament_seats"], ["tournament_tables"], ["tournament_chip_counts"], ["tournament_entries"],
  ]);
  const [seats, tables, chips] = live.channels;
  const changes = live.channels.flatMap(channel => channel.changes);
  expect(changes.every(change => change.filter === "tournament_id=eq.tour")).toBe(true);
  state.roster.mockResolvedValue({ ok: true, data: [table(2)] });
  act(() => { tables.status?.("CHANNEL_ERROR"); seats.changes[0].read(); chips.changes[0].read(); });
  expect(screen.getByText("Đang tải danh sách bàn…")).toBeInTheDocument();
  expect(state.roster).toHaveBeenCalledTimes(1);
  await screen.findByRole("button", { name: /Bàn 2, 0\/9 ghế/ });
  expect(state.roster).toHaveBeenCalledTimes(2);
});
it("publishes same-scope snapshots while keeping newer hints fenced", async () => {
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  await screen.findByText(/Chưa có bàn đang hoạt động/);
  let finish!: (value: unknown) => void;
  state.roster.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const change = live.channels[0].changes[0].read;
  act(change); await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(2));
  state.roster.mockResolvedValue({ ok: true, data: [table(3)] });
  await act(async () => { change(); finish({ ok: true, data: [table(2)] }); });
  expect(screen.getByRole("button", { name: /Bàn 2, 0\/9 ghế/ })).toBeInTheDocument();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "true");
  await screen.findByRole("button", { name: /Bàn 3, 0\/9 ghế/ });
  expect(state.roster).toHaveBeenCalledTimes(3);
});
it("retires old actor/session callbacks and removes the old channel", async () => {
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  await screen.findByText(/Chưa có bàn đang hoạt động/);
  const previous = [...live.channels];
  view.rerender(<FloorTableMapPanelV3 tournament={{ ...tour("live"), id: "other-tour" }} actorId="other-floor" sessionEpoch={2} refreshTrigger={0} />);
  await waitFor(() => expect(state.roster).toHaveBeenLastCalledWith("other-tour"));
  const calls = state.roster.mock.calls.length;
  act(() => { for (const old of previous) { old.changes[0].read(); old.status?.("SUBSCRIBED"); } });
  await act(async () => { await new Promise(resolve => setTimeout(resolve,250)); });
  expect(state.roster).toHaveBeenCalledTimes(calls);
  for (const old of previous) expect(client.removeChannel).toHaveBeenCalledWith(old);
});
it("does not request hidden-tab changes until the tab becomes visible", async () => {
  const visibility = vi.spyOn(document, "visibilityState", "get");
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  await screen.findByText(/Chưa có bàn đang hoạt động/);
  visibility.mockReturnValue("hidden");
  act(() => { live.channels[0].changes[0].read(); document.dispatchEvent(new Event("visibilitychange")); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve,250)); });
  expect(state.roster).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible");state.roster.mockResolvedValue({ ok: true, data: [table(4)] });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await screen.findByRole("button", { name: /Bàn 4, 0\/9 ghế/ });
});
it("reconciles missing source changes even when a partial channel reports healthy", async () => {
  vi.useFakeTimers();
  await act(async () => { render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />); });
  expect(state.roster).toHaveBeenCalledTimes(1);
  await act(async () => { live.channels[0].status?.("SUBSCRIBED"); live.channels[0].ready?.({ extension: "postgres_changes", status: "ok" }); await vi.advanceTimersByTimeAsync(200); });
  expect(state.roster).toHaveBeenCalledTimes(2);
  // No CDC hint arrives for the new table: another published source's system
  // acknowledgement must not suppress authorized snapshot reconciliation.
  state.roster.mockResolvedValue({ ok: true, data: [table(7)] });
  await act(async () => { await vi.advanceTimersByTimeAsync(1_799); });expect(state.roster).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });expect(state.roster).toHaveBeenCalledTimes(3);
  expect(screen.getByText("TEST table 7", {exact:false})).toBeInTheDocument();
});

it("coalesces pending moves and reconnect hints behind a slow fallback read", async () => {
  vi.useFakeTimers();
  state.moves.mockResolvedValue({ ok: true, data: [{ status: "pending", pendingMoveId: "move-1" }] });
  await act(async () => {
    render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  });
  let finish!: (value: unknown) => void;
  state.roster.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(state.roster).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(state.roster).toHaveBeenCalledTimes(2);
  expect(state.moves).toHaveBeenCalledTimes(2);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    live.channels[0].status?.("SUBSCRIBED");
    live.channels[0].changes[0].read();
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(state.roster).toHaveBeenCalledTimes(2);
  expect(state.entries).toHaveBeenCalledTimes(2);
  expect(state.restorable).toHaveBeenCalledTimes(2);

  state.roster.mockResolvedValue({ ok: true, data: [table(8)] });
  await act(async () => {
    finish({ ok: true, data: [table(7)] });
  });
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "true");
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(state.roster).toHaveBeenCalledTimes(3);
  expect(state.entries).toHaveBeenCalledTimes(3);
  expect(state.restorable).toHaveBeenCalledTimes(3);
  expect(state.moves).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("button", { name: /Bàn 8, 0\/9 ghế/ })).toBeInTheDocument();
});

it("keeps the pending-move cadence when a fresh array reports the same pending state", async () => {
  vi.useFakeTimers();
  state.moves.mockImplementation(async () => ({ ok: true, data: [{ status: "pending", pendingMoveId: "move-1" }] }));
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId={null} refreshTrigger={0} />);
  await act(async () => {});
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId={null} refreshTrigger={1} />);
  await act(async () => {});
  expect(state.moves).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(state.moves).toHaveBeenCalledTimes(3);
});

it("uses component publication hints without waiting for the incomplete CDC fallback", async () => {
  vi.useFakeTimers();
  await act(async()=>{render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0}/>);});
  expect(state.roster).toHaveBeenCalledTimes(1);expect(broadcasts.entries[0].tournamentId).toBe("tour");
  state.roster.mockResolvedValue({ok:true,data:[table(9)]});
  act(()=>{for(let i=0;i<10;i++)broadcasts.entries[0].receive({reason:"changed",components:["tables"]});});
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","true");
  await act(async()=>{await vi.advanceTimersByTimeAsync(199);});expect(state.roster).toHaveBeenCalledTimes(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1);});expect(state.roster).toHaveBeenCalledTimes(2);
  expect(screen.getByText("TEST table 9",{exact:false})).toBeInTheDocument();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","false");
  act(()=>broadcasts.entries[0].receive({reason:"changed",components:["clock","payout"]}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(200);});expect(state.roster).toHaveBeenCalledTimes(2);
});

it("retires publication listeners on actor scope change and ignores late old callbacks", async () => {
  vi.useFakeTimers();let view:ReturnType<typeof render>;
  await act(async()=>{view=render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor-a" sessionEpoch={1} refreshTrigger={0}/>);});
  const old=broadcasts.entries[0];
  await act(async()=>{view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor-b" sessionEpoch={2} refreshTrigger={0}/>);});
  expect(old.unsubscribe).toHaveBeenCalledTimes(1);const count=state.roster.mock.calls.length;
  act(()=>old.receive({reason:"changed",components:["visibility"]}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(200);});expect(state.roster).toHaveBeenCalledTimes(count);
  state.roster.mockResolvedValue({ok:true,data:[table(10)]});
  act(()=>broadcasts.entries[1].receive({reason:"changed",components:["hand_visibility"]}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(200);});expect(state.roster).toHaveBeenCalledTimes(count+1);
  expect(screen.getByText("TEST table 10",{exact:false})).toBeInTheDocument();
});
it("does not poll a hidden staff screen while source coverage is incomplete", async () => {
  vi.useFakeTimers();const visibility=vi.spyOn(document,"visibilityState","get");
  await act(async()=>{render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0}/>);});
  visibility.mockReturnValue("hidden");
  await act(async()=>{live.channels[0].ready?.({extension:"postgres_changes",status:"ok"});await vi.advanceTimersByTimeAsync(10_000);});
  expect(state.roster).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible");state.roster.mockResolvedValue({ok:true,data:[table(8)]});
  await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));await vi.advanceTimersByTimeAsync(200);});
  expect(screen.getByText("TEST table 8",{exact:false})).toBeInTheDocument();
});
it("keeps the last roster visible while retiring its action context", async () => {
  state.roster.mockResolvedValue({ ok: true, data: [table(2)] });
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />);
  await screen.findByRole("button", { name: /Bàn 2, 0\/9 ghế/ });
  act(() => { live.channels[0].changes[0].read(); });
  expect(screen.getByRole("button", { name: /Bàn 2, 0\/9 ghế/ })).toBeInTheDocument();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "true");
  await waitFor(() => expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "false"));
});

it("renders the authorized roster before slow action lists while writes stay fenced", async () => {
  let finish!: (value: {ok:true;data:[]}) => void;
  state.entries.mockReturnValue(new Promise(resolve => {finish=resolve;}));
  state.roster.mockResolvedValue({ok:true,data:[table(12)]});
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0}/>);
  await screen.findByRole("button",{name:/Bàn 12, 0\/9 ghế/});
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","true");
  const refresh=screen.getByRole("button",{name:"Làm mới"});expect(refresh).toBeDisabled();
  expect(state.entries).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:/Bàn 12, 0\/9 ghế/}));
  expect(screen.queryByRole("button",{name:"Đóng bàn trống"})).not.toBeInTheDocument();
  expect(state.close).not.toHaveBeenCalled();
  await act(async()=>{finish({ok:true,data:[]});});
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","false");
  expect(refresh).toBeEnabled();
  expect(await screen.findByRole("button",{name:"Đóng bàn trống"})).toBeEnabled();
});

it("does not display a late roster from the previous actor while its action list is pending", async () => {
  let finishRoster!: (value:{ok:true;data:ReturnType<typeof table>[]})=>void;
  let finishEntries!: (value:{ok:true;data:[]})=>void;
  state.roster.mockReturnValueOnce(new Promise(resolve=>{finishRoster=resolve;})).mockResolvedValue({ok:true,data:[table(14)]});
  state.entries.mockReturnValueOnce(new Promise(resolve=>{finishEntries=resolve;})).mockResolvedValue({ok:true,data:[]});
  const view=render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor-a" sessionEpoch={1} refreshTrigger={0}/>);
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor-b" sessionEpoch={2} refreshTrigger={0}/>);
  await screen.findByRole("button",{name:/Bàn 14, 0\/9 ghế/});
  await act(async()=>{finishRoster({ok:true,data:[table(13)]});finishEntries({ok:true,data:[]});});
  expect(screen.queryByRole("button",{name:/Bàn 13, 0\/9 ghế/})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:/Bàn 14, 0\/9 ghế/})).toBeInTheDocument();
});

it("fences an already-open action sheet during a silent fallback with a slow action list", async () => {
  vi.useFakeTimers();
  state.roster.mockResolvedValue({ok:true,data:[table(15)]});
  await act(async()=>{render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0}/>);});
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:/Bàn 15, 0\/9 ghế/}));});
  expect(screen.getByRole("button",{name:"Đóng bàn trống"})).toBeEnabled();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","false");
  let finish!: (value:{ok:true;data:[]})=>void;
  state.entries.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","true");
  fireEvent.click(screen.getByRole("button",{name:"Đóng bàn trống"}));
  expect(screen.queryByRole("button",{name:"Xác nhận đóng bàn"})).not.toBeInTheDocument();
  expect(state.close).not.toHaveBeenCalled();
  await act(async()=>{finish({ok:true,data:[]});});
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy","false");
  expect(screen.getByRole("button",{name:"Xác nhận đóng bàn"})).toBeEnabled();
});

it("advances snapshots under sustained hints while keeping writes fenced", async () => {
  vi.useFakeTimers();
  await act(async () => { render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />); });
  let number = 1;
  state.roster.mockImplementation(() => new Promise(resolve => {
    const snapshot = table(++number);
    setTimeout(() => resolve({ ok: true, data: [snapshot] }), 300);
  }));
  const hints = setInterval(live.channels[0].changes[0].read, 50);
  await act(async () => { await vi.advanceTimersByTimeAsync(550); });
  expect(screen.getByText("TEST table 2", { exact: false })).toBeInTheDocument();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "true");
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(screen.getByText("TEST table 3", { exact: false })).toBeInTheDocument();
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "true");
  clearInterval(hints);
  // Let the final hinted read settle before the separate2s fallback starts.
  await act(async () => { await vi.advanceTimersByTimeAsync(600); });
  expect(screen.getByTestId("floor-table-map-v3")).toHaveAttribute("aria-busy", "false");
});

it("verifies again when PostgreSQL becomes ready after channel join", async () => {
  vi.useFakeTimers();
  await act(async () => { render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" refreshTrigger={0} />); });
  await act(async () => { live.channels[0].status?.("SUBSCRIBED"); await vi.advanceTimersByTimeAsync(200); });
  expect(state.roster).toHaveBeenCalledTimes(2);
  state.roster.mockResolvedValue({ ok: true, data: [table(5)] });
  await act(async () => { live.channels[0].ready?.({ extension: "postgres_changes", status: "ok" }); await vi.advanceTimersByTimeAsync(200); });
  expect(state.roster).toHaveBeenCalledTimes(3);
  expect(screen.getByText("TEST table 5", { exact: false })).toBeInTheDocument();
});

it("distinguishes a failed seatable list from a verified empty list and retries", async () => {
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  state.entries.mockResolvedValue({ ok: false, error: "TEST_SEATABLE_UNAVAILABLE" });
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  fireEvent.click(await screen.findByTestId("floor-table-roster-card"));
  fireEvent.click(await screen.findByTestId("floor-seat-row-1"));
  expect(await screen.findByText("Chưa tải được danh sách người chơi.")).toBeInTheDocument();
  expect(screen.queryByText("Mọi entry hợp lệ đã có ghế.")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Thêm vào ghế này" })).toBeDisabled();

  state.entries.mockResolvedValue({ ok: true, data: [] });
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  expect(await screen.findByText("Mọi entry hợp lệ đã có ghế.")).toBeInTheDocument();
});

it("reads the selected ticket entry on Floor without confirming it automatically", async () => {
  const { FEATURES } = await import("@/lib/featureFlags");
  const arrival = vi.fn().mockResolvedValue({ ok: true, data: {
    ok: true, tournament_id: "tour", entry_id: "ticket-entry", status: "not_found", attendance: null,
  } });
  const confirm = vi.fn();
  const seat = { seatId: "seat-1", seatEntryId: "ticket-entry", seatNumber: 1, entryId: "ticket-entry",
    playerId: "player", displayName: "Ticket", entryNo: 1, chipCount: 1000, integrityStatus: "valid", isActive: true };
  state.roster.mockResolvedValue({ ok: true, data: [{ ...table(1), seats: [seat] }] });
  Object.assign(v3, { getEntryArrival: arrival, resolveEntryArrival: confirm });
  Object.assign(FEATURES, { floorEntryArrivalV1: true });
  try {
    render(<FloorTableMapPanelV3 tournament={{ ...tour("live"), club_id: "club" }} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
    fireEvent.click(await screen.findByTestId("floor-table-roster-card"));
    fireEvent.click(await screen.findByTestId("floor-seat-row-1"));
    await waitFor(() => expect(arrival).toHaveBeenCalledWith("tour", "ticket-entry", expect.any(AbortSignal)));
    expect(await screen.findByRole("button", { name: "Xác nhận đã nhận ghế" })).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  } finally {
    cleanup();
    Reflect.deleteProperty(FEATURES, "floorEntryArrivalV1");
    Reflect.deleteProperty(v3, "getEntryArrival");
    Reflect.deleteProperty(v3, "resolveEntryArrival");
  }
});

it.each(["empty","seat","entry","player"])("retires stale fast bust after a roster refresh (%s)", async change => {
  v3.fastBustEnabled = true;
  const seat = { seatId: "seat-1", seatEntryId: "entry", seatNumber: 1, entryId: "entry", playerId: "player",
    displayName: "Player", entryNo: 1, chipCount: 1000, integrityStatus: "valid", isActive: true };
  const current = { ...table(1), controlMode: "tracker", seats: [seat] };
  state.roster.mockResolvedValue({ ok: true, data: [current] });
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  fireEvent.click(await screen.findByTestId("floor-table-roster-card"));
  fireEvent.click(await screen.findByTestId("floor-seat-row-1"));
  fireEvent.click(screen.getByRole("button", { name: "Loại khỏi giải" }));
  expect(await screen.findByRole("button", { name: "Xác nhận loại" })).toBeEnabled();
  const replacement = { ...seat, seatId: change === "seat" ? "replacement" : seat.seatId,
    seatEntryId: change === "entry" ? "new-entry" : seat.seatEntryId,
    playerId: change === "player" ? "new-player" : seat.playerId };
  state.roster.mockResolvedValue({ ok: true, data: [{ ...current, sessionRevision: 2, seats: change === "empty" ? [] : [replacement] }] });
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={1} />);
  await waitFor(() => expect(document.querySelector('[data-ops-action="floor.player.bust"]')).toBeNull());
  expect(state.bust).not.toHaveBeenCalled();
});

it.each([false, true])("keeps the requested roster when a newer authorized background read supersedes the entry read (fast bust %s)", async (fastBust) => {
  v3.fastBustEnabled = fastBust;
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  const card = await screen.findByTestId("floor-table-roster-card");
  let finishEntry!: (value: unknown) => void;
  state.roster.mockImplementationOnce(() => new Promise(resolve => { finishEntry = resolve; }));
  fireEvent.click(card);
  await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(2));
  act(() => live.channels[0].status?.("SUBSCRIBED"));
  await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(3));
  await act(async () => { finishEntry({ ok: true, data: [table(2)] }); });
  expect(await screen.findByTestId("floor-seat-row-1")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Bàn 2,/ })).not.toBeInTheDocument();
  expect(state.bust).not.toHaveBeenCalled();
  expect(state.close).not.toHaveBeenCalled();
});

it.each(["actor", "session"])("retires a pending roster opening when the %s changes", async (changed) => {
  v3.fastBustEnabled = true;
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  let finishEntry!: (value: unknown) => void;
  const card = await screen.findByTestId("floor-table-roster-card");
  state.roster.mockImplementationOnce(() => new Promise(resolve => { finishEntry = resolve; }));
  fireEvent.click(card);
  await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(2));
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId={changed === "actor" ? "other" : "floor"} sessionEpoch={changed === "session" ? 2 : 1} refreshTrigger={0} />);
  await waitFor(() => expect(state.roster).toHaveBeenCalledTimes(3));
  await act(async () => { finishEntry({ ok: true, data: [table(1)] }); });
  expect(screen.queryByTestId("floor-seat-row-1")).not.toBeInTheDocument();
  expect(state.bust).not.toHaveBeenCalled();
});

it("discards a pending roster opening when its table disappears from the verified snapshot", async () => {
  v3.fastBustEnabled = true;
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  let finishEntry!: (value: unknown) => void;
  const card = await screen.findByTestId("floor-table-roster-card");
  state.roster.mockImplementationOnce(() => new Promise(resolve => { finishEntry = resolve; }));
  fireEvent.click(card);
  state.roster.mockResolvedValue({ ok: true, data: [table(2)] });
  act(() => live.channels[0].status?.("SUBSCRIBED"));
  await screen.findByRole("button", { name: /Bàn 2, 0\/9 ghế/ });
  await act(async () => { finishEntry({ ok: true, data: [table(1)] }); });
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={1} />);
  await screen.findByRole("button", { name: /Bàn 1, 0\/9 ghế/ });
  expect(screen.queryByTestId("floor-seat-row-1")).not.toBeInTheDocument();
});

it("does not reopen a denied table selection on a later successful refresh", async () => {
  v3.fastBustEnabled = true;
  state.roster.mockResolvedValue({ ok: true, data: [table(1)] });
  const view = render(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={0} />);
  const card = await screen.findByTestId("floor-table-roster-card");
  state.roster.mockResolvedValueOnce({ ok: false, error: "actor_not_allowed" });
  await act(async () => { fireEvent.click(card); });
  expect(state.roster).toHaveBeenCalledTimes(2);
  await act(async () => {
    view.rerender(<FloorTableMapPanelV3 tournament={tour("live")} actorId="floor" sessionEpoch={1} refreshTrigger={1} />);
  });
  expect(state.roster).toHaveBeenCalledTimes(3);
  expect(screen.queryByTestId("floor-seat-row-1")).not.toBeInTheDocument();
});
