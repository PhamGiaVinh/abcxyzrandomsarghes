import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Loader2, LockKeyhole, Plus, RadioTower, RefreshCw, RotateCcw, Shuffle, UnlockKeyhole, UserRoundMinus, UserRoundX, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FloorEntryPicker, type FloorEntrySelection } from "@/components/ops/shared/FloorEntryPicker";
import { FloorSeatRoster } from "@/components/ops/shared/FloorSeatRoster";
import { FloorTableRosterIndex } from "@/components/ops/shared/FloorTableRosterIndex";
import { FloorTableControlModeControl } from "@/components/ops/shared/FloorTableControlMode";
import { formatStack } from "@/lib/format";
import {
  createFloorTableControlV3Client,
  type FloorRestorableEntry,
  type FloorPendingTrackerMove,
  type FloorBreakPlan,
  type FloorTableControlV3Rpc,
  type FloorTableRosterSeat,
  type FloorSeatableEntry,
  type FloorTournamentTableRoster,
} from "@/lib/floorTableControlV3";
import type { Tournament } from "@/types/tournament";
import { OpenTableDialog } from "./OpenTableDialog";
import { FloorRedrawWorkspaceV1 } from "./FloorRedrawWorkspaceV1";
import { RestoreBustDialog } from "./RestoreBustDialog";
import { AddPlayerDialog } from "./AddPlayerDialog";
import { MovePlayerDialog } from "./MovePlayerDialog";
import { FloorSeatArrivalPanel } from "./FloorSeatArrivalPanel";
import { FEATURES } from "@/lib/featureFlags";
import { parseCanonicalCloseResult } from "./closeTableResponse";
import { observePublicTournament } from "./viewer-hub/publicTournamentRealtime";

type Mutation = () => Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
type PendingTableAction = "close" | "break";

function v3ErrorMessage(error: string): string {
  switch (error) {
    case "seat_identity_changed": return "Ghế này đã thay đổi người hoặc lượt tham gia. Hãy chọn lại đúng ghế hiện tại.";
    case "V3_BUST_RECEIPT_UNVERIFIED": return "Chưa xác minh được kết quả loại người. Hãy làm mới để kiểm tra trước khi thao tác tiếp.";
    case "redraw_in_progress": return "Bàn đang trong lượt redraw. Hoàn tất lượt đó trước khi loại người.";
    case "STALE_STATE": return "Dữ liệu bàn vừa thay đổi. Hãy tải lại trước khi thao tác lại.";
    case "table_has_active_hand":
    case "player_in_active_hand": return "Bàn đang có ván chạy nên thao tác này đã bị chặn.";
    case "seat_occupied": return "Ghế này vừa được sử dụng. Hãy tải lại.";
    case "seat_locked": return "Ghế này đang khóa. Hãy mở khóa trước khi xếp người.";
    case "insufficient_capacity": return "Chưa đủ ghế trống ở các bàn có thể nhận người lúc này. Bàn đang có ván sẽ được bỏ qua; hãy thử lại sau ván hoặc mở thêm bàn.";
    case "redraw_required_for_capacity_or_locks": return "Giải đang dùng bàn 8-max hoặc có ghế khóa. Hãy dùng Redraw để server giữ đúng sức chứa và ghế khóa.";
    case "player_has_chips": return "Bàn Live Tracker chỉ cho phép loại khi chip bằng 0.";
    case "tracker_chip_state_mismatch": return "Chip trên Floor và Live Tracker chưa khớp. Hãy tải lại trước khi loại người chơi.";
    case "table_has_active_seats": return "Bàn vẫn còn người chơi. Hãy dùng “Đóng & chuyển người”.";
    case "no_destination_table":
    case "no_table_available": return "Chưa có bàn đích đủ ghế để chuyển toàn bộ người chơi.";
    case "entry_not_found": return "Không tìm thấy entry này trong giải. Hãy tải lại danh sách người chơi.";
    case "entry_not_active": return "Entry này không còn ở trạng thái có thể thao tác.";
    case "entry_not_free_sittable": return "Entry thủ công này chưa có đường xếp lại an toàn từ Waiting nên Free Sit đã bị chặn.";
    case "entry_already_seated": return "Người chơi này đã có ghế ở một bàn khác.";
    case "entry_not_seated":
    case "no_active_v3_seat": return "Người chơi không còn ở ghế này. Hãy tải lại roster.";
    case "entry_state_changed": return "Trạng thái người chơi vừa thay đổi. Hãy tải lại bàn rồi thử lại.";
    case "table_not_found": return "Không tìm thấy bàn trong giải này.";
    case "table_not_empty": return "Bàn vẫn còn người chơi. Hãy dùng “Đóng & chuyển người”.";
    case "table_session_not_active":
    case "table_session_mismatch": return "Phiên bàn đã đóng hoặc được mở lại. Hãy tải lại trước khi thao tác.";
    case "destination_table_has_active_hand": return "Bàn đích đang có ván chạy nên chưa thể chuyển người.";
    case "destination_hand_not_active": return "Ván Tracker vừa kết thúc. Hãy tải lại và chuyển người ngay.";
    case "pending_move_conflict": return "Người chơi hoặc ghế này đã có yêu cầu chuyển chờ xử lý. Hãy tải lại.";
    case "V3_CANCEL_PENDING_MOVE_OUTCOME_UNKNOWN":
    case "V3_CANCEL_PENDING_MOVE_RESPONSE_MALFORMED": return "Chưa xác nhận được kết quả hủy chuyển. Hãy kiểm tra trạng thái ghế sau khi tải lại; không tự gửi lại yêu cầu.";
    case "source_table_busy": return "Bàn nguồn đang có ván hoặc không ở chế độ Manual. Hãy kết thúc ván nguồn trước.";
    case "chip_state_mismatch": return "Chip ở ghế và hồ sơ giải chưa khớp. Hãy làm mới rồi kiểm tra trước khi chuyển.";
    case "seat_reserved_pending_move": return "Ghế đích đang được giữ cho một người chờ hết ván.";
    case "no_active_v3_tables": return "Giải chưa có bàn đích đang hoạt động.";
    case "tournament_not_open": return "Giải chưa mở hoặc đã kết thúc nên thao tác bị chặn.";
    case "actor_not_allowed": return "Tài khoản này không có quyền thao tác giải hoặc CLB này.";
    case "game_table_scope_mismatch": return "Bàn vật lý không thuộc cùng CLB với giải.";
    case "invalid_request": return "Yêu cầu thiếu thông tin hợp lệ. Hãy đóng màn hình và thử lại.";
    case "IDEMPOTENCY_CONFLICT": return "Yêu cầu này đã được dùng cho một thao tác khác. Hãy thử lại.";
    case "STALE_TRACKER_CONTEXT": return "Phiên Live Tracker đã đổi. Không thể dùng trạng thái cũ.";
    case "FLOOR_TABLE_CONTROL_V3_DISABLED": return "Table Control V3 chưa được mở cho môi trường này.";
    case "FLOOR_REDRAW_SEAT_LOCK_V1_DISABLED": return "Khóa ghế và redraw 8/9-max chưa được mở cho môi trường này.";
    default: return `Thao tác không thành công (${error}).`;
  }
}

/**
 * V3-only Floor map.  It never reads a legacy table_id or invokes an Edge
 * writer: all data and mutations pass through the fixed typed V3 adapter.
 */
type FloorPanelProps = { tournament: Tournament; refreshTrigger: number; actorId: string | null; sessionEpoch?: number; onParticipationChanged?: () => void };

// Entering/leaving a terminal state also discards any open writer.
export function FloorTableMapPanelV3(props: FloorPanelProps) {
  return <ScopedFloorTableMapPanelV3 key={JSON.stringify([props.actorId, props.sessionEpoch, props.tournament.id,
    ["completed", "finished", "cancelled"].includes(props.tournament.status)])} {...props} />;
}

