// Controller hook for the STANDALONE operator console (`/tracker/hand-input`).
//
// Extracted from the former HandInputPanel's engine orchestration: the console is
// mounted only when `FEATURES.trackerEngineMode` is on (the page gates it), so the
// manual-mode branches (advisory nextToAct, manual bet sizing, manual board/street
// jump) are dropped here — the engine path is unconditional. The current
// HandInputConsole is shared by the embedded tab and full-screen page.
// Pure libraries/payload builders are shared; manual Finish adds exact
// intent/receipt fencing rather than calling the legacy bare writer.
//
// URL keys are DISTINCT from the panel's `hiTable`: `table` is the authoritative
// resume key; `hand`/`street`/`actor` are write-only mirrors (never read back, so
// no resume loops) for the mockup's refresh-safe context.

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Card } from "@/components/shared/CardSlotPicker";
import { getBlindSlotSeatPositions } from "@/lib/tournament/button";
import { nextButtonFromBlindLineage } from "@/lib/tournament/deadButton";
import { readBlindLineageState, readHandBlindLevel, type RecordedBlindLineage } from "@/lib/tournament/readBlindLineage";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import { trackerUndoReceiptMatches } from "@/lib/trackerUndoReceipt";
import {
  replayActions,
  deriveResumeStreet,
  nextActionOrderFrom,
  readResumeCards,
  type ResumeActionRow,
} from "./resumeHand";
import {resumeUndo} from "./resumeUndo";
import { computePotBreakdown, contributionsFromActions, toSidePotsJson } from "@/lib/tracker-poker/potEngine";
import { actorView } from "@/lib/tracker-poker/handFlow";
import {
  actorToAct,
  isRoundComplete,
  betToAdded,
  foldWinner,
  settleFoldWin,
  settleSelectedWinners,
  blindSeats,
  firstPreflopActor,
  snapshotBlindLevel,
  hasLevelChangedDuringHand,
  isRunout,
  showdownRevealOrder,
  type EngineState,
  type BlindLevelSnapshot,
  type ClockLevel,
} from "@/lib/tracker-poker/trackerEngine";
import { FEATURES } from "@/lib/featureFlags";
import { settleShowdown, type ShowdownLayerResult } from "@/lib/tracker-poker/trackerShowdown";
import { computeRankShifts } from "@/lib/tracker-poker/rankShift";
import { clearBettingState, survivorsAfterHand } from "./postHand";
import {
  deriveTrackerWorkflowState,
  isActionState,
  isBoardEntryState,
  boardEntryStreet,
  REQUIRED_BOARD_COUNT,
} from "./trackerWorkflow";
import type { RailSeat } from "./SeatRail";
import type { InputTableLoadState, InputTableSummary } from "./InputTableMap";
import { resolveTournamentTableId, type TournamentTableIdentityRow } from "./tableIdentity";
import { formatActionLabel } from "./format";
import { friendlyValidationError } from "./validationMessages";
import {
  buildNextHandNumberRequest,
  classifyActionWriteFailure,
  createActionWriteGuard,
  createTableLoadGuard,
  isConfirmedActionWrite,
  isConfirmedRosterWrite,
  resolveTableHandIdentity,
  type TableLoadToken,
} from "./trackerAsyncGuards";
import { createSingleFlightGuard } from "@/lib/singleFlight";
import { isManualFinishIntent, manualFinishReceiptMatches, manualFinishDraftMatches,
  readManualFinishJournal, listManualFinishJournals, persistManualFinishJournal, settleManualFinishJournal, adoptManualFinishJournals,
  manualFinishCancellationMatches, type ManualFinishIntent } from "@/lib/trackerManualFinish";
import { canonicalVoiceJson } from "@/lib/trackerVoice/canonicalRequest";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { fingerprintManualCards, normalizeManualCards, parseManualCardIntent, isConfirmedManualCardProof,
  type ManualCardPendingIntent } from "./manualCardIntent";
import type { SyncPhase } from "./ViewerSyncStatus";
import type { User } from "@supabase/supabase-js";
import {
  buildStartHandBody,
  buildRecordActionBody,
  buildUpdateCommunityCardsBody,
  buildShowHoleCardsBody,
  buildRecordHandBody,
  buildVoidHandBody,
  buildDeleteLastActionBody,
  readEdgeError,
  type EdgePlayer,
} from "./handInputEdge";
import {
  ROLLBACK_CLEAR_FROM,
  ROLLBACK_STREET_LABELS,
  nextRollbackStep,
  planStreetRollback,
  rollbackTargetFrom,
  type StreetRollbackState,
} from "./streetRollback";
import {
  ACTION_SOUND_KINDS,
  playTrackerSound,
  playTrackerSoundOnce,
} from "@/lib/trackerSound";
import type { PokerLiveSound } from "@/lib/pokerLiveSound";
import { ensureRecordedHandDisplayOutcome } from "@/lib/tracker-poker/recordedHandDisplayOutcome";
import type {
  VoiceActionMetadata,
  VoiceActionProposal,
  VoiceBoardCommitReceipt,
  VoiceFinishCommitReceipt,
  VoiceHoleCardsCommitReceipt,
} from "@/lib/trackerVoice";
import { resolveHandLockActorId, resolveHandLockClaim } from "./handLockClaim";

type Street = "preflop" | "flop" | "turn" | "river" | "showdown";

export interface PlayerState {
  player_id: string;
  entry_number: number;
  seat_number: number;
  display_name: string;
  starting_stack: number;
  current_stack: number;
  is_active: boolean;
  position: string;
  current_bet: number;
  total_bet: number;
  is_folded: boolean;
  is_all_in: boolean;
  avatar_url?: string | null;
}

export interface ActionRecord {
  street: Street;
  player_id: string;
  display_name: string;
  seat_number: number;
  action_type: string;
  amount: number;
  action_order: number;
}

const STREET_ORDER: Street[] = ["preflop", "flop", "turn", "river", "showdown"];
const LINEAGE_READ_UNAVAILABLE = "Không tải được trạng thái bàn hoặc lịch sử blind. Hãy tải lại bàn trước khi bắt đầu hand tiếp theo.";

const STREET_LABELS: Record<Street, string> = {
  preflop: "Preflop",
  flop: "Flop",
  turn: "Turn",
  river: "River",
  showdown: "Showdown",
};

const STREET_LABELS_EXPORT = STREET_LABELS;
export { STREET_LABELS_EXPORT as STANDALONE_STREET_LABELS };

// trackerMultiTable: map one get_tracker_table_locks row → the InputTableSummary lock
// fields. Shared by the initial load AND the periodic refresh so the two never drift.
function lockFieldsFrom(lock: any) {
  const ageSec = lock?.heartbeat_age_seconds;
  return {
    lockHandId: lock?.hand_id ?? null,
    lockedByName: lock?.locked_by_name ?? null,
    lockedByOther: !!lock && !lock.is_self && lock.locked_by_user_id != null,
    lockAgeMin: typeof ageSec === "number" ? Math.floor(ageSec / 60) : null,
    lockStale: !!lock?.is_stale,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

export function useStandaloneHandInput(tournamentId: string) {
  const clubPortraitsEnabled = import.meta.env.VITE_CLUB_PLAYER_PORTRAITS === "true";
  const rosterSnapshotRpc = clubPortraitsEnabled
    ? "get_tracker_roster_with_portraits_v1" : "get_tracker_roster_snapshot_v2";
  const [tableId, setTableId] = useState("");
  const [tableName, setTableName] = useState("");
  const [handNumber, setHandNumber] = useState<number | "">("");
  const [availableTables, setAvailableTables] = useState<InputTableSummary[]>([]);
  const [tableLoadState, setTableLoadState] = useState<InputTableLoadState>("loading");
  const [tableLoadError, setTableLoadError] = useState<string | null>(null);
  const [tableReloadAttempt, setTableReloadAttempt] = useState(0);
  const [tableSelectionNotice, setTableSelectionNotice] = useState<string | null>(null);
  const [tableContextRead,setTableContextRead]=useState<{scope:string;state:'loading'|'ready'|'error'}|null>(null);
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [currentStreet, setCurrentStreet] = useState<Street>("preflop");
  const [actions, setActions] = useState<ActionRecord[]>([]);
  const [communityCards, setCommunityCards] = useState<(Card | null)[]>([null, null, null, null, null]);
  const [betAmount, setBetAmount] = useState("");
  const [buttonSeat, setButtonSeat] = useState<number>(1);
  const [buttonConfirmed, setButtonConfirmed] = useState(false);
  // Preceding hand blind positions drive only the next-hand suggestion.
  const [maxSeats, setMaxSeats] = useState<number>(9);
  const [lastBlindLineage, setLastBlindLineage] = useState<RecordedBlindLineage | null>(null);
  const [blindLineageUnavailable, setBlindLineageUnavailable] = useState(true);
  const [buttonOverridden, setButtonOverridden] = useState(false);
  const [selectedWinners, setSelectedWinners] = useState<string[]>([]);
  const [muckedPlayerIds, setMuckedPlayerIds] = useState<Set<string>>(new Set());
  const [showdownLayers, setShowdownLayers] = useState<ShowdownLayerResult[]>([]);
  // P2-2: the operator has flipped hole cards for an all-in runout this hand.
  const [revealDone, setRevealDone] = useState(false);
  // UAT wave 2 (P1 undo rule): hole cards were actually BROADCAST (persisted) this
  // hand — an undo then preserves revealDone; a never-broadcast reveal/skip is
  // cleared when the restored snapshot is no longer a runout.
  const holeCardsBroadcastRef = useRef(false);
  const [blindLevelSnapshot, setBlindLevelSnapshot] = useState<BlindLevelSnapshot | null>(null);
  const [blindLevelCanonical, setBlindLevelCanonical] = useState(false);
  const [blindsConfirmedLocal, setBlindsConfirmedLocal] = useState(false);
  // P2-3: operator marks this hand as having a dead small blind (no SB posted).
  const [deadSb, setDeadSb] = useState(false);
  const [resumedBlindSlots,setResumedBlindSlots]=useState<{
    handId:string;sbSeat:number|null;bbSeat:number;deadSb:boolean;
  }|null>(null);
  const [sbAmount, setSbAmount] = useState(0);
  const [bbAmount, setBbAmount] = useState(0);
  const [liveLevelNumber, setLiveLevelNumber] = useState<number | null>(null);
  const liveClockReadSequence=useRef(0);
  // A1 (trackerBlindAutoSeed): the FULL live level from the 25s poll (amounts, not just
  // the number) so the stale-level banner can show next-hand SB/BB, + when the blind
  // snapshot was fetched (provenance shown in BlindSetupPanel). Both are inert extra
  // state unless the flag-gated UI consumes them.
  const [liveLevel, setLiveLevel] = useState<ClockLevel | null>(null);
  const [blindFetchedAt, setBlindFetchedAt] = useState<Date | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [syncBlocked, setActionSyncBlocked] = useState(false);
  const [syncPhase, setSyncPhase] = useState<SyncPhase>("idle");
  const [syncLabel, setSyncLabel] = useState<string | null>(null);
  const [handId, setHandId] = useState<string | null>(null);
  const [handStarted, setHandStarted] = useState(false);
  const [nextActionOrder, setNextActionOrder] = useState(1);
  const [lastHandId, setLastHandId] = useState<string | null>(null);
  const [endingStacks, setEndingStacks] = useState<Record<string, number>>({});
  const [endingStacksManuallyEdited, setEndingStacksManuallyEdited] = useState(false);
  const [handoffLost,lose]=useState("");
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [playerHoleCards, setPlayerHoleCards] = useState<Record<string, (Card | null)[]>>({});
  const holeCardsDraftSignature = JSON.stringify(Object.entries(playerHoleCards).sort(([a], [b]) => a.localeCompare(b)));
  const holeCardsDraftSignatureRef = useRef(holeCardsDraftSignature);
  holeCardsDraftSignatureRef.current = holeCardsDraftSignature;
  const [orphanHand, setOrphanHand] = useState<{ id: string; hand_number: number } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const editKey = user?.id && handId ? JSON.stringify(["active-edit",user.id,tournamentId,handId]) : "";
  const [editInFlight, setEditInFlight] = useState("");
  const [editMessage, setEditMessage] = useState("");
  let pendingEdit = "";
  try { if(editKey) pendingEdit = sessionStorage.getItem(editKey) ?? ""; }
  catch { pendingEdit="unavailable"; }
  const actionSyncBlocked = syncBlocked || !!pendingEdit;
  const resolveEdit = async () => {
    if(!pendingEdit || pendingEdit==="unavailable" || editInFlight || !handId)return;
    setEditInFlight(editKey);
    try {
      const {data,error}=await supabase.rpc("variance_resolve_edit" as never,{p_hand:handId,p_request:pendingEdit} as never);
      const resolved=data as {request:string;hand:string;status:string}|null;
      if(error||resolved?.request!==pendingEdit||resolved.hand!==handId||!["cancelled","committed"].includes(resolved.status))throw new Error();
      if(sessionStorage.getItem(editKey)!==pendingEdit)return;
      sessionStorage.removeItem(editKey);
      window.location.reload();
    } catch {
      setEditMessage("Chưa xác minh được. Kiểm tra kết nối và quyền giữ bàn rồi thử lại.");
      setEditInFlight("");
    }
  };
  const submitEdit = async (edit:unknown,confirm:{request:string;epoch:number;session:string;revision:number;plan:unknown}) => {
    if (!editKey||actionSyncBlocked||editInFlight||submitting||isReadOnly)return;
    try {
      if(sessionStorage.getItem(editKey))return;
      sessionStorage.setItem(editKey,confirm.request);
      setEditInFlight(editKey);
      const {data,error}=await supabase.functions.invoke("tracker-repair-preview",{body:{
        hand:handId,table:rosterContext?.tournamentTableId,tournament:tournamentId,edit,confirm}});
      if(error||data?.receipt?.hand!==handId||data?.receipt?.request!==confirm.request)throw new Error();
      if(sessionStorage.getItem(editKey)!==confirm.request)return;
      sessionStorage.removeItem(editKey);
      window.location.reload();
    }catch{
      setEditMessage("Chưa có biên nhận. Xác minh trước khi nhập tiếp.");
      setEditInFlight("");
    }
  };
  const userAuthGeneration = useRef(0);
  const startScope = JSON.stringify([user?.id, tournamentId]);
  const [startAuthority, setStartAuthority] = useState<{ scope: string; state: "allowed" | "denied" | "loading" | "error" } | null>(null);
  const [floorScope,setFloorScope]=useState("");
  const startCapability = startAuthority?.scope === startScope ? startAuthority.state : "loading";
  useEffect(() => {
    let alive = true;
    let generation = 0;
    let authRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const current = ++generation;
      const publish = (state: "allowed" | "denied" | "loading" | "error") => {
        if (alive && generation === current) setStartAuthority({ scope: startScope, state });
      };
      setFloorScope("");
      publish("loading");
      if (!user?.id || !tournamentId) return;
      try {
        const actor = await observeTrackerContextRead(supabase.auth.getUser());
        if (actor.error || actor.data.user?.id !== user.id) { publish("error"); return; }
        const tour = await observeTrackerContextRead(supabase.from("tournaments").select("club_id").eq("id", tournamentId).maybeSingle());
        if (tour.error || !tour.data?.club_id) { publish("error"); return; }
        void Promise.resolve(supabase.rpc("is_club_floor",{_user_id:user.id,_club_id:tour.data.club_id}))
          .then(result=>{if(alive && current===generation && !result.error && result.data===true)setFloorScope(startScope)})
          .catch(()=>{});
        const permission = await observeTrackerContextRead(supabase.rpc("is_club_tracker", { _user_id: user.id, _club_id: tour.data.club_id }));
        publish(permission.error || typeof permission.data !== "boolean" ? "error" : permission.data ? "allowed" : "denied");
      } catch { publish("error"); }
    };
    void refresh();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      userAuthGeneration.current++;
      if (session?.user?.id === user?.id) {
        if (session?.user && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
          generation++;
          setStartAuthority(null);
          clearTimeout(authRefreshTimer);
          // Leave the SDK Auth callback before making another Auth/DB request.
          authRefreshTimer = setTimeout(() => { if (alive) void refresh(); }, 0);
        }
        return;
      }
      generation++;
      if (alive) { setStartAuthority(null); setUser(session?.user ?? null); }
    });
    window.addEventListener("focus", refresh);
    return () => { alive = false; generation++; clearTimeout(authRefreshTimer); subscription.unsubscribe(); window.removeEventListener("focus", refresh); };
  }, [startScope, user?.id, tournamentId, tableReloadAttempt]);
  const [selectedActorId, setSelectedActorId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<
    { players: PlayerState[]; actions: ActionRecord[]; currentStreet: Street; nextActionOrder: number; expectedId?:string }[]
  >([]);
  const [sentCommunityStreets, setSentCommunityStreets] = useState<Set<Street>>(new Set());
  const [persistedBoardCount, setPersistedBoardCount] = useState(0);
  // C2 (trackerStreetRollback) — the running "Hoàn tác cả vòng" chain (null = idle).
  // The ref mirror lets stable callbacks (resetHand's useCallback) hard-gate without
  // adding the chain to their dep lists.
  const [streetRollback, setStreetRollback] = useState<StreetRollbackState | null>(null);
  const streetRollbackRef = useRef<StreetRollbackState | null>(null);
  streetRollbackRef.current = streetRollback;
  // C4 (trackerActionSounds) — owner P0 dedupe: deal/pot-collect sounds fire once per
  // (handId, street, kind) tuple, so a retried send or replayed state never double-plays.
  const playedSoundsRef = useRef<Set<string>>(new Set());
  // trackerSeatSetup: false once we learn tournament_seats.avatar_url is absent (migration
  // not applied) → the roster panel disables the avatar control ("chưa áp dụng") but keeps
  // name/chip. Stays true when the flag is off (irrelevant).
  const [avatarSupported, setAvatarSupported] = useState(true);
  // B1 review fix: independent feature-detect for the MID-HAND display RPC
  // (set_tracker_seat_display, migration 20261220000000). Deliberately separate from
  // avatarSupported — the pre-hand roster RPC is applied live and must never be
  // disabled by the newer RPC's 42883.
  const [midHandEditSupported, setMidHandEditSupported] = useState(true);
  // A5 resilience: the orphan hand id armed to auto-resume once its table's seats
  // have loaded (self-clears after firing once — see the effect near handleVoidOrphan).
  const [autoResumeArmed, setAutoResumeArmed] = useState<string | null>(null);
  // A3 preview: tournament-wide leaderboard snapshot fetched when Review is reached,
  // used ONLY to compute the "rank after this hand" strip (never persisted, never
  // blocks submit — best-effort decoration, see `rankShifts` below).
  const [leaderboardBefore, setLeaderboardBefore] = useState<{ player_id: string; chip_count: number }[] | null>(
    null
  );
  // Async table loads and action writes must not outlive the table/hand that created
  // them. The refs provide synchronous protection before React can re-render.
  const tableLoadGuardRef = useRef(createTableLoadGuard());
  const actionWriteGuardRef = useRef(createActionWriteGuard());
  // A final mic transcript can arrive after a local manual write, before React
  // has rendered the new actor. Mark the boundary when the writer acquires it.
  const manualActionGenerationRef = useRef(0);
  const voiceRepair = useRef<null|((cmd:import("@/lib/trackerVoice/streetEdit").StreetEdit)=>boolean)>(null);
  const pendingSpeechUndo = useRef<null|(()=>boolean)>(null);
  const [speechUndoAvailable,setSpeechUndoAvailable] = useState(false);
  const handSubmitGuardRef = useRef(createSingleFlightGuard());
  const blindPostFlightRef = useRef(createSingleFlightGuard());
  const finishOwnsSubmittingRef = useRef(false);
  const [pendingFinish, setPendingFinish] = useState<ManualFinishIntent | null>(null);
  const [pendingFinishError, setPendingFinishError] = useState<string | null>(null);
  const [pendingAllIn,setPendingAllIn]=useState<{playerId:string;displayName:string;stack:number;fingerprint:string}|null>(null);
  const pendingAllInRef=useRef<typeof pendingAllIn>(null);
  const [pendingVoid,setPendingVoid]=useState<{handId:string;scope:string;generation:number}|null>(null);
  const pendingVoidRef=useRef<typeof pendingVoid>(null);
  const actionScopeRef = useRef("");
  const loadedTableSessionRef = useRef<{ tournamentId: string; tableId: string; sessionId: string | null } | null>(null);
  const blockedActionScopeRef = useRef<string | null>(null);
  const claimedHandLockRef = useRef<string | null>(null);
  const rosterIntentRef = useRef(new Map<string, { fingerprint: string; requestId: string }>());
  const rosterTokensRef = useRef(new Map<string, string>());
  const rosterScopeRef = useRef("");
  const rosterGenerationRef = useRef(0);
  const rosterMountedRef = useRef(true);
  const rosterFlightRef = useRef(createSingleFlightGuard());
  const voidFlightRef = useRef(createSingleFlightGuard());
  const undoFlightRef = useRef(createSingleFlightGuard());
  const undoUnknownScopeRef = useRef<string | null>(null);
  const [pendingUndoScope, setPendingUndoScope] = useState<string | null>(null);
  const [undoRecoveryBusy, setUndoRecoveryBusy] = useState(false);
  const [undoRecoveryError, setUndoRecoveryError] = useState<string | null>(null);
  const voidOwnsSubmittingRef = useRef(false);
  const manualCardsFlightsRef = useRef(new Map<string, ReturnType<typeof createSingleFlightGuard>>());
  const manualCardsOwnsSubmittingRef = useRef(false);
  const manualCardsIntentRef = useRef(new Map<string, ManualCardPendingIntent>());
  const rosterContext = availableTables.find((table) => table.id === tableId);
  const rosterScope = `${user?.id}:${tournamentId}:${rosterContext?.tournamentTableId}:${rosterContext?.tableSessionId}:${rosterContext?.controlEpoch}`;
  useEffect(()=>{pendingAllInRef.current=null;setPendingAllIn(null);},[tableId,handId,rosterScope]);
  useEffect(()=>{pendingVoidRef.current=null;setPendingVoid(null);},[tableId,handId,lastHandId,rosterScope]);
  useEffect(() => {
    setPendingFinish(null);
    setPendingFinishError(null);
    const logicalTable = rosterContext?.tournamentTableId ?? tableId;
    if (!user?.id || !logicalTable) return;
    const identity = { actor_id: user.id, tournament_id: tournamentId,
      tournament_table_id: logicalTable };
    try {
      adoptManualFinishJournals(localStorage,sessionStorage,identity);
      setPendingFinish(listManualFinishJournals(localStorage, identity)[0] ?? null);
    } catch { setPendingFinishError("Không đọc được yêu cầu Finish đang chờ. Không gửi yêu cầu mới; giữ dữ liệu phục hồi và tải lại bàn."); }
  }, [user?.id, tournamentId, tableId, rosterContext?.tournamentTableId, handId]);
  if (rosterScopeRef.current !== rosterScope) {
    rosterScopeRef.current = rosterScope;
    rosterGenerationRef.current += 1;
  }
  useEffect(() => {
    // Render/reload may detach loading, but pending semantic-context flights
    // survive it. A reload is not proof that an in-flight mutation finished.
    if (manualCardsOwnsSubmittingRef.current) {
      manualCardsOwnsSubmittingRef.current = false;
      setSubmitting(false);
    }
    if (finishOwnsSubmittingRef.current) {
      finishOwnsSubmittingRef.current = false;
      setSubmitting(false);
    }
  }, [rosterScope, tableId, handId]);
  useEffect(() => {
    rosterMountedRef.current = true;
    return () => { rosterMountedRef.current = false; rosterGenerationRef.current += 1; };
  }, []);

  // ----- URL params -------------------------------------------------------
  // `table` is authoritative (drives the resume-on-return flow). hand/street/actor
  // are write-only mirrors. Distinct from the panel's `hiTable` so the two screens
  // never fight over the same query key.
  const [searchParams, setSearchParams] = useSearchParams();
  const spRef = useRef(searchParams);
  spRef.current = searchParams;
  const resumedTableRef = useRef<string | null>(null);
  const tableListLoadGuardRef = useRef(createTableLoadGuard());
  const loadedTablesTournamentRef = useRef<string | null>(null);
  const activeTournamentRef = useRef(tournamentId);

  const setTableParam = useCallback(
    (id: string | null) => {
      const next = new URLSearchParams(spRef.current);
      if (id) next.set("table", id);
      else next.delete("table");
      setSearchParams(next, { replace: true });
    },
    [setSearchParams]
  );

  const retryTableLoad = useCallback(() => {
    setTableReloadAttempt((attempt) => attempt + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const generation = userAuthGeneration.current;
    void observeTrackerContextRead(supabase.auth.getUser()).then(({ data }) => {
      if (active && userAuthGeneration.current === generation) setUser(data.user);
    }).catch(() => {
      if (active && userAuthGeneration.current === generation) setUser(null);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    actionScopeRef.current = `${tableId}:${handId ?? "draft"}`;
  }, [tableId, handId]);

  const claimHandLock = useCallback(async (targetHandId: string): Promise<boolean> => {
    const actorId = await resolveHandLockActorId(user?.id, async () => {
      const { data } = await supabase.auth.getUser();
      if (data.user) setUser(data.user);
      return data.user?.id;
    });
    if (!actorId) return false;

    const { data, error } = await supabase.rpc("heartbeat_lock", {
      p_hand_id: targetHandId,
      p_user_id: actorId,
    });
    const resolution = resolveHandLockClaim(data, error, actorId);
    if (!resolution.ok) {
      claimedHandLockRef.current = null;
      setActionSyncBlocked(true);
      setIsReadOnly(true);
      toast.error("Không thể nhận quyền điều hành hand. Màn hình chỉ xem cho đến khi claim lock thành công.");
      return false;
    }

    claimedHandLockRef.current = targetHandId;
    setActionSyncBlocked(false);
    setIsReadOnly(false);
    return true;
  }, [user?.id]);

  useEffect(() => {
    const tableGuard = tableLoadGuardRef.current;
    const tableListGuard = tableListLoadGuardRef.current;
    return () => {
      tableGuard.dispose();
      tableListGuard.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeTournamentRef.current === tournamentId) return;

    activeTournamentRef.current = tournamentId;
    if (voidOwnsSubmittingRef.current || manualCardsOwnsSubmittingRef.current) {
      voidOwnsSubmittingRef.current = false;
      manualCardsOwnsSubmittingRef.current = false;
      setSubmitting(false);
    }
    tableLoadGuardRef.current.begin("");
    tableListLoadGuardRef.current.begin("");
    actionScopeRef.current = "";
    loadedTablesTournamentRef.current = null;
    resumedTableRef.current = null;
    setTableId("");
    setTableName("");
    setPlayers([]);
    setHandId(null);
    setHandStarted(false);
    setLastHandId(null);
    setOrphanHand(null);
    setAutoResumeArmed(null);
    setIsReadOnly(false);
    setActionSyncBlocked(false);
    setTableSelectionNotice(null);
  }, [tournamentId]);

  const [recheckingTables, setRecheckingTables] = useState(false);
  const pickerRead = useRef<((active: () => boolean) => Promise<void>) | null>(null);

  // ----- Load tables (read-only enrichment, no new RPC) -------------------
  useEffect(() => {
    let cancelled = false;
    setRecheckingTables(false);
    const requestToken = tableListLoadGuardRef.current.begin(tournamentId);
    loadedTablesTournamentRef.current = null;
    setAvailableTables([]);
    setTableSelectionNotice(null);



    if (!tournamentId) {
      setTableLoadState("not_found");
      setTableLoadError("Thiếu mã giải đấu.");
      return () => {
        cancelled = true;
      };
    }

    setTableLoadState("loading");
    setTableLoadError(null);
    const loadTables = async (active = () => true) => {
      const isCurrentRequest = () => !cancelled && active() && tableListLoadGuardRef.current.isCurrent(requestToken);
      try {
        const { data: tournament, error: tournamentError } = await observeTrackerContextRead(supabase
          .from("tournaments")
          .select("id")
          .eq("id", tournamentId)
          .maybeSingle());

        if (!isCurrentRequest()) return;
        if (tournamentError) {
          setTableLoadState("error");
          setTableLoadError("Không thể xác minh giải đang mở. Hãy kiểm tra quyền truy cập rồi thử lại.");
          return;
        }
        if (!tournament) {
          setTableLoadState("not_found");
          setTableLoadError("Không tìm thấy giải hoặc bạn không có quyền truy cập.");
          return;
        }

        if (FEATURES.floorDeferredTrackerMoveV1) {
          const { data: contextData, error: contextError } = await observeTrackerContextRead(supabase.rpc(
            "get_tracker_hand_input_tables_v4" as any, { p_tournament_id: tournamentId },
          ));
          if (!isCurrentRequest()) return;
          const context = contextData as { ok?: boolean; tables?: unknown[]; invalid_tables?: unknown[] } | null;
          if (contextError || !context?.ok || !Array.isArray(context.tables)) {
            setTableLoadState("error");
            setTableLoadError("Không thể tải phiên bàn Tracker. Hãy thử lại.");
            return;
          }
          const parsed = context.tables.map((raw) => {
            const row = raw as Record<string, unknown>;
            if (typeof row.table_id !== "string" || typeof row.tournament_table_id !== "string"
              || typeof row.table_name !== "string" || typeof row.player_count !== "number"
              || typeof row.has_live_hand !== "boolean"
              || typeof row.can_manual_cards !== "boolean"
              || !Number.isInteger(row.max_seats)
              || (row.table_session_id !== null && typeof row.table_session_id !== "string")
              || (row.table_session_id !== null && typeof row.control_epoch !== "number")) return null;
            return {
              id: row.table_id,
              physicalTableId: row.table_id,
              tournamentTableId: row.tournament_table_id,
              tableSessionId: row.table_session_id,
              controlEpoch: row.control_epoch as number | null,
              canManualCards: row.can_manual_cards,
              maxSeats: row.max_seats as number,
              tableNumber: typeof row.table_number === "number" ? row.table_number : null,
              name: row.table_name,
              playerCount: row.player_count,
              hasLiveHand: row.has_live_hand,
            };
          });
          if (parsed.some((row) => row === null)
            || new Set(parsed.map((row) => row?.id)).size !== parsed.length) {
            setTableLoadState("error");
            setTableLoadError("Dữ liệu phiên bàn không hợp lệ. Hãy tải lại.");
            return;
          }
          const lockByTable = new Map<string, unknown>();
          if (FEATURES.trackerMultiTable && user?.id) {
            const { data: lockData, error: lockError } = await observeTrackerContextRead(supabase.rpc(
              "get_tracker_table_locks" as any,
              { p_tournament_id: tournamentId, p_actor_user_id: user.id },
            ));
            if (!isCurrentRequest()) return;
            const locks = lockData as { ok?: boolean; locks?: Array<{ table_id: string }> } | null;
            if (!lockError && locks?.ok && Array.isArray(locks.locks)) {
              locks.locks.forEach((lock) => lockByTable.set(lock.table_id, lock));
            }
          }
          loadedTablesTournamentRef.current = tournamentId;
          setAvailableTables((parsed as InputTableSummary[]).map((table) => ({
            ...table,
            ...lockFieldsFrom(lockByTable.get(table.id)),
          })));
          setTableLoadState("ready");
          setTableLoadError(Array.isArray(context.invalid_tables) && context.invalid_tables.length > 0
            ? `${context.invalid_tables.length} bàn cần sửa dữ liệu phiên. Không thể chọn các bàn này để nhập hand.` : null);
          return;
        }

        const { data, error: tablesError } = await observeTrackerContextRead(supabase.rpc("get_tournament_tables", { p_tournament_id: tournamentId }));
        if (!isCurrentRequest()) return;
        if (tablesError) {
          setTableLoadState("error");
          setTableLoadError("Không thể tải danh sách bàn. Hãy thử lại.");
          return;
        }
        const base = (Array.isArray(data) ? data : []).flatMap((t: any) => {
          const physicalTableId = typeof t.table_id === "string" ? t.table_id : "";
          if (!physicalTableId) return [];
          return [{
            id: physicalTableId,
            physicalTableId,
            tournamentTableId: null as string | null,
            name: t.table_name || physicalTableId.slice(0, 8),
          }];
        });
        const [
          { data: canonicalTableRows },
          { data: seatRows, error: seatError },
          { data: liveHands, error: liveHandsError },
        ] = await observeTrackerContextRead(Promise.all([
          supabase
            .from("tournament_tables")
            .select("id, table_id")
            .eq("tournament_id", tournamentId),
          supabase
            .from("tournament_seats")
            .select("table_id, player_id")
            .eq("tournament_id", tournamentId)
            .eq("is_active", true),
          supabase
            .from("tournament_hands")
            .select("table_id")
            .eq("tournament_id", tournamentId)
            .eq("status", "in_progress"),
        ]));
        if (!isCurrentRequest()) return;
        if (seatError || liveHandsError) {
          setTableLoadState("error");
          setTableLoadError("Không thể tải trạng thái bàn. Hãy thử lại.");
          return;
        }
        const countByTable = new Map<string, number>();
        (seatRows ?? []).forEach((s: any) => {
          if (s.player_id) countByTable.set(s.table_id, (countByTable.get(s.table_id) || 0) + 1);
        });
        const liveSet = new Set<string>((liveHands ?? []).map((h: any) => h.table_id));

        // trackerMultiTable: enrich with "who holds each table" via the read-only lock RPC.
        // Flag OFF → this call is skipped entirely (byte-identical). If the migration isn't
        // applied the RPC 42883s → we swallow it and just omit lock info (no crash).
        const lockByTable = new Map<string, any>();
        if (FEATURES.trackerMultiTable && user?.id) {
          const { data: lockData, error: lockErr } = await observeTrackerContextRead(supabase.rpc("get_tracker_table_locks" as any, {
            p_tournament_id: tournamentId,
            p_actor_user_id: user.id,
          }));
          const res = lockData as { ok?: boolean; locks?: any[] } | null;
          if (!lockErr && res?.ok && Array.isArray(res.locks)) {
            res.locks.forEach((l: any) => lockByTable.set(l.table_id, l));
          }
        }
        if (!isCurrentRequest()) return;
        loadedTablesTournamentRef.current = tournamentId;
        setAvailableTables(
          base.map((t) => ({
            ...t,
            tournamentTableId: resolveTournamentTableId(
              (Array.isArray(canonicalTableRows) ? canonicalTableRows : []) as TournamentTableIdentityRow[],
              t.physicalTableId,
            ),
            playerCount: countByTable.get(t.id) || 0,
            hasLiveHand: liveSet.has(t.id),
            ...lockFieldsFrom(lockByTable.get(t.id)),
          }))
        );
        setTableLoadState("ready");
      } catch {
        if (!isCurrentRequest()) return;
        setAvailableTables([]);
        setTableLoadState("error");
        setTableLoadError("Không thể tải danh sách bàn. Hãy thử lại.");
      }
    };
    pickerRead.current = loadTables;
    void loadTables();
    return () => {
      pickerRead.current = null;
      cancelled = true;
    };
    // Review fix: gate user?.id on the flag so flag-OFF the dep is a constant null and
    // the base table queries don't double-fire when auth resolves async (byte-identical).
  }, [tournamentId, FEATURES.trackerMultiTable ? user?.id ?? null : null, tableReloadAttempt]);

  // Refresh server counts without resetting selection or reloading an active hand.
  useEffect(() => {
    if (!FEATURES.floorDeferredTrackerMoveV1 || tableId || !tournamentId) return;
    if (tableLoadState !== "ready" && tableLoadState !== "error") return;
    let active = true;
    let pending = false;
    let generation = 0;
    const disconnect = () => {
      // A response from the previous connection cannot confirm the current list.
      generation++;
      pending = false;
      setRecheckingTables(false);
    };
    const reconnect = () => {
      setRecheckingTables(true);
      void refresh();
    };
    const refresh = async () => {
      if (pending || document.hidden || !navigator.onLine) return;
      const request = generation;
      pending = true;
      try {
        await pickerRead.current?.(() => active && request === generation);
        if (active && request === generation) setRecheckingTables(false);
      } finally {
        if (request === generation) pending = false;
      }
    };
    // A failed read can coincide with a disconnect. Keep recovery events armed
    // without repeatedly polling a server that rejected the request.
    const timer = tableLoadState === "ready" ? window.setInterval(refresh, 5000) : undefined;
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", disconnect);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", disconnect);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [tableId, tournamentId, tableLoadState, tableReloadAttempt, user?.id]);

  // trackerMultiTable review fix: while the picker is open (no table selected), refresh
  // JUST the lock info every ~45s — so a lock that goes stale becomes takeover-able
  // without a page reload, and the shown age isn't frozen. The base table list is NOT
  // re-fetched. Flag OFF (or a table selected) → no interval, no RPC.
  useEffect(() => {
    if (FEATURES.floorDeferredTrackerMoveV1 || !FEATURES.trackerMultiTable || tableId || !tournamentId || !user?.id) return;
    let cancelled = false;
    const refreshLocks = async () => {
      const { data, error } = await supabase.rpc("get_tracker_table_locks" as any, {
        p_tournament_id: tournamentId,
        p_actor_user_id: user.id,
      });
      if (cancelled || error) return;
      const res = data as { ok?: boolean; locks?: any[] } | null;
      if (!res?.ok || !Array.isArray(res.locks)) return;
      const lockByTable = new Map<string, any>(res.locks.map((l: any) => [l.table_id, l]));
      setAvailableTables((prev) => prev.map((t) => ({ ...t, ...lockFieldsFrom(lockByTable.get(t.id)) })));
    };
    const id = setInterval(refreshLocks, 45000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [tournamentId, tableId, user?.id]);

  // ----- Heartbeat lock ---------------------------------------------------
  useEffect(() => {
    if (!handId || !handStarted || !user?.id || handoffLost===handId) return;
    let failCount = 0;
    const MAX_FAILS = 2;
    const heartbeat = async () => {
      try {
        const { data, error } = await supabase.rpc("heartbeat_lock", { p_hand_id: handId, p_user_id: user.id });
        const resolution = resolveHandLockClaim(data, error, user.id);
        if (!resolution.ok) {
          const isAuthError = [
            "actor_mismatch",
            "actor_not_allowed",
            "tracker_lock_owned_by_another",
            "tracker_lock_ambiguous",
          ].includes(resolution.code);
          failCount++;
          if (isAuthError) {
            // trackerMultiTable: name whoever took the table over (best-effort) instead
            // of the generic "phiên hết hạn". Flag OFF → the old generic toast, unchanged.
            if (FEATURES.trackerMultiTable && tournamentId) {
              supabase
                .rpc("get_tracker_table_locks" as any, { p_tournament_id: tournamentId, p_actor_user_id: user.id })
                .then(({ data }) => {
                  const locks = (data as any)?.locks as any[] | undefined;
                  const mine = Array.isArray(locks) ? locks.find((l) => l.hand_id === handId) : null;
                  toast.error(
                    mine?.locked_by_name
                      ? `Bàn đã được ${mine.locked_by_name} tiếp quản — màn hình chuyển sang chỉ xem.`
                      : "Bàn đã được người khác tiếp quản — màn hình chuyển sang chỉ xem."
                  );
                });
            } else {
              toast.error("Phiên làm việc đã hết hạn. Vui lòng tải lại trang.");
            }
            setActionSyncBlocked(true);
            setIsReadOnly(true);
            return;
          }
          if (failCount >= MAX_FAILS) {
            toast.warning("Mất kết nối phiên làm việc. Vui lòng kiểm tra lại trạng thái bàn.");
            setActionSyncBlocked(true);
            setIsReadOnly(true);
          }
        } else {
          failCount = 0;
          claimedHandLockRef.current = handId;
          // Renewing authority does not prove the outcome of an earlier action.
          const scope=actionScopeRef.current;
          setActionSyncBlocked(blockedActionScopeRef.current===scope||actionWriteGuardRef.current.isBlocked(scope));
          setIsReadOnly(false);
        }
      } catch {
        failCount++;
        if (failCount >= MAX_FAILS) {
          toast.warning("Mất kết nối phiên làm việc.");
          setActionSyncBlocked(true);
          setIsReadOnly(true);
        }
      }
    };
    // The start/resume handlers claim before enabling the writer. This fallback
    // covers only a restored in-progress hand that bypassed those handlers.
    if (claimedHandLockRef.current !== handId) void heartbeat();
    const interval = setInterval(heartbeat, 120000);
    return () => clearInterval(interval);
  }, [handId, handStarted, tournamentId, user?.id, handoffLost]);

  const markSync = useCallback((phase: SyncPhase, label?: string) => {
    setSyncPhase(phase);
    if (label !== undefined || phase === "error" || phase === "uncertain") setSyncLabel(label ?? null);
  }, []);

  useEffect(() => {
    setPendingUndoScope(null);
    setUndoRecoveryError(null);
    if (!handId) return;
    try {
      if (sessionStorage.getItem(`tracker-undo:${tournamentId}:${handId}`) === null) return;
    } catch { /* Unreadable journal is not proof of an empty journal. */ }
    const scope = `${tableId}:${handId}`;
    undoUnknownScopeRef.current = scope;
    setPendingUndoScope(`${rosterScope}:${handId}`);
    blockedActionScopeRef.current = scope;
    setActionSyncBlocked(true);
    markSync("uncertain", "Còn yêu cầu hoàn tác chưa xác minh; không ghi hành động mới trước khi kiểm tra receipt.");
  }, [tournamentId, tableId, handId, rosterScope, markSync]);

  const reloadAfterActionUncertainty = useCallback(() => {
    if (actionSyncBlocked) window.location.reload();
  }, [actionSyncBlocked]);

  const resetHand = useCallback((opts?: {
    restoreStacks?: boolean;
    tableId?: string;
    loadToken?: TableLoadToken;
    loadNextHandNumber?: boolean;
  }) => {
    // C2 hard-gate (ref: stable callback, no dep churn): never wipe local state while
    // the rollback chain is mid-flight — server deletes would keep landing on it.
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    setCurrentStreet("preflop");
    setActions([]);
    setCommunityCards([null, null, null, null, null]);
    setBetAmount("");
    setEndingStacks({});
    setEndingStacksManuallyEdited(false);
    setPlayerHoleCards({});
    setNextActionOrder(1);
    setUndoStack([]);
    setSelectedActorId(null);
    setSelectedWinners([]);
    setMuckedPlayerIds(new Set());
    setShowdownLayers([]);
    setRevealDone(false);
    holeCardsBroadcastRef.current = false;
    setBlindLevelSnapshot(null);
    setBlindLevelCanonical(false);
    setBlindFetchedAt(null);
    setBlindsConfirmedLocal(false);
    setDeadSb(false);
    setResumedBlindSlots(null);
    setButtonOverridden(false); // P2-5: new hand → the dead-button suggestion drives the button again
    setSentCommunityStreets(new Set());
    setPersistedBoardCount(0);
    playedSoundsRef.current.clear(); // C4: fresh dedupe window per hand
    setSyncPhase("idle");
    setSyncLabel(null);
    // BUGFIX: the previous hand's betting state MUST NOT leak into the next hand
    // (stale total_bet → inflated side_pots on submit + ghost Main/Side pills on a
    // not-yet-started felt). restoreStacks is true ONLY from handleVoid — see
    // clearBettingState's doc for why any other restore would be wrong.
    setPlayers((prev) => clearBettingState(prev, opts?.restoreStacks === true));
    const targetTableId = opts?.tableId ?? tableId;
    const targetHandTableId = availableTables.find((table) => table.id === targetTableId)?.tournamentTableId ?? targetTableId;
    const loadToken = opts?.loadToken ?? tableLoadGuardRef.current.capture(targetTableId);
    if (targetTableId && opts?.loadNextHandNumber !== false) {
      supabase
        .rpc("get_next_hand_number", buildNextHandNumberRequest(tournamentId, targetHandTableId))
        .then(({ data }) => {
          if (data && tableLoadGuardRef.current.isCurrent(loadToken)) setHandNumber(data);
        });
    }
  }, [availableTables, tableId, tournamentId]);

  // A3: apply the server-confirmed stack from ChipQuickEditPanel. It becomes the base
  // for the NEXT hand too (this only ever runs between hands), so both starting_stack
  // and current_stack move together — no optimistic write happens before this; the
  // panel calls it only after `update_seats` succeeds and it re-fetched the row.
  const handleChipQuickEdit = useCallback((playerId: string, newStack: number) => {
    setPlayers((prev) =>
      prev.map((p) => (p.player_id === playerId ? { ...p, current_stack: newStack, starting_stack: newStack } : p))
    );
  }, []);

  // trackerSeatSetup: the SINGLE roster write. One atomic SECURITY DEFINER RPC sets the
  // seat's name + chip (+ tournament_chip_counts, so start_hand seeds correctly) and,
  // when p_touch_avatar, the avatar — guarding tracker/floor/owner/super_admin itself.
  // No client dual-write. On success the server-confirmed row is merged into `players`
  // (id/entry_number authoritative for later edits + start_hand). Returns the RPC result.
  const handleSetRosterSeat = useCallback(
    async (args: {
      seatNumber: number;
      playerName: string;
      chipCount: number;
      existingPlayerId?: string | null;
      touchAvatar?: boolean;
      avatarUrl?: string | null;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (isReadOnly) {
        toast.error("Phiên làm việc đã hết hạn");
        return { ok: false };
      }
      const context = availableTables.find((table) => table.id === tableId);
      if (!user?.id || !context?.tournamentTableId || !context.tableSessionId || !Number.isInteger(context.controlEpoch)) {
        toast.error("Chưa xác minh được phiên bàn. Hãy tải lại trước khi setup ghế.");
        return { ok: false, error: "roster_context_required" };
      }
      const scope = rosterScopeRef.current;
      const generation = rosterGenerationRef.current;
      const tokenKey = `${user.id}:${tournamentId}:${context.tableSessionId}:${context.controlEpoch}:${args.seatNumber}`;
      const seatToken = rosterTokensRef.current.get(tokenKey);
      if (!seatToken) {
        toast.error("Chưa xác minh dữ liệu ghế. Hãy tải lại bàn trước khi sửa.");
        return { ok: false, error: "roster_snapshot_required" };
      }
      const payload = {
        p_tournament_id: tournamentId,
        p_tournament_table_id: context.tournamentTableId,
        p_table_session_id: context.tableSessionId,
        p_expected_epoch: context.controlEpoch,
        p_seat_number: args.seatNumber,
        p_player_name: args.playerName,
        p_chip_count: args.chipCount,
        p_existing_player_id: args.existingPlayerId ?? null,
        p_touch_avatar: args.touchAvatar ?? false,
        p_avatar_url: args.avatarUrl ?? null,
        p_expected_seat_token: seatToken,
      };
      const fingerprint = JSON.stringify(payload);
      // Keep unresolved intent reachable after epoch changes in the same session.
      const storageKey = `vinpoker:roster-pending:${user.id}:${tournamentId}:${context.tournamentTableId}:${context.tableSessionId}:${args.seatNumber}`;
      let intent = rosterIntentRef.current.get(storageKey);
      if (!intent) {
        try {
          const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
          if (typeof saved?.fingerprint === "string" && typeof saved?.requestId === "string") intent = saved;
        } catch { /* In-memory fence remains; no credentials are stored. */ }
      }
      if (intent && intent.fingerprint !== fingerprint) {
        let previous: typeof payload | null = null;
        try { previous = JSON.parse(intent.fingerprint); } catch { /* Invalid local cache cannot authorize a write. */ }
        if (previous?.p_tournament_id === tournamentId
          && previous.p_tournament_table_id === context.tournamentTableId
          && previous.p_table_session_id === context.tableSessionId
          && previous.p_seat_number === args.seatNumber
          && typeof previous.p_expected_epoch === "number"
          && (previous.p_expected_epoch !== context.controlEpoch || previous.p_expected_seat_token !== seatToken)) {
          if (!rosterFlightRef.current.begin()) return { ok: false, error: "roster_write_in_flight" };
          const prior = await Promise.resolve(supabase.rpc("set_tracker_table_roster_seat_v2" as any,
            { ...previous, p_request_id: intent.requestId }))
            .then(result => result, error => ({ data: null, error }))
            .finally(() => rosterFlightRef.current.finish());
          if (!rosterMountedRef.current || generation !== rosterGenerationRef.current) {
            return { ok: false, error: "stale_roster_context" };
          }
          const receipt = prior.data as { ok?: boolean; error?: string } | null;
          const confirmed = !prior.error && isConfirmedRosterWrite(receipt, {
            tableId: previous.p_tournament_table_id, sessionId: previous.p_table_session_id,
            epoch: previous.p_expected_epoch, seatNumber: previous.p_seat_number, chipCount: previous.p_chip_count,
          });
          const rejected = !prior.error && receipt?.ok === false
            && ["STALE_STATE", "STALE_ROSTER_STATE", "table_session_mismatch"].includes(receipt.error ?? "");
          if (confirmed || rejected) {
            rosterIntentRef.current.delete(storageKey);
            try { sessionStorage.removeItem(storageKey); } catch { /* Receipt remains server-owned. */ }
            toast.info(confirmed ? "Lần lưu trước đã được xác nhận. Tải lại bàn trước khi sửa tiếp."
              : "Lần lưu cũ không được áp dụng. Kiểm tra lại dữ liệu và thử lại.");
            return { ok: false, error: "previous_intent_resolved" };
          }
        }
        toast.error("Lần lưu ghế trước chưa rõ kết quả. Hãy thử lại đúng dữ liệu cũ trước khi sửa.");
        return { ok: false, error: "unknown_previous_intent" };
      }
      intent ??= { fingerprint, requestId: crypto.randomUUID() };
      if (!rosterFlightRef.current.begin()) return { ok: false, error: "roster_write_in_flight" };
      rosterIntentRef.current.set(storageKey, intent);
      try { sessionStorage.setItem(storageKey, JSON.stringify(intent)); } catch { /* Server receipt remains authoritative. */ }
      const clearIntent = () => {
        rosterIntentRef.current.delete(storageKey);
        try { sessionStorage.removeItem(storageKey); } catch { /* No business state is stored here. */ }
      };
      const { data, error } = await Promise.resolve(supabase.rpc("set_tracker_table_roster_seat_v2" as any, {
        ...payload, p_request_id: intent.requestId,
      })).then((result) => result, (error) => ({ data: null, error }))
        .finally(() => rosterFlightRef.current.finish());
      if (!rosterMountedRef.current || generation !== rosterGenerationRef.current
        || scope !== rosterScopeRef.current) return { ok: false, error: "stale_roster_context" };
      if (error) {
        // 42883 = function not applied yet → degrade (two-tier gate).
        if ((error as any).code === "42883") {
          setAvatarSupported(false);
          toast.error("Tính năng setup bàn chưa được áp dụng trên máy chủ.");
          return { ok: false, error: "not_applied" };
        }
        toast.error(error.message || "Lỗi setup ghế");
        return { ok: false, error: error.message };
      }
      const res = data as { ok: boolean; error?: string; seat?: any; table_session_id?: string } | null;
      if (!res?.ok) {
        if (res?.ok === false && res.error !== "IDEMPOTENCY_CONFLICT") clearIntent();
        const map: Record<string, string> = {
          actor_not_allowed: "Phiên đăng nhập không hợp lệ — hãy tải lại trang.",
          actor_not_authorized: "Bạn không có quyền setup bàn này (cần tracker/floor/owner của club).",
          hand_in_progress: "Đang có ván trên bàn — không sửa roster được.",
          table_mismatch: "Bàn không thuộc giải này.",
          seat_gone: "Ghế này vừa thay đổi — hãy tải lại bàn.",
          seat_conflict: "Ghế vừa có người khác ngồi — hãy tải lại bàn.",
          bad_avatar_url: "Ảnh avatar không hợp lệ.",
          bad_player_name: "Tên không hợp lệ (1–40 ký tự).",
          bad_chip_count: "Số chip không hợp lệ.",
          bad_seat_number: "Số ghế không hợp lệ.",
          tournament_not_found: "Không tìm thấy giải.",
          table_session_mismatch: "Phiên bàn đã đóng hoặc thay đổi. Hãy tải lại bàn.",
          STALE_STATE: "Chế độ bàn đã thay đổi. Hãy tải lại trước khi sửa ghế.",
          STALE_ROSTER_STATE: "Stack hoặc người ngồi đã thay đổi. Hãy tải lại bàn; dữ liệu cũ không được ghi đè.",
          seat_locked: "Ghế đang khóa; hãy mở khóa trước khi xếp người.",
          pending_move: "Bàn hoặc ghế đang chờ chuyển người; hãy giải quyết trước.",
        };
        toast.error(map[res?.error ?? ""] ?? res?.error ?? "Lỗi setup ghế");
        return { ok: false, error: res?.error };
      }
      const seat = res.seat;
      if (!isConfirmedRosterWrite(res, { tableId: context.tournamentTableId, sessionId: context.tableSessionId,
        epoch: context.controlEpoch!, seatNumber: args.seatNumber, chipCount: args.chipCount })) {
        toast.error("Chưa xác minh được kết quả lưu ghế. Thử lại đúng dữ liệu để kiểm tra receipt.");
        return { ok: false, error: "unknown_roster_result" };
      }
      clearIntent();
      // A replayed committed receipt may describe a stack that another writer
      // has since changed. Confirm current snapshot before applying it to UI.
      const fresh = await Promise.resolve(supabase.rpc(rosterSnapshotRpc as any, {
        p_tournament_id: tournamentId, p_tournament_table_id: context.tournamentTableId,
        p_table_session_id: context.tableSessionId, p_expected_epoch: context.controlEpoch,
      })).then(value => value, error => ({ data: null, error }));
      if (!rosterMountedRef.current || generation !== rosterGenerationRef.current) {
        return { ok: true, error: "stale_roster_context" };
      }
      const current = fresh.data as any;
      const currentSeat = current?.seats?.find((item: any) => item.seat_number === args.seatNumber);
      if (fresh.error || current?.ok !== true || current.table_session_id !== context.tableSessionId
        || current.tournament_table_id !== context.tournamentTableId || current.control_epoch !== context.controlEpoch
        || typeof (res as any).seat_token !== "string" || currentSeat?.token !== (res as any).seat_token
        || currentSeat?.seat?.entry_number !== seat.entry_number
        || currentSeat?.seat?.chip_count !== seat.chip_count || currentSeat?.seat?.player_id !== seat.player_id) {
        rosterTokensRef.current.delete(tokenKey);
        toast.info("Đã xác nhận lần lưu. Dữ liệu hiện tại cần tải lại; không ghi đè stack mới bằng receipt cũ.");
        return { ok: true, error: "roster_refresh_required" };
      }
      rosterTokensRef.current.set(tokenKey, currentSeat.token);
      setPlayers((prev) => {
        const merged: PlayerState = {
          player_id: seat.player_id,
          entry_number: seat.entry_number,
          seat_number: seat.seat_number,
          display_name: seat.player_name || String(seat.player_id).slice(0, 6),
          starting_stack: seat.chip_count,
          current_stack: seat.chip_count,
          is_active: true,
          position: prev.find((p) => p.seat_number === seat.seat_number)?.position ?? "",
          current_bet: 0,
          total_bet: 0,
          is_folded: false,
          is_all_in: false,
          avatar_url: currentSeat.seat.avatar_url ?? null,
        };
        const exists = prev.some((p) => p.seat_number === seat.seat_number);
        const next = exists
          ? prev.map((p) => (p.seat_number === seat.seat_number ? merged : p))
          : [...prev, merged];
        return next.sort((a, b) => a.seat_number - b.seat_number);
      });
      return { ok: true };
    },
    [tournamentId, tableId, isReadOnly, user, availableTables]
  );

  // B1 — mid-hand DISPLAY-ONLY edit (name + avatar). Separate narrow RPC that never
  // touches chips and has no hand_in_progress guard, so a typo can be fixed live
  // without VOIDing the hand. The state merge is deliberately PATCH-ONLY: it changes
  // ONLY display_name + avatar_url and must NEVER rebuild PlayerState the way
  // handleSetRosterSeat does — a full rebuild would reset current_stack/current_bet/
  // is_folded/total_bet mid-hand and corrupt the client's running pot math.
  const handleSetSeatDisplay = useCallback(
    async (args: {
      seatNumber: number;
      playerName: string;
      touchAvatar?: boolean;
      avatarUrl?: string | null;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (isReadOnly) {
        toast.error("Phiên làm việc đã hết hạn");
        return { ok: false };
      }
      if (!tableId) return { ok: false };
      const generation = rosterGenerationRef.current;
      const scope = rosterScopeRef.current;
      const isCurrent = () => rosterMountedRef.current && generation === rosterGenerationRef.current
        && scope === rosterScopeRef.current;
      const { data, error } = await supabase.rpc("set_tracker_seat_display" as any, {
        p_tournament_id: tournamentId,
        p_table_id: tableId,
        p_seat_number: args.seatNumber,
        p_player_name: args.playerName,
        p_touch_avatar: args.touchAvatar ?? false,
        p_avatar_url: args.avatarUrl ?? null,
        p_actor_user_id: user?.id ?? null,
      });
      if (error) {
        // 42883 = the DISPLAY RPC not applied yet → degrade ONLY the mid-hand editor.
        // Review fix: this must NOT touch avatarSupported — that state gates the LIVE
        // pre-hand avatar feature (a different, already-applied RPC); disabling it here
        // falsely killed a working feature for the whole session.
        if ((error as any).code === "42883") {
          setMidHandEditSupported(false);
          toast.error("Tính năng sửa tên/ảnh giữa ván chưa được áp dụng trên máy chủ.");
          return { ok: false, error: "not_applied" };
        }
        toast.error(error.message || "Lỗi sửa tên/ảnh");
        return { ok: false, error: error.message };
      }
      const res = data as { ok: boolean; error?: string; seat?: any } | null;
      if (!res?.ok) {
        const map: Record<string, string> = {
          actor_not_allowed: "Phiên đăng nhập không hợp lệ — hãy tải lại trang.",
          actor_not_authorized: "Bạn không có quyền sửa bàn này (cần tracker/floor/owner của club).",
          seat_not_found: "Ghế không tồn tại — hãy tải lại bàn.",
          table_mismatch: "Bàn không thuộc giải này.",
          bad_avatar_url: "Ảnh avatar không hợp lệ.",
          bad_player_name: "Tên không hợp lệ (1–40 ký tự).",
          tournament_not_found: "Không tìm thấy giải.",
        };
        toast.error(map[res?.error ?? ""] ?? res?.error ?? "Lỗi sửa tên/ảnh");
        return { ok: false, error: res?.error };
      }
      const seat = res.seat;
      if (!isCurrent()) return { ok: true, error: "stale_roster_context" };
      if (clubPortraitsEnabled) {
        // The writer returns the seat override only. The authorized reader also
        // resolves the club portrait after a name edit or an explicit override removal.
        const refreshNeeded = () => {
          toast.info("Đã lưu thay đổi. Hãy tải lại bàn để xem tên và ảnh hiện tại.");
          return { ok: true, error: "roster_refresh_required" };
        };
        if (!rosterContext?.tournamentTableId || !rosterContext.tableSessionId
          || !Number.isInteger(rosterContext.controlEpoch)) return refreshNeeded();
        const fresh = await Promise.resolve(supabase.rpc(rosterSnapshotRpc as any, {
          p_tournament_id: tournamentId, p_tournament_table_id: rosterContext.tournamentTableId,
          p_table_session_id: rosterContext.tableSessionId, p_expected_epoch: rosterContext.controlEpoch,
        })).catch(() => ({ data: null, error: true }));
        if (!isCurrent()) return { ok: true, error: "stale_roster_context" };
        const snapshot = fresh.data as any;
        const current = snapshot?.seats?.find((item: any) => item.seat_number === args.seatNumber)?.seat;
        if (fresh.error || snapshot?.ok !== true || snapshot.table_session_id !== rosterContext.tableSessionId
          || snapshot.tournament_table_id !== rosterContext.tournamentTableId || snapshot.control_epoch !== rosterContext.controlEpoch
          || !current?.id || current.id !== seat?.id || current.seat_number !== args.seatNumber
          || !current.player_id || !Number.isInteger(current.entry_number)) return refreshNeeded();
        setPlayers(prev => prev.map(player => player.seat_number === current.seat_number
          && player.player_id === current.player_id && player.entry_number === current.entry_number
          ? { ...player, display_name: current.player_name || player.display_name, avatar_url: current.avatar_url ?? null }
          : player));
      } else {
        setPlayers(prev => prev.map(player => player.seat_number === seat.seat_number
          ? { ...player, display_name: seat.player_name || player.display_name, avatar_url: seat.avatar_url ?? null }
          : player));
      }
      return { ok: true };
    },
    [tournamentId, tableId, isReadOnly, user, rosterContext]
  );

  // ----- Table select -----------------------------------------------------
  const handleTableChange = useCallback(
    async (newTableId: string) => {
      if (voidOwnsSubmittingRef.current || manualCardsOwnsSubmittingRef.current) {
        voidOwnsSubmittingRef.current = false;
        manualCardsOwnsSubmittingRef.current = false;
        setSubmitting(false);
      }
      rosterTokensRef.current.clear();
      const loadToken = tableLoadGuardRef.current.begin(newTableId);
      const isCurrentLoad = () => tableLoadGuardRef.current.isCurrent(loadToken);
      const contextScope=JSON.stringify([tournamentId,newTableId,user?.id??null]);
      setTableContextRead({scope:contextScope,state:'loading'});
      setTableSelectionNotice(null);
      actionScopeRef.current = `${newTableId}:draft`;
      blockedActionScopeRef.current = null;
      setActionSyncBlocked(false);
      setTableId(newTableId);
      setHandId(null);
      setHandStarted(false);
      setLastHandId(null);
      setButtonConfirmed(false);
      setBlindLineageUnavailable(true);
      // P2-5: a fresh table load resets the dead-button anchor → the first hand has no
      // suggestion (operator sets the button); subsequent hands auto-suggest.
      setLastBlindLineage(null);
      setButtonOverridden(false);
      // A5: a stale orphan from the PREVIOUS table must never leak into this one —
      // re-armed below only if the NEW table actually has one in progress.
      setOrphanHand(null);
      setAutoResumeArmed(null);
      const tbl = availableTables.find((t) => t.id === newTableId);
      setTableName(tbl?.name || newTableId.slice(0, 8));
      if (!newTableId) {
        setPlayers([]);
        setTableContextRead(null);
        return;
      }

      let contextComplete=false;
      try {
      // P2-5: physical seat capacity for the dead-button ring (read-only; default 9).
      const { data: tableMeta } = await observeTrackerContextRead(supabase
        .from("tournament_tables")
        .select("max_seats, table_session_id")
        .eq("tournament_id", tournamentId)
        .eq(FEATURES.floorDeferredTrackerMoveV1 && tbl?.tableSessionId ? "id" : "table_id",
          FEATURES.floorDeferredTrackerMoveV1 && tbl?.tableSessionId ? tbl.tournamentTableId! : newTableId)
        .maybeSingle());
      if (!isCurrentLoad()) return;
      const loadedMaxSeats = tbl?.maxSeats ?? (tableMeta as any)?.max_seats ?? 9;
      const loadedSessionId = tbl?.tableSessionId ?? (tableMeta as any)?.table_session_id ?? null;
      loadedTableSessionRef.current = { tournamentId, tableId: newTableId, sessionId: loadedSessionId };
      // Hands FK-reference the tournament-table incarnation, never the reusable
      // physical table used by the table picker. Keep the UI selection separate.
      const handTableId = tbl?.tournamentTableId ?? newTableId;
      setMaxSeats(loadedMaxSeats);

      // trackerSeatSetup: pull the per-seat avatar_url under the flag. If the migration
      // isn't applied yet the column is missing → 42703 → mark unsupported + retry
      // without it (roster still loads; avatars fall back to profiles). Flag OFF → the
      // select is the current column list, byte-identical.
      const baseCols = "player_id, entry_number, seat_number, chip_count, player_name";
      const wantAvatar = FEATURES.trackerSeatSetup;
      let loadedSeats: any[] | null = null;
      let error: any = null;
      if (wantAvatar && loadedSessionId && tbl?.tournamentTableId && Number.isInteger(tbl.controlEpoch)) {
        const r = await observeTrackerContextRead(supabase.rpc(rosterSnapshotRpc as any, {
          p_tournament_id: tournamentId, p_tournament_table_id: tbl.tournamentTableId,
          p_table_session_id: loadedSessionId, p_expected_epoch: tbl.controlEpoch,
        }));
        if (!isCurrentLoad()) return;
        const snapshot = r.data as any;
        if (!r.error && snapshot?.ok === false && snapshot.error === 'actor_not_authorized') {
          setTableSelectionNotice('Quyền hoặc phiên/chế độ bàn đã thay đổi. Quay lại danh sách bàn để xác minh lại trước khi nhập hand mới.');
          rosterTokensRef.current.clear();
          setPlayers([]);
          return;
        }
        if (r.error || snapshot?.ok !== true || snapshot.table_session_id !== loadedSessionId
          || snapshot.tournament_table_id !== tbl.tournamentTableId || snapshot.control_epoch !== tbl.controlEpoch
          || !Array.isArray(snapshot.seats) || snapshot.seats.length !== loadedMaxSeats
          || snapshot.seats.some((item: any) => !Number.isInteger(item.seat_number) || typeof item.token !== "string")) {
          error = r.error ?? new Error("Invalid roster snapshot");
        } else {
          rosterTokensRef.current.clear();
          snapshot.seats.forEach((item: any) => rosterTokensRef.current.set(
            `${user?.id}:${tournamentId}:${loadedSessionId}:${tbl.controlEpoch}:${item.seat_number}`, item.token));
          loadedSeats = snapshot.seats.filter((item: any) => item.seat !== null).map((item: any) => item.seat);
        }
      } else if (wantAvatar) {
        let seatQuery = supabase
          .from("tournament_seats")
          .select(`${baseCols}, avatar_url`)
          .eq("tournament_id", tournamentId)
          .eq("is_active", true);
        seatQuery = loadedSessionId && tbl?.tournamentTableId
          ? seatQuery.filter("tournament_table_id", "eq", tbl.tournamentTableId)
            .filter("table_session_id", "eq", loadedSessionId)
          : seatQuery.eq("table_id", newTableId);
        const r = await observeTrackerContextRead(seatQuery.order("seat_number"))
          .catch(() => ({ data: null, error: new Error("seat_read_unavailable") }));
        if (!isCurrentLoad()) return;
        if (r.error && (r.error as any).code === "42703") {
          setAvatarSupported(false);
        } else {
          loadedSeats = r.data as any[] | null;
          error = r.error;
        }
      }
      if (loadedSeats === null && error === null) {
        let seatQuery = supabase
          .from("tournament_seats")
          .select(baseCols)
          .eq("tournament_id", tournamentId)
          .eq("is_active", true);
        seatQuery = loadedSessionId && tbl?.tournamentTableId
          ? seatQuery.filter("tournament_table_id", "eq", tbl.tournamentTableId)
            .filter("table_session_id", "eq", loadedSessionId)
          : seatQuery.eq("table_id", newTableId);
        const r = await observeTrackerContextRead(seatQuery.order("seat_number"))
          .catch(() => ({ data: null, error: new Error("seat_read_unavailable") }));
        if (!isCurrentLoad()) return;
        loadedSeats = r.data as any[] | null;
        error = r.error;
      }

      if (!isCurrentLoad()) return;
      if (error) {
        toast.error("Không thể tải danh sách người chơi");
        setPlayers([]);
        return;
      }
      if (!loadedSeats?.length) {
        contextComplete=true;
        setPlayers([]);
        if (FEATURES.floorDeferredTrackerMoveV1) {
          setAvailableTables((previous) => previous.map((table) =>
            table.id === newTableId ? { ...table, playerCount: 0, hasLiveHand: false } : table));
        }
        return;
      }

      if (FEATURES.floorDeferredTrackerMoveV1) {
        setAvailableTables((previous) => previous.map((table) =>
          table.id === newTableId ? { ...table, playerCount: loadedSeats.length } : table));
      }

      const newPlayers: PlayerState[] = loadedSeats.map((s) => ({
        player_id: s.player_id,
        entry_number: s.entry_number,
        seat_number: s.seat_number,
        display_name: (s as any).player_name || s.player_id.slice(0, 6),
        starting_stack: s.chip_count,
        current_stack: s.chip_count,
        is_active: true,
        position: "",
        current_bet: 0,
        total_bet: 0,
        is_folded: false,
        is_all_in: false,
      }));
      const seatPlayerIds = [...new Set(newPlayers.map((p) => p.player_id))];
      const avatarByUser = new Map<string, string | null>();
      if (seatPlayerIds.length) {
        const { data: seatProfiles } = await observeTrackerContextRead(supabase
          .from("profiles")
          .select("user_id, avatar_url")
          .in("user_id", seatPlayerIds));
        if (!isCurrentLoad()) return;
        (seatProfiles ?? []).forEach((p: any) => avatarByUser.set(p.user_id, p.avatar_url ?? null));
      }
      // Avatar priority: operator-set per-seat avatar wins over the player's profile pic;
      // a walk-in with no profile uses the seat avatar (or initials).
      setPlayers(
        newPlayers.map((p, i) => ({
          ...p,
          avatar_url: (loadedSeats![i] as any)?.avatar_url ?? avatarByUser.get(p.player_id) ?? null,
        }))
      );
      // Clear the previous hand without requesting a new number yet. The orphan
      // lookup below owns identity resolution and only asks for the next number
      // after it proves there is no in-progress hand on this exact table.
      resetHand({ tableId: newTableId, loadToken, loadNextHandNumber: false });

      const activeNums = loadedSeats
        .filter((s) => s.player_id)
        .map((s) => s.seat_number)
        .sort((a, b) => a - b);

      const { data: lastHand, error: lastHandReadError } = loadedSessionId
        ? await observeTrackerContextRead(supabase.from("tournament_hands")
          .select("id, button_seat, status, is_voided")
          .eq("tournament_id", tournamentId)
          .eq("table_id", handTableId)
          .filter("table_session_id", "eq", loadedSessionId)
          .order("hand_number", { ascending: false })
          .limit(1).maybeSingle()).catch(() => ({ data: null, error: new Error("last_hand_read_unavailable") }))
        : { data: null, error: null };

      if (!isCurrentLoad()) return;
      const previousRead = lastHandReadError ? { available: false as const }
        : lastHand?.id && lastHand.status === "completed" && !lastHand.is_voided
          ? await readBlindLineageState(lastHand.id) : { available: true as const, lineage: null };
      if (!isCurrentLoad()) return;
      if (!previousRead.available) {
        setTableSelectionNotice(LINEAGE_READ_UNAVAILABLE);
        setPlayers([]);
        setTableId("");
        toast.error(LINEAGE_READ_UNAVAILABLE);
        return;
      }
      const previousLineage = previousRead.lineage;
      setBlindLineageUnavailable(false);
      setLastBlindLineage(previousLineage);
      const restoredSuggestion = nextButtonFromBlindLineage({
        maxSeats: loadedMaxSeats,
        occupiedSeats: activeNums,
        previousDealtSeats: previousLineage?.previousDealtSeats ?? [],
        previousButtonSeat: previousLineage?.previousButtonSeat ?? null,
        previousSbPosition: previousLineage?.previousSbPosition ?? null,
        previousBbSeat: previousLineage?.previousBbSeat ?? null,
      });
      if (restoredSuggestion) {
        setButtonSeat(restoredSuggestion.buttonSeat);
        setButtonConfirmed(true);
      } else {
        setButtonSeat(lastHand?.button_seat ?? activeNums[0] ?? 1);
        setButtonConfirmed(false);
      }

      const identity = await resolveTableHandIdentity({
        loadOrphan: async () => {
          // Physical table identity alone must not resurrect an older session.
          if (!loadedSessionId) return null;
          const { data, error: orphanError } = await observeTrackerContextRead(supabase
            .from("tournament_hands")
            .select("id, hand_number")
            .eq("tournament_id", tournamentId)
            .eq("table_id", handTableId)
            .filter("table_session_id", "eq", loadedSessionId)
            .eq("status", "in_progress")
            .limit(1)
            .maybeSingle());
          if (orphanError) throw orphanError;
          return data;
        },
        loadNextHandNumber: async () => {
          const { data, error: nextNumberError } = await observeTrackerContextRead(supabase.rpc(
            "get_next_hand_number",
            buildNextHandNumberRequest(tournamentId, handTableId),
          ));
          if (nextNumberError || data == null) {
            throw nextNumberError ?? new Error("Could not load the next hand number");
          }
          return Number(data);
        },
        isCurrent: isCurrentLoad,
      }).catch((error: unknown) => {
        if (isCurrentLoad()) {
          toast.error(error instanceof Error ? error.message : "Không tải được trạng thái hand của bàn");
        }
        return null;
      });
      if (!identity) return;
      if (identity.kind === "stale") return;
      if (FEATURES.floorDeferredTrackerMoveV1) {
        setAvailableTables((previous) => previous.map((table) =>
          table.id === newTableId ? { ...table, hasLiveHand: identity.kind === "resume" } : table));
      }
      if (identity.kind === "resume") {
        setOrphanHand(identity.hand);
        setAutoResumeArmed(identity.hand.id); // A5: fires once seats for THIS table have loaded
      } else {
        setHandNumber(identity.handNumber);
        if (!restoredSuggestion && lastHand?.id) {
          toast.warning("Không đủ vị trí blind của hand trước để gợi ý BTN. Hãy chọn BTN thủ công.");
        }
        // Reloading the same verified session must not lose recovery of its
        // latest completed hand. The server still rechecks every void blocker.
        setLastHandId(lastHand?.status === "completed" && lastHand.is_voided === false
          ? lastHand.id : null);
      }
      contextComplete=true;
      }catch{
        if(isCurrentLoad())setTableSelectionNotice("Không tải được trạng thái bàn. Chưa thể xác minh roster hoặc hand hiện tại.");
      }finally{
        if(isCurrentLoad())setTableContextRead({scope:contextScope,state:contextComplete?'ready':'error'});
      }
    },
    [availableTables, tournamentId, resetHand,user?.id]
  );

  const handlePickTable = useCallback(
    (id: string) => {
      setTableSelectionNotice(null);
      setTableParam(id);
      void handleTableChange(id);
    },
    [setTableParam, handleTableChange]
  );

  const backToTableMap = useCallback(() => {
    tableLoadGuardRef.current.begin("");
    setTableContextRead(null);
    setTableId("");
    setTableName("");
    setPlayers([]);
    setOrphanHand(null);
    setTableSelectionNotice(null);
    resumedTableRef.current = null;
    setTableParam(null);
    setTableReloadAttempt((attempt) => attempt + 1);
  }, [setTableParam]);

  // trackerMultiTable: claim a STALE lock, then open the table (its orphan hand
  // resumes as usual). Two-writer safety is on the server — takeover_hand_lock refuses
  // a still-fresh lock; the loser's next write is refused by tracker_lock_blocks.
  const handoffBusy=useRef(false);
  const transferred=!!handId && handoffLost===handId;
  useEffect(()=>{
    if(!user?.id||!handId||!handStarted||!tournamentId||!tableId)return;
    let disposed=false,busy=false;
    const check=async()=>{
      if(busy||disposed)return;
      busy=true;
      try{
        const {data,error}=await observeTrackerContextRead(supabase.rpc("get_tracker_table_locks" as any,{p_tournament_id:tournamentId,p_actor_user_id:user.id}));
        if(disposed||error)return;
        const result=data as {ok?:boolean;locks?:Array<{hand_id:string;is_self:boolean;locked_by_user_id:string|null}>};
        const lock=result?.ok&&result.locks?.find(row=>row.hand_id===handId);
        if(!lock)return;
        if(lock.locked_by_user_id&&!lock.is_self){
          lose(handId);setIsReadOnly(true);
        }else if(transferred&&lock.is_self){
          lose("");
          await handleTableChange(tableId);
        }
      }catch{/* normal heartbeat handles connectivity failures */}finally{busy=false}
    };
    const timer=setInterval(check,5000);
    return ()=>{disposed=true;clearInterval(timer)};
  },[user?.id,tournamentId,handId,handStarted,tableId,transferred]);
  const handoff=async(id:string,physical:string,giveBack=false)=>{
    const table=availableTables.find(t=>t.id===physical);
    if(floorScope!==startScope||!table?.tableSessionId||!table.controlEpoch||!table.tournamentTableId||handoffBusy.current||submitting||actionSyncBlocked)return;
    const scope=rosterScopeRef.current;
    handoffBusy.current=true;
    const key=JSON.stringify(["floor-transfer",user?.id,id,table.tableSessionId,table.controlEpoch,giveBack]);
    try{
      const request=sessionStorage.getItem(key)??crypto.randomUUID();
      sessionStorage.setItem(key,request);
      const {error,data}=await supabase.rpc("variance_handoff" as never,{p_hand:id,p_table:table.tournamentTableId,p_session:table.tableSessionId,p_epoch:table.controlEpoch,p_return:giveBack,p_request:request} as never);
      if(scope!==rosterScopeRef.current)return;
      if(error?.message==="floor_tracker_required"){
        sessionStorage.removeItem(key);
        toast.error("Floor cần thêm quyền Tracker để tiếp quản. Bàn vẫn do Tracker hiện tại giữ.");
        return;
      }
      if(error||!data||(data as {request:string}).request!==request)throw new Error();
      sessionStorage.removeItem(key);
      if(giveBack){setIsReadOnly(true);setHandId(null);setHandStarted(false);backToTableMap()}
      else await handleTableChange(physical);
    }catch{if(scope===rosterScopeRef.current)toast.error("Chưa xác minh chuyển quyền. Kiểm tra phân công và tải lại bàn.")}
    finally{handoffBusy.current=false}
  };
  const handleTakeoverLock = useCallback(
    async (handId: string, tableIdToOpen: string, force = false) => {
      if (!user?.id) return;
      const { data, error } = await supabase.rpc("takeover_hand_lock" as any, {
        p_hand_id: handId,
        p_force: force,
        p_actor_user_id: user.id,
      });
      if (error) {
        if ((error as any).code === "42883") {
          toast.error("Tính năng tiếp quản bàn chưa được áp dụng trên máy chủ.");
          return;
        }
        toast.error(error.message || "Không tiếp quản được bàn");
        return;
      }
      const res = data as { ok: boolean; error?: string; age_seconds?: number } | null;
      if (!res?.ok) {
        const map: Record<string, string> = {
          actor_not_allowed: "Phiên đăng nhập không hợp lệ — hãy tải lại trang.",
          actor_not_authorized: "Bạn không có quyền bàn này (cần tracker/floor).",
          lock_fresh: "Bàn vẫn đang được người khác thao tác — chưa thể tiếp quản.",
          force_requires_floor: "Chỉ floor mới buộc tiếp quản được bàn đang hoạt động.",
          hand_not_in_progress: "Ván đã kết thúc — hãy tải lại danh sách bàn.",
          hand_not_found: "Không tìm thấy ván — hãy tải lại danh sách bàn.",
        };
        toast.error(map[res?.error ?? ""] ?? res?.error ?? "Không tiếp quản được bàn");
        return;
      }
      toast.success("Đã tiếp quản bàn");
      handlePickTable(tableIdToOpen);
    },
    [user, handlePickTable]
  );

  // Resume the table from the URL once, when the list is ready and nothing selected.
  useEffect(() => {
    const tableFromUrl = searchParams.get("table");
    if (
      !tableFromUrl ||
      tableId ||
      tableLoadState !== "ready" ||
      loadedTablesTournamentRef.current !== tournamentId
    ) {
      return;
    }
    if (resumedTableRef.current === tableFromUrl) return;
    resumedTableRef.current = tableFromUrl;
    if (!availableTables.some((t) => t.id === tableFromUrl)) {
      setTableSelectionNotice("Bàn được yêu cầu không thuộc giải đang mở. Hãy chọn một bàn trong danh sách.");
      setTableParam(null);
      return;
    }
    setTableSelectionNotice(null);
    void handleTableChange(tableFromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableTables, searchParams, tableId, tableLoadState, tournamentId]);

  // ----- Derived ----------------------------------------------------------
  const tournamentTableId = useMemo(
    () => availableTables.find((table) => table.id === tableId)?.tournamentTableId ?? null,
    [availableTables, tableId],
  );

  const potSize = useMemo(
    () =>
      actions.reduce((sum, a) => {
        if (["bet", "raise", "call", "all_in", "post_sb", "post_bb", "post_ante"].includes(a.action_type)) {
          return sum + a.amount;
        }
        return sum;
      }, 0),
    [actions]
  );

  const highestBet = useMemo(
    () => Math.max(0, ...players.filter((p) => !p.is_folded).map((p) => p.current_bet)),
    [players]
  );

  const bigBlindAntePlayerId = useMemo(() => blindLevelSnapshot?.big_blind_ante_only
    ? players.find(player => player.seat_number === blindLevelSnapshot.big_blind_seat)?.player_id
    : undefined, [blindLevelSnapshot, players]);
  const bigBlindAntePaid = useMemo(() => actions.reduce((sum, action) => sum
    + (action.action_type === "post_ante" && action.player_id === bigBlindAntePlayerId ? action.amount : 0), 0),
  [actions, bigBlindAntePlayerId]);

  // Review uses the same action-derived pot math as Finish. Keep the live gross
  // contribution display separate: it may still include a provisional return.
  const reviewPotBreakdown = useMemo(() => computePotBreakdown(contributionsFromActions(
    actions.map((action) => ({ player_id: action.player_id, action_type: action.action_type, action_amount: action.amount })),
    bigBlindAntePlayerId,
  )), [actions, bigBlindAntePlayerId]);

  const potBreakdown = useMemo(
    () =>
      computePotBreakdown(
        players.map((p) => ({ player_id: p.player_id, total_bet: p.total_bet, is_folded: p.is_folded,
          ...(p.player_id === bigBlindAntePlayerId ? { big_blind_ante: bigBlindAntePaid } : {}) }))
      ),
    [players, bigBlindAntePlayerId, bigBlindAntePaid]
  );

  const playerName = useCallback(
    (id: string) => players.find((p) => p.player_id === id)?.display_name || id.slice(0, 6),
    [players]
  );

  const activePlayers = useMemo(() => players.filter((p) => !p.is_folded && !p.is_all_in), [players]);

  // Dealer entry follows the physical button, independent of replay presentation.
  const showdownOrderIds = useMemo<string[] | undefined>(() => {
    if (!FEATURES.trackerShowdownRevealOrder) return undefined;
    const shown = players.filter((p) => !p.is_folded);
    if (shown.length <= 1) return undefined;
    const seatToPid = new Map(shown.map((p) => [p.seat_number, p.player_id]));
    return showdownRevealOrder({ shownSeatNumbers: shown.map((p) => p.seat_number), buttonSeat })
      .map((sn) => seatToPid.get(sn))
      .filter((x): x is string => !!x);
  }, [players, buttonSeat]);

  const usedCards = useMemo(() => {
    const s = new Set<Card>();
    communityCards.filter((c): c is Card => c !== null).forEach((c) => s.add(c));
    Object.values(playerHoleCards).flat().filter((c): c is Card => c !== null).forEach((c) => s.add(c));
    return s;
  }, [communityCards, playerHoleCards]);

  const bigBlind = useMemo(() => actions.find((a) => a.action_type === "post_bb")?.amount ?? 0, [actions]);

  const activeSeatNums = useMemo(() => players.map((p) => p.seat_number), [players]);
  // Dead-button SUGGESTION from the PREVIOUS hand's recorded blind positions. Pre-hand
  // default; stays active until the operator explicitly resets and selects a seat.
  const deadButtonSuggestion = useMemo(
    () => blindLineageUnavailable ? null : nextButtonFromBlindLineage({
      maxSeats, occupiedSeats: activeSeatNums,
      previousDealtSeats: lastBlindLineage?.previousDealtSeats ?? [],
      previousButtonSeat: lastBlindLineage?.previousButtonSeat ?? null,
      previousSbPosition: lastBlindLineage?.previousSbPosition ?? null,
      previousBbSeat: lastBlindLineage?.previousBbSeat ?? null,
    }),
    [maxSeats, activeSeatNums, lastBlindLineage, blindLineageUnavailable]
  );
  const suggestionActive = !!deadButtonSuggestion && !buttonOverridden;
  const rawBlinds = useMemo(() => blindSeats(activeSeatNums, buttonSeat), [activeSeatNums, buttonSeat]);
  // 🔴 CARRY-FORWARD: when the suggestion is active the SB/BB shown to the operator
  // come from the dead-button suggestion (correct under empty seats), NOT blindSeats —
  // which would mislabel the SB when the button/SB sit on empty seats.
  const activeBlindSlots=handStarted&&resumedBlindSlots?.handId===handId?resumedBlindSlots:null;
  const blindSbSeat = activeBlindSlots ? activeBlindSlots.sbSeat : suggestionActive ? deadButtonSuggestion!.sbSeat : rawBlinds.sbSeat;
  const blindBbSeat = activeBlindSlots ? activeBlindSlots.bbSeat : suggestionActive ? deadButtonSuggestion!.bbSeat : rawBlinds.bbSeat;
  // The suggestion auto-applies its dead SB; the operator can still toggle deadSb on.
  const effectiveDeadSb = (activeBlindSlots ? activeBlindSlots.deadSb : suggestionActive && deadButtonSuggestion!.deadSb) || deadSb;
  // The engine honors the dead-button BB only while the suggestion is active.
  const bbSeatOverride = activeBlindSlots ? activeBlindSlots.bbSeat : suggestionActive ? deadButtonSuggestion!.bbSeat : undefined;
  const positionsBySeat = useMemo(() => {
    const sbSeat = handStarted
      ? actions.find((action) => action.action_type === "post_sb")?.seat_number ?? (effectiveDeadSb ? null : blindSbSeat)
      : blindSbSeat;
    const bbSeat = handStarted
      ? actions.find((action) => action.action_type === "post_bb")?.seat_number ?? blindBbSeat
      : blindBbSeat;
    return getBlindSlotSeatPositions(activeSeatNums, buttonSeat, effectiveDeadSb ? null : sbSeat, bbSeat);
  }, [activeSeatNums, buttonSeat, handStarted, actions, blindSbSeat, blindBbSeat, effectiveDeadSb]);
  const firstActorSeat = useMemo(() => {
    if (blindBbSeat == null) return firstPreflopActor(activeSeatNums, buttonSeat);
    const ring = [...activeSeatNums].sort((a, b) => a - b);
    return ring.find((s) => s > blindBbSeat) ?? ring[0] ?? null; // first live seat left of the (effective) BB
  }, [activeSeatNums, buttonSeat, blindBbSeat]);

  // P2-5: pre-fill the suggested button (incl. a dead/empty seat) pre-hand, until the
  // operator resets the button. Suggestion depends on prevBb/occupancy, not
  // buttonSeat → no loop.
  useEffect(() => {
    if (suggestionActive && !handStarted && deadButtonSuggestion) {
      setButtonSeat(deadButtonSuggestion.buttonSeat);
      setButtonConfirmed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionActive, handStarted, deadButtonSuggestion?.buttonSeat]);

  const engineState = useMemo<EngineState>(
    () => ({
      seats: players.map((p) => ({
        player_id: p.player_id,
        seat_number: p.seat_number,
        starting_stack: p.starting_stack,
        stack: p.current_stack,
        street_committed: p.current_bet,
        total_committed: p.total_bet,
        folded: p.is_folded,
        all_in: p.is_all_in,
      })),
      buttonSeat,
      street: currentStreet,
      streetActions: actions
        .filter((a) => a.street === currentStreet)
        .map((a) => ({ player_id: a.player_id, seat_number: a.seat_number, action_type: a.action_type })),
      canonicalActions: actions.map((a) => ({
        player_id: a.player_id,
        street: a.street,
        action_type: a.action_type as "fold" | "check" | "call" | "bet" | "raise" | "all_in" | "post_sb" | "post_bb" | "post_ante",
        action_amount: a.amount,
        action_order: a.action_order,
      })),
      bigBlind,
      deadSb: effectiveDeadSb,
      bbSeatOverride,
      // UAT wave 2 (Fix 1): cover-call runout waiver — module const, no dep needed.
      // Flag OFF ⇒ field false ⇒ engine behavior byte-identical to today.
      coverCallWaiver: FEATURES.trackerCoverCallRunout,
    }),
    [players, buttonSeat, currentStreet, actions, bigBlind, effectiveDeadSb, bbSeatOverride]
  );
  const engineActor = useMemo(() => actorToAct(engineState), [engineState]);

  // ----- Blind-setup snapshot (Layer 1, read-only RPC, never persisted) ---
  useEffect(() => {
    if (!handStarted || blindLevelSnapshot != null) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.rpc("get_tournament_clock", { p_tournament_id: tournamentId });
      if (cancelled) return;
      const snap = snapshotBlindLevel((data as any)?.current_level ?? null);
      setBlindLevelSnapshot(snap);
      setLiveLevelNumber(snap.level_number);
      setBlindFetchedAt(new Date());
      // A1 zero-guard (flag ON): a failed/empty clock (BB 0) must NOT auto-fill —
      // leave the inputs manual (the levelMissing warning shows) instead of seeding 0.
      // Flag OFF → today's exact behavior (set whatever the snapshot holds).
      if (!FEATURES.trackerBlindAutoSeed || snap.big_blind > 0) {
        setSbAmount(snap.small_blind);
        setBbAmount(snap.big_blind);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handStarted, blindLevelSnapshot, tournamentId]);

  useEffect(() => {
    if (!handStarted) return;
    let cancelled=false,inFlight=false;
    const id = setInterval(async () => {
      if(inFlight)return;
      inFlight=true;
      const sequence=++liveClockReadSequence.current;
      const scope=actionScopeRef.current,generation=rosterGenerationRef.current,authGeneration=userAuthGeneration.current;
      try{
        const { data,error } = await observeTrackerContextRead(supabase.rpc("get_tournament_clock", { p_tournament_id: tournamentId }));
        if(cancelled||sequence!==liveClockReadSequence.current||!rosterMountedRef.current||scope!==actionScopeRef.current
          ||generation!==rosterGenerationRef.current||authGeneration!==userAuthGeneration.current)return;
        const cl = ((data as {current_level?:ClockLevel}|null)?.current_level ?? null);
        if(error||!cl||typeof cl!=='object'||Array.isArray(cl))return;
        setLiveLevelNumber(cl.level_number ?? null);
        setLiveLevel(cl);
      }catch{
        // A failed background read is not evidence that the verified level vanished.
      }finally{inFlight=false;}
    }, 25000);
    return () => {cancelled=true;clearInterval(id);};
  }, [handStarted, tournamentId]);


  const flowInput = useMemo(() => {
    const streetActions = actions.filter((a) => a.street === currentStreet);
    const acted = new Set(
      streetActions
        .filter((a) => !["post_sb", "post_bb", "post_ante"].includes(a.action_type))
        .map((a) => a.player_id)
    );
    const lastActorSeat = streetActions.length ? streetActions[streetActions.length - 1].seat_number : buttonSeat;
    return {
      players: players.map((p) => ({
        player_id: p.player_id,
        seat_number: p.seat_number,
        starting_stack: p.starting_stack,
        current_bet: p.current_bet,
        current_stack: p.current_stack,
        is_folded: p.is_folded,
        is_all_in: p.is_all_in,
      })),
      buttonSeat,
      actedThisStreet: acted,
      lastActorSeat,
      bigBlind,
      currentStreet,
      canonicalActions: actions.map((a) => ({
        player_id: a.player_id,
        street: a.street,
        action_type: a.action_type as "fold" | "check" | "call" | "bet" | "raise" | "all_in" | "post_sb" | "post_bb" | "post_ante",
        action_amount: a.amount,
        action_order: a.action_order,
      })),
    };
  }, [actions, currentStreet, players, buttonSeat, bigBlind]);

  const toActId = engineActor?.player_id ?? null;

  const effectiveActorId = useMemo(() => {
    if (selectedActorId) {
      const p = players.find((x) => x.player_id === selectedActorId);
      if (p && !p.is_folded && !p.is_all_in) return selectedActorId;
    }
    return toActId;
  }, [selectedActorId, players, toActId]);

  const actorPlayer = useMemo(
    () => players.find((p) => p.player_id === effectiveActorId) ?? null,
    [players, effectiveActorId]
  );
  const actorViewData = useMemo(
    () => actorView(flowInput, effectiveActorId ?? undefined),
    [flowInput, effectiveActorId]
  );
  const actorPos = actorPlayer ? positionsBySeat.get(actorPlayer.seat_number) || "" : "";
  const sbPosted = useMemo(() => actions.some((a) => a.action_type === "post_sb"), [actions]);
  const bbPosted = useMemo(() => actions.some((a) => a.action_type === "post_bb"), [actions]);
  // P2-3: a dead-SB hand needs only the BB posted.
  const blindsConfirmed = blindsConfirmedLocal || (bbPosted && (effectiveDeadSb || sbPosted));
  const isHeadsUp = players.length === 2;
  const blindLevelMissing = !blindLevelSnapshot || blindLevelSnapshot.level_number == null;
  const blindLevelChanged = hasLevelChangedDuringHand(blindLevelSnapshot, { level_number: liveLevelNumber });

  // trackerWorkflowAids: "Lấy blind mới ngay" — pull the live clock level on demand (the
  // 25s poll may be stale after a level change). Re-seeds the SB/BB INPUTS + re-snapshots
  // (so provenance/banner agree) ONLY when no blind has been posted yet this hand; once a
  // blind is posted it refreshes the live level for the banner but never touches amounts.
  // Placed AFTER sbPosted/bbPosted so the useCallback deps are initialized (no TDZ).
  const refreshLiveLevel = useCallback(async () => {
    const sequence=++liveClockReadSequence.current;
    const scope=actionScopeRef.current,generation=rosterGenerationRef.current,authGeneration=userAuthGeneration.current;
    const isCurrent=()=>sequence===liveClockReadSequence.current&&rosterMountedRef.current&&scope===actionScopeRef.current
      &&generation===rosterGenerationRef.current&&authGeneration===userAuthGeneration.current;
    try {
    const { data, error } = await observeTrackerContextRead(supabase.rpc("get_tournament_clock", { p_tournament_id: tournamentId }));
    if(!isCurrent())return;
    const cl = ((data as {current_level?:ClockLevel}|null)?.current_level ?? null);
    if(error||!cl||typeof cl!=='object'||Array.isArray(cl))throw new Error('clock_read_unverified');
    setLiveLevelNumber(cl?.level_number ?? null);
    setLiveLevel(cl);
    if (cl && (cl.big_blind ?? 0) > 0 && !blindLevelCanonical && !sbPosted && !bbPosted) {
      const snap = snapshotBlindLevel(cl);
      setBlindLevelSnapshot(snap);
      setSbAmount(snap.small_blind);
      setBbAmount(snap.big_blind);
      setBlindFetchedAt(new Date());
      toast.success(`Đã lấy mức blind mới: Level ${snap.level_number ?? "?"}`);
    } else {
      toast.info("Đã cập nhật mức blind hiện tại (ván đã đặt blind — không đổi số).");
    }
    } catch {
      if(isCurrent())toast.error("Không tải được blind hiện tại. Giữ mức đã xác minh; hãy thử lại.");
    }
  }, [tournamentId, blindLevelCanonical, sbPosted, bbPosted]);

  const isReview = Object.keys(endingStacks).length > 0;
  const isSummary = isReview;
  const conservationOk = useMemo(() => {
    const start = players.reduce((s, p) => s + p.starting_stack, 0);
    const end = players.reduce((s, p) => s + (endingStacks[p.player_id] ?? p.current_stack), 0);
    return start === end;
  }, [players, endingStacks]);
  const winnerDetermined = useMemo(
    () => players.some((p) => (endingStacks[p.player_id] ?? p.current_stack) > p.current_stack),
    [players, endingStacks]
  );
  const reviewValid = isReview && conservationOk && winnerDetermined;
  const allInRunout = isRunout(engineState.seats);
  const workflowState = deriveTrackerWorkflowState({
    handStarted,
    blindsConfirmed,
    currentStreet,
    persistedBoardCount,
    isReview,
    reviewValid,
    submitted: false,
    // P2-2 all-in runout reveal-first
    isRunout: allInRunout,
    bettingClosed: isRoundComplete(engineState),
    revealDone,
  });
  const showBlindSetup = workflowState === "setup_blinds" && players.length >= 2;
  const showBoardEntry = isBoardEntryState(workflowState);
  const boardEntryStreetNow = boardEntryStreet(workflowState);
  const showShowdownInput = workflowState === "showdown_input";
  const showRunoutReveal = workflowState === "runout_reveal";
  const showActionStep = isActionState(workflowState);

  const needsPostSB = engineActor?.needsPost === "post_sb";
  const needsPostBB = engineActor?.needsPost === "post_bb";

  // ----- Write-only URL mirror (hand/street/actor). Never read back. ------
  useEffect(() => {
    if (!handStarted) return;
    const next = new URLSearchParams(spRef.current);
    if (handNumber !== "") next.set("hand", String(Number(handNumber)));
    next.set("street", currentStreet);
    if (actorPlayer) next.set("actor", String(actorPlayer.seat_number));
    else next.delete("actor");
    const cur = spRef.current.toString();
    if (next.toString() !== cur) setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handStarted, handNumber, currentStreet, actorPlayer?.seat_number]);

  // ----- Handlers ---------------------------------------------------------
  // A2 re-entry guard: `submitting` disables the button, but a fast double-tap can fire
  // twice before React flushes state — the ref blocks the second call synchronously so a
  // duplicate/orphan hand can never be started.
  const startingRef = useRef(false);
  const resumeVoiceScope = useRef<string | null>(null);
  const [voiceStart, setVoiceStart] = useState<{scope: string; number: number; table: string; previous?: string; until: number} | null>(null);
  const [voiceBlinds, setVoiceBlinds] = useState<string | null>(null);
  const requestVoiceStart = useCallback((number: number, previous?: string) => {
    if (tournamentTableId) setVoiceStart({scope: rosterScope, number, previous, table:tournamentTableId, until:Date.now()+15000});
  }, [tournamentTableId, rosterScope]);
  const handleStartHand = async () => { await startWithBlinds(false); };
  const startWithBlinds = async (voice: boolean) => {
    if (startingRef.current) return;
    if (blindLineageUnavailable) { toast.error(LINEAGE_READ_UNAVAILABLE); return; }
    if (startCapability !== "allowed") {
      toast.error(startCapability === "denied" ? "Quyền Floor không bao gồm bắt đầu hand. Cần quyền Tracker của CLB." : "Chưa xác minh được quyền bắt đầu hand. Hãy tải lại trước khi gửi.");
      return;
    }
    if (!tableId || !handNumber || !user?.id) return;
    // Read the durable journal at the write boundary too: another tab may have
    // created an uncertain Finish since this render. Starting a new hand is not
    // a substitute for proving that exact prior intent committed or cancelled.
    if (pendingFinishError) { toast.error(pendingFinishError); return; }
    try {
      const identity = { actor_id: user.id, tournament_id: tournamentId,
        tournament_table_id: rosterContext?.tournamentTableId ?? tableId };
      adoptManualFinishJournals(localStorage, sessionStorage, identity);
      const pending = listManualFinishJournals(localStorage, identity)[0];
      if (pending) {
        setPendingFinish(pending);
        toast.error("Còn yêu cầu Finish chưa xác minh. Đối chiếu hoặc hủy yêu cầu trước khi bắt đầu hand mới.");
        return;
      }
    } catch {
      const message = "Không đọc được yêu cầu Finish đang chờ. Giữ dữ liệu phục hồi và tải lại bàn trước khi bắt đầu hand mới.";
      setPendingFinishError(message); toast.error(message); return;
    }
    if (!buttonConfirmed) {
      toast.error("Chọn ghế nút chia bài (BTN) trước khi bắt đầu hand");
      return;
    }
    // Guard: a seated player with 0 chips makes start_hand seed starting_stack = 0,
    // which breaks the server's blind/bet reconstruction (every Call shows "không có
    // cược để call"). Block start with a clear message instead of a broken hand.
    const noChips = players.filter((p) => p.is_active && p.current_stack <= 0);
    if (noChips.length > 0) {
      toast.error(
        `Chưa nạp chip cho ${noChips.length} ghế (${noChips
          .map((p) => `Ghế ${p.seat_number}`)
          .join(", ")}). Hãy nạp chip cho người chơi trước khi bắt đầu hand.`
      );
      return;
    }
    startingRef.current = true; // set AFTER every early-return guard (released in finally)
    setSubmitting(true);
    setActionSyncBlocked(true);
    const startToken = tableLoadGuardRef.current.capture(tableId);
    const authAtStart = userAuthGeneration.current;
    const currentStart = () => rosterMountedRef.current && tableLoadGuardRef.current.isCurrent(startToken)
      && userAuthGeneration.current === authAtStart;
    markSync("sending", `Bắt đầu Hand #${Number(handNumber)}`);
    try {
      const { data, error } = await supabase.functions.invoke("tournament-live-update", {
        body: buildStartHandBody({
          tournamentId,
          tableId,
          handNumber,
          handTime: new Date().toISOString(),
          buttonSeat,
          tableSessionId: FEATURES.floorDeferredTrackerMoveV1
            ? availableTables.find((table) => table.id === tableId)?.tableSessionId : null,
          tournamentTableId: FEATURES.floorDeferredTrackerMoveV1
            ? availableTables.find((table) => table.id === tableId)?.tournamentTableId : null,
          controlEpoch: FEATURES.floorDeferredTrackerMoveV1
            ? availableTables.find((table) => table.id === tableId)?.controlEpoch : null,
        }),
      });
      const handData = data?.data || data;
      if (!currentStart()) return;
      // Defense in depth: even if a future Edge wrapper mistakenly returns a
      // JSONB policy refusal with HTTP 200, never enter local hand state unless
      // the server returned the canonical successful start envelope.
      if (error || data?.error || handData?.error || handData?.status !== "success" || !handData?.hand_id) {
        const nestedError = typeof handData?.error === "string" ? handData.error : null;
        throw new Error(nestedError ?? await readEdgeError(error, data));
      }
      let frozenLevel: BlindLevelSnapshot | null;
      try {
        frozenLevel = await readHandBlindLevel(handData.hand_id);
        if (!currentStart()) return;
      } catch (readError) {
        setOrphanHand({ id: handData.hand_id, hand_number: Number(handNumber) });
        throw readError;
      }
      if (!frozenLevel) {
        setOrphanHand({ id: handData.hand_id, hand_number: Number(handNumber) });
        throw new Error("Hand đã tạo nhưng thiếu blind structure từ Floor. Dừng post blind và gọi Floor.");
      }
      setBlindLevelSnapshot(frozenLevel);
      setBlindLevelCanonical(true);
      setSbAmount(frozenLevel.small_blind);
      setBbAmount(frozenLevel.big_blind);
      setLiveLevelNumber(frozenLevel.level_number);
      if (frozenLevel.big_blind_ante_only) {
        const sbSeat = frozenLevel.small_blind_seat ?? null;
        const bbSeat = frozenLevel.big_blind_seat;
        if (bbSeat == null || !players.some(player => player.seat_number === bbSeat)) {
          throw new Error("Không xác minh được ghế BB đã lưu. Hãy tải lại bàn.");
        }
        const deadSb = sbSeat == null || !players.some(player => player.seat_number === sbSeat);
        setDeadSb(deadSb);
        setResumedBlindSlots({ handId: handData.hand_id, sbSeat: deadSb ? null : sbSeat, bbSeat, deadSb });
      }
      if (!await claimHandLock(handData.hand_id)) {
        setOrphanHand({ id: handData.hand_id, hand_number: Number(handNumber) });
        markSync("uncertain");
        return;
      }
      if (!currentStart()) return;
      if (voice) setVoiceBlinds(handData.hand_id);
      setHandId(handData.hand_id);
      setHandStarted(true);
      setNextActionOrder(1);
      toast.success("Hand started");
      markSync("sent", `Hand #${Number(handNumber)} đã bắt đầu`);
    } catch (e: any) {
      const blindHint = e?.message === "tracker_floor_blind_level_unavailable"
        ? "Floor cần lưu cấu trúc blind và chọn level đang chơi. Sau đó tải lại bàn để mở hand."
        : undefined;
      toast.error(blindHint ?? (e.message || "Failed to start hand"));
      // Keep writes fenced until a fresh server read determines whether Start
      // committed. The uncertain status exposes the existing reload control;
      // error alone left pre-hand UI disabled with no recovery action.
      markSync("uncertain", blindHint);
      if (orphanHand) setOrphanHand(null);
    } finally {
      startingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleContinueOrphan = async (opts?: { silent?: boolean; hand?: { id: string; hand_number: number } }): Promise<boolean> => {
    const targetOrphan = opts?.hand ?? orphanHand;
    if (!targetOrphan) return false;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    const authGeneration = userAuthGeneration.current;
    const isCurrent = () => tableLoadGuardRef.current.isCurrent(loadToken)
      && userAuthGeneration.current === authGeneration;
    setSubmitting(true);
    setActionSyncBlocked(true);
    try {
      const loaded = loadedTableSessionRef.current;
      const sessionId = rosterContext?.tableSessionId
        ?? (loaded?.tournamentId === tournamentId && loaded.tableId === tableId ? loaded.sessionId : null);
      if (!sessionId) throw new Error("Không xác minh được phiên bàn để tiếp tục hand. Hãy tải lại bàn.");
      const [handResult, actionResult, cardResult] = await observeTrackerContextRead(Promise.all([
        supabase
          .from("tournament_hands")
          .select("id, hand_number, table_id, button_seat, community_cards, tracker_sb_position, tracker_bb_position")
          .eq("id", targetOrphan.id)
          .eq("tournament_id", tournamentId)
          .eq("table_id", tournamentTableId ?? tableId)
          .filter("table_session_id", "eq", sessionId)
          .eq("status", "in_progress")
          .single(),
        supabase
          .from("hand_actions")
          .select("id, player_id, action_type, action_amount, action_order, street")
          .eq("hand_id", targetOrphan.id)
          .order("action_order", { ascending: true }),
        supabase.from("hand_players").select("player_id, entry_number, hole_cards, starting_stack")
          .eq("hand_id", targetOrphan.id),
      ]));
      if (!isCurrent()) return false;
      const { data: hand, error: handErr } = handResult;
      const { data: actionRows, error: actErr } = actionResult;
      if (handErr || !hand) throw new Error(handErr?.message || "Không tải được hand đang diễn ra");
      if (actErr) throw new Error(actErr.message);
      if (cardResult.error) throw new Error("Không tải được bài tẩy đã lưu. Chưa tiếp tục hand; hãy thử tải lại bàn.");
      const frozenLevel = await readHandBlindLevel(targetOrphan.id);
      if (!isCurrent()) return false;
      if (frozenLevel) {
        setBlindLevelSnapshot(frozenLevel);
        setBlindLevelCanonical(true);
        setSbAmount(frozenLevel.small_blind);
        setBbAmount(frozenLevel.big_blind);
      }
      const rows = (actionRows ?? []) as ResumeActionRow[];
      // Resume this hand's frozen positions, not a new hand's occupied-seat
      // calculation. An empty frozen SB slot means dead SB; missing legacy
      // evidence must not silently manufacture another blind.
      const postedSeat=(type:string)=>rows.filter(row=>row.action_type===type)
        .map(row=>players.find(player=>player.player_id===row.player_id)?.seat_number);
      const postedSb=postedSeat('post_sb'),postedBb=postedSeat('post_bb');
      const sbPosition=frozenLevel?.big_blind_ante_only
        ? frozenLevel.small_blind_seat : hand.tracker_sb_position??postedSb[0];
      const bbPosition=frozenLevel?.big_blind_ante_only
        ? frozenLevel.big_blind_seat : hand.tracker_bb_position??postedBb[0];
      const validPosition=(value:unknown):value is number=>typeof value==='number'
        &&Number.isInteger(value)&&value>=1&&value<=maxSeats;
      if(!(validPosition(sbPosition)||(frozenLevel?.big_blind_ante_only&&sbPosition===null))||!validPosition(bbPosition)
        ||!players.some(player=>player.seat_number===bbPosition)
        ||postedSb.length>1||postedBb.length>1
        ||postedSb.some(seat=>seat!==sbPosition)||postedBb.some(seat=>seat!==bbPosition)) {
        throw new Error('Không xác minh được vị trí blind đã lưu của hand. Dừng post blind và gọi Floor.');
      }
      const resumedDeadSb=!players.some(player=>player.seat_number===sbPosition);
      if (frozenLevel?.big_blind_ante_only) setDeadSb(resumedDeadSb);

      const {communitySlots,communityCount,playerHoleCards:resumedCards}=
        readResumeCards(hand.community_cards,cardResult.data,players);

      const rebuiltPlayers = replayActions(players, rows);
      const rebuiltActions: ActionRecord[] = rows.map((r) => {
        const pl = players.find((p) => p.player_id === r.player_id);
        return {
          street: (r.street ?? "preflop") as Street,
          player_id: r.player_id,
          display_name: pl?.display_name || r.player_id.slice(0, 6),
          seat_number: pl?.seat_number ?? 0,
          action_type: r.action_type,
          amount: r.action_amount ?? 0,
          action_order: r.action_order,
        };
      });

      const sent = new Set<Street>();
      if (communityCount >= 3) sent.add("flop");
      if (communityCount >= 4) sent.add("turn");
      if (communityCount >= 5) sent.add("river");

      setButtonSeat(hand.button_seat ?? buttonSeat);
      setHandNumber(Number(hand.hand_number));
      setCommunityCards(communitySlots);
      setPlayers(rebuiltPlayers);
      setActions(rebuiltActions);
      setCurrentStreet(deriveResumeStreet(rows, communityCount));
      setNextActionOrder(nextActionOrderFrom(rows));
      setSentCommunityStreets(sent);
      setPersistedBoardCount(communityCount);
      const seedsMatch=players.length===cardResult.data?.length && players.every(p=>
        cardResult.data?.some(s=>s.player_id===p.player_id && s.entry_number===p.entry_number && s.starting_stack===p.starting_stack));
      const checkpoints=seedsMatch && !Object.keys(resumedCards).length
        ? resumeUndo(players,rows,communityCount).map(({index,...checkpoint})=>({...checkpoint,actions:rebuiltActions.slice(0,index)}))
        : [];
      setUndoStack([]);
      setSelectedActorId(null);
      if (!await claimHandLock(hand.id)) return false;
      if (!isCurrent()) return false;
      setUndoStack(checkpoints);
      setPlayerHoleCards(resumedCards);
      holeCardsBroadcastRef.current = Object.keys(resumedCards).length > 0;
      const contenders = rebuiltPlayers.filter(player => !player.is_folded);
      setRevealDone(contenders.length > 0 && contenders.every(player => resumedCards[player.player_id]?.length === 2));
      setResumedBlindSlots({handId:hand.id,sbSeat:resumedDeadSb?null:sbPosition,bbSeat:bbPosition,deadSb:resumedDeadSb});
      setHandId(hand.id);
      setHandStarted(true);
      setOrphanHand(null);
      if (!opts?.silent) toast.success("Resuming hand #" + hand.hand_number);
      return true;
    } catch (e: any) {
      if (!isCurrent()) return false;
      toast.error(e.message || "Không thể tiếp tục hand");
      return false;
    } finally {
      if (isCurrent()) setSubmitting(false);
    }
  };

  // A5 resilience: an orphan hand on this table resumes AUTOMATICALLY once its seats
  // are loaded — no manual "Tiếp tục" tap for the overwhelmingly common case. The
  // inline banner (console JSX) stays mounted as a fallback for the rare miss (e.g.
  // an empty table whose `players` never populates), and a toast confirms what
  // happened with a "Huỷ ván treo" secondary via a ref so it always calls the LATEST
  // handleVoid — never a stale closure captured back when this effect fired.
  useEffect(() => {
    if (!autoResumeArmed) return;
    if (!orphanHand || orphanHand.id !== autoResumeArmed) return;
    if (!players.length) return;
    const orphanNumber = orphanHand.hand_number;
    setAutoResumeArmed(null);
    void handleContinueOrphan({ silent: true }).then((resumed) => {
      if (!resumed) return;
      toast.success(`Đã tự động tiếp tục Hand #${orphanNumber}`, {
        duration: 8000,
        action: { label: "Huỷ ván treo", onClick: () => handleVoidRef.current() },
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResumeArmed, orphanHand, players]);

  // A lost Edge response is not evidence that the transaction failed. Read only
  // the submitted hand; never retry the writer or resolve a newer "last" hand.
  const voidHandOnServer = async (targetId: string) => {
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    const current = () => rosterMountedRef.current
      && generation === rosterGenerationRef.current && scope === actionScopeRef.current
      && tableLoadGuardRef.current.isCurrent(loadToken);
    let data: { status?: string; data?: { status?: string; error?: string } } | null = null;
    let error: unknown = null;
    try {
      const response = await supabase.functions.invoke("tournament-live-update", {
        body: buildVoidHandBody({ tournamentId, handId: targetId }),
      });
      data = response.data;
      error = response.error;
    } catch (cause) {
      error = cause;
    }
    if (!current()) return "stale" as const;
    if (!error && data?.status === "success" && data?.data?.status === "success") {
      return "confirmed" as const;
    }
    let query = supabase.from("tournament_hands").select("id, is_voided")
      .eq("id", targetId).eq("tournament_id", tournamentId)
      .eq("table_id", tournamentTableId ?? tableId);
    const loaded = loadedTableSessionRef.current;
    const sessionId = rosterContext?.tableSessionId
      ?? (loaded?.tournamentId === tournamentId && loaded.tableId === tableId ? loaded.sessionId : null);
    if (sessionId) query = query.eq("table_session_id", sessionId);
    let readback;
    try {
      readback = await query.maybeSingle();
    } catch (cause) {
      if (!current()) return "stale" as const;
      throw cause;
    }
    if (!current()) return "stale" as const;
    if (!readback.error && readback.data?.id === targetId && readback.data.is_voided === true) {
      return "recovered" as const;
    }
    throw new Error(await readEdgeError(error, data?.data?.error ? data.data : data));
  };

  const handleVoidOrphan = async () => {
    if (!orphanHand) return;
    if (!voidFlightRef.current.begin()) return;
    voidOwnsSubmittingRef.current = true;
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    const current = () => rosterMountedRef.current && generation === rosterGenerationRef.current
      && scope === actionScopeRef.current && tableLoadGuardRef.current.isCurrent(loadToken);
    setSubmitting(true);
    try {
      if (await voidHandOnServer(orphanHand.id) === "stale") return;
      toast.success("Orphan hand voided");
      setOrphanHand(null);
    } catch (e: unknown) {
      if (current()) toast.error(e instanceof Error ? e.message : "Không xác minh được kết quả void hand");
    } finally {
      voidFlightRef.current.finish();
      if (current() && voidOwnsSubmittingRef.current) setSubmitting(false);
      voidOwnsSubmittingRef.current = false;
    }
  };

  // Returns whether the action was ACCEPTED (recorded locally + not rejected by the
  // server). Existing callers ignore the return; the A1 one-tap blind flow uses it so a
  // rejected SB stops the sequence instead of blindly posting the BB + confirming.
  const handleAction = async (
    playerId: string,
    actionType: string,
    amountOverride?: number,
    betToOverride?: number, // racetrack ActionDock forwards the "bet to" street TOTAL directly
    metadata?: VoiceActionMetadata,
  ): Promise<boolean> => {
    const player = players.find((p) => p.player_id === playerId);
    if (!player) return false;
    if (isReadOnly) {
      toast.error("Phiên làm việc đã hết hạn");
      return false;
    }
    if (undoFlightRef.current.isBusy()) {
      toast.error("Đang xác minh hoàn tác; chờ receipt trước khi ghi hành động mới.");
      return false;
    }
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return false;
    }
    // Workflow v2 HARD-GATE: blind posts only during setup_blinds; betting actions
    // only during an action state. Never bypass the state machine.
    const isPost = actionType.startsWith("post_");
    if (isPost && workflowState !== "setup_blinds") {
      toast.error("Chưa tới bước đặt blind");
      return false;
    }
    if (!isPost && !isActionState(workflowState)) {
      toast.error("Chưa tới bước hành động của vòng này");
      return false;
    }

    // amountOverride is post-only (Guard 3): never reaches bet/raise sizing.
    const postOverride = actionType.startsWith("post_") ? amountOverride : undefined;

    let amount = 0;
    const newPlayers = [...players];
    const idx = newPlayers.findIndex((p) => p.player_id === playerId);

    switch (actionType) {
      case "fold":
        newPlayers[idx] = { ...newPlayers[idx], is_folded: true };
        break;
      case "check":
        break;
      case "call": {
        amount = Math.min(highestBet - player.current_bet, player.current_stack);
        if (amount >= player.current_stack) {
          newPlayers[idx] = {
            ...newPlayers[idx],
            current_stack: 0,
            current_bet: player.current_bet + amount,
            total_bet: player.total_bet + amount,
            is_all_in: true,
          };
        } else {
          newPlayers[idx] = {
            ...newPlayers[idx],
            current_stack: player.current_stack - amount,
            current_bet: player.current_bet + amount,
            total_bet: player.total_bet + amount,
          };
        }
        break;
      }
      case "bet":
      case "raise": {
        // Engine "Bet to" (street total) → chips ADDED; all-in only when it
        // consumes the whole stack. action_amount stays = chips added below.
        // The racetrack ActionDock forwards the total via betToOverride; the
        // LiveFelt console uses the betAmount keypad state (same value, same payload).
        const betTo = betToOverride ?? (parseInt(betAmount) || 0);
        const { added, allIn } = betToAdded(betTo, player.current_bet, player.current_stack);
        if (added <= 0) {
          toast.error("Mức cược phải lớn hơn cược hiện tại của ghế");
          return false;
        }
        amount = added;
        newPlayers[idx] = {
          ...newPlayers[idx],
          current_stack: player.current_stack - added,
          current_bet: player.current_bet + added,
          total_bet: player.total_bet + added,
          is_all_in: allIn,
        };
        break;
      }
      case "all_in": {
        amount = player.current_stack;
        newPlayers[idx] = {
          ...newPlayers[idx],
          current_stack: 0,
          current_bet: player.current_bet + amount,
          total_bet: player.total_bet + amount,
          is_all_in: true,
        };
        break;
      }
      case "post_sb": {
        amount = postOverride ?? (parseInt(betAmount) || 0);
        if (amount <= 0) {
          toast.error("Nhập SB");
          return false;
        }
        const actual = Math.min(amount, player.current_stack);
        const allIn = actual >= player.current_stack;
        newPlayers[idx] = {
          ...newPlayers[idx],
          current_stack: player.current_stack - actual,
          current_bet: actual,
          total_bet: player.total_bet + actual,
          is_all_in: allIn,
        };
        amount = actual;
        break;
      }
      case "post_bb": {
        amount = postOverride ?? (parseInt(betAmount) || 0);
        if (amount <= 0) {
          toast.error("Nhập BB");
          return false;
        }
        const actual = Math.min(amount, player.current_stack);
        const allIn = actual >= player.current_stack;
        newPlayers[idx] = {
          ...newPlayers[idx],
          current_stack: player.current_stack - actual,
          current_bet: actual,
          total_bet: player.total_bet + actual,
          is_all_in: allIn,
        };
        amount = actual;
        break;
      }
    }

    const currentOrder = nextActionOrder;
    const actionScope = `${tableId}:${handId ?? "draft"}`;
    if (actionSyncBlocked || blockedActionScopeRef.current === actionScope || actionWriteGuardRef.current.isBlocked(actionScope)) {
      toast.error("Trang thai truoc chua xac minh. Hay tai lai truoc khi thao tac tiep.");
      return false;
    }
    const writeToken = actionWriteGuardRef.current.begin(actionScope);
    if (!writeToken) {
      toast.warning("Dang ghi hanh dong truoc - vui long cho xong.");
      return false;
    }
    if (!metadata) ++manualActionGenerationRef.current;
    const preSnapshot = { players, actions, currentStreet, nextActionOrder };
    const actionRecord: ActionRecord = {
      street: currentStreet,
      player_id: playerId,
      display_name: player.display_name,
      seat_number: player.seat_number,
      action_type: actionType,
      amount,
      action_order: currentOrder,
    };
    const finishWrite = () => {
      const finished = actionWriteGuardRef.current.finish(writeToken);
      if (actionScopeRef.current === writeToken.scope) setSubmitting(false);
      return finished;
    };
    const blockForAuthoritativeReload = () => {
      actionWriteGuardRef.current.markUncertain(writeToken);
      if (actionScopeRef.current !== writeToken.scope) return false;
      blockedActionScopeRef.current = writeToken.scope;
      setActionSyncBlocked(true);
      setSubmitting(false);
      setSelectedActorId(null);
      markSync("uncertain", "Trang thai chua xac minh - tai lai truoc khi tiep tuc");
      toast.error("Khong xac minh duoc hanh dong tren server. Ban da bi khoa - hay tai lai.");
      return false;
    };
    const commitConfirmedAction = () => {
      if (actionScopeRef.current !== writeToken.scope) {
        finishWrite();
        return false;
      }
      setUndoStack((prev) => [...prev, preSnapshot]);
      setNextActionOrder((prev) => prev + 1);
      setPlayers(newPlayers);
      setActions((prev) => [...prev, actionRecord]);
      setBetAmount("");
      if (ACTION_SOUND_KINDS.has(actionType)) playTrackerSound(actionType as PokerLiveSound);
      markSync("sent", `S${player.seat_number} ${formatActionLabel(actionRecord)}`);
      finishWrite();
      return true;
    };

    setSubmitting(true);

    if (!handId) return commitConfirmedAction();

    {
      markSync("sending", `S${player.seat_number} ${actionType}`);
      let data: unknown;
      let error: unknown;
      try {
        ({ data, error } = await waitForManualPlayerResponse(supabase.functions.invoke("tournament-live-update", {
          body: buildRecordActionBody({
            tournamentId,
            handId,
            playerId,
            entryNumber: player.entry_number,
            street: currentStreet,
            actionType,
            actionAmount: amount,
            actionOrder: currentOrder,
            metadata,
          }),
        })));
      } catch {
        return blockForAuthoritativeReload();
      }
      if (actionScopeRef.current !== writeToken.scope) {
        finishWrite();
        return false;
      }
      let rejCode: string | undefined;
      let rejMsg: string | undefined;
      const dataRecord = asRecord(data);
      const errorRecord = asRecord(error);
      if (error) {
        try {
          const context = asRecord(errorRecord?.context);
          const parseJson = context?.json;
          const errBody = typeof parseJson === "function" ? await observeTrackerContextRead(Promise.resolve(parseJson.call(context))) : null;
          const errorBody = asRecord(errBody);
          const validation = asRecord(errorBody?.validation);
          rejCode = typeof errorBody?.code === "string" ? errorBody.code : typeof validation?.code === "string" ? validation.code : undefined;
          rejMsg = typeof errorBody?.error === "string" ? errorBody.error : undefined;
        } catch {
          /* body was not JSON */
        }
        if (!rejMsg && typeof errorRecord?.message === "string") rejMsg = errorRecord.message;
      } else if (dataRecord?.error) {
        rejCode = typeof dataRecord.code === "string" ? dataRecord.code : undefined;
        rejMsg = typeof dataRecord.error === "string" ? dataRecord.error : undefined;
      }
      if (actionScopeRef.current !== writeToken.scope) {
        finishWrite();
        return false;
      }

      if (error || dataRecord?.error) {
        if (classifyActionWriteFailure({ code: rejCode, message: rejMsg, data }) !== "validation") {
          return blockForAuthoritativeReload();
        }
        setSelectedActorId(null);
        finishWrite();
        toast.error(friendlyValidationError(rejCode, rejMsg), { description: `Mã lỗi: ${rejCode}` });
        markSync("error", friendlyValidationError(rejCode, rejMsg));
        return false;
      } else if (rejMsg) {
        toast.error(rejMsg);
        markSync("error");
        return false;
      } else {
        if (!isConfirmedActionWrite(data)) return blockForAuthoritativeReload();
        metadata?.onRuntime?.(dataRecord?.voice_runtime);
        if ((data as any)?.validation?.code) {
          toast.warning(
            `Cảnh báo luật: ${friendlyValidationError((data as any).validation.code, (data as any).validation.message)}`
          );
        }
        markSync(
          "sent",
          `S${player.seat_number} ${formatActionLabel({
            street: currentStreet,
            player_id: playerId,
            display_name: player.display_name,
            seat_number: player.seat_number,
            action_type: actionType,
            amount,
            action_order: currentOrder,
          })}`
        );
      }
    }
    return commitConfirmedAction();
  };

  const handleVoiceAction = async (
    proposal: VoiceActionProposal,
    metadata: VoiceActionMetadata,
  ): Promise<boolean> => {
    if (
      proposal.actor.playerId !== engineActor?.player_id
      || proposal.actor.seatNumber !== engineActor?.seat_number
      || proposal.expectedActionOrder !== nextActionOrder
      || proposal.expectedStreet !== currentStreet
      || proposal.expectedWorkflowState !== workflowState
    ) {
      toast.error(`Đang tới Ghế ${engineActor?.seat_number ?? "?"}. Hãy đọc lại action cho đúng Ghế.`);
      return false;
    }
    return handleAction(
      proposal.actor.playerId,
      proposal.canonicalAction,
      undefined,
      proposal.betToTotal,
      metadata,
    );
  };

  const allInFingerprint=()=>JSON.stringify({scope:actionScopeRef.current,roster:rosterScopeRef.current,
    actor:user?.id,order:nextActionOrder,street:currentStreet,board:communityCards,actions,
    players:players.map(p=>[p.player_id,p.current_stack,p.current_bet,p.is_folded,p.is_all_in])});
  const cancelPendingAllIn=()=>{pendingAllInRef.current=null;setPendingAllIn(null);};
  const confirmPendingAllIn=()=>{
    const intent=pendingAllInRef.current;cancelPendingAllIn();
    if(!intent)return;
    if(!rosterMountedRef.current||intent.fingerprint!==allInFingerprint()||intent.playerId!==effectiveActorId
      ||isReadOnly||submitting||actionSyncBlocked){toast.error('Hand, người hành động hoặc quyền đã thay đổi. Hãy kiểm tra và xác nhận ALL-IN lại.');return;}
    void handleAction(intent.playerId,'all_in');setSelectedActorId(null);
  };
  const handleDockAction = (type: string, betTo?: number) => {
    if(pendingAllInRef.current)return;
    if (!effectiveActorId) {
      toast.error("Chạm một ghế để chọn người hành động");
      return;
    }
    if (type === "all_in") {
      const who = players.find((p) => p.player_id === effectiveActorId);
      if(!who||isReadOnly||submitting||actionSyncBlocked)return;
      const intent={playerId:who.player_id,displayName:who.display_name,stack:who.current_stack,fingerprint:allInFingerprint()};
      pendingAllInRef.current=intent;setPendingAllIn(intent);return;
    }
    handleAction(effectiveActorId, type, undefined, betTo); // racetrack forwards the bet-to total
    setSelectedActorId(null);
  };

  const handlePostBlind = (type: "post_sb" | "post_bb", playerId: string, amount: number) => {
    if (blindLevelSnapshot?.big_blind_ante_only) {
      toast.error("Dùng nút đặt blind và ante để xác nhận cả lượt.");
      return;
    }
    if (isReadOnly) {
      toast.error("Phiên làm việc đã hết hạn");
      return;
    }
    void handleAction(playerId, type, amount);
  };
  const handleConfirmBlinds = () => {
    if (!bbPosted || (!effectiveDeadSb && !sbPosted)) {
      toast.error(
        effectiveDeadSb ? "Hãy post Big Blind trước khi xác nhận" : "Hãy post Small Blind và Big Blind trước khi xác nhận"
      );
      return;
    }
    setBlindsConfirmedLocal(true);
  };
  // A1 (trackerBlindAutoSeed) one-tap blind posting: post SB (unless dead) + BB with the
  // CONFIRMED on-screen amounts, then confirm — 3 taps → 1. A confirm assist, never a
  // silent mutate: the operator sees (and can edit) the amounts before tapping, and the
  // zero-guard blocks posting a 0 blind.
  //
  // IMPORTANT: the two posts must NOT run as sequential awaits in one closure —
  // handleAction reads players/actions/nextActionOrder from ITS render's closure, so a
  // second call before a re-render would reuse the same action_order and overwrite the
  // SB's setPlayers update. Instead this is a tiny step machine: the tap posts the SB;
  // an effect posts the BB on the NEXT render (fresh closure); a second step confirms.
  // A rejected step stops the chain (an accepted SB stays — it WAS recorded).
  const [autoBlindStep, setAutoBlindStep] = useState<null | "bb" | "confirm">(null);
  const handlePostBothBlinds = async () => {
    if (blindLevelSnapshot?.big_blind_ante_only) {
      if (!handId || !user?.id || isReadOnly || submitting || actionSyncBlocked || streetRollbackRef.current) return;
      if (!blindPostFlightRef.current.begin()) return;
      const loadToken = tableLoadGuardRef.current.capture(tableId);
      const scope = actionScopeRef.current;
      const authGeneration = userAuthGeneration.current;
      const isCurrent = () => tableLoadGuardRef.current.isCurrent(loadToken)
        && actionScopeRef.current === scope && userAuthGeneration.current === authGeneration;
      setSubmitting(true);
      markSync("sending", "Đặt blind và ante");
      try {
        const response = await waitForManualPlayerResponse(supabase.functions.invoke("tournament-live-update", {
          body: { action: "post_blinds_v1", tournament_id: tournamentId, hand_id: handId,
            request_id: crypto.randomUUID(), expected_actor_id: user.id },
        }));
        if (!isCurrent()) return;
        const envelope = asRecord(response.data);
        const receipt = asRecord(envelope?.data);
        if (response.error || envelope?.status !== "success" || receipt?.status !== "success"
          || receipt.hand_id !== handId || receipt.big_blind_ante_only !== true) {
          throw new Error("Chưa xác minh được kết quả đặt blind và ante. Hãy tải lại bàn.");
        }
        const resumed = await handleContinueOrphan({ silent: true, hand: { id: handId, hand_number: Number(handNumber) } });
        if (!isCurrent()) return;
        if (!resumed) throw new Error("Blind đã được ghi. Hãy tải lại bàn để đồng bộ trước khi tiếp tục.");
        setBlindsConfirmedLocal(true);
        markSync("sent", "Đã đặt blind và ante");
      } catch (error) {
        if (!isCurrent()) return;
        setActionSyncBlocked(true);
        markSync("uncertain", "Cần tải lại để xác minh blind và ante");
        toast.error(error instanceof Error ? error.message : "Hãy tải lại bàn để xác minh blind và ante.");
      } finally {
        blindPostFlightRef.current.finish();
        if (isCurrent()) setSubmitting(false);
      }
      return;
    }
    if (isReadOnly) {
      toast.error("Phiên làm việc đã hết hạn");
      return;
    }
    if (autoBlindStep !== null) return; // chain already running (double-tap guard)
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    const sbPlayer = players.find((p) => p.seat_number === blindSbSeat);
    const bbPlayer = players.find((p) => p.seat_number === blindBbSeat);
    if (!bbPlayer || bbAmount <= 0 || (!effectiveDeadSb && (!sbPlayer || sbAmount <= 0))) {
      toast.error("Chưa đủ thông tin blind (ghế/số tiền) — kiểm tra lại SB/BB");
      return;
    }
    if (effectiveDeadSb || sbPosted || !sbPlayer) {
      setAutoBlindStep("bb"); // nothing to post for SB → go straight to the BB step
      return;
    }
    const ok = await handleAction(sbPlayer.player_id, "post_sb", sbAmount);
    if (ok) setAutoBlindStep("bb");
  };
  // Step "bb": runs on the render AFTER the SB post flushed → fresh closure.
  useEffect(() => {
    if (autoBlindStep !== "bb") return;
    if (bbPosted) {
      setAutoBlindStep("confirm");
      return;
    }
    const bbPlayer = players.find((p) => p.seat_number === blindBbSeat);
    if (!bbPlayer || bbAmount <= 0) {
      setAutoBlindStep(null);
      return;
    }
    let cancelled = false;
    void handleAction(bbPlayer.player_id, "post_bb", bbAmount).then((ok) => {
      if (!cancelled) setAutoBlindStep(ok ? "confirm" : null);
    });
    return () => {
      cancelled = true;
    };
    // players/blindBbSeat/bbAmount/bbPosted are read from THIS render's fresh closure;
    // the effect only fires on step changes by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoBlindStep]);
  // Step "confirm": both blinds accepted → confirm (the derived sbPosted/bbPosted are
  // fresh here, but confirm directly — this step only runs after accepted posts).
  useEffect(() => {
    if (autoBlindStep !== "confirm") return;
    setBlindsConfirmedLocal(true);
    setAutoBlindStep(null);
  }, [autoBlindStep]);
  // P2-3: toggle "dead small blind" (no SB this hand). Clearing it after an SB was
  // already posted is harmless — sbPosted then drives the normal requirement again.
  const handleToggleDeadSb = () => setDeadSb((v) => !v);

  const handleResetButton = () => {
    if (handStarted || submitting || isReadOnly) return;
    setButtonOverridden(true);
    setButtonConfirmed(false);
  };

  const handleSeatTap = (seat: RailSeat) => {
    if (!handStarted) {
      if (buttonConfirmed || submitting || isReadOnly) return;
      setButtonSeat(seat.seat_number);
      setButtonConfirmed(true);
      setButtonOverridden(true); // P2-5: manual button → drop the dead-button suggestion
      return;
    }
    if (isReadOnly) return;
    if (engineActor && seat.player_id !== engineActor.player_id) {
      toast.warning(`Ghế ${seat.seat_number} chưa tới lượt (đang chờ ghế ${engineActor.seat_number}) — vẫn chọn để chỉnh.`);
    }
    setSelectedActorId(seat.player_id);
  };

  // Felt tap → resolve the seat number to a player, then reuse the rail-tap logic.
  const handleSeatNumberTap = (seatNumber: number) => {
    if (!handStarted) {
      if (buttonConfirmed || submitting || isReadOnly) return;
      setButtonSeat(seatNumber);
      setButtonConfirmed(true);
      setButtonOverridden(true); // P2-5: manual button (incl. an empty seat → dead button)
      return;
    }
    if (isReadOnly) return;
    const p = players.find((x) => x.seat_number === seatNumber);
    if (!p) return;
    if (engineActor && p.player_id !== engineActor.player_id) {
      toast.warning(`Ghế ${seatNumber} chưa tới lượt (đang chờ ghế ${engineActor.seat_number}) — vẫn chọn để chỉnh.`);
    }
    setSelectedActorId(p.player_id);
  };

  const restoreLastSnapshot = () => {
    const snap = undoStack[undoStack.length - 1];
    if (!snap) return;
    setEndingStacks({});
    setEndingStacksManuallyEdited(false);
    setPlayers(snap.players);
    setActions(snap.actions);
    // A partial, unsent board belongs to the abandoned entry step.
    setCommunityCards(cards => cards.map((card,i) => i < persistedBoardCount ? card : null));
    setCurrentStreet(snap.currentStreet);
    setNextActionOrder(snap.nextActionOrder);
    setUndoStack((prev) => prev.slice(0, -1));
    setBetAmount("");
    setSelectedActorId(null);
    // UAT wave 2 (P1 undo rule): restoring a snapshot that is NOT a runout anymore
    // (e.g. undoing the cover-call) invalidates a reveal/skip that was never
    // broadcast — clear revealDone so runout_reveal can fire again. Once hole cards
    // were actually broadcast (persisted server-side) revealDone is preserved.
    if (revealDone && !holeCardsBroadcastRef.current) {
      const live = snap.players.filter((p) => !p.is_folded);
      const elig = live.filter((p) => !p.is_all_in && p.current_stack > 0);
      if (!(live.length >= 2 && elig.length <= 1)) setRevealDone(false);
    }
  };

  const requestDurableUndo = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!handId || !tournamentTableId || !user?.id || !rosterContext?.tableSessionId
      || !Number.isSafeInteger(rosterContext.controlEpoch) || rosterContext.controlEpoch < 1) {
      return { ok: false, error: "Thiếu phiên bàn Tracker." };
    }
    if (actionWriteGuardRef.current.isBusy()
      || (actionSyncBlocked && undoUnknownScopeRef.current !== actionScopeRef.current)) {
      return { ok: false, error: "Hành động trước chưa xác minh. Chờ ghi xong hoặc tải lại trước khi hoàn tác." };
    }
    if (!undoFlightRef.current.begin()) return { ok: false, error: "Đang kiểm tra hoàn tác trước; vui lòng chờ." };
    const scope = rosterScopeRef.current, generation = rosterGenerationRef.current;
    const actionScope = actionScopeRef.current, authGeneration = userAuthGeneration.current;
    const current = () => rosterMountedRef.current && scope === rosterScopeRef.current
      && generation === rosterGenerationRef.current && actionScope === actionScopeRef.current
      && authGeneration === userAuthGeneration.current;
    const stale = { ok: false, error: "Phiên hoàn tác đã thay đổi. Giữ mã yêu cầu cũ và tải lại để xác minh." };
    const unknown = (message: string) => {
      if (current()) {
        undoUnknownScopeRef.current = actionScope;
        setPendingUndoScope(`${rosterScope}:${handId}`);
        blockedActionScopeRef.current = actionScope;
        setActionSyncBlocked(true);
        markSync("uncertain", "Chưa xác minh hoàn tác — giữ mã yêu cầu, kiểm tra receipt hoặc tải lại.");
      }
      return { ok: false, error: message };
    };
    undoUnknownScopeRef.current = actionScope;
    blockedActionScopeRef.current = actionScope;
    setActionSyncBlocked(true);
    const storageKey = `tracker-undo:${tournamentId}:${handId}`;
    type PendingUndo = { actorId: string; tournamentTableId: string; tableSessionId: string; controlEpoch: number;
      expectedActionId: string; expectedSourceRevision: number; idempotencyKey: string };
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      let pending: PendingUndo;
      let saved = raw;
      if (raw !== null) {
        const parsed = JSON.parse(raw) as Partial<PendingUndo> | null;
        if (!parsed || parsed.actorId !== user.id || parsed.tournamentTableId !== tournamentTableId
          || parsed.tableSessionId !== rosterContext.tableSessionId || parsed.controlEpoch !== rosterContext.controlEpoch
          || typeof parsed.expectedActionId !== "string" || !parsed.expectedActionId
          || typeof parsed.expectedSourceRevision !== "number" || !Number.isSafeInteger(parsed.expectedSourceRevision)
          || parsed.expectedSourceRevision < 1 || typeof parsed.idempotencyKey !== "string" || !parsed.idempotencyKey) {
          return unknown("Yêu cầu hoàn tác cũ không khớp người/phiên bàn. Không tạo mã mới; cần xác minh yêu cầu đã lưu.");
        }
        pending = parsed as PendingUndo;
      } else {
        const [handResult, actionResult] = await observeTrackerContextRead(Promise.all([
          supabase.from("tournament_hands").select("source_revision").eq("id", handId).maybeSingle(),
          supabase.from("hand_actions").select("id,player_id,entry_number,action_order,action_amount,street,action_type").eq("hand_id", handId)
            .order("action_order", { ascending: false }).order("created_at", { ascending: false })
            .order("id", { ascending: false }).limit(1).maybeSingle(),
        ]));
        if (!current()) return stale;
        const sourceRevision = (handResult.data as unknown as { source_revision?: unknown } | null)?.source_revision;
        const actionId = actionResult.data?.id;
        const checkpoint=undoStack[undoStack.length-1];
        const server=actionResult.data;
        const local=actions.at(-1);
        const seat=players.find(p=>p.player_id===local?.player_id);
        if(!server || !checkpoint || !local || !seat ||
          server.action_order!==local.action_order || server.street!==local.street ||
          server.player_id!==local.player_id || server.entry_number!==seat.entry_number ||
          server.action_type!==local.action_type || (server.action_amount??0)!==local.amount ||
          (checkpoint.expectedId && checkpoint.expectedId!==actionId))
          return {ok:false,error:"Hành động cuối đã đổi. Tải lại bàn trước khi hoàn tác."};
        if (handResult.error || actionResult.error || typeof sourceRevision !== "number"
          || !Number.isSafeInteger(sourceRevision) || sourceRevision < 1 || typeof actionId !== "string") {
          return { ok: false, error: "Không xác minh được action cuối và phiên bản máy chủ." };
        }
        pending = { actorId: user.id, tournamentTableId, tableSessionId: rosterContext.tableSessionId,
          controlEpoch: rosterContext.controlEpoch, expectedActionId: actionId,
          expectedSourceRevision: sourceRevision, idempotencyKey: crypto.randomUUID() };
        saved = JSON.stringify(pending);
        window.sessionStorage.setItem(storageKey, saved);
        if (window.sessionStorage.getItem(storageKey) !== saved) throw new Error("undo_journal_unavailable");
      }
      if (!current()) return stale;
      markSync("sending", "Hoàn tác hành động cuối");
      const { data, error } = await waitForManualPlayerResponse(supabase.functions.invoke("tournament-live-update", {
        body: buildDeleteLastActionBody({
          tournamentId, tournamentTableId, handId,
          expectedActionId: pending.expectedActionId,
          expectedSourceRevision: pending.expectedSourceRevision,
          idempotencyKey: pending.idempotencyKey,
        }),
      }));
      if (!current()) return stale;
      const rejection = (data as { error?: unknown } | null)?.error;
      // Only a new, first-attempt intent can be released by a canonical prewrite
      // denial. A previously unknown request may already have committed: keep
      // its journal even if a later attempt sees a disabled capability.
      let gateDenied: string | null = null;
      const denialMessages: Record<string,string> = {
        uat_capability_disabled:'Undo chưa được bật cho tài khoản/bàn này. Máy chủ đã từ chối; hành động chưa được hoàn tác.',
        dealer_assignment_not_unique:'Undo yêu cầu tài khoản dealer được gán đúng phiên bàn. Máy chủ đã từ chối; hành động vẫn được giữ nguyên.',
        actor_not_allowed:'Tài khoản này không có quyền Undo. Máy chủ đã từ chối; hành động vẫn được giữ nguyên.',
        tracker_lock_not_owned:'Tài khoản này không giữ khóa Tracker của hand. Máy chủ đã từ chối Undo; hành động vẫn được giữ nguyên.',
        undo_boundary_board:'Board đã thay đổi. Tải lại ván trước khi hoàn tác.',
        undo_boundary_blind:'Không thể Undo blind bằng thao tác này. Máy chủ đã từ chối; blind vẫn được giữ nguyên.',
      };
      const errorContext = (error as unknown as {context?:unknown}|null)?.context;
      if (raw === null && errorContext instanceof Response && errorContext.status === 409) {
        const verdict = await errorContext.clone().json().catch(() => null);
        if (typeof verdict?.code === 'string' && verdict.code === verdict.error
          && Object.prototype.hasOwnProperty.call(denialMessages,verdict.code)) gateDenied = verdict.code;
      }
      if (!current()) return stale;
      if (!gateDenied && (error || rejection || data?.status !== "success" || !trackerUndoReceiptMatches(data?.data, {
        hand_id: handId, expected_action_id: pending.expectedActionId,
        expected_source_revision: pending.expectedSourceRevision,
      }))) {
        return unknown("Chưa xác minh được receipt hoàn tác. Giữ nguyên mã yêu cầu để kiểm tra lại.");
      }
      if (window.sessionStorage.getItem(storageKey) !== saved) return stale;
      window.sessionStorage.removeItem(storageKey);
      if (window.sessionStorage.getItem(storageKey) !== null) throw new Error('undo_journal_clear_failed');
      setPendingUndoScope(null);
      if (undoUnknownScopeRef.current === actionScope) {
        undoUnknownScopeRef.current = null;
        if (blockedActionScopeRef.current === actionScope) blockedActionScopeRef.current = null;
        setActionSyncBlocked(actionWriteGuardRef.current.isBlocked(actionScope));
      }
      if (gateDenied) {
        const message=denialMessages[gateDenied];
        markSync('error',message);
        return {ok:false,error:message};
      }
      if (!actionWriteGuardRef.current.isBlocked(actionScope)) markSync("sent", "Đã hoàn tác hành động cuối");
      return { ok: true };
    } catch {
      return unknown("Không xác minh được hoàn tác hoặc journal. Giữ mã yêu cầu đã lưu; không tạo yêu cầu mới.");
    } finally {
      undoFlightRef.current.finish();
    }
  };

  const reconcilePendingUndo = async (cancelJournal?: string) => {
    if (!user?.id || !handId || !tableId || !tournamentTableId
      || actionWriteGuardRef.current.isBusy() || streetRollbackRef.current || submitting
      || !undoFlightRef.current.begin()) return;
    const scope=rosterScopeRef.current,generation=rosterGenerationRef.current;
    const actionScope=actionScopeRef.current,authGeneration=userAuthGeneration.current;
    const current=()=>rosterMountedRef.current && scope===rosterScopeRef.current
      && generation===rosterGenerationRef.current && actionScope===actionScopeRef.current
      && authGeneration===userAuthGeneration.current;
    const key=`tracker-undo:${tournamentId}:${handId}`;
    setUndoRecoveryBusy(true);setUndoRecoveryError(null);
    try {
      const saved=sessionStorage.getItem(key);
      if (!saved) throw new Error("Không đọc được yêu cầu Undo đã lưu; không tạo mã mới.");
      const pending=JSON.parse(saved) as Record<string,unknown> | null;
      // Legacy actorless journals may be READ, never adopted for a writer.
      // The server still derives actor identity and matches its own receipt.
      if (!pending || (pending.actorId!==undefined && pending.actorId!==user.id)
        || (pending.tournamentTableId!==undefined && pending.tournamentTableId!==tournamentTableId)
        || typeof pending.expectedActionId!=="string" || !pending.expectedActionId
        || typeof pending.idempotencyKey!=="string" || !pending.idempotencyKey
        || typeof pending.expectedSourceRevision!=="number" || !Number.isSafeInteger(pending.expectedSourceRevision)
        || pending.expectedSourceRevision<1) throw new Error("Yêu cầu Undo không khớp tài khoản/bàn; giữ dữ liệu phục hồi.");
      if (cancelJournal!==undefined && (saved!==cancelJournal || pending.actorId!==user.id
        || pending.tournamentTableId!==tournamentTableId || pending.tableSessionId!==rosterContext?.tableSessionId
        || pending.controlEpoch!==rosterContext?.controlEpoch))
        throw new Error("Yêu cầu hoặc phiên bàn đã đổi; không hủy yêu cầu khác với xác nhận.");
      const actor=await observeTrackerContextRead(supabase.auth.getUser());
      if (!current()) return;
      if (actor.error || actor.data.user?.id!==user.id) throw new Error("Không xác minh được tài khoản; giữ yêu cầu Undo.");
      if (sessionStorage.getItem(key)!==saved) throw new Error("Yêu cầu Undo đã đổi; cần xác nhận lại.");
      const response=await observeTrackerContextRead(supabase.rpc(cancelJournal===undefined
        ? "get_tracker_undo_receipt_v1" : "cancel_tracker_undo_intent_v1",{
        p_tournament_id:tournamentId,p_tournament_table_id:tournamentTableId,p_hand_id:handId,
        p_expected_action_id:pending.expectedActionId,p_expected_source_revision:pending.expectedSourceRevision,
        p_idempotency_key:pending.idempotencyKey,
      }));
      if (!current()) return;
      const proof=response.data as Record<string,unknown> | null;
      const cancellation=proof?.receipt as Record<string,unknown> | null;
      const cancelled=proof?.outcome==='cancelled' && cancellation?.ok===true && !cancellation.error
        && cancellation.operation==='cancel_undo_open_hand' && cancellation.cancelled===true
        && cancellation.actor_id===user.id && cancellation.request_id===pending.idempotencyKey
        && cancellation.tournament_id===tournamentId && cancellation.tournament_table_id===tournamentTableId
        && cancellation.hand_id===handId && cancellation.expected_action_id===pending.expectedActionId
        && cancellation.expected_source_revision===pending.expectedSourceRevision;
      const recorded=proof?.outcome==='recorded'
        && trackerUndoReceiptMatches(proof.receipt,{hand_id:handId,expected_action_id:pending.expectedActionId,
          expected_source_revision:pending.expectedSourceRevision});
      if (response.error || !proof || proof.ok!==true || proof.actor_id!==user.id
        || proof.request_id!==pending.idempotencyKey || (!recorded && !cancelled))
        throw new Error("Chưa có receipt Undo được xác nhận. Giữ nguyên mã; không gửi lệnh ghi mới.");
      if (sessionStorage.getItem(key)!==saved) throw new Error("Yêu cầu Undo đã đổi; giữ dữ liệu và tải lại bàn.");
      sessionStorage.removeItem(key);
      setPendingUndoScope(null);setUndoStack([]);
      // Never apply a pre-reload snapshot. The existing table loader invalidates
      // this generation and gates writes until canonical roster/hand is ready.
      setUndoRecoveryBusy(false);
      toast.info(cancelled ? "Máy chủ đã hủy yêu cầu Undo; không hoàn tác hành động. Đang tải lại bàn."
        : "Đã đối chiếu Undo. Đang tải lại trạng thái máy chủ.");
      await handleTableChange(tableId);
    } catch (error) {
      if (current()) setUndoRecoveryError(error instanceof Error ? error.message : "Chưa xác minh được Undo; giữ mã yêu cầu.");
    } finally {
      undoFlightRef.current.finish();
      if (rosterMountedRef.current) setUndoRecoveryBusy(false);
    }
  };

  const handleUndo = async () => {
    if (isReadOnly) {
      toast.error("Phiên làm việc đã hết hạn");
      return;
    }
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    if (undoStack.length === 0) {
      toast.error("Không có hành động nào để hoàn tác");
      return;
    }
    if (!handId) {
      restoreLastSnapshot();
      return true;
    }
    const undo = await requestDurableUndo();
    if (!undo.ok) {
      toast.error(undo.error ?? "Không hoàn tác được hành động");
      return;
    }
    restoreLastSnapshot();
    toast.success("Đã hoàn tác hành động cuối");
    return true;
  };

  // ── C2 (trackerStreetRollback) — "Hoàn tác cả vòng" ────────────────────────────
  // Decision logic lives in streetRollback.ts (pure, unit-tested); this block is the
  // trigger + the one-step-per-render executor (A1 blind-chain pattern).
  const streetRollbackPlan = useMemo(
    () =>
      planStreetRollback({
        persistedBoardCount,
        actions,
        undoStackLength: undoStack.length,
        isReadOnly,
        submitting,
        chainRunning: streetRollback !== null || autoBlindStep !== null,
        isRunout: allInRunout,
        currentStreet,
        isSummary,
        handId,
      }),
    [
      persistedBoardCount,
      actions,
      undoStack.length,
      isReadOnly,
      submitting,
      streetRollback,
      autoBlindStep,
      allInRunout,
      currentStreet,
      isSummary,
      handId,
    ],
  );

  // Each tap consumes exactly one *confirmed* decrement. Never loop over stale closures.
  const undoScope = JSON.stringify([user?.id, tableId, handId, rosterContext?.controlEpoch, rosterContext?.tableSessionId]);
  const [queue,setQueue] = useState({scope:undoScope,count:0});
  const flight = useRef<{scope:string; size:number; board:boolean} | null>(null);
  const shrink = streetRollbackPlan && "deletes" in streetRollbackPlan && streetRollbackPlan.deletes === 0 ? streetRollbackPlan.street : null;
  const canStepBack = !!shrink || (undoStack.length>0 && !(streetRollbackPlan && "blocked" in streetRollbackPlan) && !isSummary);
  const enqueueUndo = () => {
    if (pendingSpeechUndo.current?.()) return;
    if (isReadOnly || (!queue.count && (actionSyncBlocked || submitting || !canStepBack))) return;
    setQueue(prev=>({scope:undoScope,count:(prev.scope===undoScope?prev.count:0)+1}));
  };
  useEffect(()=>{
    const reset=()=>{flight.current=null;setQueue({scope:undoScope,count:0})};
    if (!queue.count) return;
    if (queue.scope!==undoScope || isReadOnly || isSummary) return reset();
    const size=actions.length+[0,3,4,5].indexOf(persistedBoardCount);
    const active=flight.current;
    if(active){
      if(active.scope!==undoScope) return reset();
      if(size===active.size-1){
        flight.current=null;
        setQueue(prev=>({...prev,count:Math.max(0,prev.count-1)}));
      }else if(size!==active.size || (active.board && !streetRollback && !submitting)) reset();
      return;
    }
    if (!canStepBack || submitting || actionSyncBlocked) return reset();
    const token={scope:undoScope,size,board:!!shrink};
    flight.current=token;
    if(shrink){
      setSubmitting(true);
      markSync("sending","Thu bài "+ROLLBACK_STREET_LABELS[shrink]);
      setStreetRollback({street:shrink,phase:"shrinking",deletesRemaining:0,total:0});
    }else{
      void handleUndo().then(ok=>{if(!ok && flight.current===token)reset()});
    }
  });
  const handleStreetRollback = () => {
    const plan = streetRollbackPlan;
    if (!plan) return;
    if ("blocked" in plan) {
      toast.error(plan.blocked);
      return;
    }
    const label = ROLLBACK_STREET_LABELS[plan.street];
    // Owner P1 — the confirm states explicitly: how many actions get deleted, which
    // street reverts, that the cards return to the editable slots, and that the
    // viewer sees the cards disappear.
    const lines = [
      `Hoàn tác cả vòng ${label}?`,
      ...(plan.deletes > 0 ? [`• Xoá ${plan.deletes} hành động của vòng ${label}`] : []),
      `• Thu hồi bài ${label} trên viewer — người xem sẽ thấy bài biến mất`,
      `• Bài ${label} quay lại ô nhập để sửa / gửi lại`,
      `Sau đó bạn quay về bước nhập bài ${label}. Để sửa hành động ở vòng trước, bấm tiếp "Hoàn tác" từng bước.`,
    ];
    if (!confirm(lines.join("\n"))) return;
    setSubmitting(true);
    markSync("sending", `Hoàn tác vòng ${label}`);
    setStreetRollback({
      street: plan.street,
      phase: plan.deletes === 0 ? "shrinking" : "deleting",
      deletesRemaining: plan.deletes,
      total: plan.deletes,
    });
  };

  const correctBoard = async (next:string[]) => {
    if(!handId||!user?.id||!rosterContext?.controlEpoch||!rosterContext.tableSessionId||!tournamentTableId||isReadOnly) return false;
    const key=JSON.stringify(["variance-board",rosterScope,handId]);
    const scope=actionScopeRef.current;
    const active=()=>rosterMountedRef.current&&scope===actionScopeRef.current&&rosterScopeRef.current===rosterScope;
    try{
      const old=communityCards.slice(0,persistedBoardCount);
      const raw=sessionStorage.getItem(key);
      let body;
      if(raw){
        body=JSON.parse(raw);
        if(JSON.stringify(old)!==JSON.stringify(body.p_old)||JSON.stringify(next)!==JSON.stringify(body.p_new))throw new Error();
      }else{
        const source=await observeTrackerContextRead(supabase.from("tournament_hands").select("source_revision").eq("id",handId).single());
        if(!active()||source.error||!source.data?.source_revision)return false;
        body={p_tournament:tournamentId,p_table:tournamentTableId,p_session:rosterContext.tableSessionId,
          p_epoch:rosterContext.controlEpoch,p_hand:handId,p_revision:source.data.source_revision,
          p_old:old,p_new:next,p_request:crypto.randomUUID()};
        sessionStorage.setItem(key,JSON.stringify(body));
      }
      const {data,error}=await waitForManualPlayerResponse(supabase.rpc("variance_board" as never,body as never));
      if(!active())return false;
      if(error?.code==="P0001"&&!raw){sessionStorage.removeItem(key);return false}
      const receipt=data as {request:string;board:string[]}|null;
      if(error||!receipt||receipt.request!==body.p_request||JSON.stringify(receipt.board)!==JSON.stringify(next))throw new Error();
      sessionStorage.removeItem(key);
      if(raw){await handleTableChange(tableId);return false}
      return true;
    }catch{
      if(active()){setActionSyncBlocked(true);markSync("uncertain","Chưa xác minh board. Tải lại bàn để đối chiếu.")}
      return false;
    }
  };
  const saveBoardDraft=async(next:string[])=>{
    if(next.length!==persistedBoardCount||!handStarted||submitting||actionSyncBlocked||isSummary||isReadOnly||streetRollback||queue.count)return;
    const scope=actionScopeRef.current;
    setSubmitting(true);
    const ok=await correctBoard(next);
    if(actionScopeRef.current!==scope)return;
    setSubmitting(false);
    if(ok){setCommunityCards(prev=>prev.map((card,i)=>i<next.length?next[i] as Card:card));toast.success("Đã sửa board")}
    else toast.error("Chưa xác nhận sửa board. Tải lại bàn và kiểm tra các lá đã công khai.");
    return ok;
  };

  // The executor: ONE async step per render — MANDATORY, because restoreLastSnapshot
  // reads undoStack from its render's closure; a while-loop would pop the same stale
  // snapshot N times. Deletes run strictly BEFORE the board shrink (D4: resume derives
  // its street from MAX(board, actions), so every crash point resolves consistently).
  useEffect(() => {
    if (!streetRollback || !handId) return;
    let cancelled = false;
    const { street } = streetRollback;
    const label = ROLLBACK_STREET_LABELS[street];
    const failChain = (msg: string) => {
      setStreetRollback(null);
      setSubmitting(false);
      markSync("error");
      toast.error(msg);
    };
    const step = nextRollbackStep(streetRollback);
    if (step.kind === "transition_to_shrink") {
      setStreetRollback((s) => (s ? { ...s, phase: "shrinking" } : s));
      return;
    }
    if (step.kind === "delete") {
      const stepNo = streetRollback.total - streetRollback.deletesRemaining + 1;
      markSync("sending", `Hoàn tác ${label} (${stepNo}/${streetRollback.total})`);
      requestDurableUndo()
        .then((undo) => {
          if (cancelled) return;
          if (!undo.ok) {
            // Earlier confirmed deletes stand and were each mirrored by a pop —
            // local == server. Re-tap recomputes the remaining count and resumes.
            const done = streetRollback.total - streetRollback.deletesRemaining;
            failChain(
              `${undo.error ?? "Hoàn tác dừng giữa chừng"} Đã xoá ${done}/${streetRollback.total} hành động.`,
            );
            return;
          }
          restoreLastSnapshot(); // ONE pop — this render's fresh closure
          setStreetRollback((s) => (s ? { ...s, deletesRemaining: s.deletesRemaining - 1 } : s));
        });
      return () => {
        cancelled = true;
      };
    }
    // step.kind === "shrink" — direct invoke with buildUpdateCommunityCardsBody:
    // handleUpdateCommunityCards must NOT be reused (its isBoardEntryState hard-gate
    // would reject — workflowState is still {street}_action at this moment).
    const slice = communityCards.slice(0, step.keepCount).filter((c): c is Card => c !== null);
    void correctBoard(slice)
      .then((ok) => {
        if (cancelled) return;
        if (!ok) {
          failChain("Chưa xác nhận thu board. Kiểm tra quyền, lá đã mở và tải lại ván.");
          return;
        }
        // Synchronous local rewind — ONE batched commit (D2/D3). currentStreet was
        // already left at the target by the pops (n>0); setting it covers n=0.
        setSentCommunityStreets((prev) => {
          const nx = new Set(prev);
          nx.delete(street);
          return nx;
        });
        setPersistedBoardCount(step.keepCount);
        setCommunityCards((prev) => prev.map((c, idx) => (idx >= step.clearFrom ? null : c)));
        setCurrentStreet(street);
        setSelectedActorId(null);
        setBetAmount("");
        setStreetRollback(null);
        setSubmitting(false);
        markSync("sent", `Đã hoàn tác vòng ${label}`);
        toast.success(
          `Đã hoàn tác cả vòng ${label} — nhập lại bài ${label} hoặc bấm Hoàn tác để sửa vòng trước.`,
        );
      });
    return () => {
      cancelled = true;
    };
    // One step per render; every other input is read from this render's closure by
    // design (the A1 chain pattern).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streetRollback]);

  // View-model for the HandControlsStrip button. null when the flag is off / no
  // rollback target — the strip renders byte-identically to today.
  const streetRollbackUi = useMemo(() => {
    if (!FEATURES.trackerStreetRollback || !handStarted || isSummary) return null;
    if (streetRollback) {
      return {
        label: ROLLBACK_STREET_LABELS[streetRollback.street],
        busy: true,
        progress: `${streetRollback.total - streetRollback.deletesRemaining}/${streetRollback.total}`,
      };
    }
    const target = rollbackTargetFrom(persistedBoardCount);
    if (!target || currentStreet === "showdown") return null;
    if (streetRollbackPlan && "blocked" in streetRollbackPlan) {
      // submitting is transient noise (the strip's own `disabled` covers it) — hide
      // instead of flashing a disabled-reason tooltip mid-send.
      if (submitting) return null;
      return {
        label: ROLLBACK_STREET_LABELS[target],
        busy: false,
        disabledReason: streetRollbackPlan.blocked,
      };
    }
    return { label: ROLLBACK_STREET_LABELS[target], busy: false };
  }, [handStarted, isSummary, streetRollback, persistedBoardCount, currentStreet, streetRollbackPlan, submitting]);

  const handleUpdateCommunityCards = async () => {
    if (!handId || isReadOnly) return;
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    const cards = communityCards.filter((c): c is Card => c !== null);
    // Workflow v2 HARD-GATE: only in the matching enter_* state, count COMPLETE
    // (3/1/1), no duplicate, street must match.
    if (!isBoardEntryState(workflowState)) {
      toast.error("Chưa tới bước nhập bài board");
      return;
    }
    const need =
      currentStreet === "flop" || currentStreet === "turn" || currentStreet === "river"
        ? REQUIRED_BOARD_COUNT[currentStreet]
        : 0;
    if (cards.length < need) {
      toast.error(`Cần nhập đủ ${need} lá ${STREET_LABELS[currentStreet]}`);
      return;
    }
    if (new Set(cards).size !== cards.length) {
      toast.error("Có lá bài trùng nhau");
      return;
    }
    if (cards.length === 0) return;
    if (
      sentCommunityStreets.has(currentStreet) &&
      !confirm(`Bài ${STREET_LABELS[currentStreet]} đã được gửi. Ghi đè lại?`)
    )
      return;
    setSubmitting(true);
    markSync("sending", `Gửi ${STREET_LABELS[currentStreet]}`);
    try {
      const { data, error } = await supabase.functions.invoke("tournament-live-update", {
        body: buildUpdateCommunityCardsBody({ tournamentId, handId, communityCards: cards }),
      });
      if (error || data?.error) throw new Error(await readEdgeError(error, data));
      setSentCommunityStreets((prev) => new Set(prev).add(currentStreet));
      setPersistedBoardCount(cards.length);
      // C4: chips gather into the pot, then the street's cards hit the felt.
      playTrackerSoundOnce(playedSoundsRef.current, handId, currentStreet, "pot_collect");
      playTrackerSoundOnce(
        playedSoundsRef.current,
        handId,
        currentStreet,
        cards.length >= 5 ? "deal_river" : cards.length === 4 ? "deal_turn" : "deal_flop",
      );
      toast.success(`Đã gửi ${STREET_LABELS[currentStreet]} lên viewer (${cards.length} lá)`);
      markSync("sent", `${STREET_LABELS[currentStreet]} (${cards.length} lá)`);
    } catch (e: any) {
      toast.error(`Lỗi gửi bài, thử lại: ${e.message}`);
      markSync("error");
    } finally {
      setSubmitting(false);
    }
  };

  /** Applies only an authoritative atomic Voice Board receipt, never a draft. */
  const applyVoiceBoardReceipt = useCallback((receipt: VoiceBoardCommitReceipt) => {
    if (!handId || receipt.community_cards.length < 3 || receipt.community_cards.length > 5) return false;
    const cards = receipt.community_cards as Card[];
    const street = receipt.street as Street;
    setCommunityCards([
      cards[0] ?? null,
      cards[1] ?? null,
      cards[2] ?? null,
      cards[3] ?? null,
      cards[4] ?? null,
    ]);
    setPersistedBoardCount(cards.length);
    setSentCommunityStreets((previous) => new Set(previous).add(street));
    setPlayers((previous) => previous.map((player) => ({ ...player, current_bet: 0 })));
    playTrackerSoundOnce(playedSoundsRef.current, handId, street, "pot_collect");
    playTrackerSoundOnce(
      playedSoundsRef.current,
      handId,
      street,
      cards.length >= 5 ? "deal_river" : cards.length === 4 ? "deal_turn" : "deal_flop",
    );
    markSync("sent", `Voice Assist ${STREET_LABELS[street]} (${cards.length} lá)`);
    return true;
  }, [handId, markSync]);

  /** Mirrors a redacted server receipt for one seat only; it never writes or replaces other drafts. */
  const applyVoiceHoleCardsReceipt = useCallback((input: {
    receipt: VoiceHoleCardsCommitReceipt;
    playerId: string;
    entryNumber: number;
    cards: readonly [Card, Card];
  }) => {
    if (!handId || input.receipt.player_id !== input.playerId || input.receipt.entry_number !== input.entryNumber) {
      return false;
    }
    const target = players.find((player) => (
      player.player_id === input.playerId
      && player.entry_number === input.entryNumber
      && player.seat_number === input.receipt.seat_number
    ));
    if (!target) return false;
    const existing = playerHoleCards[input.playerId]?.filter((card): card is Card => card !== null) ?? [];
    if (existing.length > 0 && (existing.length !== 2 || existing[0] !== input.cards[0] || existing[1] !== input.cards[1])) {
      return false;
    }
    setPlayerHoleCards((previous) => ({ ...previous, [input.playerId]: [...input.cards] }));
    markSync("sent", `Voice Assist lật bài Ghế ${input.receipt.seat_number}`);
    return true;
  }, [handId, markSync, playerHoleCards, players]);

  /** Applies a completed canonical Finish receipt without sending a second record_hand request. */
  const applyVoiceFinishReceipt = useCallback(async (receipt: VoiceFinishCommitReceipt, nextNumber?: number) => {
    if (!handId || receipt.hand_id !== handId) return false;
    const receiptLoad = tableLoadGuardRef.current.capture(tableId);
    const receiptGeneration = rosterGenerationRef.current;
    const currentReceiptScope = () => rosterMountedRef.current && receiptGeneration === rosterGenerationRef.current
      && tableLoadGuardRef.current.isCurrent(receiptLoad);
    if (FEATURES.floorDeferredTrackerMoveV1
      && availableTables.find((table) => table.id === tableId)?.tableSessionId) {
      setHandId(null);
      setHandStarted(false);
      resetHand({ loadNextHandNumber: false });
      resumeVoiceScope.current = rosterScope;
      const reload = handleTableChange(tableId);
      const reloadToken = tableLoadGuardRef.current.capture(tableId);
      await reload;
      if (!rosterMountedRef.current || !tableLoadGuardRef.current.isCurrent(reloadToken)) return true;
      setLastHandId(receipt.hand_id);
      if (nextNumber === Number(handNumber) + 1) requestVoiceStart(nextNumber, receipt.hand_id);
      markSync("sent", `Voice Assist đã lưu Hand #${Number(handNumber)}`);
      return true;
    }
    const { data: refreshedSeats, error } = await observeTrackerContextRead(supabase
      .from("tournament_seats")
      .select("seat_number, player_id, is_active, chip_count")
      .eq("tournament_id", tournamentId)
      .eq("table_id", tableId)
      .order("seat_number")).catch(() => ({ data: null, error: new Error("seat_read_unavailable") }));
    if (!currentReceiptScope()) return true;
    if (error || !refreshedSeats) {
      setHandId(null);
      setHandStarted(false);
      resetHand({ loadNextHandNumber: false });
      setLastHandId(receipt.hand_id);
      setPlayers([]);
      setBlindLineageUnavailable(true);
      setButtonConfirmed(false);
      toast.warning(`Hand đã lưu. ${LINEAGE_READ_UNAVAILABLE}`);
      return true;
    }
    const displayOutcome = await ensureRecordedHandDisplayOutcome({
      tournamentId,
      handId: receipt.hand_id,
      actorId: user?.id ?? "",
      isCurrent: currentReceiptScope,
    });
    if (!currentReceiptScope()) return true;
    if (!displayOutcome.ok) {
      toast.warning("Hand đã lưu; outcome hiển thị chưa được server xác minh. Có thể kiểm tra lại trong Lịch sử & sửa hand.");
    }
    const activeRows = refreshedSeats.filter((seat) => seat.player_id && seat.is_active !== false);
    const activeNums = activeRows.map((seat) => seat.seat_number).sort((left, right) => left - right);
    const serverEndingStacks = Object.fromEntries(
      refreshedSeats
        .filter((seat) => seat.player_id)
        .map((seat) => [seat.player_id!, Number(seat.chip_count ?? 0)]),
    );
    playTrackerSoundOnce(playedSoundsRef.current, handId, "hand_end", "pot_collect");
    markSync("sent", `Voice Assist đã lưu Hand #${Number(handNumber)}`);
    setLastHandId(receipt.hand_id);
    const lineageRead = await readBlindLineageState(receipt.hand_id);
    if (!currentReceiptScope()) return true;
    const currentLineage = lineageRead.available ? lineageRead.lineage : null;
    setBlindLineageUnavailable(!lineageRead.available);
    if (!lineageRead.available) toast.warning(`Hand đã lưu. ${LINEAGE_READ_UNAVAILABLE}`);
    const nextSuggestion = lineageRead.available ? nextButtonFromBlindLineage({
      maxSeats, occupiedSeats: activeNums,
      previousDealtSeats: currentLineage?.previousDealtSeats ?? [],
      previousButtonSeat: currentLineage?.previousButtonSeat ?? null,
      previousSbPosition: currentLineage?.previousSbPosition ?? null,
      previousBbSeat: currentLineage?.previousBbSeat ?? null,
    }) : null;
    if (nextSuggestion) setButtonSeat(nextSuggestion.buttonSeat);
    setButtonConfirmed(Boolean(nextSuggestion));
    setLastBlindLineage(currentLineage);
    setButtonOverridden(false);
    setPlayers((previous) => survivorsAfterHand(previous, activeNums, serverEndingStacks));
    setHandId(null);
    setHandStarted(false);
    resetHand();
    if (nextNumber === Number(handNumber) + 1) requestVoiceStart(nextNumber, receipt.hand_id);
    return true;
  }, [rosterScope, requestVoiceStart, availableTables, handId, handNumber, handleTableChange, markSync, maxSeats, resetHand, tableId, tournamentId]);

  // B2 — all-in runout ONE-SCREEN: persist EVERY remaining board street in one
  // operator gesture. Sends the SAME cumulative update_community_cards payload as
  // handleUpdateCommunityCards, but staged (flop → turn → river, ~0.9s apart) so the
  // /live viewer still gets a street-by-street reveal instead of all cards at once.
  // Only meaningful during a runout (betting closed); the per-street panel stays the
  // fallback. Advances currentStreet as it goes, then to "showdown" so the workflow
  // lands on showdown_input. Gated by the caller on FEATURES.trackerRunoutOneScreen.
  const RUNOUT_STAGE_MS = 900;
  const handleRunoutDealAll = async () => {
    if (!handId || isReadOnly) return;
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    if (!isBoardEntryState(workflowState)) {
      toast.error("Chưa tới bước chia bài board");
      return;
    }
    // Every one of the 5 board slots must be filled before a one-shot runout.
    if (communityCards.some((c) => c === null)) {
      toast.error("Nhập đủ 5 lá bài chung trước khi chia hết");
      return;
    }
    const all = communityCards.filter((c): c is Card => c !== null);
    if (new Set(all).size !== all.length) {
      toast.error("Có lá bài trùng nhau");
      return;
    }
    // Stage only the street boundaries not already persisted (a runout can start on
    // the turn — flop already on the board — so [3,4,5] filtered by what's live).
    const stages: { count: number; street: Street }[] = [
      { count: 3, street: "flop" as Street },
      { count: 4, street: "turn" as Street },
      { count: 5, street: "river" as Street },
    ].filter((s) => s.count > persistedBoardCount);
    if (stages.length === 0) return;
    setSubmitting(true);
    try {
      for (let k = 0; k < stages.length; k++) {
        const { count, street } = stages[k];
        const slice = communityCards.slice(0, count).filter((c): c is Card => c !== null);
        markSync("sending", `Chia ${STREET_LABELS[street]}`);
        const { data, error } = await supabase.functions.invoke("tournament-live-update", {
          body: buildUpdateCommunityCardsBody({ tournamentId, handId, communityCards: slice }),
        });
        if (error || data?.error) throw new Error(await readEdgeError(error, data));
        setPersistedBoardCount(count);
        setSentCommunityStreets((prev) => new Set(prev).add(street));
        setCurrentStreet(street);
        setPlayers((prev) => prev.map((p) => ({ ...p, current_bet: 0 })));
        // C4: one pot-collect when the runout starts (bets were gathered once), then
        // a deal sound per staged street reveal.
        if (k === 0) playTrackerSoundOnce(playedSoundsRef.current, handId, street, "pot_collect");
        playTrackerSoundOnce(
          playedSoundsRef.current,
          handId,
          street,
          count >= 5 ? "deal_river" : count === 4 ? "deal_turn" : "deal_flop",
        );
        markSync("sent", `${STREET_LABELS[street]} (${count} lá)`);
        // Space the reveals so the viewer sees flop → turn → river, not all-at-once.
        if (k < stages.length - 1) await new Promise((r) => setTimeout(r, RUNOUT_STAGE_MS));
      }
      setCurrentStreet("showdown");
      toast.success("Đã chia hết bài — chuyển sang chấm kết quả");
    } catch (e: any) {
      toast.error(`Lỗi chia bài, thử lại: ${e.message}`);
      markSync("error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleShowHoleCards = async () => { await publishHoleCards(playerHoleCards); };
  const revealVoiceShowdown = async (playerId: string, cards: readonly string[]) => {
    const seat = players.find(p => p.player_id === playerId);
    if (!seat || seat.is_folded || muckedPlayerIds.has(playerId) || playerHoleCards[playerId]?.some(Boolean)
      || workflowState !== "showdown_input" || submitting || actionSyncBlocked || queue.count
      || cards.length !== 2 || cards[0] === cards[1] || cards.some(card => communityCards.includes(card)
        || Object.values(playerHoleCards).some(pair => pair.includes(card)))) return false;
    // Never publish other private picker drafts alongside a spoken reveal.
    return (await publishHoleCards({ [playerId]: [...cards] })) === true;
  };
  const publishHoleCards = async (selected: typeof playerHoleCards) => {
    if (!handId || isReadOnly) return;
    if (tableLoadState !== "ready" || loadedTablesTournamentRef.current !== tournamentId || !rosterContext
      || (FEATURES.floorDeferredTrackerMoveV1
        && (!rosterContext.tableSessionId || !Number.isSafeInteger(rosterContext.controlEpoch)
          || Number(rosterContext.controlEpoch) < 1))) {
      toast.error("Chưa xác minh được context bàn. Hãy tải lại trước khi lật bài.");
      return;
    }
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    const current = () => rosterMountedRef.current && generation === rosterGenerationRef.current
      && scope === actionScopeRef.current && tableLoadGuardRef.current.isCurrent(loadToken);
    const cardsPayload = [];
    for (const [playerId, holeCards] of Object.entries(selected)) {
      const filtered = holeCards.filter((c): c is Card => c !== null);
      if (filtered.length === 2) {
        const player = players.find((p) => p.player_id === playerId);
        cardsPayload.push({ player_id: playerId, entry_number: player?.entry_number || 1, hole_cards: filtered });
      }
    }
    if (cardsPayload.length === 0) {
      toast.error("Chưa nhập bài lỗ cho ai");
      return;
    }
    const loaded = loadedTableSessionRef.current;
    const sessionId = rosterContext?.tableSessionId
      ?? (loaded?.tournamentId === tournamentId && loaded.tableId === tableId ? loaded.sessionId : null);
    if (!sessionId) {
      toast.error("Chưa xác minh được phiên bàn để lật bài.");
      return;
    }
    const flightKey = JSON.stringify([user?.id, tournamentId, tournamentTableId ?? tableId,
      sessionId, rosterContext?.controlEpoch ?? null, handId]);
    const flight = manualCardsFlightsRef.current.get(flightKey) ?? createSingleFlightGuard();
    if (!flight.begin()) {
      toast.info("Đang chờ kết quả lật bài của hand này; không gửi thêm yêu cầu.");
      return;
    }
    manualCardsFlightsRef.current.set(flightKey, flight);
    manualCardsOwnsSubmittingRef.current = true;
    setSubmitting(true);
    markSync("sending", "Lật bài");
    try {
      if (FEATURES.floorDeferredTrackerMoveV1) {
        if (!user?.id) throw new Error("Phiên đăng nhập chưa được xác minh.");
        const freshActor = await supabase.auth.getUser();
        if (!current()) return;
        if (freshActor.error) throw new Error("Không xác minh được tài khoản do lỗi kết nối; chưa gửi bài.");
        if (freshActor.data.user?.id !== user.id) {
          throw new Error("Tài khoản đã thay đổi hoặc hết phiên. Hãy tải lại bàn.");
        }
        const normalized = normalizeManualCards(cardsPayload);
        const cardsFingerprint = await fingerprintManualCards(normalized);
        if (!current()) return;
        const identity = { actorId: user.id, tournamentId, tournamentTableId: tournamentTableId ?? tableId, handId };
        const intentKey = `vinpoker:manual-cards-pending:${user.id}:${tournamentId}:${identity.tournamentTableId}:${handId}`;
        let intent = manualCardsIntentRef.current.get(intentKey);
        if (!intent) {
          let saved: string | null = null;
          try { saved = sessionStorage.getItem(intentKey); } catch { /* In-memory intent remains authoritative locally. */ }
          if (saved !== null) {
            let parsed: unknown;
            try { parsed = JSON.parse(saved); } catch { throw new Error("Pending intent không hợp lệ; không gửi mutation mới."); }
            intent = parseManualCardIntent(parsed, identity) ?? undefined;
            if (!intent) throw new Error("Pending intent không khớp tài khoản/hand; không gửi mutation mới.");
          }
        }
        const priorIntent = Boolean(intent);
        if (!priorIntent && rosterContext.canManualCards !== true) {
          throw new Error("Bạn có thể xem roster nhưng chưa có quyền lật bài thủ công tại phiên bàn này.");
        }
        if (intent && intent.cardsFingerprint !== cardsFingerprint) {
          throw new Error("Lần lật bài trước chưa rõ kết quả. Nhập lại đúng bài đã gửi để tra receipt trước khi sửa.");
        }
        const readHand = () => supabase.from("tournament_hands")
          .select("id,tournament_id,table_id,tournament_table_id,table_session_id,source_revision,status,is_voided")
          .eq("id", handId).eq("tournament_id", tournamentId).eq("table_id", identity.tournamentTableId)
          .eq("table_session_id", sessionId).maybeSingle();
        if (!intent) {
          const snapshot = await readHand();
          if (!current()) return;
          const row = snapshot.data as unknown as Record<string, unknown> | null;
          if (snapshot.error || !row || row.id !== handId || row.tournament_id !== tournamentId
            || row.table_id !== identity.tournamentTableId || row.tournament_table_id !== identity.tournamentTableId
            || row.table_session_id !== sessionId || row.status !== "in_progress" || row.is_voided !== false
            || !Number.isSafeInteger(row.source_revision) || Number(row.source_revision) < 0) {
            throw new Error("Không xác minh được revision/session của hand; không gửi bài.");
          }
          intent = { ...identity, tableSessionId: sessionId, controlEpoch: rosterContext.controlEpoch!,
            sourceRevision: Number(row.source_revision), requestId: crypto.randomUUID(), cardsFingerprint };
        }
        try { sessionStorage.setItem(intentKey, JSON.stringify(intent)); }
        catch { throw new Error("Không lưu được mã phục hồi của lần lật bài; chưa gửi bài. Kiểm tra quyền lưu trữ trình duyệt rồi thử lại."); }
        manualCardsIntentRef.current.set(intentKey, intent);
        const clearIntent = () => {
          manualCardsIntentRef.current.delete(intentKey);
          try { sessionStorage.removeItem(intentKey); } catch { /* Server receipts are never deleted. */ }
        };
        const body = buildShowHoleCardsBody({ tournamentId, handId, playerHoleCards: normalized,
          manualContext: { tableSessionId: intent.tableSessionId, controlEpoch: intent.controlEpoch,
            sourceRevision: intent.sourceRevision, requestId: intent.requestId, actorId: intent.actorId } });
        const confirm = async (proof: Record<string, unknown>) => {
          clearIntent();
          const [hand, tables] = await Promise.all([readHand(), supabase.rpc("get_tracker_hand_input_tables_v4" as any,
            { p_tournament_id: tournamentId })]);
          if (!current()) return;
          const row = hand.data as unknown as Record<string, unknown> | null;
          const context = tables.data as { ok?: boolean; tables?: Array<Record<string, unknown>> } | null;
          const table = context?.tables?.find(item => item.tournament_table_id === identity.tournamentTableId);
          if (hand.error || tables.error || context?.ok !== true || row?.id !== handId
            || row.source_revision !== proof.committed_source_revision || row.status !== "in_progress" || row.is_voided !== false
            || table?.table_session_id !== intent!.tableSessionId || table.control_epoch !== intent!.controlEpoch
            || table.control_mode !== "tracker") {
            toast.info("Lần lật bài đã được xác nhận; dữ liệu hiện tại đã đổi hoặc chưa tải được. Hãy tải lại bàn.");
            markSync("error");
            return;
          }
          if (holeCardsDraftSignatureRef.current !== holeCardsDraftSignature) {
            toast.info("Bài đã gửi được xác nhận, nhưng draft đã thay đổi. Hãy tải lại bài đã lưu trước khi tiếp tục.");
            markSync("error");
            return;
          }
          holeCardsBroadcastRef.current = true;
          toast.success("Hole cards revealed");
          markSync("sent", `Đã xác nhận ${normalized.length} tay bài`);
          return true;
        };
        if (priorIntent) {
          const lookup = await supabase.functions.invoke("tournament-live-update", {
            body: { ...body, action: "get_manual_card_receipt_v1" },
          });
          if (!current()) return;
          if (lookup.error || lookup.data?.error || lookup.data?.status !== "success") {
            throw new Error(await readEdgeError(lookup.error, lookup.data));
          }
          if (isConfirmedManualCardProof(lookup.data.data, intent, normalized.length, "lookup")) {
            return await confirm(lookup.data.data);
          }
          if (lookup.data.data?.status !== "not_found") throw new Error("Chưa xác minh được receipt của intent gốc.");
          // An explicit user retry may re-send the SAME intent, never mint a new
          // key after not_found (the first transaction may still be in flight).
          if (intent.tableSessionId !== sessionId || intent.controlEpoch !== rosterContext.controlEpoch) {
            throw new Error("Context đã đổi; chỉ tra intent cũ, không gửi lại writer.");
          }
        }
        if (rosterContext.canManualCards !== true) {
          throw new Error("Chỉ được tra receipt cũ; chưa có quyền gửi bài tại phiên bàn này.");
        }
        const response = await supabase.functions.invoke("tournament-live-update", { body });
        if (!current()) return;
        if (response.error || response.data?.error || response.data?.status !== "success"
          || !isConfirmedManualCardProof(response.data.data, intent, normalized.length, "write")) {
          // Only a first, definitively rejected request can be discarded. A
          // denial of a retry does not prove its original attempt never committed.
          if (!priorIntent) {
            let code = response.data?.code ?? response.data?.data?.error;
            const context = (response.error as unknown as { context?: unknown } | null)?.context;
            if (!code && context instanceof Response && [409, 422].includes(context.status)) {
              const rejection = await context.clone().json().catch(() => null);
              code = rejection?.code;
            }
            if (["ACTOR_MISMATCH", "MANUAL_CARD_CONTEXT_REQUIRED", "manual_card_context_required",
              "hand_scope_mismatch", "stale_manual_card_context", "dealer_assignment_invalid", "actor_not_allowed",
              "lock_lost", "player_not_in_hand", "invalid_hole_cards_payload", "duplicate_hole_cards_participant",
              "card_already_used_by_board_or_hole_cards", "Duplicate cards in array"].includes(code)) clearIntent();
          }
          throw new Error(await readEdgeError(response.error, response.data));
        }
        return await confirm(response.data.data);
      }
      const { data, error } = await supabase.functions.invoke("tournament-live-update", {
        body: buildShowHoleCardsBody({ tournamentId, handId, playerHoleCards: cardsPayload }),
      });
      if (!current()) return;
      const verdict = data?.data;
      if (error || data?.error || data?.status !== "success" || verdict?.error
        || verdict?.status !== "success" || !Number.isInteger(verdict.entry_count)
        || verdict.entry_count !== cardsPayload.length) {
        throw new Error(typeof verdict?.error === "string" ? verdict.error : await readEdgeError(error, data));
      }
      holeCardsBroadcastRef.current = true; // persisted server-side → undo keeps revealDone
      toast.success("Hole cards revealed");
      markSync("sent", `Đã lật ${cardsPayload.length} tay bài`);
      return true;
    } catch (e: any) {
      if (!current()) return;
      toast.error(e.message);
      markSync("error");
    } finally {
      flight.finish();
      const ownsFlight = manualCardsFlightsRef.current.get(flightKey) === flight;
      if (ownsFlight) manualCardsFlightsRef.current.delete(flightKey);
      if (current() && ownsFlight && manualCardsOwnsSubmittingRef.current) {
        manualCardsOwnsSubmittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  // P2-2: all-in runout reveal-first — broadcast the flipped hole cards to the
  // viewer (best-effort), then mark reveal done so the remaining board streets can
  // be entered. The physical flip has happened; the viewer broadcast is cosmetic,
  // so `revealDone` is set regardless of broadcast outcome. The final auto-settle
  // (settleShowdown) still enforces "all contenders revealed-or-mucked", so a
  // partial reveal here can never produce a phantom settlement.
  const handleRevealRunout = async () => {
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    await handleShowHoleCards();
    if (!rosterMountedRef.current || generation !== rosterGenerationRef.current
      || scope !== actionScopeRef.current || !tableLoadGuardRef.current.isCurrent(loadToken)) return;
    setRevealDone(true);
  };

  // UAT wave 2 (Fix 1 escape): the operator has NO hole-card info (e.g. cards not
  // shown to the floor) — continue the runout WITHOUT broadcasting. Deliberately
  // does NOT call handleShowHoleCards (it errors on zero cards). The viewer keeps
  // face-down cards for this hand; settlement still requires revealed-or-mucked at
  // the Showdown step, so this can never produce a phantom settle.
  const handleSkipRevealRunout = () => {
    setRevealDone(true);
    toast.warning(
      "Tiếp tục không lật — bài sẽ không hiển thị trên viewer. Bạn vẫn phải chấm kết quả thủ công ở Showdown."
    );
  };

  const nextStreet = () => {
    const idx = STREET_ORDER.indexOf(currentStreet);
    if (idx < STREET_ORDER.length - 1) {
      setPlayers((prev) => prev.map((p) => ({ ...p, current_bet: 0 })));
      setCurrentStreet(STREET_ORDER[idx + 1]);
    }
  };

  const handleToggleWinner = (playerId: string) => {
    setSelectedWinners((prev) => (prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]));
  };
  const handleHoleCardChange = (playerId: string, ci: number, card: Card | null) => {
    setPlayerHoleCards((prev) => {
      const cur = prev[playerId] || [null, null];
      const upd = [...cur] as (Card | null)[];
      upd[ci] = card;
      return { ...prev, [playerId]: upd };
    });
  };
  // Guardrail 3 — muck = forfeit but the chips stay in the pot (dead money):
  // settleShowdown drops a mucked player from the rank but keeps their committed
  // chips as a pot contributor (they just can't win).
  const handleToggleMuck = (playerId: string) => {
    setMuckedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  // P2-1 auto-settle: rank revealed hands + pay each side-pot layer exactly.
  // settleShowdown returns null until every live contender has revealed or is mucked
  // → we tell the operator exactly what's missing instead of guessing (no phantom stacks).
  const handleAutoSettle = () => {
    const board = communityCards.filter((c): c is Card => c !== null);
    const settlement = settleShowdown(engineState.seats, playerHoleCards, board, muckedPlayerIds);
    if (!settlement) {
      toast.error("Chưa tự chấm được — cần đủ 5 lá board + 2 lá tẩy cho mỗi người còn bài (hoặc bấm Úp bài cho người không lật).");
      return;
    }
    const map: Record<string, number> = {};
    settlement.results.forEach((r) => {
      map[r.player_id] = r.ending_stack;
    });
    setShowdownLayers(settlement.layers);
    setEndingStacks(map);
    setEndingStacksManuallyEdited(false);
    toast.success("Đã tự chấm bài + chia pot theo từng layer");
  };

  const handleConfirmShowdownResult = () => {
    if (selectedWinners.length === 0) {
      toast.error("Chọn người thắng trước");
      return;
    }
    // A whole-pot split cannot preserve per-layer eligibility or an uncalled return.
    if (potBreakdown.sidePots.length > 0 || potBreakdown.uncalled !== null) {
      toast.error("Hand có side pot hoặc tiền cược dư. Hãy tự chấm bài hoặc nhập chính xác stack cuối của từng người.");
      return;
    }
    const map: Record<string, number> = {};
    settleSelectedWinners(engineState.seats, selectedWinners).forEach((r) => {
      map[r.player_id] = r.ending_stack;
    });
    setShowdownLayers([]);
    setEndingStacks(map);
    setEndingStacksManuallyEdited(true);
  };
  const handleEndingStackChange = (playerId: string, value: number) => {
    setEndingStacksManuallyEdited(true);
    setEndingStacks((prev) => ({ ...prev, [playerId]: value }));
  };

  const handleSubmitHand = async () => {
    if (!tableId || !handNumber) return;
    if (pendingFinishError || (pendingFinish && pendingFinish.hand_id !== handId)) {
      toast.error(pendingFinishError ?? "Còn yêu cầu Finish của hand trước; xác minh hoặc hủy trước khi gửi hand mới."); return;
    }
    // Workflow v2 HARD-GATE: only submit from submit_ready.
    if (workflowState !== "submit_ready") {
      toast.error("Chưa thể gửi hand — cần hoàn tất đúng quy trình trước.");
      return;
    }
    // 🔴 P1-2 HARD-BLOCK (re-verify at the edge): never persist a phantom or
    // non-conserving result. `submit_ready` already requires reviewValid
    // (conservationOk + a winner), but re-check here so an EMPTY result (auto-settle
    // returned null and the operator never entered manually) or any Σ-mismatch can
    // NEVER reach record_hand.
    if (Object.keys(endingStacks).length === 0) {
      toast.error("Chưa có kết quả ván — bấm 'Tự chấm bài' hoặc chọn người thắng trước khi lưu.");
      return;
    }
    if (!conservationOk) {
      toast.error("Tổng chip vào ≠ ra — không thể lưu. Kiểm tra lại stack kết thúc / người thắng.");
      return;
    }
    if (endingStacksManuallyEdited && !confirm("Bạn đã chỉnh sửa stack kết thúc thủ công. Xác nhận lưu các số đã chỉnh?")) return;
    const sessionId = rosterContext?.tableSessionId;
    const logicalTableId = rosterContext?.tournamentTableId;
    if (!user?.id || !handId || tableLoadState !== "ready" || loadedTablesTournamentRef.current !== tournamentId
      || !sessionId || !logicalTableId || !Number.isSafeInteger(rosterContext?.controlEpoch)
      || Number(rosterContext?.controlEpoch) < 1) {
      const reason = "Chưa xác minh được hand/session/epoch để lưu. Hãy tải lại bàn.";
      toast.error(reason); markSync("error", reason); return;
    }
    // Capture before any await, including A→B→A. A late response cannot borrow
    // the generation that happens to be current when it finally arrives.
    const receiptLoad = tableLoadGuardRef.current.capture(tableId);
    const receiptGeneration = rosterGenerationRef.current;
    const receiptActionScope = actionScopeRef.current;
    const currentReceiptScope = () => rosterMountedRef.current && receiptGeneration === rosterGenerationRef.current
      && receiptActionScope === actionScopeRef.current && tableLoadGuardRef.current.isCurrent(receiptLoad);
    if (!handSubmitGuardRef.current.begin()) { toast.info("Đang chờ kết quả Finish trước đó."); return; }
    finishOwnsSubmittingRef.current = true;
    setSubmitting(true);
    markSync("sending", `Gửi Hand #${Number(handNumber)}`);
    const submittedHandId = handId;
    const applyRecordedHand = async (recordedHandId: string, recoveredAfterError = false, committedStacks = endingStacks) => {
      if (!currentReceiptScope()) return;
      markSync("sending", `Đang xác minh hiển thị Hand #${Number(handNumber)}`);
      const displayOutcome = await ensureRecordedHandDisplayOutcome({
        tournamentId,
        handId: recordedHandId,
        actorId: user.id,
        isCurrent: currentReceiptScope,
      });
      if (!currentReceiptScope()) return;
      toast.success(recoveredAfterError
        ? "Máy chủ đã xác nhận hand được lưu dù kết nối báo lỗi"
        : "Hand recorded successfully");
      if (!displayOutcome.ok) {
        toast.warning("Hand đã lưu; outcome hiển thị chưa được server xác minh. Có thể kiểm tra lại trong Lịch sử & sửa hand.");
      }
      playTrackerSoundOnce(playedSoundsRef.current, recordedHandId, "hand_end", "pot_collect");
      markSync("sent", `Hand #${Number(handNumber)} đã lưu`);
      setLastHandId(recordedHandId);
      if (FEATURES.floorDeferredTrackerMoveV1
        && availableTables.find((table) => table.id === tableId)?.tableSessionId) {
        setHandId(null);
        setHandStarted(false);
        resetHand({ loadNextHandNumber: false });
        await handleTableChange(tableId);
        setLastHandId(recordedHandId);
        return;
      }
      const { data: refreshedSeats, error: seatReadError } = await observeTrackerContextRead(supabase
        .from("tournament_seats")
        .select("seat_number, player_id, is_active")
        .eq("tournament_id", tournamentId)
        .eq("table_id", tableId)
        .eq("is_active", true)
        .order("seat_number")).catch(() => ({ data: null, error: new Error("seat_read_unavailable") }));
      const activeNums = (refreshedSeats ?? [])
        .filter((s) => s.player_id && s.is_active !== false)
        .map((s) => s.seat_number)
        .sort((a, b) => a - b);
      const lineageRead = await readBlindLineageState(recordedHandId);
      if (!currentReceiptScope()) return;
      const contextAvailable = !seatReadError && !!refreshedSeats && lineageRead.available;
      const currentLineage = lineageRead.available ? lineageRead.lineage : null;
      setBlindLineageUnavailable(!contextAvailable);
      if (!contextAvailable) toast.warning(`Hand đã lưu. ${LINEAGE_READ_UNAVAILABLE}`);
      const nextSuggestion = contextAvailable ? nextButtonFromBlindLineage({
        maxSeats, occupiedSeats: activeNums,
        previousDealtSeats: currentLineage?.previousDealtSeats ?? [],
        previousButtonSeat: currentLineage?.previousButtonSeat ?? null,
        previousSbPosition: currentLineage?.previousSbPosition ?? null,
        previousBbSeat: currentLineage?.previousBbSeat ?? null,
      }) : null;
      if (nextSuggestion) setButtonSeat(nextSuggestion.buttonSeat);
      setButtonConfirmed(Boolean(nextSuggestion));
      setLastBlindLineage(currentLineage);
      setButtonOverridden(false);
      if (!seatReadError && refreshedSeats) {
        setPlayers((prev) => survivorsAfterHand(prev, activeNums, committedStacks));
      } else {
        setPlayers([]);
      }
      setHandId(null);
      setHandStarted(false);
      resetHand();
    };
    const identity = { actor_id: user.id, tournament_id: tournamentId, tournament_table_id: logicalTableId, hand_id: submittedHandId };
    const intentKey = `vinpoker:manual-finish:${user.id}:${tournamentId}:${logicalTableId}:${submittedHandId}`;
    let intent: ManualFinishIntent | undefined;
    let priorIntent = false;
    let writeAttempted = false;
    const edgeCode = async (response: { data?: unknown; error?: unknown }): Promise<string | null> => {
      const data = response.data as { code?: unknown; error?: unknown } | null;
      if (typeof data?.code === "string") return data.code;
      if (typeof data?.error === "string") return data.error;
      const context = (response.error as { context?: unknown } | null)?.context;
      if (context instanceof Response && [409, 422].includes(context.status)) {
        const value = await context.clone().json().catch(() => null);
        if (typeof value?.code === "string") return value.code;
      }
      return null;
    };
    const confirmReceipt = async (proof: unknown, recovered: boolean) => {
      if (currentReceiptScope() && intent && manualFinishCancellationMatches(proof, intent)) {
        settleManualFinishJournal(localStorage, intentKey, intent);
        setPendingFinish(null);
        toast.info("Yêu cầu Finish cũ đã hủy; hand chưa bị void. Kiểm tra lại trước khi gửi yêu cầu mới.");
        return true;
      }
      if (!currentReceiptScope() || !intent || !manualFinishReceiptMatches(proof, intent)) return false;
      try { settleManualFinishJournal(localStorage, intentKey, intent); }
      catch { toast.warning("Máy chủ đã xác nhận Finish, nhưng chưa dọn được mã phục hồi trên trình duyệt. Không gửi một request mới."); }
      setPendingFinish(null);
      const committedStacks: Record<string, number> = {};
      for (const value of intent.payload.players) {
        const player = value as { player_id?: unknown; ending_stack?: unknown };
        if (typeof player?.player_id === "string" && typeof player.ending_stack === "number"
          && Number.isSafeInteger(player.ending_stack) && player.ending_stack >= 0) committedStacks[player.player_id] = player.ending_stack;
      }
      await applyRecordedHand(proof.hand_id, recovered, committedStacks);
      return true;
    };
    const readReceipt = () => observeTrackerContextRead(supabase.functions.invoke("tournament-live-update", {
      body: { tournament_id: tournamentId, action: "get_manual_finish_receipt_v1", finish_intent: intent },
    }));
    try {
      const freshActor = await observeTrackerContextRead(supabase.auth.getUser());
      if (!currentReceiptScope()) return;
      if (freshActor.error || freshActor.data.user?.id !== user.id) throw new Error("Không xác minh được tài khoản hiện tại; chưa gửi Finish.");
      adoptManualFinishJournals(localStorage,sessionStorage,{actor_id:user.id,tournament_id:tournamentId,tournament_table_id:logicalTableId});
      const pendingRequests = listManualFinishJournals(localStorage, { actor_id: user.id,
        tournament_id: tournamentId, tournament_table_id: logicalTableId });
      if (pendingRequests.some(request => request.hand_id !== submittedHandId))
        throw new Error("Còn yêu cầu Finish của hand trước; xác minh hoặc hủy trước khi gửi hand mới.");
      const saved = localStorage.getItem(intentKey);
      if (saved !== null) { intent = readManualFinishJournal(saved, identity); priorIntent = true; }
      const edgePlayers: EdgePlayer[] = players.map((p) => ({
        player_id: p.player_id,
        entry_number: p.entry_number,
        seat_number: p.seat_number,
        starting_stack: p.starting_stack,
        current_stack: p.current_stack,
      }));
      // BUGFIX: derive the submitted side_pots from the SAME action stream the server
      // recomputes from (reconcileSidePots runs contributionsFromActions over the
      // payload's actions). The old source — players[].total_bet — could drift from the
      // actions (stale carryover) and trip "side_pots không khớp" in enforce mode.
      // `actions` is the CURRENT hand only (reset per hand); the on-felt potBreakdown
      // display memo is unchanged.
      const submitBreakdown = computePotBreakdown(
        contributionsFromActions(
          actions.map((a) => ({ player_id: a.player_id, action_type: a.action_type, action_amount: a.amount })),
          bigBlindAntePlayerId,
        )
      );
      const draft = buildRecordHandBody({
          tournamentId,
          tableId,
          handNumber,
          handTime: intent?.payload.hand_time ?? new Date().toISOString(),
          communityCards: communityCards.filter((c): c is Card => c !== null),
          // The displayed action total can include an uncalled return. The
          // canonical pot must equal the contested layers, not that gross total.
          potSize: submitBreakdown.totalPot,
          players: edgePlayers,
          endingStacks,
          playerHoleCards,
          sidePots: toSidePotsJson(submitBreakdown),
          actions: actions.map((a) => ({
            player_id: a.player_id,
            action_type: a.action_type,
            amount: a.amount,
            action_order: a.action_order,
            street: a.street,
          })),
        });
      const payload: ManualFinishIntent["payload"] = { hand_time: draft.hand_time, players: draft.players,
        actions: draft.actions, side_pots: draft.side_pots, community_cards: draft.community_cards, pot_size: draft.pot_size };
      if (intent) {
        const lookup = await readReceipt();
        if (!currentReceiptScope()) return;
        if (await confirmReceipt(lookup.data?.data, true)) return;
        if (await edgeCode(lookup) !== "receipt_not_found") throw new Error("Chưa xác minh được receipt Finish trước đó; giữ nguyên request ID.");
        if (intent.table_session_id !== sessionId || intent.control_epoch !== rosterContext.controlEpoch
          || !manualFinishDraftMatches(intent, payload)) {
          throw new Error("Context hoặc draft đã đổi; chỉ tra request Finish cũ, không gửi payload mới.");
        }
      } else {
        const snapshot = await observeTrackerContextRead(supabase.from("tournament_hands")
          .select("id,tournament_id,table_id,tournament_table_id,table_session_id,source_revision,status,is_voided")
          .eq("id", submittedHandId).eq("tournament_id", tournamentId).maybeSingle());
        if (!currentReceiptScope()) return;
        const row = snapshot.data as unknown as Record<string, unknown> | null;
        if (snapshot.error || !row || row.id !== submittedHandId || row.tournament_id !== tournamentId
          || row.table_id !== logicalTableId || row.tournament_table_id !== logicalTableId
          || row.table_session_id !== sessionId || row.status !== "in_progress" || row.is_voided !== false
          || !Number.isSafeInteger(row.source_revision) || Number(row.source_revision) < 1) {
          throw new Error("Không xác minh được revision/session của hand; chưa gửi Finish.");
        }
        const candidate = { ...identity, table_session_id: sessionId, control_epoch: rosterContext.controlEpoch!,
          source_revision: Number(row.source_revision), request_id: crypto.randomUUID(), payload };
        if (!isManualFinishIntent(candidate)) throw new Error("Finish intent không hợp lệ; chưa gửi.");
        intent = candidate;
      }
      persistManualFinishJournal(localStorage, intentKey, intent);
      setPendingFinish(intent);
      if (!currentReceiptScope()) return;
      writeAttempted = true;
      const response = await waitForManualPlayerResponse(supabase.functions.invoke("tournament-live-update", {
        body: { tournament_id: tournamentId, action: "record_manual_hand_v1", finish_intent: intent },
      }));
      if (!currentReceiptScope()) return;
      if (await confirmReceipt(response.data?.data, false)) return;
      const code = await edgeCode(response);
      // Only a first definitively zero-write denial can discard its journal.
      // A rejected retry cannot establish what happened to the original request.
      if (!priorIntent && code && ["actor_not_allowed", "stale_manual_finish_context", "lock_not_held",
        "invalid_finish_intent", "SIDE_POTS_TAMPERED", "PAYOUT_POTS_MISMATCH", "MANUAL_FINISH_CONTEXT_REQUIRED", "tracker_correction_pending", "action_conflict"].includes(code)) {
        settleManualFinishJournal(localStorage, intentKey, intent); intent = undefined;
        setPendingFinish(null);
      }
      if (code === "PAYOUT_POTS_MISMATCH") {
        throw new Error("Stack cuối chưa khớp quyền hưởng từng pot hoặc tiền cược dư được hoàn. Kiểm tra lại trước khi Finish.");
      }
      throw new Error(await readEdgeError(response.error, response.data));
    } catch (e: any) {
      if (!currentReceiptScope()) return;
      if (intent && (priorIntent || writeAttempted)) {
        try {
          const lookup = await readReceipt();
          if (!currentReceiptScope()) return;
          if (await confirmReceipt(lookup.data?.data, true)) return;
        } catch { /* Unknown remains pending. Never auto-retry the writer. */ }
      }
      if (!currentReceiptScope()) return;
      toast.error(e.message || "Chưa xác minh được Finish; giữ nguyên request ID để tra lại.");
      markSync("error", e.message || "Chưa xác minh được Finish; giữ nguyên request ID để tra lại.");
    } finally {
      handSubmitGuardRef.current.finish();
      if (currentReceiptScope()) { finishOwnsSubmittingRef.current = false; setSubmitting(false); }
    }
  };

  const handleResolvePendingFinish = async (cancel: boolean, confirmedRequestId?: string) => {
    const intent = pendingFinish;
    if (!intent || intent.actor_id !== user?.id || intent.tournament_id !== tournamentId
      || intent.tournament_table_id !== (rosterContext?.tournamentTableId ?? tableId) || !tableId) return;
    // Confirmation belongs to the accessible product dialog and is bound to
    // its exact intent. A stale dialog cannot cancel a replacement request.
    if (cancel && confirmedRequestId !== intent.request_id) return;
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const token = tableLoadGuardRef.current.capture(tableId);
    const current = () => rosterMountedRef.current && generation === rosterGenerationRef.current
      && scope === actionScopeRef.current && tableLoadGuardRef.current.isCurrent(token);
    if (!handSubmitGuardRef.current.begin()) { toast.info("Đang chờ kết quả Finish trước đó."); return; }
    finishOwnsSubmittingRef.current = true; setSubmitting(true);
    try {
      const actor = await observeTrackerContextRead(supabase.auth.getUser());
      if (!current()) return;
      if (actor.error || actor.data.user?.id !== intent.actor_id) throw new Error("Không xác minh được tài khoản; giữ yêu cầu chờ.");
      adoptManualFinishJournals(localStorage,sessionStorage,{actor_id:intent.actor_id,tournament_id:intent.tournament_id,tournament_table_id:intent.tournament_table_id});
      const key = `vinpoker:manual-finish:${intent.actor_id}:${intent.tournament_id}:${intent.tournament_table_id}:${intent.hand_id}`;
      const saved = localStorage.getItem(key);
      if (!saved || canonicalVoiceJson(JSON.parse(saved)) !== canonicalVoiceJson(intent))
        throw new Error("Mã yêu cầu đã thay đổi; tải lại bàn.");
      const response = await waitForManualPlayerResponse(supabase.functions.invoke("tournament-live-update", {
        body: { tournament_id: intent.tournament_id, action: cancel ? "cancel_manual_finish_v1" : "get_manual_finish_receipt_v1", finish_intent: intent },
      }));
      if (!current()) return;
      const proof = response.data?.data;
      const committed = manualFinishReceiptMatches(proof, intent);
      if (!committed && !(cancel && manualFinishCancellationMatches(proof, intent))) {
        throw new Error(cancel ? "Chưa xác minh được kết quả hủy; giữ nguyên request ID để thử lại."
          : "Chưa có receipt Finish được xác nhận. Giữ nguyên yêu cầu; không gửi hand mới.");
      }
      settleManualFinishJournal(localStorage, key, intent);
      setPendingFinish(listManualFinishJournals(localStorage, { actor_id: intent.actor_id,
        tournament_id: intent.tournament_id, tournament_table_id: intent.tournament_table_id })[0] ?? null);
      toast.info(committed ? "Máy chủ đã xác nhận Finish. Đang tải kết quả đã lưu." : "Đã hủy yêu cầu Finish; không void hand.");
      // Reload starts a new table generation, so finally's old token no longer
      // owns UI state. Release this completed request before invalidating it.
      finishOwnsSubmittingRef.current = false;
      setSubmitting(false);
      await handleTableChange(tableId);
    } catch (error) {
      if (current()) toast.error(error instanceof Error ? error.message : "Chưa rõ kết quả Finish; giữ yêu cầu chờ.");
    } finally {
      handSubmitGuardRef.current.finish();
      if (current()) { finishOwnsSubmittingRef.current = false; setSubmitting(false); }
    }
  };
  const handleCancelPendingFinish = (confirmedRequestId: string) => handleResolvePendingFinish(true, confirmedRequestId);
  const handleReconcilePendingFinish = () => handleResolvePendingFinish(false);

  const handleVoid = async () => {
    const voidId = handId || lastHandId;
    if (!voidId) {
      toast.error("No hand to void");
      return;
    }
    if (streetRollbackRef.current) {
      toast.error("Đang hoàn tác vòng — chờ xong đã");
      return;
    }
    if(submitting||!rosterMountedRef.current||pendingVoidRef.current)return;
    const intent={handId:voidId,scope:actionScopeRef.current,generation:rosterGenerationRef.current};
    pendingVoidRef.current=intent;setPendingVoid(intent);
  };
  const cancelPendingVoid=()=>{pendingVoidRef.current=null;if(rosterMountedRef.current)setPendingVoid(null);};
  const confirmPendingVoid=async()=>{
    const intent=pendingVoidRef.current;cancelPendingVoid();
    if(!intent)return;
    if(!rosterMountedRef.current||intent.scope!==actionScopeRef.current||intent.generation!==rosterGenerationRef.current
      ||intent.handId!==(handId||lastHandId)||submitting||streetRollbackRef.current){
      if(rosterMountedRef.current)toast.error('Hand hoặc phiên bàn đã thay đổi. Kiểm tra lại trước khi xác nhận Void.');return;
    }
    const voidId=intent.handId;
    if (!voidFlightRef.current.begin()) return;
    voidOwnsSubmittingRef.current = true;
    const generation = rosterGenerationRef.current;
    const scope = actionScopeRef.current;
    const loadToken = tableLoadGuardRef.current.capture(tableId);
    const current = () => rosterMountedRef.current && generation === rosterGenerationRef.current
      && scope === actionScopeRef.current && tableLoadGuardRef.current.isCurrent(loadToken);
    setSubmitting(true);
    try {
      const outcome = await voidHandOnServer(voidId);
      if (outcome === "stale") return;
      setSubmitting(false);
      voidOwnsSubmittingRef.current = false;
      toast.success("Hand VOIDED successfully");
      setLastHandId(null);
      setHandId(null);
      setHandStarted(false);
      // Void is the ONLY path that restores stacks: the server put every chip back to
      // the pre-hand state, so the felt mirrors it (see resetHand's restoreStacks note).
      resetHand({ restoreStacks: outcome === "confirmed" });
      if (outcome === "recovered") await handleTableChange(tableId);
    } catch (e: unknown) {
      if (current()) toast.error(e instanceof Error ? e.message : "Không xác minh được kết quả void hand");
    } finally {
      voidFlightRef.current.finish();
      if (current() && voidOwnsSubmittingRef.current) setSubmitting(false);
      voidOwnsSubmittingRef.current = false;
    }
  };

  // A5: always call the LATEST handleVoid, never one captured by an effect/toast
  // closure from an earlier render (same stale-closure class as the A1 blind fix).
  const handleVoidRef = useRef(handleVoid);
  handleVoidRef.current = handleVoid;

  // A3: tournament-wide leaderboard snapshot, fetched once Review is reached — purely
  // to compute `rankShifts` below. Best-effort: a failed/slow fetch just means the
  // strip stays empty; it never blocks or affects conservationOk/canSubmit.
  useEffect(() => {
    if (!FEATURES.trackerChipQuickEdit || !isSummary || !tournamentId) {
      setLeaderboardBefore(null);
      return;
    }
    let cancelled = false;
    supabase
      .rpc("get_tournament_leaderboard", { p_tournament_id: tournamentId })
      .then(({ data }) => {
        if (cancelled) return;
        const lb = (data as any)?.players;
        if (Array.isArray(lb)) {
          setLeaderboardBefore(lb.map((p: any) => ({ player_id: p.player_id, chip_count: p.chip_count })));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isSummary, tournamentId]);

  // A3: seats whose projected RANK (not just stack) changes once this hand's
  // endingStacks are applied — the "sau ván này" strip. Pure math lives in
  // rankShift.ts (unit-tested there); ranks come from the same leaderboard ordering
  // LeaderboardPanel uses (chip_count desc).
  const rankShifts = useMemo(() => {
    if (!leaderboardBefore || !isSummary) return [];
    return computeRankShifts(leaderboardBefore, players, endingStacks);
  }, [leaderboardBefore, players, endingStacks, isSummary]);

  // ----- Engine auto-advance (local state only; viewer driven by persisted path) --
  useEffect(() => {
    if (!handStarted || isSummary || isReadOnly) return;
    // C2 defensive gate: never auto-advance (or auto-settle a fold-win) while the
    // rollback chain is mid-flight — transients between pops must not re-advance.
    if (streetRollback) return;
    if (currentStreet === "showdown") return;
    const winner = foldWinner(engineState.seats);
    if (winner && actions.length > 0) {
      const map: Record<string, number> = {};
      settleFoldWin(engineState.seats).forEach((r) => {
        map[r.player_id] = r.ending_stack;
      });
      setEndingStacks(map);
      setEndingStacksManuallyEdited(false);
      return;
    }
    const boardReady = currentStreet === "preflop" ? blindsConfirmed : sentCommunityStreets.has(currentStreet);
    const streetActed = actions.some(
      (a) => a.street === currentStreet && !["post_sb", "post_bb", "post_ante"].includes(a.action_type)
    );
    if (boardReady && isRoundComplete(engineState) && (streetActed || isRunout(engineState.seats))) {
      nextStreet();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handStarted, isSummary, isReadOnly, currentStreet, players, actions, engineState, blindsConfirmed, sentCommunityStreets, streetRollback]);

  // Only a spoken Start may chain the existing server-authorized blind flow.
  useEffect(() => {
    if (!voiceBlinds) return;
    setVoiceBlinds(null);
    if (voiceBlinds === handId && claimedHandLockRef.current === handId && handStarted
      && !isReadOnly && !transferred && !submitting && !actionSyncBlocked && !queue.count
      && blindLevelCanonical && !blindLevelMissing && !sbPosted && !bbPosted && !actions.length) {
      void handlePostBothBlinds();
    }
  }, [voiceBlinds]);

  const tableContextReadState=!tableId?'idle':tableContextRead?.scope===JSON.stringify([tournamentId,tableId,user?.id??null])?tableContextRead.state:'loading';
  useEffect(() => {
    if (!voiceStart) return;
    const stop = () => { setVoiceStart(null); toast.error("Chưa thể tự mở ván. Kiểm tra số hand, quyền mic và BU."); };
    if (voiceStart.scope !== rosterScope || voiceStart.table !== tournamentTableId || handStarted || handId || orphanHand || isReadOnly
      || transferred || actionSyncBlocked || pendingEdit || queue.count || Date.now() > voiceStart.until) return stop();
    if (voiceStart.previous && Number(handNumber) === voiceStart.number - 1) {
      const timer = window.setTimeout(stop, Math.max(0,voiceStart.until-Date.now()));
      return () => window.clearTimeout(timer);
    }
    if (Number(handNumber) !== voiceStart.number || !buttonConfirmed || blindLineageUnavailable
      || (voiceStart.previous && voiceStart.previous !== lastHandId) || submitting
      || startCapability !== "allowed" || tableContextReadState !== "ready") return stop();
    let cancelled = false;
    const token = tableLoadGuardRef.current.capture(tableId);
    const run = async () => {
      const {loadTrackerVoiceRuntimeContext} = await import("@/lib/trackerVoice/api");
      const [runtime, next] = await Promise.all([
        loadTrackerVoiceRuntimeContext(tournamentId, voiceStart.table),
        supabase.rpc("get_next_hand_number", buildNextHandNumberRequest(tournamentId, voiceStart.table)),
      ]);
      if (cancelled || !tableLoadGuardRef.current.isCurrent(token)) return;
      const c = runtime.config;
      if (runtime.active_hand !== null || !runtime.can_mint_session || runtime.read_only || runtime.correction_pending
        || !c.enabled || !c.server_auto_allowed || c.configured_mode !== "assist" || c.correction_state !== "ready"
        || !c.amount_unit_confirmed || c.spoken_amount_unit !== 1 || next.error || Number(next.data) !== voiceStart.number
        || !navigator.onLine || document.visibilityState !== "visible" || Date.now() > voiceStart.until) return stop();
      setVoiceStart(null);
      await startWithBlinds(true);
    };
    void run().catch(() => { if (!cancelled) stop(); });
    return () => { cancelled = true; };
  }, [voiceStart, handNumber, handId, handStarted, tableId, tournamentTableId, tournamentId, lastHandId,
    isReadOnly, transferred, orphanHand, actionSyncBlocked, submitting, startCapability, buttonConfirmed,
    buttonSeat, blindLineageUnavailable, tableContextReadState, user?.id, queue.count, players, rosterContext, rosterScope]);
  return {
    pendingEdit, editMessage, editInFlight, resolveEdit, submitEdit,
    recountScope: rosterScope,
    handoff:floorScope===startScope?handoff:undefined,
    transferred,
    // identity / status
    tournamentId,
    tableId,
    tournamentTableId,
    tableName,
    handNumber,
    handId,
    setHandNumber,
    availableTables,
    tableLoadState,
    tableLoadError,
    retryTableLoad,
    tableSelectionNotice: recheckingTables && !tableId
      ? ["Đang xác minh lại danh sách bàn. Số người chơi có thể đã thay đổi.", tableSelectionNotice].filter(Boolean).join(" ")
      : tableSelectionNotice,
    tableContextReadState,
    blindLineageUnavailable,
    players,
    activePlayers,
    showdownOrderIds,
    submitting,
    isReadOnly:isReadOnly||transferred,
    handStarted,
    orphanHand,
    lastHandId,
    // street / board / pot
    currentStreet,
    streetLabel: STREET_LABELS[currentStreet],
    actions,
    manualActionGenerationRef, voiceRepair, pendingSpeechUndo, setSpeechUndoAvailable,
    communityCards,
    setCommunityCards,
    usedCards,
    potSize,
    reviewPotBreakdown,
    potBreakdown,
    bigBlind,
    positionsBySeat,
    // actor
    buttonSeat,
    buttonConfirmed,
    maxSeats,
    deadButtonSuggestion,
    engineActor,
    toActId,
    effectiveActorId,
    selectedActorId,
    actorPlayer,
    actorViewData,
    actorPos,
    betAmount,
    setBetAmount,
    needsPostSB,
    needsPostBB,
    // workflow
    workflowState,
    allInRunout,
    showBlindSetup,
    showBoardEntry,
    boardEntryStreetNow,
    showShowdownInput,
    showRunoutReveal,
    showActionStep,
    // sync
    syncPhase,
    syncLabel,
    actionSyncBlocked:actionSyncBlocked || queue.count>0,
    reloadAfterActionUncertainty,
    // blind setup
    blindSbSeat,
    blindBbSeat,
    firstActorSeat,
    isHeadsUp,
    blindLevelSnapshot,
    blindLevelCanonical,
    blindLevelMissing,
    blindLevelChanged,
    sbAmount,
    setSbAmount,
    bbAmount,
    setBbAmount,
    liveLevelNumber,
    liveLevel,
    blindFetchedAt,
    refreshLiveLevel,
    handlePostBothBlinds,
    sbPosted,
    bbPosted,
    blindsConfirmed,
    deadSb: effectiveDeadSb,
    // showdown / review
    selectedWinners,
    muckedPlayerIds,
    showdownLayers,
    playerHoleCards,
    setPlayerHoleCards,
    isSummary,
    isReview,
    endingStacks,
    setEndingStacks,
    conservationOk,
    winnerDetermined,
    reviewValid,
    endingStacksManuallyEdited,
    rankShifts,
    // undo
    canUndo: speechUndoAvailable || canStepBack || queue.count>0,
    undoQueued:queue.count,
    undoBoard:shrink,
    saveBoardDraft,
    // helpers
    playerName,
    // handlers
    handlePickTable,
    handleTakeoverLock,
    backToTableMap,
    handleTableChange,
    resumeVoiceScope,
    voiceSessionScope: rosterScope,
    requestVoiceStart,
    handleStartHand,
    startCapability,
    startDisabledReason: pendingFinishError ?? (pendingFinish
      ? "Còn yêu cầu Finish chưa xác minh. Đối chiếu hoặc hủy yêu cầu trước khi bắt đầu hand mới."
      : blindLineageUnavailable ? LINEAGE_READ_UNAVAILABLE : startCapability === "allowed" ? null
      : startCapability === "denied" ? "Cần quyền Tracker của CLB để bắt đầu hand; quyền Floor không bao gồm thao tác này."
        : "Chưa xác minh được quyền bắt đầu hand. Hãy tải lại."),
    handleContinueOrphan,
    handleVoidOrphan,
    pendingVoid,
    cancelPendingVoid,
    confirmPendingVoid,
    handleDockAction,
    pendingAllIn,
    cancelPendingAllIn,
    confirmPendingAllIn,
    handleVoiceAction,
    handlePostBlind,
    handleConfirmBlinds,
    handleToggleDeadSb,
    handleResetButton,
    handleSeatTap,
    handleSeatNumberTap,
    handleUndo:async()=>{if(!pendingSpeechUndo.current?.())await handleUndo()},
    enqueueUndo,
    handleUpdateCommunityCards,
    applyVoiceBoardReceipt,
    applyVoiceHoleCardsReceipt,
    applyVoiceFinishReceipt,
    handleRunoutDealAll,
    // C2 (trackerStreetRollback)
    streetRollbackUi,
    handleStreetRollback,
    persistedBoardCount,
    handleShowHoleCards,
    revealVoiceShowdown,
    handleRevealRunout,
    handleSkipRevealRunout,
    handleToggleWinner,
    handleToggleMuck,
    handleVoiceMuck: (playerId: string) => {
      setMuckedPlayerIds(prev => prev.has(playerId) ? prev : new Set([...prev, playerId]));
    },
    handleAutoSettle,
    handleHoleCardChange,
    handleConfirmShowdownResult,
    handleEndingStackChange,
    handleSubmitHand,
    pendingFinish: pendingFinish?.actor_id === user?.id && pendingFinish?.tournament_id === tournamentId
      && pendingFinish?.tournament_table_id === (rosterContext?.tournamentTableId ?? tableId)
      ? pendingFinish : null,
    pendingFinishError,
    handleReconcilePendingFinish,
    handleCancelPendingFinish,
    pendingUndo: pendingUndoScope === `${rosterScope}:${handId}`,
    pendingUndoCancellationToken: (() => {
      if (pendingUndoScope!==`${rosterScope}:${handId}`) return null;
      try {
        const saved=sessionStorage.getItem(`tracker-undo:${tournamentId}:${handId}`);
        const pending=saved ? JSON.parse(saved) : null;
        return pending?.actorId===user?.id && pending?.tournamentTableId===tournamentTableId
          && pending?.tableSessionId===rosterContext?.tableSessionId && pending?.controlEpoch===rosterContext?.controlEpoch
          ? saved : null;
      } catch { return null; }
    })(),
    undoRecoveryBusy,
    undoRecoveryError: pendingUndoScope === `${rosterScope}:${handId}` ? undoRecoveryError : null,
    handleReconcilePendingUndo: () => reconcilePendingUndo(),
    handleCancelPendingUndo: (confirmedJournal: string) => reconcilePendingUndo(confirmedJournal),
    handleVoid,
    handleChipQuickEdit,
    handleSetRosterSeat,
    handleSetSeatDisplay,
    avatarSupported,
    midHandEditSupported,
    resetHand,
  };
}

export type StandaloneHandInput = ReturnType<typeof useStandaloneHandInput>;