function ScopedFloorTableMapPanelV3({
  tournament,
  refreshTrigger,
  actorId, sessionEpoch,
  onParticipationChanged,
}: FloorPanelProps) {
  const supabase = useSupabaseClient();
  const tournamentEnded = ["completed", "finished", "cancelled"].includes(tournament.status);
  const v3 = useMemo(() => createFloorTableControlV3Client(
    ((name, args) => (supabase.rpc as unknown as FloorTableControlV3Rpc)(name, args)),
    // Closed-state rendering and run() prohibit mutations; only roster reads run.
    { enabled: tournamentEnded || FEATURES.floorTableControlV3 },
  ), [supabase, tournamentEnded]);
  const [tables, setTables] = useState<FloorTournamentTableRoster[]>([]);
  const [entryReads, setEntryReads] = useState<{ scope: string; seat: boolean; restore: boolean } | null>(null);
  const [seatableEntries, setSeatableEntries] = useState<FloorSeatableEntry[]>([]);
  const [restorableEntries, setRestorableEntries] = useState<FloorRestorableEntry[]>([]);
  const [restoreTarget, setRestoreTarget] = useState<{ scope: string; entryId: string; name: string; destination: { tableId: string; seatNumber: number } } | null>(null);
  const [pendingMoves, setPendingMoves] = useState<FloorPendingTrackerMove[]>([]);
  const hasPendingMove = pendingMoves.some(move => move.status === "pending");
  const [secondaryLoadError, setSecondaryLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [rosterReady, setRosterReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const mutationBusy = useRef(false);
  const bustRequests = useRef(new Map<string, string>());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [openTable, setOpenTable] = useState(false);
  const [manualPlayerTarget, setManualPlayerTarget] = useState<{ tableId: string; sessionId: string; seat: number } | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedSeatNumber, setSelectedSeatNumber] = useState<number | null>(null);
  const [entrySelection, setEntrySelection] = useState<FloorEntrySelection | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState<{ scope: string; entryId: string; tableId: string; seatNumber: number; playerName: string } | null>(null);
  const [modeOpen, setModeOpen] = useState(false);
  const [pendingBustSeat, setPendingBustSeat] = useState<FloorTableRosterSeat | null>(null);
  const [pendingFreeSitSeat, setPendingFreeSitSeat] = useState<FloorTableRosterSeat | null>(null);
  const [pendingTableAction, setPendingTableAction] = useState<PendingTableAction | null>(null);
  const [pendingActionScope, setPendingActionScope] = useState<string | null>(null);
  const [breakPlan, setBreakPlan] = useState<FloorBreakPlan | null>(null);
  const [breakPlanLoading, setBreakPlanLoading] = useState(false);
  const [breakPlanError, setBreakPlanError] = useState<string | null>(null);
  const [redrawOpen, setRedrawOpen] = useState(false);
  const [lockReason, setLockReason] = useState("Giữ ghế cho vận hành");

  const selectedTable = useMemo(
    () => tables.find((table) => table.tournamentTableId === selectedTableId) ?? null,
    [selectedTableId, tables],
  );
  const manualPlayerTable = tables.find((row) => row.tournamentTableId === manualPlayerTarget?.tableId
    && row.tableSessionId === manualPlayerTarget.sessionId);
  const selectedSeat = useMemo(
    () => selectedTable?.seats.find((seat) => seat.seatNumber === selectedSeatNumber) ?? null,
    [selectedSeatNumber, selectedTable],
  );
  const selectedSeatLock = useMemo(
    () => selectedTable?.seatLocks.find((lock) => lock.seatNumber === selectedSeatNumber) ?? null,
    [selectedSeatNumber, selectedTable],
  );
  const emptySeatNumbers = useMemo(() => {
    if (!selectedTable) return [] as number[];
    const occupied = new Set(selectedTable.seats.map((seat) => seat.seatNumber));
    const locked = new Set(selectedTable.seatLocks.map((seatLock) => seatLock.seatNumber));
    return Array.from({ length: selectedTable.maxSeats }, (_, index) => index + 1)
      .filter((seat) => !occupied.has(seat) && !locked.has(seat));
  }, [selectedTable]);

  const readScope = JSON.stringify([actorId, tournament.id, sessionEpoch]);
  const seatableReady = !loading && entryReads?.scope === readScope && entryReads.seat;
  const restorableReady = !loading && entryReads?.scope === readScope && entryReads.restore;
  const entryReady = !!entrySelection && (entrySelection.kind === "seat"
    ? seatableReady && seatableEntries.some((entry) => entry.entryId === entrySelection.entryId)
    : restorableReady && restorableEntries.some((entry) => entry.entryId === entrySelection.entryId));
  const selectedSessionScope = JSON.stringify([readScope, sessionEpoch ?? null, selectedTable?.tournamentTableId,
    selectedTable?.tableSessionId, selectedTable?.controlEpoch]);
  const selectedWriteScope = JSON.stringify([selectedSessionScope, selectedTable?.sessionRevision]);
  // A break plan depends on the destination seats as well as the source session.
  const breakScope = useMemo(() => JSON.stringify([selectedWriteScope, tables.map(table => [
    table.tournamentTableId, table.tableSessionId, table.sessionRevision, table.controlEpoch, table.maxSeats,
    table.activeDealerAssignmentId, table.seats.map(seat => [seat.seatNumber, seat.entryId]),
    table.seatLocks.map(lock => lock.seatNumber),
  ])]), [selectedWriteScope, tables]);
  const breakScopeRef = useRef(breakScope);
  breakScopeRef.current = breakScope;
  const closeRosterReady = !v3.fastBustEnabled || (!loadError && (!loading || rosterReady));
  const actionIsCurrent = pendingActionScope === selectedWriteScope && !loadError
    && (!loading || (v3.fastBustEnabled && rosterReady && pendingTableAction === "close"));
  const tableActionIsCurrent = pendingTableAction === "break"
    ? pendingActionScope === breakScope && !loadError && !loading
    : v3.fastBustEnabled && pendingTableAction === "close"
    ? pendingActionScope === selectedSessionScope && selectedTable?.seats.length === 0
    : actionIsCurrent;
  // A revision alone may be unrelated. Retire the intent when its seat identity changes.
  const bustSeatChanged = v3.fastBustEnabled && pendingBustSeat !== null && (
    !selectedSeat || pendingBustSeat.seatId !== selectedSeat.seatId
    || pendingBustSeat.playerId !== selectedSeat.playerId
    || pendingBustSeat.seatNumber !== selectedSeat.seatNumber
    || pendingBustSeat.seatEntryId !== selectedSeat.seatEntryId
  );
  // Keep the confirmation mounted through a background read. The write still waits for the same revision.
  const bustScopeIsCurrent = !bustSeatChanged && pendingActionScope === (v3.fastBustEnabled ? selectedSessionScope : selectedWriteScope)
    && !loadError;
  const bustActionIsCurrent = bustScopeIsCurrent && (v3.fastBustEnabled || !loading);
  const currentReadScope = useRef(readScope);
  currentReadScope.current = readScope;
  const pendingRosterOpen = useRef<{ scope: string; tableId: string } | null>(null);
  const readSequence = useRef(0);
  const liveHintEpoch = useRef(0);
  const refreshInBackground = useRef<(() => Promise<void>) | null>(null);
  const clearCoveredHint = useRef<(() => void) | null>(null);
  const liveReadId = useId();
  const load = useCallback(async (silent = false) => {
    const sequence = ++readSequence.current;
    const hintAtStart = liveHintEpoch.current;
    const isCurrent = () => currentReadScope.current === readScope && readSequence.current === sequence;
    if (pendingRosterOpen.current?.scope !== readScope) pendingRosterOpen.current = null;
    const openingTable = pendingRosterOpen.current !== null;
    const openVerifiedRoster = (roster: FloorTournamentTableRoster[]) => {
      const intent = pendingRosterOpen.current;
      pendingRosterOpen.current = null;
      if (intent?.scope === readScope && roster.some(table => table.tournamentTableId === intent.tableId)) {
        setSelectedTableId(intent.tableId);
        setSelectedSeatNumber(null);
      }
    };
    if (!v3.enabled) {
      setLoading(false);
      return false;
    }
    // Silent refresh may publish the new roster before its action lists.
    // Retain the visible roster, but fence writes for every refresh generation.
    setLoading(true);
    setRosterReady(false);
    try {
      const settled = await Promise.allSettled([
        v3.getTournamentTableRoster(tournament.id).then(roster => {
          // The authorized roster can render independently of action lists.
          // Keep loading/write fences until all scoped reads have settled.
          if (isCurrent() && roster.ok) {
            setTables(roster.data);
            setLoadError(null);
            setRosterReady(true);
            if (v3.fastBustEnabled) openVerifiedRoster(roster.data);
          }
          return roster;
        }),
        tournamentEnded ? Promise.resolve({ ok: true as const, data: [] }) : v3.getSeatableEntries(tournament.id),
        tournamentEnded ? Promise.resolve({ ok: true as const, data: [] }) : v3.getRestorableEntries(tournament.id),
        tournamentEnded ? Promise.resolve({ ok: true as const, data: [] }) : v3.getPendingTrackerMoves(tournament.id),
      ]);
      if (!isCurrent()) return false;
      const failed = (error: string) => ({ ok: false as const, error });
      const roster = settled[0].status === "fulfilled" ? settled[0].value : failed("V3_ROSTER_NETWORK_FAILED");
      const entries = settled[1].status === "fulfilled" ? settled[1].value : failed("V3_SEATABLE_NETWORK_FAILED");
      const restorable = settled[2].status === "fulfilled" ? settled[2].value : failed("V3_RESTORABLE_NETWORK_FAILED");
      const pending = settled[3].status === "fulfilled" ? settled[3].value : failed("V3_PENDING_MOVES_NETWORK_FAILED");
      if (roster.ok && !v3.fastBustEnabled) openVerifiedRoster(roster.data);
      if (roster.ok === false) {
        if (!silent) setTables([]);
        const message = `Không tải được danh sách bàn: ${v3ErrorMessage(roster.error)}`;
        setLoadError(message);
        if (!silent) toast.error(message);
      }
      setEntryReads({ scope: readScope, seat: entries.ok, restore: restorable.ok });
      setEntrySelection((selection) => {
        if (!selection) return null;
        const list = selection.kind === "seat" ? entries : restorable;
        return list.ok && list.data.some((entry) => entry.entryId === selection.entryId) ? selection : null;
      });
      setSeatableEntries(entries.ok ? entries.data : []);
      setRestorableEntries(restorable.ok ? restorable.data : []);
      if (pending.ok) setPendingMoves(pending.data);
      const secondaryFailures = [entries, restorable, pending].filter((result) => !result.ok);
      setSecondaryLoadError(secondaryFailures.length > 0
        ? "Danh sách bàn vẫn hiển thị, nhưng một số thao tác phụ chưa tải được. Hãy thử lại."
        : null);
      // A successful open already includes every read scheduled by the prior hint.
      // Keep the original deadline for slower reads, failures and newer hints.
      if (openingTable && roster.ok && !secondaryFailures.length && hintAtStart === liveHintEpoch.current) {
        clearCoveredHint.current?.();
      }
      return roster.ok;
    } catch {
      if (!isCurrent()) return false;
      if (!silent) {
        setTables([]);
        setSeatableEntries([]);
        setRestorableEntries([]);
        setPendingMoves([]);
      }
      setEntryReads(null);
      setEntrySelection(null);
      const message = "Không thể kết nối để tải dữ liệu bàn. Hãy kiểm tra mạng và thử lại.";
      setLoadError(message);
      if (!silent) toast.error(message);
      return false;
    } finally {
      if (isCurrent() && hintAtStart === liveHintEpoch.current) setLoading(false);
    }
  }, [readScope, tournament.id, tournamentEnded, v3]);

  useEffect(() => {
    void load();
    return () => { ++readSequence.current; };
  }, [load, refreshTrigger]);

  useEffect(() => {
    if (!actorId || !v3.enabled || tournamentEnded) return;
    let active = true, reading = false, queued = false, failures = 0, pollEpoch = 0;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const visible = () => document.visibilityState !== "hidden";
    const schedule = () => {
      if (!active || !visible() || debounce !== undefined) return;
      // Keep the first deadline: a busy stream must not postpone reads forever.
      debounce = setTimeout(() => { debounce = undefined; void refresh(); }, 200);
    };
    const refresh = async () => {
      if (!active || !visible()) { queued = true; return; }
      if (reading) { queued = true; return; }
      reading = true; queued = false;
      try { failures = await load(true) ? 0 : Math.min(failures + 1, 4); }
      finally { reading = false; if (active && queued) schedule(); }
    };
    refreshInBackground.current = refresh;
    clearCoveredHint.current = () => {
      if (reading || debounce === undefined) return;
      clearTimeout(debounce);
      debounce = undefined;
      queued = false;
    };
    const invalidate = () => {
      if (!active) return;
      // Keep writes fenced until a read covers the latest hint; allow same-scope display progress.
      ++liveHintEpoch.current; setLoading(true); queued = true; schedule();
    };
    const poll = () => {
      clearTimeout(fallback);
      const owned = ++pollEpoch;
      // A channel/system acknowledgement does not prove every required source
      // is published and SELECTable. Reconcile this staff screen through its
      // authorized RPCs until complete invalidation coverage is available.
      // Public spectator subscriptions keep their separate healthy cadence.
      const delay = Math.min(30_000, 2_000 * 2 ** failures);
      fallback = setTimeout(async () => {
        if (!active || owned !== pollEpoch) return;
        if (visible()) await refresh();
        if (active && owned === pollEpoch) poll();
      }, delay);
    };
    // Session/table CDC coverage is incomplete in production. The existing
    // component Broadcast can invalidate sooner; it supplies no staff data or
    // authority. Continue reading the scoped authorized RPCs and keep fallback
    // reconciliation for private tours, missing hints and offline connections.
    const publication = observePublicTournament(supabase, tournament.id, event => {
      if (event.reason === "changed" && event.components.some(component =>
        component === "tables" || component === "visibility" || component === "hand_visibility")) invalidate();
    });
    // Realtime rejects an entire join if one table filter is unavailable.
    // Isolate each filter while sharing the same debounced, scoped roster read.
    const subscribe = (table: string) => {
      const channel = supabase.channel(`floor-map-v3-${table}:${tournament.id}:${liveReadId}`)
        .on("postgres_changes", { event: "*", schema: "public", table, filter: `tournament_id=eq.${tournament.id}` }, invalidate);
      channel.on("system", {}, payload => {
        if (!active || payload.extension !== "postgres_changes" || payload.status !== "ok") return;
        invalidate(); poll();
      });
      channel.subscribe(status => {
        if (!active) return;
        // Re-read after joining/rejoining to close the initial read/subscribe gap.
        invalidate(); poll();
      });
      return channel;
    };
    // table_sessions is private to the server. The authorized roster read
    // reconciles session changes even when no table hint arrives.
    const channels = [
      "tournament_seats", "tournament_tables", "tournament_chip_counts", "tournament_entries",
    ].map(subscribe);
    const resume = () => { if (visible()) { invalidate(); poll(); } };
    const offline = () => { invalidate(); poll(); };
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", resume);
    poll();
    return () => {
      clearCoveredHint.current = null;
      refreshInBackground.current = null;
      active = false; clearTimeout(debounce); clearTimeout(fallback);
      publication.unsubscribe();
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", resume);
      for (const channel of channels) void supabase.removeChannel(channel);
    };
  }, [actorId, sessionEpoch, tournament.id, tournamentEnded, v3.enabled, load, liveReadId, supabase]);

  useEffect(() => {
    if (!hasPendingMove) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const refresh = refreshInBackground.current;
      if (refresh) void refresh();
      else void load(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [load, hasPendingMove]);

  useEffect(() => {
    if (!selectedTable) return;
    const current = selectedSeatNumber;
    if (current != null && (selectedTable.seats.some((seat) => seat.seatNumber === current)
      || selectedTable.seatLocks.some((lock) => lock.seatNumber === current)
      || emptySeatNumbers.includes(current))) return;
    setSelectedSeatNumber(null);
  }, [emptySeatNumbers, selectedSeatNumber, selectedTable]);

  useEffect(() => {
    setEntrySelection(null);
    setPendingFreeSitSeat(null);
    setPendingTableAction((action) => v3.fastBustEnabled && action === "close" ? action : null);
    setBreakPlan(null);
    setBreakPlanLoading(false);
    setBreakPlanError(null);
    setLockReason("Giữ ghế cho vận hành");
  }, [selectedSeatNumber, selectedTableId, selectedWriteScope, v3.fastBustEnabled]);

  useEffect(() => {
    if (pendingTableAction === "break" && pendingActionScope !== breakScope) {
      setPendingTableAction(null);
      setBreakPlan(null);
      setBreakPlanLoading(false);
    }
    if (v3.fastBustEnabled && pendingTableAction === "close" && !tableActionIsCurrent) {
      setPendingTableAction(null);
    }
  }, [pendingTableAction, pendingActionScope, breakScope, tableActionIsCurrent, v3.fastBustEnabled]);

  // Other people's operations may change the table revision while Floor confirms
  // this exact seat. Only a different seat/session/actor retires that intent.
  useEffect(() => { if (bustSeatChanged) setPendingBustSeat(null); }, [bustSeatChanged]);
  useEffect(() => { setPendingBustSeat(null); }, [selectedSeatNumber, selectedTableId, selectedSessionScope]);

  useEffect(() => {
    setMoveTarget(null); setMoveOpen(false); setRestoreTarget(null);
  }, [selectedSessionScope]);

  const selectedTableSessionId = selectedTable?.tableSessionId ?? null;
  const selectedTableControlMode = selectedTable?.controlMode ?? null;

  useEffect(() => { setModeOpen(false); }, [selectedTableSessionId, selectedTableControlMode]);


  const run = async (successMessage: string | ((data: Record<string, unknown>) => string), mutation: Mutation, backgroundRefresh = false): Promise<boolean> => {
    if (mutationBusy.current || tournamentEnded) return false;
    mutationBusy.current = true;
    setBusy(true);
    try {
      const result = await mutation();
      if (result.ok === false) {
        const message = v3ErrorMessage(result.error);
        setOperationError(message);
        toast.error(message);
        if (backgroundRefresh) void load(true);
        else await load();
        return false;
      }
      setOperationError(null);
      toast.success(typeof successMessage === "function" ? successMessage(result.data) : successMessage);
      onParticipationChanged?.();
      if (backgroundRefresh) void load(true);
      else await load();
      return true;
    } catch {
      const message = "Mất kết nối khi thao tác. Chưa xác nhận thay đổi; hãy tải lại để kiểm tra trạng thái bàn.";
      setOperationError(message);
      toast.error(message);
      if (backgroundRefresh) void load(true);
      else await load();
      return false;
    } finally {
      mutationBusy.current = false;
      setBusy(false);
    }
  };

  const selectedRosterSeats = useMemo(() => selectedTable?.seats.map((seat) => ({
    seatNumber: seat.seatNumber,
    playerName: seat.displayName,
    chipsLabel: formatStack(seat.chipCount),
    entryNumber: seat.entryNo,
    integrityStatus: seat.integrityStatus,
    playerId: seat.playerId,
  })) ?? [], [selectedTable]);

  const openRoster = useCallback((tableId: string) => {
    // The sheet may have been closed across a server-only mode transition.
    // Read once at entry; never require a failed write to discover new fences.
    if (currentReadScope.current !== readScope) return;
    // A background read can supersede this request; its verified snapshot
    // must still honor the current actor's latest table selection.
    pendingRosterOpen.current = { scope: readScope, tableId };
    void load(true);
  }, [load, readScope]);

  const tableIndex = useMemo(() => tables.map((table) => ({
    id: table.tournamentTableId,
    tableNumber: table.tableNumber,
    tableName: table.tableName,
    occupiedSeatNumbers: table.seats.map((seat) => seat.seatNumber),
    maxSeats: table.maxSeats,
    status: table.seats.length > 0 ? "running" as const : "open" as const,
    controlMode: table.controlMode,
  })), [tables]);

  const seatAction = (seat: FloorTableRosterSeat | undefined) => {
    if (!seat || !selectedTable) return null;
    if (seat.integrityStatus !== "valid" || !seat.entryId) {
      return (
        <section className="rounded-xl border border-destructive/35 bg-destructive/10 p-3" role="alert">
          <p className="font-semibold text-destructive">Cần sửa dữ liệu ghế {seat.seatNumber}</p>
          <p className="mt-1 text-sm text-muted-foreground">{seat.integrityStatus === "invalid_participation"
            ? v3.fastBustEnabled ? "Thông tin chưa khớp. Có thể xác nhận người chơi đã dừng chơi để loại hoặc giải phóng đúng ghế này."
              : "Dữ liệu người chơi, phiên bàn hoặc chip chưa khớp. Các thao tác chuyển, rời ghế và loại được khóa để tránh nhầm người."
            : v3.fastBustEnabled ? "Thiếu hồ sơ dự giải. Có thể giải phóng ghế này; hệ thống không tự tạo hồ sơ hay ghi một lượt bust mới."
              : "Đang có người trên server nhưng thiếu hồ sơ dự giải. Các thao tác chuyển, rời ghế và loại được khóa để tránh nhầm người."}</p>
          <p className="mt-2 break-all font-mono text-xs text-muted-foreground">Mã người chơi: {seat.playerId}</p>
          {v3.fastBustEnabled && <Button data-ops-action="floor.player.open_bust" className="mt-3 min-h-12 w-full" variant="destructive"
            disabled={busy || !actorId || !seat.seatId}
            onClick={() => { setPendingActionScope(selectedSessionScope); setPendingBustSeat(seat); }}>
            <UserRoundX className="mr-2 h-4 w-4" /> Loại / giải phóng ghế
          </Button>}
        </section>
      );
    }
    const trackerChipBlocked = !v3.fastBustEnabled && selectedTable.controlMode === "tracker" && seat.chipCount !== 0;
    const pendingForEntry = pendingMoves.find((move) => move.entryId === seat.entryId && move.status === "pending");
    const staleForEntry = pendingMoves.find((move) => move.entryId === seat.entryId && move.status === "stale");
    const pendingDestination = tables.find((table) => table.tournamentTableId === pendingForEntry?.destinationTournamentTableId);
    return (
      <section className="min-w-0 space-y-3 rounded-xl border border-border bg-card/55 p-3" aria-label="Thao tác người chơi">
        <div className="min-w-0">
          <p className="break-all text-sm font-semibold text-foreground">{seat.displayName}</p>
          <p className="text-xs text-muted-foreground">Ghế {seat.seatNumber} · Entry {seat.entryNo} · {formatStack(seat.chipCount)} chip</p>
        </div>
        {FEATURES.floorEntryArrivalV1 && actorId && seat.seatId && tournament.club_id &&
          <FloorSeatArrivalPanel moveOpen={moveOpen && moveTarget?.scope === selectedSessionScope && moveTarget.entryId === seat.entryId}
            actorId={actorId} clubId={tournament.club_id} client={v3} payload={{
            tournament_id:tournament.id,entry_id:seat.entryId,player_id:seat.playerId,tournament_table_id:selectedTable.tournamentTableId,
            table_session_id:selectedTable.tableSessionId,seat_id:seat.seatId,seat_number:seat.seatNumber,control_epoch:selectedTable.controlEpoch,
          }}/>}
        <div className="grid gap-2 sm:grid-cols-3">
          <Button data-ops-action="floor.player.open_move" className="min-h-12" disabled={!actorId || busy || Boolean(pendingForEntry)} aria-expanded={moveOpen && moveTarget?.scope === selectedSessionScope}
            onClick={() => { setMoveTarget({ scope: selectedSessionScope, entryId: seat.entryId, tableId: selectedTable.tournamentTableId,
              seatNumber: seat.seatNumber, playerName: seat.displayName }); setMoveOpen(true); }}>
            <ArrowRightLeft className="mr-2 h-4 w-4" /> Chuyển người
          </Button>
          {FEATURES.floorFreeSitV1 && (
            <Button data-ops-action="floor.player.open_free_sit" variant="outline" className="min-h-12" disabled={busy} onClick={() => { setPendingActionScope(selectedWriteScope); setPendingFreeSitSeat(seat); }}>
              <UserRoundMinus className="mr-2 h-4 w-4" /> Rời ghế
            </Button>
          )}
          <Button data-ops-action="floor.player.open_bust" variant="destructive" className="min-h-12" disabled={busy || trackerChipBlocked || (v3.fastBustEnabled && !seat.seatId)} onClick={() => { setPendingActionScope(v3.fastBustEnabled ? selectedSessionScope : selectedWriteScope); setPendingBustSeat(seat); }}>
            <UserRoundX className="mr-2 h-4 w-4" /> Loại khỏi giải
          </Button>
        </div>
        {pendingForEntry && (
          <div className="min-w-0 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm">
            <p className="font-medium">Chờ hết ván · Bàn {pendingDestination?.tableNumber ?? "—"} · Ghế {pendingForEntry.destinationSeatNumber}</p>
            <p className="mt-1 text-xs text-muted-foreground">Người chơi vẫn ở ghế hiện tại. Hệ thống sẽ chuyển sau ván Tracker.</p>
            <Button data-ops-action="floor.player.cancel_pending_move" variant="outline" className="mt-3 min-h-12 w-full" disabled={busy} onClick={() => void run((data) => data.status === "cancelled"
              ? "Đã hủy chuyển sau ván."
              : data.status === "applied" ? "Người chơi đã chuyển ghế trước khi hủy. Không có thao tác hủy mới."
                : "Yêu cầu chuyển đã hết hiệu lực. Không có thao tác hủy mới.",
            () => v3.cancelPendingTrackerMove(pendingForEntry.pendingMoveId))}>Hủy chuyển</Button>
          </div>
        )}
        {staleForEntry && !pendingForEntry && (
          <p role="status" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs">
            Yêu cầu chuyển trước không còn hợp lệ. Kiểm tra ghế hiện tại trước khi tạo yêu cầu mới.
            {staleForEntry.resolutionReason && <span className="mt-1 block break-words">Lý do: {staleForEntry.resolutionReason}</span>}
          </p>
        )}
        {trackerChipBlocked && (
          <p className="rounded-xl border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-100/90">
            Live Tracker chỉ cho loại khi chip đã về 0. Hãy hoàn tất chip ở Tracker rồi tải lại.
          </p>
        )}
      </section>
    );
  };

  if (!v3.enabled) {
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        Floor Table Control V3 chưa được mở cho môi trường này.
      </Card>
    );
  }

  if (tournamentEnded) return (
    <Card className="space-y-4 p-3 sm:p-4" data-testid="floor-table-map-v3" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Bàn của giải đã đóng</h2>
        <Button data-ops-action="floor.tables.refresh" size="sm" variant="outline" className="min-h-12" disabled={loading} onClick={() => void load()}>
          <RefreshCw className="mr-2 h-4 w-4" /> Làm mới
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">Giải đã kết thúc hoặc bị hủy. Chỉ xem trạng thái bàn; không mở bàn, xếp chỗ hoặc redraw.</p>
      {loadError && <p role="alert" className="text-sm text-destructive">{loadError}</p>}
      {loading ? <p role="status">Đang kiểm tra phiên bàn…</p> : loadError ? null : tables.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">Không còn phiên bàn đang hoạt động.</p>
      ) : <div className="space-y-3">
        <p role="alert" className="text-sm text-amber-300">Giải đã đóng nhưng còn {tables.length} phiên bàn đang hoạt động. Cần kiểm tra dữ liệu trước khi xử lý.</p>
        <ul className="space-y-2">{tables.map(table => <li key={table.tournamentTableId} className="break-words text-sm">
          Bàn {table.tableNumber} · {table.tableName} · {table.seats.length} người
        </li>)}</ul>
      </div>}
    </Card>
  );


  const trackerMapHref = `/tracker/hand-input?${new URLSearchParams({ tournament: tournament.id })}`;

  return (
    <Card className="space-y-4 p-3 sm:p-4" data-testid="floor-table-map-v3" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Bàn đang sử dụng</h2>
          <p className="mt-1 text-xs text-muted-foreground">Mỗi bàn hiển thị một phiên đang hoạt động của giải này.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {FEATURES.trackerHandInputConsole && tables.some((table) => table.controlMode === "tracker") && (
            <Button asChild data-ops-action="floor.tables.open_tracker_map" size="sm" variant="outline" className="min-h-12">
              <a href={trackerMapHref}><RadioTower className="mr-2 h-4 w-4" /> Bản đồ bàn Live Tracker</a>
            </Button>
          )}
          <Button data-ops-action="floor.tables.refresh" size="sm" variant="outline" className="min-h-12" disabled={loading || busy} onClick={() => void load()}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Làm mới</Button>
          <Button data-ops-action="floor.tables.open_table_dialog" size="sm" className="min-h-12" disabled={busy || tournamentEnded} onClick={() => setOpenTable(true)}><Plus className="mr-2 h-4 w-4" /> Mở bàn</Button>
          {FEATURES.floorRedrawSeatLockV1 && (
            <Button data-ops-action="floor.redraw.open" size="sm" variant="outline" className="min-h-12" disabled={busy || tournamentEnded || tables.length === 0} onClick={() => setRedrawOpen(true)}><Shuffle className="mr-2 h-4 w-4" /> Redraw</Button>
          )}
        </div>
      </div>

      {tournamentEnded && <p role="status" className="text-sm text-muted-foreground">Giải đã kết thúc hoặc đã hủy. Không thể mở bàn mới.</p>}

      {loadError && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>}
      {secondaryLoadError && <p role="status" className="rounded-xl border border-amber-400/35 bg-amber-400/10 p-3 text-sm text-amber-100">{secondaryLoadError}</p>}
      {operationError && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{operationError}</p>}

      {loading && tables.length === 0 ? (
        <div role="status" aria-live="polite" aria-busy="true" className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Đang tải danh sách bàn…</div>
      ) : tables.length === 0 ? (
        !loadError && <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{tournamentEnded ? "Không còn bàn đang hoạt động trong giải này." : "Chưa có bàn đang hoạt động. Chọn “Mở bàn” để lấy một bàn vật lý còn trống."}</div>
      ) : (
        <FloorTableRosterIndex tables={tableIndex} onOpen={openRoster} />
      )}

      <p className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-xs leading-5 text-amber-100/90">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        Live Tracker chỉ nhận thao tác khi đúng phiên bàn hiện tại. Floor không tự chuyển sang writer cũ nếu phiên đã thay đổi.
      </p>

      {actorId && moveTarget?.scope === selectedSessionScope && (
        <MovePlayerDialog actorId={actorId} open={moveOpen}
          onOpenChange={setMoveOpen} tournamentId={tournament.id} entryId={moveTarget.entryId}
          playerName={moveTarget.playerName} currentTournamentTableId={moveTarget.tableId}
          currentSeatNumber={moveTarget.seatNumber}
          onSeatVacated={() => {
            if (selectedSeat?.entryId === moveTarget.entryId && selectedSeat.seatNumber === moveTarget.seatNumber) {
              setSelectedSeatNumber(null);
            }
          }}
          onMoved={() => void load(true)} />
      )}
      {!tournamentEnded && <OpenTableDialog open={openTable} onOpenChange={setOpenTable} tournamentId={tournament.id} onDone={() => { onParticipationChanged?.(); void load(); }} />}
      {manualPlayerTarget && <AddPlayerDialog open={true} onOpenChange={(open) => { if (!open) setManualPlayerTarget(null); }}
          actorId={actorId} tournamentId={tournament.id} tournamentName={tournament.name} tournamentDate={null}
          tableTtId={manualPlayerTarget.tableId} tableSessionId={manualPlayerTarget.sessionId}
          expectedRevision={manualPlayerTable?.sessionRevision ?? null} expectedControlEpoch={manualPlayerTable?.controlEpoch ?? null}
          contextReady={!!manualPlayerTable && !loading && !loadError}
          maxSeats={manualPlayerTable?.maxSeats ?? 0} occupiedSeats={manualPlayerTable?.seats.map((s) => s.seatNumber) ?? []}
          lockedSeats={manualPlayerTable?.seatLocks.map((s) => s.seatNumber) ?? []} defaultSeatNumber={manualPlayerTarget.seat}
          onDone={() => { onParticipationChanged?.(); void load(true); }} />}
      <RestoreBustDialog actorId={actorId} tournamentId={tournament.id} target={restorableReady && restoreTarget?.scope === selectedSessionScope && restorableEntries.some((entry) => entry.entryId === restoreTarget.entryId) ? restoreTarget : null}
        onClose={() => setRestoreTarget(null)}
        onRestored={() => { setEntrySelection(null); onParticipationChanged?.(); toast.success("Đã khôi phục người chơi vào ghế."); void load(); }} />
      {FEATURES.floorRedrawSeatLockV1 && (
        <FloorRedrawWorkspaceV1
          actorId={sessionEpoch === undefined ? undefined : actorId ?? undefined}
          sessionEpoch={sessionEpoch}
          open={redrawOpen}
          onOpenChange={setRedrawOpen}
          tournamentId={tournament.id}
          tables={tables}
          client={v3}
          onApplied={async () => { await load(); }}
        />
      )}

      <Sheet open={selectedTable !== null} onOpenChange={(open) => {
        if (!open) { pendingRosterOpen.current = null; setSelectedTableId(null); }
      }}>
        <SheetContent
          side="right"
          closeLabel="Đóng danh sách bàn"
          closeButtonClassName="top-0"
          className="operations-typography h-[100dvh] w-full overflow-y-auto overscroll-contain pl-[max(1rem,calc(env(safe-area-inset-left)+0.5rem))] pr-[max(1rem,calc(env(safe-area-inset-right)+0.5rem))] pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-w-xl sm:p-6"
        >
          {selectedTable && (
            <>
              <SheetHeader className="pr-14 text-left">
                <SheetTitle>Bàn {selectedTable.tableNumber} · {selectedTable.seats.length}/{selectedTable.maxSeats}</SheetTitle>
                <SheetDescription className="sr-only">Danh sách ghế và thao tác của Bàn {selectedTable.tableNumber}</SheetDescription>
                <button
                  type="button"
                  data-ops-action="floor.tables.open_v3_control_mode"
                  className="inline-flex min-h-12 w-fit items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  aria-expanded={modeOpen}
                  aria-controls="floor-v3-mode-panel"
                  onClick={() => setModeOpen((open) => !open)}
                >
                  {selectedTable.controlMode === "tracker" ? <RadioTower className="h-4 w-4 text-sky-300" /> : <UsersRound className="h-4 w-4 text-emerald-300" />}
                  {selectedTable.controlMode === "tracker" ? "Live Tracker" : "Manual Floor"}
                  <span className="text-muted-foreground">· Đổi chế độ</span>
                </button>
                {FEATURES.trackerHandInputConsole && selectedTable.controlMode === "tracker" && (
                  <Button asChild data-ops-action="floor.tables.open_tracker_table" className="min-h-12 w-full sm:w-fit">
                    <a href={`${trackerMapHref}&${new URLSearchParams({ table: selectedTable.gameTableId })}`}>
                      <RadioTower className="mr-2 h-4 w-4" /> Vào Live Tracker
                    </a>
                  </Button>
                )}
                <details className="w-fit text-left text-xs text-muted-foreground">
                  <summary className="min-h-12 cursor-pointer content-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">Thông tin phiên bàn</summary>
                  <p className="font-mono">Revision {selectedTable.sessionRevision} · epoch {selectedTable.controlEpoch}</p>
                </details>
              </SheetHeader>
              <div className="mt-5 space-y-4">
                <FloorTableControlModeControl actorId={actorId}
                  key={JSON.stringify([actorId, tournament.id, selectedTable.tournamentTableId, selectedTable.tableSessionId])}
                  tournamentId={tournament.id}
                  table={{
                    tt_id: selectedTable.tournamentTableId, table_name: selectedTable.tableName,
                    table_session_id: selectedTable.tableSessionId,
                    floor_control_mode: selectedTable.controlMode,
                    floor_control_revision: selectedTable.sessionRevision,
                    control_epoch: selectedTable.controlEpoch,
                  }}
                  expanded={modeOpen}
                  disabledReason={busy || loading || loadError ? (loadError ?? "Đang xác minh dữ liệu bàn.") : null}
                  onChanged={() => load(true)}
                />

                <div className="space-y-4">
                  {selectedSeat ? seatAction(selectedSeat) : selectedSeatNumber != null && selectedSeatLock ? (
                    <section className="space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3">
                      <div className="flex items-start gap-2">
                        <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-amber-100">Ghế {selectedSeatNumber} đang khóa</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{selectedSeatLock.reason}</p>
                        </div>
                      </div>
                      <Button
                        data-ops-action="floor.seat.unlock"
                        variant="outline"
                        className="min-h-12 w-full"
                        disabled={busy}
                        onClick={() => void run("Đã mở khóa ghế.", () => v3.setSeatLock({
                          tournamentTableId: selectedTable.tournamentTableId,
                          seatNumber: selectedSeatNumber,
                          locked: false,
                          reason: "operator_unlock",
                          expectedRevision: selectedTable.sessionRevision,
                          requestId: crypto.randomUUID(),
                        }))}
                      >
                        <UnlockKeyhole className="mr-2 h-4 w-4" /> Mở khóa ghế
                      </Button>
                    </section>
                  ) : selectedSeatNumber != null && (
                    <section className="space-y-3 rounded-xl border border-border bg-card/55 p-3">
                      <p className="text-sm font-semibold">Ghế {selectedSeatNumber} đang trống</p>
                      <Button data-ops-action="floor.tables.open_add_player" variant="outline" className="min-h-12 w-full" disabled={busy || loading || !!loadError || !actorId}
                        onClick={() => setManualPlayerTarget({ tableId: selectedTable.tournamentTableId, sessionId: selectedTable.tableSessionId, seat: selectedSeatNumber })}>
                        <Plus className="mr-2 h-4 w-4" /> Thêm người mới
                      </Button>
                      <p className="text-xs text-muted-foreground">Danh sách chỉ gồm entry hợp lệ của giải. Chọn “Đã loại” để khôi phục.</p>
                      <FloorEntryPicker
                        availability={{
                          seat: seatableReady ? "ready" : loading ? "loading" : "failed",
                          restore: restorableReady ? "ready" : loading ? "loading" : "failed",
                        }}
                        onRetry={() => void load()}
                        seatableEntries={seatableEntries}
                        restorableEntries={restorableEntries}
                        value={entrySelection}
                        onChange={setEntrySelection}
                      />
                      {FEATURES.floorRedrawSeatLockV1 && (
                        <div className="space-y-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
                          <label className="grid gap-1 text-xs text-muted-foreground">
                            Lý do khóa ghế
                            <input
                              value={lockReason}
                              maxLength={200}
                              onChange={(event) => setLockReason(event.target.value)}
                              className="h-12 rounded-xl border border-white/10 bg-background px-3 text-base text-foreground"
                            />
                          </label>
                          <Button
                            data-ops-action="floor.seat.lock"
                            variant="outline"
                            className="min-h-12 w-full border-amber-400/30 text-amber-200"
                            disabled={busy || lockReason.trim().length < 2}
                            onClick={() => void run("Đã khóa ghế.", () => v3.setSeatLock({
                              tournamentTableId: selectedTable.tournamentTableId,
                              seatNumber: selectedSeatNumber,
                              locked: true,
                              reason: lockReason.trim(),
                              expectedRevision: selectedTable.sessionRevision,
                              requestId: crypto.randomUUID(),
                            }))}
                          >
                            <LockKeyhole className="mr-2 h-4 w-4" /> Khóa ghế này
                          </Button>
                        </div>
                      )}
                      {entrySelection?.kind === "restore" ? (
                        <Button
                          data-ops-action="floor.players.restore"
                          className="min-h-12 w-full"
                          disabled={busy || !entryReady}
                          onClick={() => setRestoreTarget({
                            scope: selectedSessionScope,
                            entryId: entrySelection.entryId,
                            name: restorableEntries.find((entry) => entry.entryId === entrySelection.entryId)?.displayName ?? "Người chơi",
                            destination: { tableId: selectedTable.tournamentTableId, seatNumber: selectedSeatNumber },
                          })}
                        >
                          <RotateCcw className="mr-2 h-4 w-4" /> Khôi phục vào ghế này
                        </Button>
                      ) : (
                        <Button
                          data-ops-action="floor.tables.add_player"
                          className="min-h-12 w-full"
                          disabled={busy || !entryReady}
                          onClick={() => {
                            if (!entrySelection || !entryReady) return;
                            void run("Đã thêm người vào ghế.", () => v3.assignEntryToSeat({
                              entryId: entrySelection.entryId,
                              tournamentTableId: selectedTable.tournamentTableId,
                              seatNumber: selectedSeatNumber,
                              expectedRevision: selectedTable.sessionRevision,
                              requestId: crypto.randomUUID(),
                            })).then((ok) => { if (ok) setEntrySelection(null); });
                          }}
                        >
                          <Plus className="mr-2 h-4 w-4" /> Thêm vào ghế này
                        </Button>
                      )}
                    </section>
                  )}
                </div>

                <FloorSeatRoster
                  onDataIssueSeatTap={v3.fastBustEnabled ? setSelectedSeatNumber : undefined}
                  seats={selectedRosterSeats}
                  maxSeats={selectedTable.maxSeats}
                  seatLocks={selectedTable.seatLocks}
                  onSeatTap={(seatNumber) => setSelectedSeatNumber(seatNumber)}
                  onEmptySeatTap={(seatNumber) => setSelectedSeatNumber(seatNumber)}
                  onLockedSeatTap={FEATURES.floorRedrawSeatLockV1 ? (seatNumber) => setSelectedSeatNumber(seatNumber) : undefined}
                />

                <section className="grid gap-2 sm:grid-cols-2">
                  <Button data-ops-action="floor.tables.open_close_table" variant="outline" className="min-h-12" disabled={busy || !closeRosterReady || selectedTable.seats.length !== 0} onClick={() => { setPendingActionScope(v3.fastBustEnabled ? selectedSessionScope : selectedWriteScope); setPendingTableAction("close"); }}>Đóng bàn trống</Button>
                  <Button
                    data-ops-action="floor.tables.open_break_v3"
                    variant="outline"
                    className="min-h-12"
                    disabled={busy || breakPlanLoading || selectedTable.seats.length === 0}
                    onClick={async () => {
                      const planScope = breakScope;
                      setPendingActionScope(planScope);
                      setPendingTableAction("break");
                      setBreakPlan(null);
                      setBreakPlanError(null);
                      if (!v3.redrawSeatLockEnabled) return;
                      setBreakPlanLoading(true);
                      try {
                        const plan = await v3.planBreakTable({
                          tournamentTableId: selectedTable.tournamentTableId,
                          expectedRevision: selectedTable.sessionRevision,
                          drawMode: "fill_lowest_table",
                        });
                        if (breakScopeRef.current !== planScope) return;
                        if (plan.ok === true) setBreakPlan(plan.data);
                        else setBreakPlanError(v3ErrorMessage(plan.error));
                      } catch {
                        if (breakScopeRef.current === planScope) setBreakPlanError("Mất kết nối khi lập phương án chuyển. Chưa có thay đổi nào được ghi.");
                      } finally {
                        if (breakScopeRef.current === planScope) setBreakPlanLoading(false);
                      }
                    }}
                  >Đóng & chuyển người</Button>
                </section>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={pendingFreeSitSeat !== null && actionIsCurrent} onOpenChange={(open) => { if (!open) setPendingFreeSitSeat(null); }}>
        <AlertDialogContent className="operations-typography box-border max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-xl p-4 sm:p-6">
          <AlertDialogHeader>
            <AlertDialogTitle>Cho người chơi rời ghế?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="min-w-0 space-y-3 text-left text-sm">
                <p>Người chơi vẫn trong giải, giữ nguyên chip và trở về danh sách chờ xếp ghế.</p>
                {selectedTable && pendingFreeSitSeat && (
                  <dl className="min-w-0 space-y-2 rounded-lg border border-border bg-card/55 p-3 text-sm text-foreground">
                    <div><dt className="text-xs text-muted-foreground">Người chơi</dt><dd className="break-all font-semibold">{pendingFreeSitSeat.displayName}</dd></div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1"><div><dt className="text-xs text-muted-foreground">Vị trí</dt><dd>Bàn {selectedTable.tableNumber} · Ghế {pendingFreeSitSeat.seatNumber}</dd></div><div><dt className="text-xs text-muted-foreground">Entry</dt><dd>{pendingFreeSitSeat.entryNo}</dd></div><div><dt className="text-xs text-muted-foreground">Chip giữ lại</dt><dd>{formatStack(pendingFreeSitSeat.chipCount)}</dd></div></div>
                  </dl>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-ops-action="floor.player.cancel_free_sit" className="min-h-12">Giữ ghế</AlertDialogCancel>
            <AlertDialogAction
              data-ops-action="floor.player.free_sit"
              className="min-h-12"
              disabled={busy || !selectedTable || !pendingFreeSitSeat}
              onClick={async (event) => {
                event.preventDefault();
                if (!actionIsCurrent || !selectedTable || !pendingFreeSitSeat) return;
                const seat = pendingFreeSitSeat;
                const ok = await run("Đã cho người chơi rời ghế; chip được giữ nguyên.", () => v3.freeSitPlayer({
                  entryId: seat.entryId,
                  expectedRevision: selectedTable.sessionRevision,
                  expectedControlEpoch: selectedTable.controlEpoch,
                  expectedChipCount: seat.chipCount,
                  requestId: crypto.randomUUID(),
                  reason: "floor_v3_operator_free_sit",
                }));
                if (ok) setPendingFreeSitSeat(null);
              }}
            >
              Xác nhận rời ghế
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingBustSeat !== null && bustScopeIsCurrent} onOpenChange={(open) => { if (!open) setPendingBustSeat(null); }}>
        <AlertDialogContent className="operations-typography box-border max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-xl p-4 sm:p-6">
          <AlertDialogHeader>
            <AlertDialogTitle>Loại người chơi khỏi giải?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="min-w-0 space-y-3 text-left text-sm">
                <p>{v3.fastBustEnabled
                  ? "Xác nhận người chơi đã dừng chơi. Hồ sơ hợp lệ được ghi nhận đã loại; ghế lỗi chỉ được giải phóng, không tạo hồ sơ hay trả thưởng."
                  : "Người chơi sẽ rời bàn và được ghi nhận đã bị loại. Không trả thưởng ở bước này."}</p>
                {selectedTable && pendingBustSeat && (
                  <dl className="min-w-0 space-y-2 rounded-lg border border-border bg-card/55 p-3 text-sm text-foreground">
                    <div><dt className="text-xs text-muted-foreground">Người chơi</dt><dd className="break-all font-semibold">{pendingBustSeat.displayName}</dd></div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1"><div><dt className="text-xs text-muted-foreground">Vị trí</dt><dd>Bàn {selectedTable.tableNumber} · Ghế {pendingBustSeat.seatNumber}</dd></div><div><dt className="text-xs text-muted-foreground">Entry</dt><dd>{pendingBustSeat.entryNo}</dd></div><div><dt className="text-xs text-muted-foreground">Chip</dt><dd>{formatStack(pendingBustSeat.chipCount)}</dd></div></div>
                  </dl>
                )}
                {(selectedTable?.controlMode === "manual" || v3.fastBustEnabled) && (pendingBustSeat?.chipCount ?? 0) > 0 && (
                  <p className="rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 text-amber-100/90">Người chơi còn chip. Vui lòng kiểm tra trước khi loại.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-ops-action="floor.player.cancel_bust" className="min-h-12">Giữ người chơi</AlertDialogCancel>
            <AlertDialogAction
              data-ops-action="floor.player.bust"
              aria-busy={busy}
              className="min-h-12 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy || !bustActionIsCurrent || !selectedTable || !pendingBustSeat}
              onClick={async (event) => {
                event.preventDefault();
                if (!bustActionIsCurrent || !selectedTable || !pendingBustSeat) return;
                const seat = pendingBustSeat;
                if (v3.fastBustEnabled) {
                  if (!seat.seatId) return;
                  const table = selectedTable, scope = readScope;
                  const intentKey = JSON.stringify([scope, table.tournamentTableId, table.tableSessionId,
                    table.controlEpoch, seat.seatId, seat.playerId, seat.seatNumber, seat.seatEntryId ?? null]);
                  let requestId = bustRequests.current.get(intentKey);
                  if (!requestId) { requestId = crypto.randomUUID(); bustRequests.current.set(intentKey, requestId); }
                  const ownedRequestId = requestId;
                  const ok = await run(data => data.outcome === "orphan_seat_released"
                    ? "Đã giải phóng ghế lỗi. Không ghi thêm lượt bust." : "Đã loại người chơi khỏi giải.", async () => {
                    const result = await v3.bustSeatExact({ tournamentId: tournament.id,
                      tournamentTableId: table.tournamentTableId, tableSessionId: table.tableSessionId,
                      seatId: seat.seatId!, playerId: seat.playerId, seatNumber: seat.seatNumber,
                      seatEntryId: seat.seatEntryId ?? null, expectedControlEpoch: table.controlEpoch,
                      requestId: ownedRequestId, reason: "floor_confirmed_player_out" });
                    if (result.ok && currentReadScope.current === scope) setTables(current => current.map(row =>
                      row.tournamentTableId === table.tournamentTableId && row.tableSessionId === table.tableSessionId
                        ? { ...row, seats: row.seats.filter(value => value.seatId !== seat.seatId) } : row));
                    return result;
                  }, true);
                  if (ok) setPendingBustSeat(null);
                  return;
                }
                if (!seat.entryId) return;
                const ok = await run("Đã loại người chơi khỏi giải.", () => v3.bustPlayer({
                  entryId: seat.entryId,
                  expectedRevision: selectedTable.sessionRevision,
                  expectedControlEpoch: selectedTable.controlEpoch,
                  expectedChipCount: seat.chipCount,
                  requestId: crypto.randomUUID(),
                  reason: "floor_v3_operator_bust",
                }));
                if (ok) setPendingBustSeat(null);
              }}
            >
              {busy ? "Đang xử lý…" : "Xác nhận loại"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingTableAction !== null && tableActionIsCurrent} onOpenChange={(open) => { if (!open) setPendingTableAction(null); }}>
        <AlertDialogContent className="operations-typography box-border max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-xl p-4 sm:p-6">
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingTableAction === "break" ? "Đóng và chuyển toàn bộ người chơi?" : "Đóng bàn trống?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingTableAction === "break"
                ? `Kiểm tra vị trí mới của từng người trước khi xác nhận.`
                : `Đóng Bàn ${selectedTable?.tableNumber ?? ""} để giải khác có thể sử dụng?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingTableAction === "break" && (
            <div className="min-w-0 space-y-2" aria-live="polite">
              {v3.redrawSeatLockEnabled ? (
                <>
                  {breakPlanLoading && <p className="text-sm text-muted-foreground">Đang lập phương án chuyển…</p>}
                  {breakPlan && (
                    <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                      <p className="font-medium">{tables.length} bàn đang mở · {tables.reduce((count, table) => count + table.seats.length, 0)} người đã có ghế</p>
                      {breakPlan.complete && tables.length > 1 && (
                        <p>Dự kiến còn {tables.length - 1} bàn sau khi chuyển hết người và đóng bàn {selectedTable?.tableNumber}.</p>
                      )}
                      {selectedTable?.activeDealerAssignmentId && (
                        <p className="text-muted-foreground">Dealer vẫn ở bàn cho đến khi hệ thống xác nhận bàn đã đóng.</p>
                      )}
                    </div>
                  )}
                  {breakPlan?.moves.map((move) => (
                    <div key={move.entryId} className="grid min-w-0 grid-cols-[1fr_auto] gap-3 rounded-lg border border-border p-3 text-sm">
                      <span className="min-w-0 truncate">{move.playerName} · Ghế {move.sourceSeatNumber}</span>
                      <span className="text-right font-medium">Bàn {move.destinationTableNumber} · Ghế {move.destinationSeatNumber}<br/><small className="text-muted-foreground">{move.transferMode === "after_current_hand" ? "Chuyển sau ván" : "Chuyển ngay"}</small></span>
                    </div>
                  ))}
                  {breakPlanError && <p role="alert" className="text-sm text-destructive">{breakPlanError}</p>}
                  {breakPlan?.blockers?.map((blocker) => (
                    <p key={`${blocker.sourceSeatNumber}:${blocker.reason}`} role="alert" className="text-sm text-destructive">
                      {blocker.playerName} · Ghế {blocker.sourceSeatNumber}: {blocker.reason === "missing_entry" ? "Chưa xác định lượt đăng ký. Cần sửa dữ liệu trước khi chuyển." : "Chưa có ghế đích phù hợp; kiểm tra sức chứa, ghế khóa và chuyển ghế đang chờ."}
                    </p>
                  ))}
                  {breakPlan && !breakPlan.complete && <p role="alert" className="text-sm text-destructive">Chưa có phương án đầy đủ. Bàn sẽ không bị đóng.</p>}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Hệ thống sẽ kiểm tra sức chứa và chuyển người trước khi đóng bàn.</p>
              )}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel data-ops-action="floor.tables.cancel_close_table" className="min-h-12">Huỷ</AlertDialogCancel>
            {pendingTableAction === "break" ? (
              <AlertDialogAction
                data-ops-action="floor.tables.break_v3"
                className="min-h-12"
                disabled={busy || !selectedTable || (v3.redrawSeatLockEnabled && !breakPlan?.complete)}
                 onClick={async (event) => {
                   event.preventDefault();
                   if (!tableActionIsCurrent || !selectedTable) return;
                   const ok = await run((data) => data.break_pending === true
                     ? "Đã lưu yêu cầu chuyển người. Bàn còn mở đến khi các lượt chuyển hoàn tất."
                     : "Đã đóng và chuyển người chơi.", async () => {
                     const result = await v3.breakTournamentTable({
                     tournamentTableId: selectedTable.tournamentTableId,
                     expectedRevision: selectedTable.sessionRevision,
                     requestId: crypto.randomUUID(),
                     drawMode: "fill_lowest_table",
                     planHash: breakPlan?.planHash,
                     });
                     if (result.ok === false || !v3.redrawSeatLockEnabled) return result;
                     const receipt = parseCanonicalCloseResult(result.data, {
                       tournamentTableId: selectedTable.tournamentTableId,
                       tableSessionId: selectedTable.tableSessionId,
                       activeSeatCount: selectedTable.seats.length,
                     });
                     return receipt.kind === "error" ? { ok: false as const, error: receipt.code } : result;
                   });
                   if (ok) setPendingTableAction(null);
                 }}
              >
                Xác nhận đóng & chuyển
              </AlertDialogAction>
            ) : (
              <AlertDialogAction
                data-ops-action="floor.tables.close_table"
                className="min-h-12"
                disabled={busy || !selectedTable || !closeRosterReady}
                 onClick={async (event) => {
                   event.preventDefault();
                   if (!tableActionIsCurrent || !closeRosterReady || !selectedTable) return;
                   const ok = await run("Đã đóng bàn và giải phóng bàn vật lý.", async () => {
                     const result = await v3.closeTournamentTable({
                     tournamentTableId: selectedTable.tournamentTableId,
                     expectedRevision: selectedTable.sessionRevision,
                     requestId: crypto.randomUUID(),
                     });
                     if (result.ok === false) return result;
                     const receipt = parseCanonicalCloseResult(result.data, {
                       tournamentTableId: selectedTable.tournamentTableId,
                       tableSessionId: selectedTable.tableSessionId,
                       activeSeatCount: 0,
                     });
                     return receipt.kind === "closed" ? result
                       : { ok: false as const, error: receipt.kind === "error" ? receipt.code : "invalid_response" };
                   });
                   if (ok) setPendingTableAction(null);
                 }}
              >
                Xác nhận đóng bàn
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
