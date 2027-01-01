import {readStreetEdit} from "@/lib/trackerVoice/streetEdit";
import {normalizeTrackerVoiceTranscript as normalizeEdit} from "@/lib/trackerVoice/transcriptHardener";
import {parseVoiceRuntime} from "@/lib/trackerVoice/api";
import {SpeechQueue} from "@/lib/trackerVoice/speechQueue";
import {playDealerPrompt} from "@/lib/trackerVoice/dealerPrompt";
import {pinActionToTurn,interpretWager} from "@/lib/trackerVoice/wager";
import {hasVoiceNegation, replacement} from "@/lib/trackerVoice/sequence";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Headphones, Loader2, Mic, MicOff, PhoneCall, Radio, RotateCcw, ShieldCheck } from "lucide-react";
import { useWakeLock } from "@/hooks/useWakeLock";
import { FEATURES } from "@/lib/featureFlags";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import {
  loadTrackerVoiceRuntimeContext,
  buildVoiceActionCanonicalRequest,
  buildVoiceBoardCanonicalRequest,
  buildVoiceFinishCanonicalRequest,
  buildVoiceHoleCardsCanonicalRequest,
  commitTrackerVoiceBoard,
  commitTrackerVoiceFinish,
  commitTrackerVoiceHoleCards,
  createTrackerVoiceGeminiProvider,
  createTrackerVoiceOpenAiProvider,
  isTrackerVoiceGeminiLiveModel,
  isVoiceHoleCardsConfirmCommand,
  looksLikePrivateHoleCardsTranscript,
  MockRealtimeTranscriptionProvider,
  parseVoiceCommand,
  parseVoiceHoleCardsCommand,
  prepareTrackerVoiceFinish,
  resolveNextVoiceHoleCardsSeatNumber,
  routeTrackerVoiceIntent,
  resolveVoiceBoardProposal,
  resolveVoiceFinishProposal,
  resolveVoiceHoleCardsProposal,
  resolveVoiceProposal,
  validateTrackerVoiceEvent,
  type RealtimeTranscriptionProvider,
  type TrackerVoiceRuntimeContext,
  type ValidateVoiceEventInput,
  type ValidatedVoiceEventReceipt,
  type VoiceExecutionMode,
  type VoiceActionProposal,
  type VoiceBoardProposal,
  type VoiceCanonicalRequest,
  type VoiceBoardCommitReceipt,
  type VoiceFinishCommitReceipt,
  type VoiceFinishProposal,
  type VoiceFinishProposalReceipt,
  type VoiceHoleCardsCommitReceipt,
  type VoiceHoleCardsProposal,
  type VoiceProposal,
  type VoiceProviderKind,
  type VoiceProviderStatus,
  type VoiceTranscriptEvent,
} from "@/lib/trackerVoice";
import type { StandaloneHandInput } from "@/components/cashier/tournament-live/handinput/useStandaloneHandInput";
import { explicitMuckSeat, splitShowdownPairs } from "@/lib/trackerVoice/holeCardsParser";
import { numberedHandCommand } from "@/lib/trackerVoice/numberedHands";
import { permitsTurnAssist } from "@/lib/trackerVoice/turnAssist";
import { DealerVoiceReadout } from "./DealerVoiceReadout";

interface TrackerVoicePanelProps {
  confirmOnly?: boolean;
  turnAssist?: boolean;
  hook: StandaloneHandInput;
  compact?: boolean;
  providerOverride?: RealtimeTranscriptionProvider;
  runtimeOverride?: TrackerVoiceRuntimeContext;
  loadRuntimeOverride?: typeof loadTrackerVoiceRuntimeContext;
  validateEventOverride?: (input: ValidateVoiceEventInput) => Promise<ValidatedVoiceEventReceipt>;
  commitBoardOverride?: (input: Parameters<typeof commitTrackerVoiceBoard>[0]) => Promise<VoiceBoardCommitReceipt>;
  commitHoleCardsOverride?: (input: Parameters<typeof commitTrackerVoiceHoleCards>[0]) => Promise<VoiceHoleCardsCommitReceipt>;
  prepareFinishOverride?: (input: Parameters<typeof prepareTrackerVoiceFinish>[0]) => Promise<VoiceFinishProposalReceipt>;
  commitFinishOverride?: (input: Parameters<typeof commitTrackerVoiceFinish>[0]) => Promise<VoiceFinishCommitReceipt>;
  spokenAmountUnit?: number;
  amountUnitConfirmed?: boolean;
  onDiagnosticSnapshot?: (snapshot: TrackerVoiceDiagnosticSnapshot) => void;
}

export interface TrackerVoiceDiagnosticSnapshot {
  provider: VoiceProviderKind | null;
  status: VoiceProviderStatus;
  statusMessage: string | null;
  inputDevice: { deviceId: string | null; label: string | null } | null;
  session: { model: string; expiresAt: string } | null;
  rms: number;
  partialTranscript: string;
  finalTranscript: string;
  finalProviderEventId: string | null;
  finalCapturedAt: string | null;
  proposal: VoiceProposal | null;
  proposalProviderEventId: string | null;
  proposalLatencyMs: number | null;
  validationState: "idle" | "validating" | "validated" | "committing" | "committed" | "error";
  validationError: string | null;
}

interface VoiceEventAttempt {
  contextualWager?: boolean;
  turnActorSeat?:number;
  liveTranscript?: boolean;
  attemptId: string;
  event: VoiceTranscriptEvent;
  runtimeSnapshot: TrackerVoiceRuntimeContext | null;
  executionMode?: VoiceExecutionMode;
}

/** Deliberately excluded from diagnostics, exports, and generic Voice events. */
interface PrivateHoleCardsAttempt {
  event: VoiceTranscriptEvent;
  proposal: VoiceHoleCardsProposal;
  runtimeSnapshot: TrackerVoiceRuntimeContext;
}

interface VoiceFinishAttempt {
  muckedSeats: number[];
  autoFinish: boolean;
  nextNumber?: number;
  event: VoiceTranscriptEvent;
  proposal: VoiceFinishProposal;
  runtimeSnapshot: TrackerVoiceRuntimeContext;
  receipt: VoiceFinishProposalReceipt;
}

export const MIC_TEST_DURATION_MS = 30_000;
export const ACTION_AUTO_COMMIT_MS = 1_800;
const MAX_BUFFERED_TRANSCRIPTS = 20;
const SPLIT_AMOUNT_CONTINUATION_MS = 4_000;

type PendingAmountPrefix = {
  event: VoiceTranscriptEvent;
  receivedAt: number;
  turnKey: string;
};

function isIncompleteAmountCommand(transcript: string): boolean {
  if (parseVoiceCommand(transcript)) return false;
  const completed = parseVoiceCommand(`${transcript.trim()} 1 nghìn`, {
    spokenAmountUnit: 1,
    amountUnitConfirmed: false,
  });
  return completed?.kind === "bet_to" || completed?.kind === "raise_to";
}

function combineSplitAmountFinal(
  pending: PendingAmountPrefix,
  event: VoiceTranscriptEvent,
  receivedAt: number,
): VoiceTranscriptEvent | null {
  if (receivedAt - pending.receivedAt > SPLIT_AMOUNT_CONTINUATION_MS) return null;
  const transcript = `${pending.event.transcript.trim()} ${event.transcript.trim()}`;
  const completed = parseVoiceCommand(transcript, {
    spokenAmountUnit: 1,
    amountUnitConfirmed: false,
  });
  if (completed?.kind !== "bet_to" && completed?.kind !== "raise_to") return null;
  return {
    ...event,
    providerEventId: `${pending.event.providerEventId}+${event.providerEventId}`,
    transcript,
    ...(pending.event.providerConfidence === undefined || event.providerConfidence === undefined
      ? { providerConfidence: undefined }
      : { providerConfidence: Math.min(pending.event.providerConfidence, event.providerConfidence) }),
  };
}

type ManualFallbackAction = "fold" | "check" | "call" | "bet" | "raise" | "all_in";

const MANUAL_FALLBACK_ACTIONS: ReadonlyArray<{
  action: ManualFallbackAction;
  label: string;
  legalKey: "fold" | "check" | "call" | "bet" | "raise" | "allIn";
}> = [
  { action: "fold", label: "Fold", legalKey: "fold" },
  { action: "check", label: "Check", legalKey: "check" },
  { action: "call", label: "Call", legalKey: "call" },
  { action: "bet", label: "Bet", legalKey: "bet" },
  { action: "raise", label: "Raise", legalKey: "raise" },
  { action: "all_in", label: "All-in", legalKey: "allIn" },
];

function createDefaultProvider(
  hook: StandaloneHandInput,
  runtime: TrackerVoiceRuntimeContext,
): RealtimeTranscriptionProvider | null {
  if (!hook.tournamentTableId) return null;
  if (import.meta.env.VITE_TRACKER_VOICE_PROVIDER === "mock") {
    return new MockRealtimeTranscriptionProvider();
  }
  if (isTrackerVoiceGeminiLiveModel(runtime.config.provider_model)) {
    return createTrackerVoiceGeminiProvider(hook.tournamentId, hook.tournamentTableId);
  }
  return createTrackerVoiceOpenAiProvider(hook.tournamentId, hook.tournamentTableId);
}

function proposalTone(proposal: VoiceProposal | null): string {
  if (!proposal) return "border-white/10 bg-black/20 text-zinc-400";
  return proposal.ok
    ? "border-emerald-400/35 bg-emerald-400/10 text-emerald-100"
    : "border-amber-400/35 bg-amber-400/10 text-amber-100";
}

function formatPrivateCard(card: string): string {
  const suit = card.at(-1);
  const symbol = suit === "h" ? "♥" : suit === "d" ? "♦" : suit === "c" ? "♣" : suit === "s" ? "♠" : "";
  return `${card.slice(0, -1)}${symbol}`;
}

export function TrackerVoicePanel({
  hook,
  compact = false,
  confirmOnly = false,
  turnAssist = false,
  providerOverride,
  runtimeOverride,
  loadRuntimeOverride = loadTrackerVoiceRuntimeContext,
  validateEventOverride = validateTrackerVoiceEvent,
  commitBoardOverride = commitTrackerVoiceBoard,
  commitHoleCardsOverride = commitTrackerVoiceHoleCards,
  prepareFinishOverride = prepareTrackerVoiceFinish,
  commitFinishOverride = commitTrackerVoiceFinish,
  spokenAmountUnit = 1,
  amountUnitConfirmed = false,
  onDiagnosticSnapshot,
}: TrackerVoicePanelProps) {
  const providerRef = useRef<RealtimeTranscriptionProvider | null>(providerOverride ?? null);
  const speaking = useRef(false);
  const wagerConfirmationHand = useRef<string | null>(null);
  const connectionGenerationRef = useRef(0);
  const manualGeneration = hook.manualActionGenerationRef?.current ?? 0;
  const previousManualGeneration = useRef(manualGeneration);
  const captureGeneration = useRef(manualGeneration);
  const [resumeAfterManual, setResumeAfterManual] = useState<number | null>(null);
  const connectionScopeKey = JSON.stringify([hook.tournamentId, hook.tournamentTableId]);
  const connectionScopeRef = useRef(connectionScopeKey);
  if (connectionScopeRef.current !== connectionScopeKey) {
    connectionScopeRef.current = connectionScopeKey;
    ++connectionGenerationRef.current;
  }
  const [status, setStatus] = useState<VoiceProviderStatus>("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [partial, setPartial] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [proposal, setProposal] = useState<VoiceProposal | null>(null);
  const [mode, setMode] = useState<VoiceExecutionMode>(compact ? "assist" : "shadow");
  const [mockText, setMockText] = useState("raise 120k");
  const [providerConfidence, setProviderConfidence] = useState<number | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [inputDevice, setInputDevice] = useState<{ deviceId: string | null; label: string | null } | null>(null);
  const [session, setSession] = useState<{ model: string; expiresAt: string } | null>(null);
  const [lastFinalProviderEventId, setLastFinalProviderEventId] = useState<string | null>(null);
  const [lastFinalCapturedAt, setLastFinalCapturedAt] = useState<string | null>(null);
  const [proposalProviderEventId, setProposalProviderEventId] = useState<string | null>(null);
  const [proposalLatencyMs, setProposalLatencyMs] = useState<number | null>(null);
  const [micTestStartedAt, setMicTestStartedAt] = useState<number | null>(null);
  const [micTestElapsedMs, setMicTestElapsedMs] = useState(0);
  const [micTestResult, setMicTestResult] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<TrackerVoiceRuntimeContext | null>(runtimeOverride ?? null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [validationState, setValidationState] = useState<"idle" | "validating" | "validated" | "committing" | "committed" | "error">("idle");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [validatedReceipt, setValidatedReceipt] = useState<ValidatedVoiceEventReceipt | null>(null);
  const [validatedProposal, setValidatedProposal] = useState<VoiceProposal | null>(null);
  const [finalAttempt, setFinalAttempt] = useState<VoiceEventAttempt | null>(null);
  const [privateHoleCardsAttempts, setPrivateHoleCardsAttempts] = useState<PrivateHoleCardsAttempt[]>([]);
  const [actionCountdownMs, setActionCountdownMs] = useState<number | null>(null);
  const [finishAttempt, setFinishAttempt] = useState<VoiceFinishAttempt | null>(null);
  const [confirmedHoleSeat, setConfirmedHoleSeat] = useState<number | null>(null);
  const [bufferedEvents, setBufferedEvents] = useState<VoiceTranscriptEvent[]>([]);
  const [bufferStatus, setBufferStatus] = useState<string | null>(null);
  const validationGenerationRef = useRef(0);
  const validationPromisesRef = useRef(new Map<string, Promise<ValidatedVoiceEventReceipt>>());
  const requestIdentitiesRef = useRef(new Map<string, { idempotencyKey: string; traceId: string }>());
  const revealFlight = useRef<Promise<boolean> | null>(null);
  const assistCommitRef = useRef<Promise<boolean> | null>(null);
  const privateHoleCardsAttemptsRef = useRef<PrivateHoleCardsAttempt[]>([]);
  const handsFreeActionCommitRef = useRef<(() => Promise<boolean>) | null>(null);
  const cancelPendingActionRef = useRef<(() => void) | null>(null);
  const confirmBoardAssistRef = useRef<(() => Promise<void>) | null>(null);
  const confirmHoleCardsQueueRef = useRef<(() => Promise<boolean>) | null>(null);
  const autoBoardCommitEventRef = useRef<string | null>(null);
  const micTestMaxLevelRef = useRef(0);
  const micTestFinalCountRef = useRef(0);
  const micTestActiveRef = useRef(false);
  const statusRef = useRef<VoiceProviderStatus>("idle");
  const runtimeRef = useRef<TrackerVoiceRuntimeContext | null>(runtimeOverride ?? null);
  const runtimeReadGenerationRef = useRef(0);
  const runtimeScopeKey = JSON.stringify([hook.tournamentId, hook.tournamentTableId, hook.handId]);
  const runtimeScopeRef = useRef(runtimeScopeKey);
  if (runtimeScopeRef.current !== runtimeScopeKey) {
    runtimeScopeRef.current = runtimeScopeKey;
    ++runtimeReadGenerationRef.current;
  }
  const processedAttemptIdsRef = useRef(new Set<string>());
  const finalReceivedAtRef = useRef(new Map<string, number>());
  const pendingAmountPrefixRef = useRef<PendingAmountPrefix | null>(null);

  useWakeLock(status === "listening");

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    runtimeRef.current = runtime;
  }, [runtime]);

  // A Board draft is tied to one exact server state/prefix. Any manual write,
  // workflow change, lock/correction change, or hand switch makes it unusable.
  useEffect(() => {
    if (!proposal?.ok || !("intentDomain" in proposal) || proposal.intentDomain !== "board") return;
    const persistedBoardCount = Number.isInteger(hook.persistedBoardCount) ? hook.persistedBoardCount : 0;
    const persisted = (hook.communityCards ?? [])
      .slice(0, persistedBoardCount)
      .filter((card): card is string => card !== null);
    const workflowMatches = proposal.expectedWorkflowState === hook.workflowState
      || (proposal.expectedWorkflowState === "runout_reveal" && hook.allInRunout);
    const stale = proposal.expectedStateVersion !== runtime?.active_hand?.state_version
      || !workflowMatches
      || (proposal.expectedWorkflowState !== "runout_reveal"
        && proposal.expectedStreet !== (hook.currentStreet === "flop" || hook.currentStreet === "turn" || hook.currentStreet === "river" ? hook.currentStreet : null))
      || proposal.persistedBoardCards.join("|") !== persisted.join("|")
      || runtime?.correction_pending === true
      || hook.isReadOnly
      || runtime?.active_hand?.hand_id !== hook.handId;
    if (!stale) return;
    validationGenerationRef.current += 1;
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setValidationState("idle");
    setValidationError("Đề xuất Board đã hết hiệu lực vì trạng thái bàn thay đổi.");
  }, [hook.allInRunout, hook.communityCards, hook.currentStreet, hook.handId, hook.isReadOnly, hook.persistedBoardCount, hook.workflowState, proposal, runtime?.active_hand?.hand_id, runtime?.active_hand?.state_version, runtime?.correction_pending]);

  // Private card speech is invalidated on any authoritative hand transition.
  // The raw text stays in this state only until cancellation or successful commit.
  useEffect(() => {
    if (privateHoleCardsAttempts.length === 0 || validationState === "committing") return;
    const stale = privateHoleCardsAttempts.some((attempt) => (
      attempt.proposal.expectedStateVersion !== runtime?.active_hand?.state_version
    ))
      || hook.workflowState !== "runout_reveal"
      || runtime?.correction_pending === true
      || hook.isReadOnly
      || runtime?.active_hand?.hand_id !== hook.handId;
    if (!stale) return;
    privateHoleCardsAttemptsRef.current = [];
    setPrivateHoleCardsAttempts([]);
    setValidationState("idle");
    setValidationError("Đề xuất bài tẩy đã hết hiệu lực vì trạng thái bàn thay đổi.");
  }, [hook.handId, hook.isReadOnly, hook.workflowState, privateHoleCardsAttempts, runtime?.active_hand?.hand_id, runtime?.active_hand?.state_version, runtime?.correction_pending, validationState]);

  const showdownMucks = (hook.players ?? []).filter(p => hook.muckedPlayerIds?.has(p.player_id))
    .map(p => p.seat_number).sort((a,b) => a-b);
  const muckKey = showdownMucks.join();
  useEffect(() => {
    if (!finishAttempt) return;
    const stale = finishAttempt.muckedSeats.join() !== muckKey
      || finishAttempt.proposal.expectedStateVersion !== runtime?.active_hand?.state_version
      || hook.workflowState !== finishAttempt.proposal.expectedWorkflowState
      || runtime?.correction_pending === true
      || hook.isReadOnly
      || runtime?.active_hand?.hand_id !== hook.handId;
    if (!stale) return;
    setFinishAttempt(null);
    setValidationState("idle");
    setValidationError("Đề xuất Finish đã hết hiệu lực vì trạng thái hand thay đổi.");
  }, [finishAttempt, muckKey, hook.handId, hook.isReadOnly, hook.workflowState, runtime?.active_hand?.hand_id, runtime?.active_hand?.state_version, runtime?.correction_pending]);

  const voiceActorPlayer = hook.engineActor
    ? hook.players.find((player) => player.player_id === hook.engineActor?.player_id) ?? null
    : hook.actorPlayer;
  const turnKey = JSON.stringify([hook.handId, hook.currentStreet, hook.workflowState, voiceActorPlayer?.player_id, voiceActorPlayer?.seat_number,
    hook.actions?.at(-1)?.action_order ?? 0,
    hook.workflowState === "showdown_input" ? hook.players?.map(p => [
      p.player_id, p.is_folded, hook.muckedPlayerIds?.has(p.player_id), hook.playerHoleCards?.[p.player_id]?.filter(Boolean).length,
    ]) : null]);
  const handStepRef = useRef("");
  handStepRef.current = JSON.stringify([hook.handId, hook.handNumber, hook.currentStreet, hook.workflowState,
    hook.actions?.at(-1)?.action_order, hook.communityCards, hook.manualActionGenerationRef?.current]);
  const turnRef = useRef(turnKey);
  turnRef.current = turnKey;
  const partialTurnRef = useRef<string | null>(null);
  const uncertainPartial = useRef(false);
  useEffect(() => {
    if (validationState === "committing" || !proposal?.ok || !("canonicalAction" in proposal)) return;
    if (proposal.actor.playerId === voiceActorPlayer?.player_id
      && proposal.expectedActionOrder === (hook.actions?.at(-1)?.action_order ?? 0) + 1
      && proposal.expectedWorkflowState === hook.workflowState
      && proposal.expectedStreet === hook.currentStreet) return;
    ++validationGenerationRef.current;
    handsFreeActionCommitRef.current = null;
    setActionCountdownMs(null);
    setFinalAttempt(null);
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setValidationState("idle");
    setValidationError("Lượt đã thay đổi. Hãy đọc lại cho ghế đang hành động.");
  }, [proposal, validationState, voiceActorPlayer?.player_id, hook.actions, hook.workflowState, hook.currentStreet]);
  const proposalContext = useMemo(
    () => ({
      handId: hook.handId,
      street: hook.currentStreet,
      workflowState: hook.workflowState,
      // `actions` is present in the live hook. Keep the panel fail-closed but
      // mountable while an older/read-only adapter has not loaded it yet.
      actionOrder: (hook.actions?.at(-1)?.action_order ?? 0) + 1,
      expectedStateVersion: runtime?.active_hand?.hand_id === hook.handId
        ? runtime.active_hand.state_version
        : null,
      dealtSeats: hook.players?.map(p=>p.seat_number),
      actor: voiceActorPlayer
        ? {
            playerId: voiceActorPlayer.player_id,
            playerName: voiceActorPlayer.display_name,
            seatNumber: voiceActorPlayer.seat_number,
            entryNumber: voiceActorPlayer.entry_number,
            currentStack: voiceActorPlayer.current_stack,
            currentBet: voiceActorPlayer.current_bet,
          }
        : null,
      actorView: hook.actorViewData
        ? {
            toCall: hook.actorViewData.toCall,
            minRaiseTo: hook.actorViewData.minRaiseTo,
            legal: hook.actorViewData.legal,
          }
        : null,
      handStarted: hook.handStarted,
      actionStepActive: hook.showActionStep,
      readOnly: hook.isReadOnly,
      syncBlocked: hook.actionSyncBlocked,
      correctionPending: runtime?.correction_pending ?? false,
      persistedBoardCards: (hook.communityCards ?? [])
        .slice(0, Number.isInteger(hook.persistedBoardCount) ? hook.persistedBoardCount : 0)
        .filter((card): card is string => card !== null),
    }),
    [
      hook.actionSyncBlocked,
      hook.actorViewData,
      hook.players,
      hook.actions,
      hook.currentStreet,
      hook.communityCards,
      hook.handId,
      hook.handStarted,
      hook.isReadOnly,
      hook.showActionStep,
      hook.persistedBoardCount,
      hook.workflowState,
      runtime?.active_hand?.hand_id,
      runtime?.active_hand?.state_version,
      runtime?.correction_pending,
      voiceActorPlayer,
    ],
  );

  const holeCardsProposalContext = useMemo(() => ({
    handId: hook.handId,
    workflowState: hook.workflowState,
    expectedStateVersion: runtime?.active_hand?.hand_id === hook.handId
      ? runtime.active_hand.state_version
      : null,
    handStarted: hook.handStarted,
    readOnly: hook.isReadOnly,
    syncBlocked: hook.actionSyncBlocked,
    correctionPending: runtime?.correction_pending ?? false,
    players: (hook.players ?? []).map((player) => ({
      playerId: player.player_id,
      playerName: player.display_name,
      seatNumber: player.seat_number,
      entryNumber: player.entry_number,
    })),
    localCardsByPlayerId: hook.playerHoleCards ?? {},
  }), [
    hook.actionSyncBlocked,
    hook.handId,
    hook.handStarted,
    hook.isReadOnly,
    hook.playerHoleCards,
    hook.players,
    hook.workflowState,
    runtime?.active_hand?.hand_id,
    runtime?.active_hand?.state_version,
    runtime?.correction_pending,
  ]);

  const impliedHoleCardsSeatNumber = useMemo(() => resolveNextVoiceHoleCardsSeatNumber({
    players: (hook.players ?? []).map((player) => ({
      playerId: player.player_id,
      seatNumber: player.seat_number,
      isFolded: Boolean(player.is_folded),
      hasCards: hook.workflowState === "showdown_input"
        ? Boolean(hook.muckedPlayerIds?.has(player.player_id) || hook.playerHoleCards?.[player.player_id]?.some(Boolean))
        : (hook.playerHoleCards?.[player.player_id] ?? []).filter(Boolean).length === 2
        || privateHoleCardsAttempts.some((attempt) => attempt.proposal.player.playerId === player.player_id),
    })),
    actions: (hook.actions ?? []).map((action) => ({
      street: action.street,
      actionType: action.action_type,
      actionOrder: action.action_order,
      seatNumber: action.seat_number,
    })),
    buttonSeat: hook.buttonSeat ?? 0,
  }), [hook.actions, hook.buttonSeat, hook.playerHoleCards, hook.players, hook.workflowState, hook.muckedPlayerIds, privateHoleCardsAttempts]);

  const refreshRuntime = useCallback(async (included?:unknown) => {
    if (runtimeScopeRef.current !== runtimeScopeKey) return null;
    const generation = ++runtimeReadGenerationRef.current;
    const isCurrent = () => generation === runtimeReadGenerationRef.current
      && runtimeScopeRef.current === runtimeScopeKey;
    if (!hook.tournamentTableId && !runtimeOverride) {
      setRuntime(null);
      setRuntimeError("KhÃ´ng xÃ¡c minh Ä‘Æ°á»£c bÃ n canonical cho Voice.");
      return null;
    }
    if (runtimeOverride) {
      setRuntime(runtimeOverride);
      setRuntimeError(null);
      return runtimeOverride;
    }
    try {
      const next = included ? parseVoiceRuntime(included,hook.tournamentTableId) : await observeTrackerContextRead(loadRuntimeOverride(hook.tournamentId, hook.tournamentTableId));
      if (!isCurrent()) return null;
      setRuntime(next);
      setRuntimeError(null);
      return next;
    } catch (error) {
      if (!isCurrent()) return null;
      const message = error instanceof Error && error.message === "tracker_context_read_timeout"
        ? "Hết thời gian tải quyền Voice. Hãy kết nối lại để thử lại."
        : error instanceof Error ? error.message : "Không tải được quyền Voice.";
      setRuntime(null);
      setRuntimeError(message);
      return null;
    }
  }, [hook.tournamentId, hook.tournamentTableId, loadRuntimeOverride, runtimeOverride, runtimeScopeKey]);
  const refreshRuntimeRef = useRef(refreshRuntime);
  refreshRuntimeRef.current = refreshRuntime;

  useEffect(() => {
    const reads = runtimeReadGenerationRef;
    void refreshRuntime();
    return () => { ++reads.current; };
  }, [hook.handId, hook.blindsConfirmed, refreshRuntime]);

  useEffect(() => {
    validationGenerationRef.current += 1;
    setFinalAttempt(null);
    privateHoleCardsAttemptsRef.current = [];
    setPrivateHoleCardsAttempts([]);
    setActionCountdownMs(null);
    autoBoardCommitEventRef.current = null;
    setConfirmedHoleSeat(null);
    setFinalTranscript("");
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setValidationState("idle");
    setValidationError(null);
    setBufferedEvents([]);
    setBufferStatus(null);
    processedAttemptIdsRef.current.clear();
    validationPromisesRef.current.clear();
    requestIdentitiesRef.current.clear();
    finalReceivedAtRef.current.clear();
    pendingAmountPrefixRef.current = null;
    setInputDevice(null);
    setSession(null);
    setLastFinalProviderEventId(null);
    setLastFinalCapturedAt(null);
    setProposalProviderEventId(null);
    setProposalLatencyMs(null);
  }, [hook.handId]);

  useEffect(() => {
    onDiagnosticSnapshot?.({
      provider: providerRef.current?.kind ?? null,
      status,
      statusMessage,
      inputDevice,
      session,
      rms: audioLevel,
      partialTranscript: partial,
      finalTranscript,
      finalProviderEventId: lastFinalProviderEventId,
      finalCapturedAt: lastFinalCapturedAt,
      proposal,
      proposalProviderEventId,
      proposalLatencyMs,
      validationState,
      validationError,
    });
  }, [
    audioLevel,
    finalTranscript,
    inputDevice,
    lastFinalCapturedAt,
    lastFinalProviderEventId,
    onDiagnosticSnapshot,
    partial,
    proposal,
    proposalProviderEventId,
    proposalLatencyMs,
    session,
    status,
    statusMessage,
    validationError,
    validationState,
  ]);

  useEffect(() => {
    if (!finalAttempt || processedAttemptIdsRef.current.has(finalAttempt.attemptId)) return;
    processedAttemptIdsRef.current.add(finalAttempt.attemptId);
    let finalEvent = finalAttempt.event;
    const attemptRuntime = finalAttempt.runtimeSnapshot ?? runtime;
    const attemptMode = finalAttempt.executionMode ?? mode;
    const unit = attemptRuntime?.config.spoken_amount_unit ?? spokenAmountUnit;
    const unitConfirmed = attemptRuntime?.config.amount_unit_confirmed ?? amountUnitConfirmed;
    const localContext = {
      ...proposalContext,
      expectedStateVersion: attemptRuntime?.active_hand?.hand_id === hook.handId
        ? attemptRuntime.active_hand.state_version
        : null,
      correctionPending: attemptRuntime?.correction_pending ?? false,
    };
    const useTurn = finalAttempt.liveTranscript === true && turnAssist && compact && confirmOnly && attemptMode === "assist"
      && permitsTurnAssist(attemptRuntime, hook.handId, localContext.expectedStateVersion);
    if (hook.workflowState === "showdown_input") {
      const seat = explicitMuckSeat(finalEvent.transcript);
      if (seat != null) {
        setFinalTranscript(finalEvent.transcript);
        const player = hook.players.find(p => p.seat_number === seat);
        if (!useTurn || !hook.handStarted || localContext.readOnly || localContext.syncBlocked
          || localContext.correctionPending || hook.endingStacksManuallyEdited || hook.submitting
          || statusRef.current !== "listening" || !navigator.onLine || document.visibilityState !== "visible"
          || assistCommitRef.current || hook.communityCards.filter(Boolean).length !== 5
          || !player || player.is_folded || hook.playerHoleCards[player.player_id]?.some(Boolean)
          || !hook.players.some(p => !p.is_folded && p.player_id !== player.player_id && !hook.muckedPlayerIds.has(p.player_id))) {
          setValidationError("Không thể úp bài ghế này. Kiểm tra bài đã lật và lượt showdown.");
          return;
        }
        setValidationError(null);
        if (!hook.muckedPlayerIds.has(player.player_id)) hook.handleVoiceMuck(player.player_id);
        setStatusMessage("Đã chọn úp bài Ghế " + seat + " · Chờ chốt ván");
        return;
      }
    }
    const numbered = numberedHandCommand(finalEvent.transcript, Number(hook.handNumber));
    if (numbered) {
      const listening = finalAttempt.liveTranscript && turnAssist && compact && confirmOnly && attemptMode === "assist"
        && statusRef.current === "listening" && navigator.onLine && document.visibilityState === "visible"
        && !hook.isReadOnly && !hook.submitting && !hook.actionSyncBlocked && !attemptRuntime?.correction_pending;
      setFinalTranscript(finalEvent.transcript);
      if (!listening || Number(hook.handNumber) !== (numbered.finish ?? numbered.start)
        || (numbered.finish ? !useTurn || attemptRuntime?.active_hand?.hand_number !== numbered.finish
          : hook.handStarted || hook.handId || attemptRuntime?.active_hand !== null)) {
        setValidationError("Kiểm tra số ván và trạng thái bàn trước khi đọc lại.");
        return;
      }
      if (!numbered.finish && numbered.start) {
        setValidationError(null);
        hook.requestVoiceStart(numbered.start);
        return;
      }
      // Match both active hand numbers before using the canonical finish command.
      finalEvent = {...finalEvent, transcript: "kết thúc ván"};
    }
    const route = routeTrackerVoiceIntent(finalEvent.transcript, localContext.workflowState, {
      spokenAmountUnit: unit,
      amountUnitConfirmed: unitConfirmed,
      impliedHoleCardsSeatNumber,
    });
    const confirmCards = /^xác nhận bài[.!]?$/iu.test(finalEvent.transcript.trim());
    if (confirmCards || isVoiceHoleCardsConfirmCommand(finalEvent.transcript)) {
      if (!confirmCards && wagerConfirmationHand.current && wagerConfirmationHand.current === hook.handId) {
        setValidationError("Nói “xác nhận bài” để tránh nhầm với lệnh xác nhận cược.");
        return;
      }
      setFinalTranscript("");
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      setFinishAttempt(null);
      if (
        attemptMode !== "assist"
        || attemptRuntime?.config.server_auto_allowed !== true
        || localContext.workflowState !== "runout_reveal"
        || privateHoleCardsAttemptsRef.current.length === 0
      ) {
        setValidationState("idle");
        setValidationError("Chỉ nhận lệnh xác nhận khi đang có bài tẩy all-in chờ ghi.");
        return;
      }
      void confirmHoleCardsQueueRef.current?.();
      return;
    }
    const finishCommand = route.ok && route.intentDomain === "finish_hand" ? route.command : null;
    if (finishCommand) {
      if (finishCommand.normalizedTranscript === "ket thuc van" && (!useTurn || hook.endingStacksManuallyEdited)) {
        setValidationState("error");
        setValidationError("Chưa thể tự chốt. Hãy kiểm tra quyền mic và stack đã sửa thủ công.");
        return;
      }
      const finishProposal = resolveVoiceFinishProposal(finishCommand, {
        handId: hook.handId,
        workflowState: localContext.workflowState,
        expectedStateVersion: localContext.expectedStateVersion,
        handStarted: localContext.handStarted,
        readOnly: localContext.readOnly,
        syncBlocked: localContext.syncBlocked,
        correctionPending: localContext.correctionPending,
      });
      const receivedAt = finalReceivedAtRef.current.get(finalEvent.providerEventId);
      setProposalLatencyMs(receivedAt === undefined ? null : Math.max(0, performance.now() - receivedAt));
      setFinalTranscript(finalEvent.transcript);
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      privateHoleCardsAttemptsRef.current = [];
      setPrivateHoleCardsAttempts([]);
      setFinishAttempt(null);
      setValidationError(null);
      setProposalProviderEventId(finalEvent.providerEventId);
      if (finishProposal.ok === false || !finishProposal.expectedStateVersion || !attemptRuntime || !hook.tournamentTableId || !hook.handId) {
        setValidationState("error");
        setValidationError(finishProposal.ok === true
          ? "Không xác minh được bàn canonical cho Voice Finish."
          : finishProposal.message);
        return;
      }
      const prepare = async () => {
        const generation = ++validationGenerationRef.current;
        setValidationState("validating");
        try {
          const muckedSeats = showdownMucks;
          const receipt = await prepareFinishOverride({
            muckedSeats,
            tournamentId: hook.tournamentId,
            tournamentTableId: hook.tournamentTableId,
            handId: hook.handId,
            finalTranscript: finalEvent.transcript,
            providerName: providerRef.current?.kind ?? "openai_realtime",
            providerModel: attemptRuntime.config.provider_model,
            providerEventId: finalEvent.providerEventId,
            expectedStateVersion: finishProposal.expectedStateVersion,
          });
          if (validationGenerationRef.current !== generation) return;
          setFinishAttempt({
            event: finalEvent, proposal: finishProposal, runtimeSnapshot: attemptRuntime, receipt,
            muckedSeats, nextNumber: numbered?.start,
            autoFinish: useTurn && finishCommand.normalizedTranscript === "ket thuc van",
          });
          setValidationState("validated");
        } catch (error) {
          if (validationGenerationRef.current !== generation) return;
          setValidationState("error");
          setValidationError(error instanceof Error ? error.message : "Không thể xác minh settlement Finish.");
        }
      };
      void prepare();
      return;
    }
    const privateCommand = route.ok && route.intentDomain === "hole_cards"
      ? route.command
      : parseVoiceHoleCardsCommand(finalEvent.transcript, impliedHoleCardsSeatNumber);
    if (privateCommand || looksLikePrivateHoleCardsTranscript(finalEvent.transcript)) {
      // A final spoken pair reveals exactly one live seat. Never infer a muck.
      if (localContext.workflowState === "showdown_input") {
        setFinalTranscript("");
        setProposal(null);
        setValidatedProposal(null);
        setValidatedReceipt(null);
        setFinishAttempt(null);
        setValidationState("idle");
        if (!useTurn || !hook.handStarted || localContext.readOnly || localContext.syncBlocked
          || localContext.correctionPending || hook.endingStacksManuallyEdited
          || statusRef.current !== "listening" || !navigator.onLine || document.visibilityState !== "visible") {
          setValidationError("Chưa thể nhập bài showdown. Kiểm tra phiên bàn và quyền mic.");
          return;
        }
        const eligible = hook.players.filter(p => !p.is_folded && !hook.muckedPlayerIds.has(p.player_id)
          && !(hook.playerHoleCards[p.player_id] ?? []).some(Boolean));
        const command = privateCommand;
        const player = eligible.find(p => p.seat_number === command?.seatNumber);
        if (import.meta.env.VITE_TRACKER_VOICE_V3 === "true" && command && command.seatNumber !== impliedHoleCardsSeatNumber) {
          setValidationError("Kiểm tra đúng thứ tự ghế sau BU.");
          return;
        }
        if (!command || !player) {
          setValidationError("Đọc ghế còn bài và hai lá, ví dụ “Ghế 3 át bích K cơ”.");
          return;
        }
        const cards = command.cards;
        const id = player.player_id;
        const conflicts = (draft: typeof hook.playerHoleCards) =>
          draft[id]?.some(Boolean) || Object.values(draft).some(pair => pair.some(c => c && cards.includes(c)));
        const board = hook.communityCards.filter(Boolean);
        if (board.length !== 5 || cards[0] === cards[1] || cards.some(c => board.includes(c))
          || conflicts(hook.playerHoleCards)) {
          setValidationError("Kiểm tra đủ board và hai lá không trùng bài đã nhập.");
          return;
        }
        if (revealFlight.current || hook.submitting) {
          setValidationError("Đang lật bài ghế trước. Hãy đọc lại sau khi đã lưu.");
          return;
        }
        const scope = runtimeScopeRef.current;
        const generation = connectionGenerationRef.current;
        setValidationError(null);
        setStatusMessage("Đang gửi bài Ghế " + player.seat_number + " lên Viewer…");
        const flight = hook.revealVoiceShowdown(id, cards).catch(() => false).then(saved => {
          if (scope !== runtimeScopeRef.current || generation !== connectionGenerationRef.current) return false;
          if (!saved) {
            setStatusMessage("Chưa xác minh được bài Ghế " + player.seat_number);
            setValidationError("Kiểm tra đồng bộ và đọc lại đúng ghế, đúng hai lá trước khi chốt.");
            return false;
          }
          hook.setPlayerHoleCards(prev => conflicts(prev) ? prev : {...prev, [id]: [...cards]});
          setStatusMessage("Đã lật bài Ghế " + player.seat_number);
          return true;
        });
        revealFlight.current = flight;
        void flight.finally(() => {
          if (revealFlight.current === flight) revealFlight.current = null;
        });
        return;
      }
      const privateProposal = privateCommand
        ? resolveVoiceHoleCardsProposal(privateCommand, {
        ...holeCardsProposalContext,
        expectedStateVersion: attemptRuntime?.active_hand?.hand_id === hook.handId
          ? attemptRuntime.active_hand.state_version
          : null,
        correctionPending: attemptRuntime?.correction_pending ?? false,
        })
        : {
            ok: false as const,
            command: null,
            code: "command_not_supported" as const,
            message: "Hãy đọc đúng hai lá bài; chỉ cần nói Seat/Ghế khi muốn chỉ rõ người chơi.",
          };
      const receivedAt = finalReceivedAtRef.current.get(finalEvent.providerEventId);
      setProposalLatencyMs(receivedAt === undefined ? null : Math.max(0, performance.now() - receivedAt));
      setFinalTranscript("");
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      setFinishAttempt(null);
      setValidationError(null);
      setProposalProviderEventId(null);
      if (privateProposal.ok === false) {
        setProposal(privateProposal);
        setValidationState("idle");
        return;
      }
      if (!attemptRuntime) {
        setProposal({ ok: false, command: null, code: "no_active_hand", message: "Không xác minh được phiên bàn hiện tại." });
        setValidationState("idle");
        return;
      }
      const duplicateQueuedCard = privateHoleCardsAttemptsRef.current.some((attempt) => (
        attempt.proposal.player.playerId !== privateProposal.player.playerId
        && attempt.proposal.command.cards.some((card) => privateProposal.command.cards.includes(card))
      ));
      if (duplicateQueuedCard) {
        setProposal({
          ok: false,
          command: null,
          code: "duplicate_card",
          message: "Bài tẩy vừa đọc trùng lá với ghế khác đang chờ xác nhận.",
        });
        setValidationState("idle");
        return;
      }
      setPrivateHoleCardsAttempts((current) => {
        const next = [
          ...current.filter((attempt) => attempt.proposal.player.playerId !== privateProposal.player.playerId),
          { event: finalEvent, proposal: privateProposal, runtimeSnapshot: attemptRuntime },
        ];
        privateHoleCardsAttemptsRef.current = next;
        return next;
      });
      setValidationState("validated");
      return;
    }
    const contextualWager = useTurn && finalAttempt.contextualWager === true;
    const pinned = useTurn && route.ok && route.intentDomain==="action" && localContext.actor
      && finalAttempt.turnActorSeat===localContext.actor.seatNumber
      && pinActionToTurn(route.command,localContext.actor.seatNumber,localContext.dealtSeats);
    const amount = route.ok && route.intentDomain === "action" ? route.command.amount : null;
    const expectedAmount = amount && contextualWager && localContext.actor && route.ok && route.intentDomain === "action"
      ? {...amount, value:interpretWager(route.command, hook.potSize, localContext.actor.currentStack + localContext.actor.currentBet, localContext.actorView?.minRaiseTo)}
      : amount;
    const nextProposal: VoiceProposal = route.ok === false
      ? {
          ok: false,
          command: null,
          code: route.code,
          message: route.code === "wrong_workflow"
            ? "Câu Voice không hợp lệ ở bước Tracker hiện tại."
            : route.code === "showdown_hole_cards_deferred_muck_authority"
              ? "Showdown Voice chưa mở vì muck chưa có bằng chứng server-authoritative."
            : "Chưa nhận ra một lệnh Voice duy nhất.",
        }
      : route.intentDomain === "board"
        ? resolveVoiceBoardProposal(route.command, hook.allInRunout
          ? { ...localContext, workflowState: "runout_reveal" }
          : localContext)
        : route.intentDomain === "action" ? resolveVoiceProposal({
            kind: route.command.kind,
            transcript: finalEvent.transcript.trim(),
            normalizedTranscript: route.command.normalizedTranscript,
            amount: expectedAmount,
            spokenSeatNumber: pinned ? null : route.command.spokenSeatNumber,
            riskTier: route.command.riskTier,
            repairs: route.command.repairs,
            requiresConfirmation: route.command.requiresConfirmation,
          }, localContext, useTurn) : { ok: false, command: null, code: "command_not_supported", message: "Lệnh không thuộc bước action hiện tại." };
    const receivedAt = finalReceivedAtRef.current.get(finalEvent.providerEventId);
    setProposalLatencyMs(receivedAt === undefined ? null : Math.max(0, performance.now() - receivedAt));
    setFinalTranscript(finalEvent.transcript);
    setFinishAttempt(null);
    setProposal(nextProposal);
    setProposalProviderEventId(finalEvent.providerEventId);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setValidationError(null);
    if (!nextProposal.ok) {
      setValidationState("idle");
      return;
    }
    const activeHand = attemptRuntime?.active_hand;
    if (!attemptRuntime?.can_mint_session || !activeHand || activeHand.hand_id !== hook.handId) {
      setValidationState("error");
      setValidationError(runtimeError ?? "Voice chưa có assignment hoặc active hand hợp lệ.");
      return;
    }

    if (!hook.tournamentTableId) {
      setValidationState("error");
      setValidationError("KhÃ´ng xÃ¡c minh Ä‘Æ°á»£c bÃ n canonical cho Voice.");
      return;
    }

    // Poker commands stay local in Shadow. Control commands intentionally go
    // through the existing alert path, which never records a poker action.
    const requiresServerValidation = attemptMode !== "shadow" || "controlAction" in nextProposal;
    if (!requiresServerValidation) {
      setValidatedProposal(nextProposal);
      setValidationState("validated");
      return;
    }

    const validateFinal = async () => {
      let identity = requestIdentitiesRef.current.get(finalEvent.providerEventId);
      if (!identity) {
        identity = {
          idempotencyKey: `voice:${crypto.randomUUID()}`,
          traceId: `voice-trace:${crypto.randomUUID()}`,
        };
        requestIdentitiesRef.current.set(finalEvent.providerEventId, identity);
      }
      const generation = ++validationGenerationRef.current;
      const canonicalRequest: VoiceCanonicalRequest | undefined = "canonicalAction" in nextProposal
        ? await buildVoiceActionCanonicalRequest({
            rawTranscript: finalEvent.transcript,
            expectedStateVersion: activeHand.state_version,
            expectedWorkflowState: nextProposal.expectedWorkflowState,
            expectedStreet: nextProposal.expectedStreet,
            payload: {
              canonicalAction: nextProposal.canonicalAction,
              actorPlayerId: nextProposal.actor.playerId,
              entryNumber: nextProposal.actor.entryNumber,
              seatNumber: nextProposal.actor.seatNumber,
              street: nextProposal.expectedStreet,
              actionAmount: nextProposal.expectedActionAmount,
              actionOrder: nextProposal.expectedActionOrder,
            },
          })
        : nextProposal.ok && "intentDomain" in nextProposal && nextProposal.intentDomain === "board"
          ? await buildVoiceBoardCanonicalRequest({
              rawTranscript: finalEvent.transcript,
              expectedStateVersion: activeHand.state_version,
              expectedWorkflowState: nextProposal.expectedWorkflowState,
              expectedStreet: nextProposal.expectedStreet,
              payload: {
                street: nextProposal.expectedStreet,
                newCards: nextProposal.command.newCards,
                cumulativeCards: nextProposal.cumulativeCards,
                expectedExistingBoardCount: nextProposal.expectedExistingBoardCount,
              },
            })
        : undefined;
      // A final transcript may finish hashing after navigation or a hand change.
      // Never register a Voice event for the context that has already been left.
      if (validationGenerationRef.current !== generation) return;
      const input: ValidateVoiceEventInput = {
        tournamentId: hook.tournamentId,
        tournamentTableId: hook.tournamentTableId,
        handId: activeHand.hand_id,
        finalTranscript: finalEvent.transcript,
        ...(pinned ? {turnActorSeat:finalAttempt.turnActorSeat,seatConfirmed:speech.active?.reviewed===true} : {}),
        ...(contextualWager ? {contextualWager: true} : {}),
        providerName: providerRef.current?.kind ?? "openai_realtime",
        providerModel: attemptRuntime.config.provider_model,
        providerEventId: finalEvent.providerEventId,
        ...(finalEvent.providerConfidence === undefined
          ? {}
          : { providerConfidence: finalEvent.providerConfidence }),
        executionMode: attemptMode,
        turnAssist: useTurn && ("canonicalAction" in nextProposal ||
          ("intentDomain" in nextProposal && nextProposal.intentDomain === "board")),
        expectedStateVersion: activeHand.state_version,
        ...identity,
        ...(canonicalRequest ? { canonicalRequest } : {}),
      };
      let pending = validationPromisesRef.current.get(finalEvent.providerEventId);
      if (!pending) {
        pending = validateEventOverride(input);
        validationPromisesRef.current.set(finalEvent.providerEventId, pending);
      }
      setValidationState("validating");
      try {
        const receipt = await pending;
        if (validationGenerationRef.current !== generation) return;
        setValidatedReceipt(receipt);
        setValidatedProposal(nextProposal);
        setValidationState("validated");
        if (receipt.correction_pending) {
          setRuntime((current) => current && !current.correction_pending
            ? { ...current, correction_pending: true }
            : current);
        }
      } catch (error) {
        if (validationGenerationRef.current !== generation) return;
        // A 422 at validation is a definitive rejection before any action write.
        // Never replay a timeout, a commit, or a proposal for another turn.
        const failure = error as { code?: string; status?: number } | null;
        const id = finalEvent.providerEventId;
        if (failure?.status === 422 && failure.code === "STALE_STATE_VERSION"
          && useTurn && "canonicalAction" in nextProposal && speech.active?.event.providerEventId === id) {
          const sameTurn = () => currentQueue.current.speech === speech && turnRef.current === turnKey
            && runtimeScopeRef.current === runtimeScopeKey && validationGenerationRef.current === generation
            && (hook.manualActionGenerationRef?.current ?? 0) === manualGeneration
            && speech.active?.event.providerEventId === id;
          if (!sameTurn()) return;
          if (finalAttempt.attemptId === "provider:" + id && !speech.active.reviewed && !contextualWager && !pinned) {
            const fresh = await refreshRuntimeRef.current();
            if (!sameTurn()) return;
            const version = fresh?.active_hand?.state_version;
            if (currentQueue.current.retryContext === retryContext && version && version !== activeHand.state_version
              && permitsTurnAssist(fresh, hook.handId, version)
              && navigator.onLine && document.visibilityState === "visible") {
              validationPromisesRef.current.delete(id);
              speech.version = version;
              setFinalAttempt({ ...finalAttempt, attemptId: "revalidate:" + id, runtimeSnapshot: fresh });
              return;
            }
          }
          speech.reject(id, "Chưa đồng bộ được lượt. Kiểm tra bàn rồi sửa hoặc bỏ lệnh.");
          setValidationState("idle");
          updateQueue();
          return;
        }
        setValidationState("error");
        setValidationError(error instanceof Error ? error.message : "Voice validation thất bại.");
      }
    };
    void validateFinal();
  }, [
    amountUnitConfirmed,
    finalAttempt,
    hook.allInRunout,
    hook.handId,
    hook.tournamentId,
    hook.tournamentTableId,
    mode,
    holeCardsProposalContext,
    impliedHoleCardsSeatNumber,
    proposalContext,
    runtime,
    runtimeError,
    spokenAmountUnit,
    prepareFinishOverride,
    validateEventOverride,
  ]);

  useEffect(() => () => {
    ++connectionGenerationRef.current;
    ++validationGenerationRef.current;
    void providerRef.current?.disconnect();
  }, [connectionScopeKey]);

  useEffect(() => {
    if (micTestStartedAt === null) return;
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - micTestStartedAt;
      setMicTestElapsedMs(Math.min(MIC_TEST_DURATION_MS, elapsed));
      if (elapsed < MIC_TEST_DURATION_MS) return;
      window.clearInterval(timer);
      void disconnect();
      setMicTestStartedAt(null);
      if (micTestMaxLevelRef.current < 0.015) {
        setMicTestResult("Không nhận được âm thanh. Kiểm tra quyền mic hoặc chọn lại thiết bị.");
      } else if (micTestFinalCountRef.current === 0) {
        setMicTestResult("Mic có tín hiệu nhưng chưa nhận final transcript. Hãy thử nói rõ một action.");
      } else {
        setMicTestResult(`Mic ổn định · ${micTestFinalCountRef.current} final transcript trong 30 giây.`);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [micTestStartedAt]);

  useEffect(() => {
    const stopCapture = () => {
      ++connectionGenerationRef.current;
      ++runtimeReadGenerationRef.current;
      pendingAmountPrefixRef.current = null;
      cancelPendingActionRef.current?.();
      micTestActiveRef.current = false;
      setMicTestStartedAt(null);
      setAudioLevel(0);
      void providerRef.current?.disconnect().catch(() => undefined);
    };
    const handleOffline = () => {
      if (statusRef.current === "idle") return;
      stopCapture();
      statusRef.current = "offline";
      setStatus("offline");
      setStatusMessage("Thiết bị mất mạng. Voice đã dừng ghi action.");
    };
    const handleDeviceChange = () => {
      if (statusRef.current === "idle") return;
      stopCapture();
      statusRef.current = "recovering";
      setStatus("recovering");
      setStatusMessage("Danh sách microphone vừa thay đổi. Hãy kết nối lại để xác nhận đúng thiết bị.");
    };
    window.addEventListener("offline", handleOffline);
    navigator.mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);
    return () => {
      window.removeEventListener("offline", handleOffline);
      navigator.mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
    };
  }, []);

  const connect = async () => {
    uncertainPartial.current=false;
    captureGeneration.current = manualGeneration;
    const generation = ++connectionGenerationRef.current;
    const isCurrent = () => generation === connectionGenerationRef.current
      && (hook.manualActionGenerationRef?.current ?? 0) === captureGeneration.current
      && connectionScopeRef.current === connectionScopeKey;
    statusRef.current = "connecting";
    setStatus("connecting");
    const currentRuntime = await refreshRuntimeRef.current();
    if (!isCurrent()) return;
    if (!currentRuntime?.can_mint_session) {
      setStatus("error");
      setStatusMessage(currentRuntime?.error ?? "Không xác minh được quyền Voice cho bàn này. Hãy kết nối lại.");
      return;
    }
    const expectedProviderKind = import.meta.env.VITE_TRACKER_VOICE_PROVIDER === "mock"
      ? "mock"
      : isTrackerVoiceGeminiLiveModel(currentRuntime.config.provider_model)
        ? "gemini_live"
        : "openai_realtime";
    // Test and Preview seams inject an explicit provider. Never replace it
    // from the runtime model; production has no override and remains server-selected.
    const provider = providerOverride
      ?? (providerRef.current?.kind === expectedProviderKind
        ? providerRef.current
        : createDefaultProvider(hook, currentRuntime));
    if (!provider) {
      setStatus("error");
      setStatusMessage("KhÃ´ng xÃ¡c minh Ä‘Æ°á»£c bÃ n canonical cho Voice.");
      return;
    }
    providerRef.current = provider;
    pendingAmountPrefixRef.current = null;
    partialTurnRef.current = null;
    setAudioLevel(0);
    setStatusMessage(null);
    const acceptFinalEvent = (finalEvent: VoiceTranscriptEvent, receivedAt: number) => {
      if (!isCurrent()) return;
      const segment = captureGeneration.current;
      const sameCapture = () => isCurrent() && segment === captureGeneration.current;
      const eventScope = runtimeScopeRef.current;
      const eventTurn = turnRef.current;
      const eventStep = handStepRef.current;
      setPartial("");
      setProposal(null);
      setProposalProviderEventId(null);
      setProposalLatencyMs(null);
      setFinalTranscript("");
      setLastFinalProviderEventId(finalEvent.providerEventId);
      setLastFinalCapturedAt(finalEvent.capturedAt);
      finalReceivedAtRef.current.set(finalEvent.providerEventId, receivedAt);
      setProviderConfidence(finalEvent.providerConfidence ?? null);
      if (micTestActiveRef.current) return;
      if (runtimeRef.current?.correction_pending) {
        setBufferedEvents((current) => {
          if (current.some((candidate) => candidate.providerEventId === finalEvent.providerEventId)) return current;
          return [...current, finalEvent].slice(-MAX_BUFFERED_TRANSCRIPTS);
        });
        setBufferStatus("Transcript được giữ cục bộ. Voice sẽ không ghi action khi Floor chưa sửa xong.");
        return;
      }
      const pendingReveal = revealFlight.current;
      // Read the new server version only after the last spoken reveal has a receipt.
      const refresh = async () => {
        if (pendingReveal && !(await pendingReveal)) return undefined;
        if (!sameCapture() || runtimeScopeRef.current !== eventScope) return undefined;
        return refreshRuntimeRef.current();
      };
      void refresh().then((freshRuntime) => {
        if (freshRuntime === undefined || !sameCapture() || runtimeScopeRef.current !== eventScope
          || eventStep !== handStepRef.current || (!pendingReveal && eventTurn !== turnRef.current)) return;
        if (!freshRuntime) {
          setValidationState("error");
          setValidationError("Không tải lại được trạng thái bàn. Hãy thử nói lại action.");
          return;
        }
        if (freshRuntime.correction_pending) {
          setBufferedEvents((current) => {
            if (current.some((candidate) => candidate.providerEventId === finalEvent.providerEventId)) return current;
            return [...current, finalEvent].slice(-MAX_BUFFERED_TRANSCRIPTS);
          });
          setBufferStatus("Transcript được giữ cục bộ. Voice sẽ không ghi action khi Floor chưa sửa xong.");
          return;
        }
        setFinalAttempt({
          attemptId: `provider:${finalEvent.providerEventId}`,
          event: finalEvent,
          runtimeSnapshot: freshRuntime,
          liveTranscript: true,
        });
      });
    };
    try {
      await provider.connect({
        onStatus: (next, message) => {
          if (!isCurrent()) return;
          if (next === "paused" || next === "recovering" || next === "offline" || next === "error") {
            uncertainPartial.current=false;
            partialTurnRef.current=null;
            // Separate capture segments cannot complete an earlier spoken amount.
            if (pendingAmountPrefixRef.current) {
              pendingAmountPrefixRef.current = null;
              setFinalTranscript("");
              setValidationError(null);
            }
            setPartial("");
          }
          statusRef.current = next;
          setStatus(next);
          setStatusMessage(message ?? null);
        },
        onTranscript: (event) => {
          if (!isCurrent()) return;
          if (speaking.current) return;
          if (micTestActiveRef.current) {
            if (!event.isFinal) return;
            micTestFinalCountRef.current++;
            if (looksLikePrivateHoleCardsTranscript(event.transcript)) {
              setMicTestResult("Bài riêng tư · Không ghi lệnh");
              return;
            }
            const cmd = parseVoiceCommand(event.transcript, {
              spokenAmountUnit: runtimeRef.current?.config.spoken_amount_unit ?? spokenAmountUnit,
              amountUnitConfirmed: runtimeRef.current?.config.amount_unit_confirmed ?? amountUnitConfirmed,
            });
            const result = cmd && !cmd.amount?.ambiguous
              ? [cmd.spokenSeatNumber && "G"+cmd.spokenSeatNumber,cmd.kind.toUpperCase(),cmd.amount?.value?.toLocaleString("vi")].filter(Boolean).join(" · ")
              : "Chưa rõ, hãy nói lại";
            setMicTestResult(event.transcript + " → " + result + " · Chỉ thử");
            return;
          }
          if (!event.isFinal) {
            uncertainPartial.current ||= !!event.speakerUncertain || hasVoiceNegation(normalizeEdit(event.transcript));
            previewSpeech.current(event.transcript);
            partialTurnRef.current ??= turnRef.current;
            setPartial(looksLikePrivateHoleCardsTranscript(event.transcript)
              ? "Đang nhận diện đề xuất bài tẩy riêng tư..."
              : event.transcript);
            return;
          }
          const uncertain=uncertainPartial.current || event.speakerUncertain;
          uncertainPartial.current=false;
          const beganOnOldTurn = partialTurnRef.current !== null && partialTurnRef.current !== turnRef.current;
          partialTurnRef.current = null;
          if (beganOnOldTurn) {
            pendingAmountPrefixRef.current = null;
            setPartial("");
            setValidationError("Lượt đã thay đổi. Hãy đọc lại cho ghế đang hành động.");
            return;
          }
          if (uncertain) {
            pendingAmountPrefixRef.current=null;
            setPartial("");
            setValidationError("Chưa chắc lời dealer. Vui lòng đọc lại ghế và hành động.");
            receiveSpeech.current({...event,speakerUncertain:true});
            return;
          }
          if (receiveSpeech.current(event)) return;
          const receivedAt = performance.now();
          const pendingAmountPrefix = pendingAmountPrefixRef.current;
          const combinedEvent = pendingAmountPrefix
            ? combineSplitAmountFinal(pendingAmountPrefix, event, receivedAt)
            : null;
          pendingAmountPrefixRef.current = null;
          if (combinedEvent && pendingAmountPrefix?.turnKey !== turnRef.current) {
            setPartial("");
            setFinalTranscript("");
            setValidationError("Lượt đã thay đổi. Hãy đọc lại cho ghế đang hành động.");
            return;
          }
          if (!combinedEvent && isIncompleteAmountCommand(event.transcript)) {
            pendingAmountPrefixRef.current = { event, receivedAt, turnKey: turnRef.current };
            setPartial("");
            setFinalTranscript(event.transcript);
            setLastFinalProviderEventId(event.providerEventId);
            setLastFinalCapturedAt(event.capturedAt);
            setProposal(null);
            setProposalProviderEventId(null);
            setProposalLatencyMs(null);
            setValidationState("idle");
            setValidationError("Đã nhận lệnh Raise/Bet, đang chờ số chip.");
            return;
          }
          const finalEvent = combinedEvent ?? event;
          const pendingActionCommit = handsFreeActionCommitRef.current;
          if (pendingActionCommit) {
            const parsedNext = parseVoiceCommand(finalEvent.transcript, {
              spokenAmountUnit: runtimeRef.current?.config.spoken_amount_unit ?? spokenAmountUnit,
              amountUnitConfirmed: runtimeRef.current?.config.amount_unit_confirmed ?? amountUnitConfirmed,
            });
            if (parsedNext?.kind === "report_wrong_action") {
              cancelPendingActionRef.current?.();
              return;
            }
            if (!parsedNext || parsedNext.kind === "call_floor") {
              setValidationError("Action đang đếm ngược. Hãy đọc action hợp lệ tiếp theo hoặc nói Báo sai.");
              return;
            }
            if (parsedNext.spokenSeatNumber === null) {
              setValidationError("Action kế tiếp phải đọc rõ Ghế. Action đang chờ vẫn tiếp tục đếm ngược.");
              return;
            }
            handsFreeActionCommitRef.current = null;
            const segment = captureGeneration.current;
            const scope = runtimeScopeRef.current;
            void pendingActionCommit().then((committed) => {
              if (committed && segment === captureGeneration.current && scope === runtimeScopeRef.current) acceptFinalEvent(finalEvent, receivedAt);
            });
            return;
          }
          acceptFinalEvent(finalEvent, receivedAt);
        },
        onLevel: (rms) => {
          if (!isCurrent()) return;
          const normalized = Math.max(0, Math.min(1, rms));
          setAudioLevel(normalized);
          if (micTestActiveRef.current) micTestMaxLevelRef.current = Math.max(micTestMaxLevelRef.current, normalized);
        },
        onInputDevice: (device) => { if (isCurrent()) setInputDevice(device); },
        onSession: (nextSession) => { if (isCurrent()) setSession(nextSession); },
      });
    } catch (error) {
      if (!isCurrent()) return;
      await provider.disconnect().catch(() => undefined);
      if (!isCurrent()) return;
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Không mở được microphone.");
    }
  };

  const connectRef = useRef(connect);
  connectRef.current = connect;
  // Compact confirm-only mode is mounted by the tablet's explicit Mic + tay gesture.
  const startedForTablet = useRef(false);
  useEffect(() => {
    if (!compact || !confirmOnly || hook.isReadOnly || startedForTablet.current) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" || statusRef.current !== "idle") return;
      startedForTablet.current = true;
      void connectRef.current();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [compact, confirmOnly, hook.isReadOnly]);
  useEffect(() => {
    if (manualGeneration === previousManualGeneration.current) return;
    ++validationGenerationRef.current;
    ++runtimeReadGenerationRef.current;
    handsFreeActionCommitRef.current = null;
    cancelPendingActionRef.current = null;
    pendingAmountPrefixRef.current = null;
    privateHoleCardsAttemptsRef.current = [];
    setPrivateHoleCardsAttempts([]);
    setBufferedEvents([]);
    setPartial("");
    setFinalTranscript("");
    setFinalAttempt(null);
    setFinishAttempt(null);
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setActionCountdownMs(null);
    setValidationState("idle");
    setValidationError(null);
    partialTurnRef.current = null;
    uncertainPartial.current=false;
    // While submitting, the generation check keeps the old callbacks inert.
    // Move the audio boundary only after the manual write has settled.
    if (statusRef.current==="listening" && providerRef.current?.advanceCapture
      && !hook.actionSyncBlocked && !hook.isReadOnly && hook.handStarted && navigator.onLine) {
      if (hook.submitting) return;
      if (providerRef.current.advanceCapture()) {
        previousManualGeneration.current = captureGeneration.current = manualGeneration;
        return;
      }
    }
    previousManualGeneration.current = manualGeneration;
    // Untimed providers need a new segment to exclude old finals.
    const generation = ++connectionGenerationRef.current;
    const shouldResume = ["listening", "connecting", "requesting_permission", "preparing_audio", "connected", "audio_running"].includes(statusRef.current)
      || resumeAfterManual !== null;
    if (!shouldResume) return;
    setResumeAfterManual(null);
    setStatus("connecting");
    setStatusMessage("Đang chuyển mic sang lượt mới…");
    void Promise.resolve(providerRef.current?.disconnect()).then(() => {
      if (generation === connectionGenerationRef.current) setResumeAfterManual(generation);
    }).catch(() => {
      if (generation !== connectionGenerationRef.current) return;
      setStatus("error");
      setStatusMessage("Chưa dừng được phiên mic cũ. Hãy kết nối lại.");
    });
  }, [manualGeneration, resumeAfterManual, hook.submitting, hook.actionSyncBlocked, hook.isReadOnly, hook.handStarted]);

  useEffect(() => {
    if (resumeAfterManual === null || hook.submitting) return;
    // A burst of manual taps must not mint a token per tap. Only untimed
    // sessions reach this path. Timed sessions keep listening immediately.
    const timer=window.setTimeout(()=>{
      setResumeAfterManual(null);
      if (resumeAfterManual !== connectionGenerationRef.current) return;
      if (hook.actionSyncBlocked || hook.isReadOnly || !hook.handStarted || !navigator.onLine ||
          document.hidden || (hook.manualActionGenerationRef?.current ?? 0)!==manualGeneration) {
        setStatus("paused");
        setStatusMessage("Mic đã dừng. Kiểm tra trạng thái hand trước khi tiếp tục.");
        return;
      }
      void connectRef.current();
    },300);
    return ()=>window.clearTimeout(timer);
  }, [resumeAfterManual, manualGeneration, hook.submitting, hook.actionSyncBlocked, hook.isReadOnly, hook.handStarted, hook.manualActionGenerationRef]);

  const disconnect = async () => {
    const generation = ++connectionGenerationRef.current;
    pendingAmountPrefixRef.current = null;
    await providerRef.current?.disconnect();
    if (generation !== connectionGenerationRef.current) return;
    setStatus("idle");
    setAudioLevel(0);
    setPartial("");
    setSession(null);
    micTestActiveRef.current = false;
    setMicTestStartedAt(null);
  };

  const pause = async () => {
    const provider = providerRef.current;
    if (!provider?.pause) {
      await disconnect();
      return;
    }
    try {
      await provider.pause();
      setAudioLevel(0);
      micTestActiveRef.current = false;
      setMicTestStartedAt(null);
    } catch (error) {
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Không thể hoàn tất transcript cuối.");
    }
  };

  const reconnect = async () => {
    await disconnect();
    await connect();
  };

  const submitControlAction = useCallback((controlAction: "report_wrong_action" | "call_floor") => {
    const currentRuntime = runtimeRef.current ?? runtime;
    const activeHand = currentRuntime?.active_hand;
    if (
      !currentRuntime?.can_mint_session
      || currentRuntime.read_only
      || !activeHand
      || activeHand.hand_id !== hook.handId
    ) {
      setStatusMessage("Voice chưa có quyền hợp lệ trên hand này. Không tạo yêu cầu Floor.");
      return;
    }
    const now = new Date().toISOString();
    const providerEventId = `voice-control:${crypto.randomUUID()}`;
    const transcript = controlAction === "report_wrong_action" ? "báo sai action" : "gọi floor";
    const event: VoiceTranscriptEvent = {
      providerEventId,
      transcript,
      isFinal: true,
      capturedAt: now,
    };
    finalReceivedAtRef.current.set(providerEventId, performance.now());
    setFinalTranscript(transcript);
    setLastFinalProviderEventId(providerEventId);
    setLastFinalCapturedAt(now);
    setProviderConfidence(null);
    // Alert creation remains server-owned and refuses stale assignment or hand state.
    setFinalAttempt({
      attemptId: `manual-control:${providerEventId}`,
      event,
      runtimeSnapshot: currentRuntime,
      executionMode: "shadow",
    });
  }, [hook.handId, runtime]);

  const manualFallbackBlocked = !hook.handStarted || !hook.showActionStep
    || hook.submitting || hook.actionSyncBlocked || hook.isReadOnly;
  const runManualFallback = useCallback((action: ManualFallbackAction) => {
    if (
      manualFallbackBlocked
      || !hook.actorPlayer
      || typeof hook.handleDockAction !== "function"
    ) return;
    const control = MANUAL_FALLBACK_ACTIONS.find((item) => item.action === action);
    if (!control || !hook.actorViewData?.legal[control.legalKey]) return;
    const betTo = action === "bet" || action === "raise"
      ? hook.actorViewData?.minRaiseTo
      : undefined;
    hook.handleDockAction(action, betTo);
  }, [hook, manualFallbackBlocked]);

  const startMicTest = () => {
    if (status !== "listening") return;
    pendingAmountPrefixRef.current = null;
    partialTurnRef.current = null;
    setPartial("");
    setFinalAttempt(null);
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    micTestMaxLevelRef.current = 0;
    micTestFinalCountRef.current = 0;
    micTestActiveRef.current = true;
    setMicTestElapsedMs(0);
    setMicTestResult(null);
    setMicTestStartedAt(Date.now());
  };

  const emitMock = () => {
    const provider = providerRef.current;
    if (!(provider instanceof MockRealtimeTranscriptionProvider)) return;
    provider.emit(mockText, { final: true });
  };

  const revalidateBufferedEvent = async () => {
    const nextRuntime = await refreshRuntime();
    if (!nextRuntime) {
      setBufferStatus("Không đọc được trạng thái bàn. Transcript chưa được gửi; hãy thử lại.");
      return;
    }
    if (!hook.handId || nextRuntime.active_hand?.hand_id !== hook.handId) {
      setBufferedEvents([]);
      setBufferStatus("Hand đã thay đổi. Transcript cũ đã được bỏ; hãy đọc lại action nếu cần.");
      return;
    }
    if (nextRuntime.correction_pending) {
      setBufferStatus("Floor còn cảnh báo chưa xử lý. Mở Cảnh báo Floor để xem hand/action; hand đã void có nút đóng cảnh báo. Voice không ghi action lúc này.");
      return;
    }
    const [nextEvent, ...remaining] = bufferedEvents;
    if (!nextEvent) return;
    setBufferedEvents(remaining);
    setBufferStatus(remaining.length > 0 ? `Còn ${remaining.length} transcript chờ xác nhận Assist.` : null);
    setMode("assist");
    setFinalTranscript(nextEvent.transcript);
    setProviderConfidence(nextEvent.providerConfidence ?? null);
    requestIdentitiesRef.current.delete(nextEvent.providerEventId);
    setFinalAttempt({
      attemptId: `revalidate:${crypto.randomUUID()}`,
      event: { ...nextEvent },
      runtimeSnapshot: nextRuntime,
      executionMode: "assist",
    });
  };

  const assistAllowed = runtime?.config.configured_mode === "assist" || runtime?.config.configured_mode === "auto";
  // Tablet turn assist is action-only. Card and settlement controls retain their own confirmation gates.
  const handsFreeAssistEnabled = !confirmOnly && mode === "assist" && runtime?.config.server_auto_allowed === true;
  const autoAllowed = !confirmOnly && Boolean(
    FEATURES.trackerVoiceAutoCommit
    && runtime?.config.configured_mode === "auto"
    && runtime.config.server_auto_allowed
    && runtime.config.provider_confidence_threshold !== null
    && providerConfidence !== null,
  );

  const confirmAssist = async (): Promise<boolean> => {
    const validationGeneration = validationGenerationRef.current;
    const connectionGeneration = connectionGenerationRef.current;
    const isCurrent = () => (hook.manualActionGenerationRef?.current ?? 0) === manualGeneration
      && runtimeScopeRef.current === runtimeScopeKey
      && validationGenerationRef.current === validationGeneration
      && connectionGenerationRef.current === connectionGeneration;
    if (
      !isCurrent()
      || !hook.tournamentTableId
      ||
      validationState !== "validated"
      || !validatedReceipt
      || !validatedProposal?.ok
      || !("canonicalAction" in validatedProposal)
    ) return false;
    if (assistCommitRef.current) return assistCommitRef.current;
    setValidationState("committing");
    setValidationError(null);
    const actionProposal = validatedProposal as VoiceActionProposal;
    let after:unknown;
    const commit = hook.handleVoiceAction(actionProposal, {
      ...(streaming?{onRuntime:(value:unknown)=>{after=value}}:{}),
      source: "voice",
      tournamentTableId: hook.tournamentTableId,
      voiceEventId: validatedReceipt.voice_event_id,
      ...(validatedReceipt.turn_assist === true ? { turnAssist: true } : {}),
      idempotencyKey: validatedReceipt.idempotency_key,
      traceId: validatedReceipt.trace_id,
      expectedStateVersion: validatedReceipt.state_version,
    });
    assistCommitRef.current = commit;
    try {
      const committed = await commit;
      if (!isCurrent()) return false;
      if (!committed) {
        setValidationState("error");
        setValidationError("Máy chủ chưa xác nhận hành động. Hãy tải lại trạng thái bàn.");
        return false;
      }
      const readBack = await refreshRuntime(after);
      if (!isCurrent()) return false;
      if (!readBack || readBack.active_hand?.hand_id !== hook.handId) {
        setValidationState("error");
        setValidationError("Action đã gửi nhưng không đọc lại được trạng thái bàn. Hãy tải lại trước khi tiếp tục.");
        return false;
      }
      if (!runtimeOverride && readBack.active_hand.state_version === validatedReceipt.state_version) {
        setValidationState("error");
        setValidationError("Server chưa xác nhận state version mới. Hãy tải lại trước khi tiếp tục.");
        return false;
      }
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      receiptRef.current(readBack.active_hand.state_version,proposalProviderEventId??"");
      setValidationState("committed");
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      setValidationState("error");
      setValidationError(error instanceof Error
        ? error.message
        : "Không thể xác nhận action Voice. Hãy tải lại trạng thái bàn.");
      return false;
    } finally {
      if (assistCommitRef.current === commit) assistCommitRef.current = null;
    }
  };

  const confirmBoardAssist = async () => {
    const validationGeneration = validationGenerationRef.current;
    const connectionGeneration = connectionGenerationRef.current;
    const isCurrent = () => runtimeScopeRef.current === runtimeScopeKey
      && validationGenerationRef.current === validationGeneration
      && connectionGenerationRef.current === connectionGeneration;
    if (
      !isCurrent()
      || !hook.tournamentTableId
      || validationState !== "validated"
      || !validatedReceipt
      || !validatedProposal?.ok
      || !("intentDomain" in validatedProposal && validatedProposal.intentDomain === "board")
      || assistCommitRef.current
    ) return;
    setValidationState("committing");
    setValidationError(null);
    const boardProposal = validatedProposal as VoiceBoardProposal;
    const commit = (async () => {
      const canonicalRequest = await buildVoiceBoardCanonicalRequest({
        rawTranscript: boardProposal.command.rawTranscript,
        expectedStateVersion: validatedReceipt.state_version,
        expectedWorkflowState: boardProposal.expectedWorkflowState,
        expectedStreet: boardProposal.expectedStreet,
        payload: {
          street: boardProposal.expectedStreet,
          newCards: boardProposal.command.newCards,
          cumulativeCards: boardProposal.cumulativeCards,
          expectedExistingBoardCount: boardProposal.expectedExistingBoardCount,
        },
      });
      if (!isCurrent()) return false;
      let after:unknown;
      const receipt = await commitBoardOverride({
        ...(streaming?{onRuntime:(value:unknown)=>{after=value}}:{}),
        ...(validatedReceipt.turn_assist ? { autoBoardVersion: validatedReceipt.state_version } : {}),
        tournamentId: hook.tournamentId,
        tournamentTableId: hook.tournamentTableId!,
        handId: hook.handId!,
        voiceEventId: validatedReceipt.voice_event_id,
        idempotencyKey: validatedReceipt.idempotency_key,
        traceId: validatedReceipt.trace_id,
        canonicalRequest,
      });
      if (!isCurrent()) return false;
      // A committed board advances workflowState before the read-back may finish.
      // Retire this draft so its stale-draft effect cannot invalidate its own receipt.
      if(streaming)setProposal(null);
      if (!hook.applyVoiceBoardReceipt(receipt)) {
        throw new Error("Receipt Board không khớp hand đang mở. Hãy tải lại bàn.");
      }
      const readBack = await refreshRuntime(after);
      if (!isCurrent()) return false;
      if (!readBack || readBack.active_hand?.hand_id !== hook.handId
        || (!runtimeOverride && readBack.active_hand.state_version !== receipt.state_version_after)) {
        throw new Error("Board đã gửi nhưng không đọc lại được trạng thái server. Hãy tải lại trước khi tiếp tục.");
      }
      receiptRef.current(readBack.active_hand.state_version,proposalProviderEventId??"");
      return true;
    })();
    assistCommitRef.current = commit;
    try {
      const committed = await commit;
      if (!isCurrent() || !committed) return;
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      setValidationState("committed");
    } catch (error) {
      if (!isCurrent()) return;
      // Preserve the immutable event/idempotency key. A retry uses the same
      // key, and the transactional RPC returns its receipt instead of writing twice.
      setValidationState("validated");
      setValidationError(error instanceof Error ? error.message : "Không thể xác nhận Board Voice.");
    } finally {
      if (assistCommitRef.current === commit) assistCommitRef.current = null;
    }
  };

  const cancelPendingAction = () => {
    if (validationState === "committing") return;
    validationGenerationRef.current += 1;
    handsFreeActionCommitRef.current = null;
    setActionCountdownMs(null);
    setProposal(null);
    setValidatedProposal(null);
    setValidatedReceipt(null);
    setValidationError(null);
    setValidationState("idle");
  };

  const fastTurn = turnAssist && compact && confirmOnly && mode === "assist"
    && permitsTurnAssist(runtime, hook.handId, proposalContext.expectedStateVersion);
  const streaming = import.meta.env.VITE_TRACKER_VOICE_V3 === "true" && fastTurn;
  const streamVersion = runtime?.active_hand?.state_version;
  const [, renderQueue] = useState(0);
  const updateQueue = () => renderQueue(i => i+1);
  const speech = useMemo(()=>new SpeechQueue(), [runtimeScopeKey,manualGeneration,mode,status,hook.isReadOnly,runtime?.correction_pending]);
  const review = speech.review;
  const reviewKey = JSON.stringify([turnKey,streamVersion,manualGeneration,proposalContext.actor,
    proposalContext.actorView,hook.potSize]);
  const reviewEnabled = streaming && status === "listening" && !hook.isReadOnly && !hook.actionSyncBlocked
    && !hook.submitting && proposalContext.actionStepActive;
  const [promptState,setPromptState] = useState<"playing"|"silent"|"ready">("silent");
  const [nextPrompt,setNextPrompt] = useState<{queue:SpeechQueue;turn:string}|null>(null);
  const nextSeat = nextPrompt?.queue===speech && turnKey!==nextPrompt.turn && reviewEnabled
    ? proposalContext.actor?.seatNumber : undefined;
  const prompt = review?.prompt ?? (nextSeat ? "Ghế "+nextSeat+", vui lòng đọc lại hành động." : "");
  useEffect(()=>{
    if (nextPrompt && (nextPrompt.queue!==speech || !proposalContext.actionStepActive || !proposalContext.actor)) {
      setNextPrompt(null);
    }
  },[nextPrompt,speech,proposalContext.actionStepActive,proposalContext.actor]);
  useEffect(()=>{
    if (!review && !prompt) return;
    const cancel = () => {
      if (speech.review) speech.cancelReview();
      setNextPrompt(null);
      updateQueue();
    };
    if (!reviewEnabled || (review && review.turn!==reviewKey) || !navigator.onLine || document.hidden) {
      cancel();
      return;
    }
    if (review) wagerConfirmationHand.current = hook.handId;
    const expiry = window.setTimeout(cancel, 30000);
    const onHidden = () => { if(document.hidden) cancel(); };
    window.addEventListener("offline",cancel);
    document.addEventListener("visibilitychange",onHidden);
    speaking.current = true;
    setPromptState("playing");
    const stop = playDealerPrompt(prompt,providerRef.current,spoken=>{
      speaking.current = false;
      setPromptState(spoken?"ready":"silent");
      if (!review) setNextPrompt(null);
    });
    return ()=>{
      document.removeEventListener("visibilitychange",onHidden);
      window.removeEventListener("offline",cancel);
      window.clearTimeout(expiry);
      stop();
      speaking.current = false;
    };
  },[review,reviewKey,reviewEnabled,prompt,speech,hook.handId]);
  const [blocked,following]=speech.items;
  const savedBoard=proposalContext.persistedBoardCards ?? [];
  const streetLabel=({3:"Flop",4:"Turn",5:"River"} as Record<number,string>)[savedBoard.length];
  const repeatedStreet=streetLabel && blocked?.problem && speech.paused && !speech.active && !speech.uncertain
    && !speech.editing && blocked.text.trim().split(/\s+/)[0].toLowerCase()===streetLabel.toLowerCase();
  const nextCommand=repeatedStreet && following && !following.problem ? parseVoiceCommand(following.text) : null;
  const canContinueCheck=nextCommand?.kind==="check" && nextCommand.riskTier==="EXACT" && !nextCommand.requiresConfirmation && proposalContext.actor
    && nextCommand.spokenSeatNumber===proposalContext.actor.seatNumber && proposalContext.actionStepActive
    && streamVersion===speech.version && !hook.actionSyncBlocked && !hook.submitting && !hook.isReadOnly;
  const savedLabel=repeatedStreet ? savedBoard.slice(savedBoard.length===3?0:-1).map(card=>
    card.replace(/[hdcs]$/i,suit=>({h:"♥",d:"♦",c:"♣",s:"♠"}[suit.toLowerCase()] ?? suit))).join(" ") : "";
  const retryContext = JSON.stringify([turnKey, proposalContext.actor, proposalContext.actorView,
    proposalContext.persistedBoardCards, proposalContext.actionStepActive, hook.actionSyncBlocked, hook.submitting]);
  const currentQueue = useRef({ speech, retryContext });
  currentQueue.current = { speech, retryContext };
  const previewSpeech = useRef<(text:string)=>void>(()=>{});
  previewSpeech.current = text=>{if(streaming)speech.preview(text)};
  const waitingCount = speech.items.length - Number(Boolean(speech.active));
  useEffect(()=>{
    const ref=hook.pendingSpeechUndo;
    if(!streaming || !ref)return;
    ref.current=()=>{
      if(!speech.items.length&&!speech.uncertain)return false;
      if(speech.uncertain || (speech.active && speech.items.length===1)){
        speech.notice="Chờ xác minh lệnh đang ghi trước khi hoàn tác.";
      } else speech.undo();
      updateQueue();
      return true;
    };
    hook.setSpeechUndoAvailable(waitingCount>0 && !speech.uncertain);
    return ()=>{ref.current=null;hook.setSpeechUndoAvailable(false)};
  },[streaming,speech,waitingCount,speech.uncertain,hook.pendingSpeechUndo,hook.setSpeechUndoAvailable]);
  const receiveSpeech = useRef<(event:VoiceTranscriptEvent)=>boolean>(()=>false);
  const receiptRef = useRef<(version:string,id:string)=>void>(()=>{});
  receiptRef.current = (version,id) => {
    if(speech.active?.event.providerEventId!==id)return;
    if (speech.active.changed && speech.active.turnAtReview) setNextPrompt({queue:speech,turn:speech.active.turnAtReview});
    speech.saved(id,version);
    updateQueue();
  };
  // Reserve the flight synchronously, before any runtime read. A second
  // transcript must wait for the first public reveal receipt.
  const liveShowdown = useRef({hook,speech,streaming});
  liveShowdown.current = {hook,speech,streaming};
  const revealBatch = useRef<{seen:Set<string>; shown:Map<string,readonly string[]>; count:number} | null>(null);
  function enqueueShowdown(event:VoiceTranscriptEvent, pairs:NonNullable<ReturnType<typeof splitShowdownPairs>>) {
    const batch = revealBatch.current ??= {seen:new Set(),shown:new Map(),count:0};
    if (batch.seen.has(event.providerEventId) || batch.count + pairs.length > 10) return;
    batch.seen.add(event.providerEventId);
    batch.count += pairs.length;
    const previous = revealFlight.current;
    const generation = connectionGenerationRef.current;
    const step = handStepRef.current;
    const current = () => liveShowdown.current.speech === speech && liveShowdown.current.streaming
      && connectionGenerationRef.current === generation && handStepRef.current === step
      && statusRef.current === "listening" && navigator.onLine && document.visibilityState==="visible";
    setPartial("");
    setFinalTranscript("");
    const send = async () => {
      if (previous && !await previous) return false;
      if (!current()) return false;
      const table = liveShowdown.current.hook;
      const order = table.players.filter(p=>!p.is_folded && !table.muckedPlayerIds.has(p.player_id)
        && !table.playerHoleCards[p.player_id]?.some(Boolean) && !batch.shown.has(p.player_id))
        .sort((a,b)=>Number(a.seat_number<=table.buttonSeat)-Number(b.seat_number<=table.buttonSeat)
          || a.seat_number-b.seat_number);
      const used = new Set([...table.communityCards,...Object.values(table.playerHoleCards).flat(),...[...batch.shown.values()].flat()]);
      for (const [i,pair] of pairs.entries()) {
        const target=order[i];
        if (!target || (pair.seat!=null && pair.seat!==target.seat_number)) {
          setValidationError(target ? "Đang chờ Ghế "+target.seat_number+". Chỉ cần đọc hai lá bài." : "Không còn ghế chờ lật bài.");
          return false;
        }
        for (const card of pair.cards) {
          if (used.has(card)) {
            setValidationError("Trùng bài. Đọc lại từ Ghế "+order[0].seat_number+".");
            return false;
          }
          used.add(card);
        }
      }
      for (const [i,{cards}] of pairs.entries()) {
        if (!current()) return false;
        const fresh=await refreshRuntimeRef.current();
        if (!current()) return false;
        // React can publish submitting=false one frame after the server receipt.
        for (let frame=0; frame<15 && liveShowdown.current.hook.submitting; frame++) {
          await new Promise(resolve=>window.setTimeout(resolve,16));
          if (!current()) return false;
        }
        const h=liveShowdown.current.hook;
        const {player_id:id,seat_number:seat}=order[i];
        if (!permitsTurnAssist(fresh,h.handId,fresh?.active_hand?.state_version) || h.workflowState!=="showdown_input"
          || !h.handStarted || h.isReadOnly || h.submitting || h.actionSyncBlocked || h.endingStacksManuallyEdited
          || h.communityCards.filter(Boolean).length!==5 || h.muckedPlayerIds.has(id)
          || !h.players.some(p=>p.player_id===id && p.seat_number===seat && !p.is_folded)
          || h.playerHoleCards[id]?.some(Boolean) || Object.values(h.playerHoleCards).some(hand=>hand.some(c=>c&&cards.includes(c)))) {
          setValidationError("Kiểm tra lại trạng thái bàn trước khi lật Ghế "+seat+".");
          return false;
        }
        setValidationError(null);
        setStatusMessage("Đang gửi bài Ghế "+seat+" lên Viewer…");
        const saved=await h.revealVoiceShowdown(id,cards);
        if (!current()) return false;
        if (!saved) {
          setValidationError("Chưa xác minh được bài Ghế "+seat+". Kiểm tra đồng bộ trước khi đọc tiếp.");
          return false;
        }
        batch.shown.set(id,cards);
        h.setPlayerHoleCards(prev=>prev[id]?.some(Boolean) || Object.values(prev).some(hand=>hand.some(c=>c&&cards.includes(c)))
          ? prev : {...prev,[id]:[...cards]});
        setStatusMessage("Đã lật bài Ghế "+seat);
      }
      return true;
    };
    const flight=send().catch(()=>{
      if(current()) setValidationError("Chưa xác minh lật bài. Kiểm tra lại đồng bộ.");
      return false;
    });
    revealFlight.current=flight;
    void flight.finally(()=>{
      if(revealFlight.current===flight) {revealFlight.current=null;revealBatch.current=null;}
    });
  }
  const [boardEdit,setBoardEdit]=useState<{queue:SpeechQueue;scope:string;index:number;card:string}|null>(null);
  const boardScope=JSON.stringify([reviewKey,hook.communityCards,hook.persistedBoardCount]);
  const pendingBoard=boardEdit?.queue===speech && boardEdit.scope===boardScope ? boardEdit : null;
  const canEditBoard=streaming && status==="listening" && !hook.isReadOnly && !hook.actionSyncBlocked
    && !hook.submitting && !speech.uncertain && !speech.active && !speech.review && !speech.items.length;
  useEffect(()=>{
    if(boardEdit && (!pendingBoard || !canEditBoard)) setBoardEdit(null);
  },[boardEdit,pendingBoard,canEditBoard]);
  const applyBoardEdit=()=>{
    if(!pendingBoard || !canEditBoard || !navigator.onLine || document.hidden
      || turnRef.current!==turnKey || (hook.manualActionGenerationRef?.current??0)!==manualGeneration)return;
    const board=hook.communityCards.slice(0,hook.persistedBoardCount).map(String);
    board[pendingBoard.index]=pendingBoard.card;
    setBoardEdit(null);
    speech.paused=true;
    speech.uncertain=true;
    speech.notice="Đang xác minh sửa board";
    updateQueue();
    void hook.saveBoardDraft(board).then(async ok=>{
      if(!ok || currentQueue.current.speech!==speech)throw Error();
      const fresh=await refreshRuntimeRef.current();
      if(!fresh?.active_hand || fresh.active_hand.hand_id!==hook.handId)throw Error();
      speech.version=fresh.active_hand.state_version;
      speech.uncertain=false;
      speech.notice="Đã sửa · Nói “tiếp tục”";
    }).catch(()=>{speech.notice="Chưa xác minh sửa board. Tải lại bàn."}).finally(updateQueue);
  };
  const heardSeat = review?.seatMismatch && speech.items[0]
    ? parseVoiceCommand(speech.items[0].text)?.spokenSeatNumber : null;
  const foldedSeat = heardSeat != null && hook.actions?.some(a =>
    a.seat_number === heardSeat && a.action_type === "fold") ? heardSeat : null;
  const editPrefix=useRef<{text:string;turn:string;at:number}|null>(null);
  receiveSpeech.current = event => {
    const normalized=normalizeEdit(event.transcript);
    const prefix=editPrefix.current;
    editPrefix.current=null;
    if(event.speakerUncertain){
      // Never route doubtful speech to Finish, edits, reveal or start-hand shortcuts.
      if(review && review===speech.review){
        speech.answer(event,proposalContext,hook.potSize,reviewKey);
      }else if(reviewEnabled && !pendingBoard && navigator.onLine && !document.hidden &&
          !looksLikePrivateHoleCardsTranscript(event.transcript)){
        if(!speech.items.length&&!speech.paused)speech.version=runtime?.active_hand?.state_version;
        speech.receive(event);
      }
      updateQueue();
      return true;
    }
    if (streaming && /^sua (pre[ -]?flop|flop|turn|river)$/.test(normalized)) {
      editPrefix.current={text:normalized,turn:turnKey,at:Date.now()};
      setValidationError("Đọc ghế và hành động cần sửa, ví dụ “ghế 5 call”.");
      return true;
    }
    if(pendingBoard){
      if(normalized==="xac nhan sua board") applyBoardEdit();
      else if(normalized==="huy") setBoardEdit(null);
      else setValidationError("Xác nhận sửa board hoặc hủy trước khi tiếp tục.");
      return true;
    }
    const editText=normalized.startsWith("sua ") ? normalized
      : prefix && prefix.turn===turnKey && Date.now()-prefix.at<8000 ? prefix.text+" "+normalized : "";
    const fix=editText ? replacement(editText,speech.items[0]?.text) : null;
    if(fix){
      if(fix.part && !speech.active && !speech.uncertain && !speech.review && streaming){
        speech.receive({...event,transcript:editText});
        updateQueue();
        return true;
      }
      if(!canEditBoard || fix.index>=hook.persistedBoardCount || !hook.communityCards[fix.index]){
        setValidationError("Chờ lưu xong hoặc kiểm tra lại lá cần sửa.");return true;
      }
      if(hook.communityCards.includes(fix.card as typeof hook.communityCards[number])){
        setValidationError("Lá sửa trùng board.");return true;
      }
      setValidationError(null);
      setBoardEdit({queue:speech,scope:boardScope,index:fix.index,card:fix.card});
      return true;
    }
    if ((prefix || /^sua\b/.test(normalized)) && normalized!=="sua lenh") {
      pendingAmountPrefixRef.current=null;
      setPartial("");
      const cmd=normalized.startsWith("sua ") ? readStreetEdit(event.transcript)
        : prefix && prefix.turn===turnKey && Date.now()-prefix.at<8000
          ? readStreetEdit(prefix.text+" "+event.transcript) : null;
      const replacesHeld=cmd && foldedSeat===cmd.seat && speech.items.length===1
        && review && review===speech.review && review.turn===reviewKey;
      if(!cmd) {
        setValidationError("Đọc liền một câu, ví dụ “sửa preflop, ghế 5 call”.");
      } else if(!streaming || status!=="listening" || speech.active || (speech.items.length && !replacesHeld) || speech.uncertain
        || ((review || speech.review) && !replacesHeld) || hook.isReadOnly || hook.actionSyncBlocked || !hook.voiceRepair?.current?.(cmd)){
        setValidationError("Chưa mở được bản sửa. Kiểm tra hàng đợi và quyền giữ bàn.");
      } else {
        if(replacesHeld){speech.cancelReview();updateQueue();}
        setValidationError(null);
        void pause();
      }
      return true;
    }
    if (review || speech.review) {
      if (review && review===speech.review && reviewEnabled && !speaking.current
        && review.turn===reviewKey && navigator.onLine && !document.hidden) {
        speech.answer(event,proposalContext,hook.potSize,reviewKey);
        setPartial("");
        updateQueue();
      }
      return true;
    }
    if(!streaming)return false;
    if(status!=="listening" || hook.isReadOnly || hook.actionSyncBlocked)return true;
    const raw=event.transcript.trim();
    if (hook.workflowState==="showdown_input" && !speech.items.length && !speech.paused && !micTestActiveRef.current) {
      const pairs=splitShowdownPairs(raw);
      if (pairs?.length) {
        enqueueShowdown(event,pairs);
        return true;
      }
    }
    if (isVoiceHoleCardsConfirmCommand(raw) && hook.workflowState!=="runout_reveal") return true;
    if (speech.items[0]?.changed || nextPrompt?.queue===speech) return true;
    if(!navigator.onLine||document.visibilityState!=="visible"){
      setValidationError("Không thể ghi khi mất mạng hoặc tab bị ẩn.");return true;
    }
    if(!speech.items.length && !speech.paused && (hook.workflowState==="showdown_input" || hook.workflowState==="submit_ready" || looksLikePrivateHoleCardsTranscript(raw) && !/^(flop|turn|river)\b/i.test(raw)))return false;
    if(!speech.items.length&&!speech.paused)speech.version=runtime?.active_hand?.state_version;
    if(!speech.receive(event))return false;
    if(speech.paused && speech.items.length)setValidationError(null);
    setPartial("");
    updateQueue();
    return true;
  };
  useEffect(()=>{
    if(!streaming || status!=="listening" || hook.isReadOnly || hook.actionSyncBlocked || hook.submitting)return;
    if(speech.active){
      const id=speech.active.event.providerEventId;
      if(validationState==="error" && !proposalProviderEventId){speech.reject(id,"Tải lại bàn để xác minh",true);updateQueue();return;}
      // Only bind the result produced for this queue item.
      if(proposalProviderEventId!==id)return;
      if(proposal?.ok===false || validationState==="error"){
        const correctionSeat = proposal?.ok === false && proposal.code === "OUT_OF_TURN"
          ? proposalContext.actor?.seatNumber : undefined;
        speech.reject(id, proposal?.ok === false ? proposal.message : validationError ?? "Kiểm tra lại trạng thái bàn",
          validationState === "error", correctionSeat);
        updateQueue();
      }
      return;
    }
    if(speech.review || !speech.items.length || validationState==="committing" || validationState==="validating")return;
    if(!navigator.onLine||document.visibilityState!=="visible"||streamVersion!==speech.version){
      if (!speech.paused) {speech.paused=true;speech.notice="Trạng thái bàn đã đổi. Kiểm tra lại lệnh.";updateQueue();}
      return;
    }
    const before = speech.items[0];
    const wasPaused = speech.paused;
    speech.prepareWager(proposalContext,hook.potSize,reviewKey,turnKey);
    if (speech.paused) {
      if (!wasPaused || before!==speech.items[0]) updateQueue();
      return;
    }
    const step=speech.take();
    if(!step){if(speech.paused)updateQueue();return;}
    const {event}=step;
    setValidationError(null);
    setProposal(null);
    setFinalTranscript("");
    setLastFinalProviderEventId(event.providerEventId);
    setLastFinalCapturedAt(event.capturedAt);
    setProviderConfidence(event.providerConfidence??null);
    finalReceivedAtRef.current.set(event.providerEventId,step.received);
    setFinalAttempt({attemptId:"provider:"+event.providerEventId,event,runtimeSnapshot:runtime,liveTranscript:true,
      turnActorSeat:step.turnActorSeat,contextualWager:step.interpreted!==undefined});
    updateQueue();
  });
  const fastBoard = fastTurn && validatedProposal?.ok && "intentDomain" in validatedProposal
    && validatedProposal.intentDomain === "board"
    && (validatedProposal.expectedWorkflowState === hook.workflowState
      || (hook.allInRunout && validatedProposal.expectedWorkflowState === "runout_reveal"))
    && !proposalContext.readOnly && !proposalContext.syncBlocked
    && validatedReceipt?.turn_assist === true && validatedReceipt.execution_mode === "assist"
    && validatedReceipt.execution_result === "validated" && !validatedReceipt.duplicate && !validatedReceipt.correction_pending
    && validatedReceipt.state_version === proposalContext.expectedStateVersion
    && validatedProposal.expectedStateVersion === validatedReceipt.state_version;
  const fastAction = fastTurn && validatedProposal?.ok && "canonicalAction" in validatedProposal
    && validatedProposal.command.riskTier === "EXACT" && validatedProposal.command.requiresConfirmation === false
    && validatedReceipt?.execution_mode === "assist" && validatedReceipt.execution_result === "validated"
    && validatedReceipt.turn_assist === true && !validatedReceipt.duplicate && !validatedReceipt.correction_pending
    && validatedReceipt.state_version === proposalContext.expectedStateVersion
    && validatedProposal.expectedStateVersion === validatedReceipt.state_version
    && validatedProposal.actor.playerId === proposalContext.actor?.playerId
    && validatedProposal.actor.seatNumber === proposalContext.actor.seatNumber
    && !proposalContext.readOnly && !proposalContext.syncBlocked && proposalContext.actionStepActive;
  const actionDelay = fastAction ? (streaming ? 0 : 100) : ACTION_AUTO_COMMIT_MS;
  const handsFreeActionReady = (handsFreeAssistEnabled || fastAction)
    && validationState === "validated"
    && Boolean(validatedReceipt)
    && Boolean(validatedProposal?.ok && "canonicalAction" in validatedProposal);

  useEffect(() => {
    handsFreeActionCommitRef.current = handsFreeActionReady ? confirmAssist : null;
    cancelPendingActionRef.current = handsFreeActionReady ? cancelPendingAction : null;
    confirmBoardAssistRef.current = confirmBoardAssist;
  });

  useEffect(() => {
    if (!handsFreeActionReady) {
      setActionCountdownMs(null);
      return;
    }

    const deadline = performance.now() + actionDelay;
    setActionCountdownMs(actionDelay);
    const interval = window.setInterval(() => {
      setActionCountdownMs(Math.max(0, deadline - performance.now()));
    }, 100);
    const timeout = window.setTimeout(() => {
      window.clearInterval(interval);
      setActionCountdownMs(0);
      if (document.visibilityState !== "visible" || !navigator.onLine || statusRef.current !== "listening") {
        handsFreeActionCommitRef.current = null;
        setValidationError("Đã dừng tự ghi vì tab, mạng hoặc microphone không còn sẵn sàng.");
        return;
      }
      const commit = handsFreeActionCommitRef.current;
      handsFreeActionCommitRef.current = null;
      void commit?.();
    }, actionDelay);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [handsFreeActionReady, actionDelay, validatedReceipt?.voice_event_id]);

  useEffect(() => {
    const boardReady = (handsFreeAssistEnabled || fastBoard)
      && validationState === "validated"
      && Boolean(validatedReceipt)
      && Boolean(validatedProposal?.ok
        && "intentDomain" in validatedProposal
        && validatedProposal.intentDomain === "board");
    if (!boardReady || !validatedReceipt) return;
    if (autoBoardCommitEventRef.current === validatedReceipt.voice_event_id) return;
    if (document.visibilityState !== "visible" || !navigator.onLine || statusRef.current !== "listening") {
      setValidationError("Board chưa tự ghi vì tab, mạng hoặc microphone không còn sẵn sàng.");
      return;
    }
    autoBoardCommitEventRef.current = validatedReceipt.voice_event_id;
    void confirmBoardAssistRef.current?.();
  }, [fastBoard, handsFreeAssistEnabled, validationState, validatedProposal, validatedReceipt]);

  const confirmHoleCardsAssist = async (): Promise<boolean> => {
    const validationGeneration = validationGenerationRef.current;
    const connectionGeneration = connectionGenerationRef.current;
    const isCurrent = () => runtimeScopeRef.current === runtimeScopeKey
      && validationGenerationRef.current === validationGeneration
      && connectionGenerationRef.current === connectionGeneration;
    const attempts = [...privateHoleCardsAttemptsRef.current];
    if (
      !isCurrent()
      || attempts.length === 0
      || !hook.tournamentTableId
      || mode !== "assist"
      || assistCommitRef.current
    ) return false;
    const queuedCards = attempts.flatMap((attempt) => [...attempt.proposal.command.cards]);
    if (new Set(queuedCards).size !== queuedCards.length) {
      setValidationError("Các bài tẩy đang chờ có lá trùng nhau. Hãy hủy và đọc lại.");
      return false;
    }
    setValidationState("committing");
    setValidationError(null);
    const committedProviderEventIds = new Set<string>();
    const commit = (async () => {
      let currentRuntime = await refreshRuntime();
      if (!isCurrent()) return null;
      if (!currentRuntime?.active_hand || currentRuntime.active_hand.hand_id !== hook.handId) {
        throw new Error("Không đọc lại được hand trước khi xác nhận bài tẩy.");
      }
      let lastSeat: number | null = null;
      for (const privateAttempt of attempts) {
        const expectedStateVersion = currentRuntime.active_hand.state_version;
        let identity = requestIdentitiesRef.current.get(privateAttempt.event.providerEventId);
        if (!identity) {
          identity = {
            idempotencyKey: `voice:${crypto.randomUUID()}`,
            traceId: `voice-trace:${crypto.randomUUID()}`,
          };
          requestIdentitiesRef.current.set(privateAttempt.event.providerEventId, identity);
        }
        const canonicalRequest = await buildVoiceHoleCardsCanonicalRequest({
          rawTranscript: privateAttempt.event.transcript,
          expectedStateVersion,
          payload: {
            seatNumber: privateAttempt.proposal.player.seatNumber,
            expectedPlayerId: privateAttempt.proposal.player.playerId,
            expectedEntryNumber: privateAttempt.proposal.player.entryNumber,
            cards: privateAttempt.proposal.command.cards,
          },
        });
        if (!isCurrent()) return null;
        const receipt = await commitHoleCardsOverride({
          tournamentId: hook.tournamentId,
          tournamentTableId: hook.tournamentTableId,
          handId: hook.handId!,
          finalTranscript: privateAttempt.event.transcript,
          providerName: providerRef.current?.kind ?? "openai_realtime",
          providerModel: privateAttempt.runtimeSnapshot.config.provider_model,
          providerEventId: privateAttempt.event.providerEventId,
          expectedStateVersion,
          ...identity,
          canonicalRequest,
        });
        if (!isCurrent()) return null;
        if (!hook.applyVoiceHoleCardsReceipt({
          receipt,
          playerId: privateAttempt.proposal.player.playerId,
          entryNumber: privateAttempt.proposal.player.entryNumber,
          cards: privateAttempt.proposal.command.cards,
        })) {
          throw new Error("Receipt bài tẩy không khớp hand đang mở. Hãy tải lại bàn.");
        }
        committedProviderEventIds.add(privateAttempt.event.providerEventId);
        lastSeat = receipt.seat_number;
        if (runtimeOverride) {
          currentRuntime = {
            ...currentRuntime,
            active_hand: { ...currentRuntime.active_hand, state_version: receipt.state_version_after },
          };
        } else {
          const readBack = await refreshRuntime();
          if (!isCurrent()) return null;
          if (!readBack?.active_hand || readBack.active_hand.hand_id !== hook.handId
            || readBack.active_hand.state_version !== receipt.state_version_after) {
            throw new Error("Bài tẩy đã gửi nhưng không đọc lại được trạng thái server. Hãy tải lại trước khi tiếp tục.");
          }
          currentRuntime = readBack;
        }
      }
      return lastSeat;
    })();
    // Keep the single-flight guard settled even when the receipt request fails.
    // The original promise below still preserves the proposal and idempotency key for retry.
    const guard = commit.then(() => true, () => false);
    assistCommitRef.current = guard;
    try {
      const lastSeat = await commit;
      if (!isCurrent()) return false;
      privateHoleCardsAttemptsRef.current = [];
      setPrivateHoleCardsAttempts([]);
      setConfirmedHoleSeat(lastSeat);
      setProposal(null);
      setValidatedProposal(null);
      setValidatedReceipt(null);
      setValidationState("committed");
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      const remaining = attempts.filter((attempt) => !committedProviderEventIds.has(attempt.event.providerEventId));
      privateHoleCardsAttemptsRef.current = remaining;
      setPrivateHoleCardsAttempts(remaining);
      setValidationState("validated");
      setValidationError(error instanceof Error ? error.message : "Không thể xác nhận bài tẩy Voice.");
      return false;
    } finally {
      if (assistCommitRef.current === guard) assistCommitRef.current = null;
    }
  };

  const cancelHoleCardsAssist = () => {
    if (validationState === "committing") return;
    privateHoleCardsAttemptsRef.current = [];
    setPrivateHoleCardsAttempts([]);
    setValidationError(null);
    setValidationState("idle");
  };

  useEffect(() => {
    confirmHoleCardsQueueRef.current = handsFreeAssistEnabled && privateHoleCardsAttempts.length > 0
      ? confirmHoleCardsAssist
      : null;
  });

  const confirmFinishAssist = async () => {
    const validationGeneration = validationGenerationRef.current;
    const connectionGeneration = connectionGenerationRef.current;
    const isCurrent = () => runtimeScopeRef.current === runtimeScopeKey
      && validationGenerationRef.current === validationGeneration
      && connectionGenerationRef.current === connectionGeneration;
    const attempt = finishAttempt;
    const expectedStateVersion = attempt?.proposal.expectedStateVersion;
    if (
      !isCurrent()
      || !attempt
      || muckKey !== attempt.muckedSeats.join()
      || hook.endingStacksManuallyEdited
      || !expectedStateVersion
      || !hook.tournamentTableId
      || mode !== "assist"
      || assistCommitRef.current
    ) return;
    setValidationState("committing");
    setValidationError(null);
    let identity = requestIdentitiesRef.current.get(attempt.event.providerEventId);
    if (!identity) {
      identity = {
        idempotencyKey: `voice:${crypto.randomUUID()}`,
        traceId: `voice-trace:${crypto.randomUUID()}`,
      };
      requestIdentitiesRef.current.set(attempt.event.providerEventId, identity);
    }
    const commit = (async () => {
      const canonicalRequest = await buildVoiceFinishCanonicalRequest({
        rawTranscript: attempt.event.transcript,
        expectedStateVersion,
        payload: {
          settlementOrigin: attempt.receipt.settlement_origin,
          settlementDigest: attempt.receipt.settlement_digest,
        },
      });
      if (!isCurrent()) return null;
      const receipt = await commitFinishOverride({
        muckedSeats: attempt.muckedSeats,
        tournamentId: hook.tournamentId,
        tournamentTableId: hook.tournamentTableId,
        handId: hook.handId!,
        finalTranscript: attempt.event.transcript,
        providerName: providerRef.current?.kind ?? "openai_realtime",
        providerModel: attempt.runtimeSnapshot.config.provider_model,
        providerEventId: attempt.event.providerEventId,
        expectedStateVersion,
        ...identity,
        canonicalRequest,
      });
      if (!isCurrent()) return null;
      const readBack = await refreshRuntime();
      if (!isCurrent()) return null;
      if (!readBack || readBack.active_hand?.hand_id === receipt.hand_id) {
        throw new Error("Hand đã gửi nhưng chưa đọc lại được trạng thái canonical. Hãy tải lại bàn.");
      }
      if (!await (attempt.nextNumber ? hook.applyVoiceFinishReceipt(receipt, attempt.nextNumber) : hook.applyVoiceFinishReceipt(receipt))) {
        throw new Error("Receipt Finish không khớp hand đang mở. Hãy tải lại bàn.");
      }
      return receipt;
    })();
    const guard = commit.then(() => true, () => false);
    assistCommitRef.current = guard;
    try {
      const receipt = await commit;
      if (!isCurrent() || !receipt) return;
      setFinishAttempt(null);
      setFinalTranscript("");
      setValidationState("committed");
    } catch (error) {
      if (!isCurrent()) return;
      setValidationState("validated");
      setValidationError(error instanceof Error ? error.message : "Không thể xác nhận lưu Hand bằng Voice.");
    } finally {
      if (assistCommitRef.current === guard) assistCommitRef.current = null;
    }
  };

  const autoFinished = useRef<VoiceFinishAttempt | null>(null);
  useEffect(() => {
    if (!finishAttempt?.autoFinish || autoFinished.current === finishAttempt || validationState !== "validated") return;
    autoFinished.current = finishAttempt;
    if (!fastTurn || hook.endingStacksManuallyEdited || hook.workflowState !== finishAttempt.proposal.expectedWorkflowState || proposalContext.syncBlocked || proposalContext.readOnly
      || finishAttempt.proposal.expectedStateVersion !== proposalContext.expectedStateVersion
      || finishAttempt.receipt.state_version !== proposalContext.expectedStateVersion
      || document.visibilityState !== "visible" || !navigator.onLine || statusRef.current !== "listening") {
      setValidationError("Chưa tự chốt ván. Kiểm tra lại phiên bàn và kết nối mic.");
      return;
    }
    void confirmFinishAssist();
  });

  const cancelFinishAssist = () => {
    if (validationState === "committing") return;
    setFinishAttempt(null);
    setValidationError(null);
    setValidationState("idle");
  };

  const proposalLabel = proposal?.ok === true
    ? "intentDomain" in proposal
      ? `${proposal.expectedStreet.toUpperCase()} · ${proposal.command.newCards.join(" ")}`
      : "controlAction" in proposal
      ? proposal.controlAction === "call_floor" ? "Gọi Floor" : "Báo sai action"
      : `${proposal.actor.playerName} · ${proposal.canonicalAction}${proposal.betToTotal ? ` tới ${proposal.betToTotal.toLocaleString("vi-VN")}` : ""}`
    : proposal?.ok === false ? proposal.message : (mode === "assist" ? "Đọc action, Board hoặc bài tẩy all-in." : "Nói một lệnh để tạo đề xuất Shadow.");

  const providerKind = providerRef.current?.kind ??
    (import.meta.env.VITE_TRACKER_VOICE_PROVIDER === "mock"
      ? "mock"
      : isTrackerVoiceGeminiLiveModel(runtime?.config.provider_model)
        ? "gemini_live"
        : "openai_realtime");
  const microphoneBusy = status === "requesting_permission"
    || status === "preparing_audio"
    || status === "connecting"
    || status === "connected"
    || status === "audio_running"
    || status === "flushing";
  const microphoneButtonLabel = status === "listening"
    ? "Tạm dừng Voice"
    : status === "requesting_permission"
      ? "Đang chờ quyền mic..."
      : status === "preparing_audio"
        ? "Đang chuẩn bị âm thanh..."
        : status === "connecting"
          ? "Đang kết nối Gemini..."
          : status === "connected" || status === "audio_running"
            ? "Đang khởi động PCM..."
            : status === "flushing"
              ? "Đang hoàn tất câu cuối..."
              : status === "paused"
                ? "Tiếp tục Voice"
                : "Cho phép microphone";
  const microphoneStatusLabel = status === "listening"
    ? "Microphone đã kết nối"
    : status === "requesting_permission"
      ? "Đang chờ bạn cho phép microphone"
      : status === "preparing_audio"
        ? "Đã có quyền mic, đang chuẩn bị âm thanh"
        : status === "connecting"
          ? "Đang kết nối Gemini Live"
          : status === "connected"
            ? "Gemini đã kết nối, đang kiểm tra PCM"
            : status === "audio_running"
              ? "PCM đã chạy, chờ khung âm thanh đầu tiên"
              : status === "flushing"
                ? "Đang nhận final transcript cuối"
                : status === "paused"
                  ? "Voice đã tạm dừng an toàn"
                  : "Microphone chưa được kết nối";

  return (
    <section
      className="overflow-hidden rounded-2xl border border-emerald-400/25 bg-[linear-gradient(135deg,rgba(5,18,14,.95),rgba(8,10,13,.96))] shadow-[0_18px_50px_rgba(0,0,0,.28)]"
      aria-label="Voice Tracker"
      data-compact={compact}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-300/25 bg-emerald-300/10 text-emerald-300">
            <Radio className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-wide text-zinc-100">{compact ? "Voice Assist" : "Voice Tracker"}</h2>
            <p className={`truncate text-[11px] text-zinc-500 ${compact ? "hidden" : ""}`}>
              {providerKind === "mock"
                ? "Mock mic · Preview"
                : providerKind === "gemini_live"
                  ? "Gemini Live · Dealer assignment bắt buộc"
                  : "OpenAI Realtime · Dealer assignment bắt buộc"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={status === "listening" ? () => void pause() : () => void connect()}
            disabled={microphoneBusy}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-300/30 bg-emerald-300/10 px-4 text-xs font-semibold text-emerald-200 outline-none transition hover:bg-emerald-300/15 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:cursor-wait disabled:opacity-70"
          >
            {status === "listening" || status === "flushing" ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {microphoneButtonLabel}
          </button>
          {status !== "idle" && status !== "requesting_permission" && status !== "preparing_audio" && (
            <button
              type="button"
              onClick={() => void reconnect()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-zinc-200 outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <RotateCcw className="h-4 w-4" /> Kết nối lại
            </button>
          )}
        </div>
      </div>

      {turnAssist && !hook.handStarted && hook.handNumber && !hook.orphanHand && (
        <p className="px-3 text-sm text-[#91EF85]">Nói “Bắt đầu hand số {hook.handNumber}” để tự đặt blind.</p>
      )}
      {fastTurn && hook.workflowState === "showdown_input" && impliedHoleCardsSeatNumber != null && (
        <p className="px-3 text-sm text-amber-100">Ghế {impliedHoleCardsSeatNumber} · Đọc hai lá theo chiều kim đồng hồ sau BU. Có thể đọc liền hai bộ, ví dụ “át rô năm cơ, K bích Q cơ”. Để úp, nói “Ghế {impliedHoleCardsSeatNumber} úp bài”.</p>
      )}
      {fastTurn && (hook.workflowState === "submit_ready" || hook.workflowState === "showdown_input") && (
        <div className="px-3 py-2 text-sm text-[#91EF85]">
          {hook.endingStacksManuallyEdited ? "Kiểm tra và lưu stack đã sửa bằng tay." : "Nói “kết thúc ván” để chốt. Có thể nói “kết thúc ván, bắt đầu hand tiếp theo” hoặc đọc thêm “bắt đầu hand số …” để vào ván tiếp."}
        </div>
      )}
      {fastTurn && proposalContext.actionStepActive && proposalContext.actor && (
        <div className="px-3 py-2 text-sm font-semibold text-[#91EF85]">
          Ghế {proposalContext.actor.seatNumber} · {review ? (review.reread ? "Đọc lại hành động" : review.seatMismatch ? "Xác nhận ghế" : "Kiểm tra mức cược") :
            "Đọc hành động, số tiền tính bằng chip · " + (streaming ? "Đọc liền từng hành động" : "Tự ghi sau 0,1 giây")}
        </div>
      )}
      {streaming && <section className="mx-3 mb-2 rounded-xl border border-amber-600/50 bg-[#250507] p-3 text-sm" aria-live="polite">
        <div className="flex justify-between gap-2 font-bold text-[#91ef85]">
          <span>{review ? (review.reply ? "Chờ xác nhận" : "Cần đọc lại") : speech.last ? "✓ "+speech.last : "Mic liên tục"}</span>
          <span className="shrink-0">{speech.items.length} chờ</span>
        </div>
        {pendingBoard && <div className="mt-2 flex flex-wrap items-center gap-2">
          <strong>{pendingBoard.index===4?"River":pendingBoard.index===3?"Turn":"Flop "+(pendingBoard.index+1)} · {formatPrivateCard(String(hook.communityCards[pendingBoard.index]))} → {formatPrivateCard(pendingBoard.card)}</strong>
          <button type="button" className="min-h-12 rounded-lg bg-amber-300 px-4 font-bold text-black" disabled={!canEditBoard} onClick={applyBoardEdit}>Xác nhận sửa board</button>
          <button type="button" className="min-h-12 rounded-lg border border-amber-500/50 px-4" onClick={()=>setBoardEdit(null)}>Hủy</button>
        </div>}
        {review && <div className="mt-2 space-y-2 border-t border-amber-500/40 pt-2 text-amber-100">
          {foldedSeat != null && <p>Ghế {foldedSeat} đã Fold. Để sửa, nói “sửa” kèm vòng, ghế và hành động.</p>}
          {review.total && (review.kind==="bet_to" || review.kind==="raise_to") ? <p className="text-lg font-bold tabular-nums">Ghế {review.seat} · {review.kind==="bet_to" ? "Bet" : "Raise"} · {review.total.toLocaleString("vi-VN")}</p>
            : <p className="font-semibold">{review.prompt}</p>}
          {!review.reply && review.choices.length>1 && <p className="font-semibold tabular-nums">
            Có thể là {review.choices.map(n=>n.toLocaleString("vi-VN")).join(" hoặc ")} chip. Đọc lại cả ghế và mức cược.
          </p>}
          <p>{promptState==="playing" ? "Đang đọc…" : promptState==="silent" ? "Không có giọng đọc · Có thể nói hoặc chạm" : "Đang nghe"}</p>
          {review.reply && <p>Nói “xác nhận” nếu đúng hoặc hủy để đọc lại.</p>}
          <div className="flex flex-wrap gap-2">
            {review.reply && <button type="button" className="min-h-12 rounded-lg bg-amber-300 px-4 font-bold text-black"
              disabled={promptState==="playing" || !reviewEnabled}
              onClick={()=>{
                if (review===speech.review && currentQueue.current.speech===speech && !speaking.current
                    && navigator.onLine && !document.hidden) speech.confirmWager(reviewKey);
                updateQueue();
              }}>Xác nhận {review.total?.toLocaleString("vi-VN") ?? ("ghế "+review.seat)}</button>}
            <button type="button" className="min-h-12 rounded-lg border border-amber-500/50 px-4" onClick={()=>{speech.cancelReview();updateQueue();}}>Hủy {speech.items.length>1?"cả nhóm":"lệnh"}</button>
          </div>
        </div>}
        {!review && speech.items.slice(0,4).map(item=><div key={item.event.providerEventId} className={item.problem?"text-red-300":speech.active===item?"text-amber-300":"text-orange-50"}>
          {item.problem && !speech.uncertain && !speech.active && <label className="inline-flex min-h-12 min-w-12 items-center justify-center">
            <input type="checkbox" className="size-5 accent-amber-400" aria-label={"Chọn lệnh "+item.text}
              checked={speech.isSelected(item.event.providerEventId)}
              onChange={()=>{speech.selectError(item.event.providerEventId);updateQueue();}}/>
          </label>}
          {item===speech.active?"● ":"○ "}{item.displayText ?? item.text} {item.problem!==speech.notice && item.problem}
        </div>)}
        {repeatedStreet ? <div className="text-amber-200">
          <p>{streetLabel} đã lưu {savedLabel}. Lệnh {streetLabel} thứ hai đang chặn hàng đợi. Nếu bài sai, dùng Sửa board.</p>
          {canContinueCheck && <button type="button" className="min-h-12 rounded-lg bg-amber-400 px-3 font-bold text-black"
            onClick={()=>{
              if(speech.items[0]!==blocked || speech.items[1]!==following || speech.active || speech.uncertain || currentQueue.current.speech!==speech)return;
              speech.skip();
              speech.resume();
              updateQueue();
            }}>Giữ {savedLabel} · Bỏ lệnh {streetLabel} và tiếp tục từ Ghế {nextCommand?.spokenSeatNumber} check</button>}
        </div> : speech.notice && <p className="text-amber-200">{speech.notice}</p>}
        {speech.items.length===1 && speech.items[0].problem && speech.items[0].correctionSeat && !speech.editing &&
          <p className="text-amber-100">Đọc lại đúng hành động và số chip, có thể bỏ số ghế.</p>}
        <div className="mt-2 flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:rounded-lg [&>button]:border [&>button]:border-amber-500/50 [&>button]:px-3">
          {!review && speech.selectedCount>0 && <button type="button" className="text-red-200" disabled={!!speech.active || speech.uncertain}
            onClick={()=>{speech.cancelErrors();updateQueue();}}>Hủy {speech.selectedCount} lệnh đã chọn</button>}
          {!review && speech.items.length>(speech.active?1:0) && <button type="button" disabled={speech.uncertain} onClick={()=>{speech.undo();updateQueue()}}>Undo lệnh</button>}
          {!review && speech.paused&&!speech.uncertain&&<>
            {speech.items[0]?.problem && <button type="button" onClick={()=>{speech.editing=true;speech.notice="Đọc lệnh thay thế";updateQueue()}}>Sửa lệnh</button>}
            {speech.items.length>0 && <button type="button" disabled={!!speech.active} onClick={()=>{speech.skip();updateQueue()}}>Bỏ lệnh</button>}
            {!speech.items[0]?.problem && <button type="button" onClick={()=>{speech.resume();updateQueue()}}>Tiếp tục</button>}
          </>}
        </div>
      </section>}
      {compact && (!streaming || partial || statusMessage && !speech.items.length) && <DealerVoiceReadout statusLabel={statusMessage ?? microphoneStatusLabel} partial={partial} finalTranscript={finalTranscript} />}
      <div className="space-y-3 p-4">
        <details open={compact ? undefined : true} className="dealer-voice-settings">
        {compact && <summary className="cursor-pointer py-2 text-xs text-emerald-100/70">Microphone & chế độ · {microphoneStatusLabel}</summary>}
        <div className="grid grid-cols-3 gap-2" aria-label="Chế độ Voice">
          {(["shadow", "assist", "auto"] as const).map((item) => {
            const unavailable = item === "assist" ? !assistAllowed : item === "auto" ? !autoAllowed : false;
            return (
              <button
                key={item}
                type="button"
                disabled={unavailable}
                onClick={() => setMode(item)}
                className={`min-h-11 rounded-xl border px-2 text-[11px] font-semibold uppercase tracking-[0.14em] outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-35 ${
                  mode === item
                    ? "border-emerald-300/45 bg-emerald-300/15 text-emerald-200"
                    : "border-white/10 bg-white/[0.03] text-zinc-400"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>

        {!compact && <div className="flex min-h-11 items-center gap-3 rounded-xl border border-white/8 bg-black/25 px-3">
          <span className={`h-2.5 w-2.5 rounded-full ${status === "listening" ? "bg-emerald-300 shadow-[0_0_14px_rgba(110,231,183,.8)]" : "bg-zinc-600"}`} />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-zinc-200">{microphoneStatusLabel}</div>
            <div className="truncate text-[11px] text-zinc-500">{statusMessage ?? (partial || "Final transcript mới được phân tích.")}</div>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500" title="Trạng thái tai nghe và microphone">
            <Headphones className="h-4 w-4" />
            {status === "listening" ? "Mic đang theo dõi" : status === "flushing" ? "Đang flush câu cuối" : "Mic chưa sẵn sàng"}
          </span>
        </div>}

        <div className="rounded-xl border border-white/8 bg-black/20 p-3">
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="font-semibold text-zinc-300">Tín hiệu microphone</span>
            <span className="font-mono text-zinc-500">{Math.round(audioLevel * 100)}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/7" aria-label="Mức tín hiệu microphone" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(audioLevel * 100)} role="meter">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-emerald-300 to-amber-300 transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(2, audioLevel * 100)}%` }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={status !== "listening" || micTestStartedAt !== null}
              onClick={startMicTest}
              className="min-h-11 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-zinc-300 outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-35"
            >
              {micTestStartedAt === null ? "Kiểm tra mic 30 giây" : `Đang test ${Math.ceil((MIC_TEST_DURATION_MS - micTestElapsedMs) / 1000)}s`}
            </button>
            {(status === "recovering" || status === "offline" || status === "error") && (
              <button
                type="button"
                onClick={reconnect}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 text-xs font-semibold text-amber-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <RotateCcw className="h-4 w-4" /> Kết nối lại
              </button>
            )}
          </div>
          {micTestStartedAt !== null && (
            <div className="mt-3 grid min-h-24 place-items-center rounded-xl border border-emerald-300/20 bg-emerald-300/[0.06] text-center" aria-live="polite">
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-200/75">Kiểm tra microphone</span>
              <strong className="text-3xl font-black tabular-nums text-emerald-200">{Math.max(0, Math.ceil((MIC_TEST_DURATION_MS - micTestElapsedMs) / 1000))}s</strong>
            </div>
          )}
          {micTestResult && <p className="mt-2 text-[11px] text-zinc-400" aria-live="polite">{micTestResult}</p>}
        </div>

        </details>
        <div className="grid grid-cols-2 gap-2" aria-label="Floor alerts">
          <button
            type="button"
            disabled
            title="Báo sai action đang tạm khóa; dùng Gọi Floor để được hỗ trợ. Hand chưa tự dừng."
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-300/30 bg-rose-300/[0.08] px-3 text-xs font-bold text-rose-100 outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
          >
            <AlertTriangle className="h-4 w-4" /> Báo sai action (chưa khả dụng)
          </button>
          <button
            type="button"
            onClick={() => submitControlAction("call_floor")}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.08] px-3 text-xs font-bold text-amber-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            <PhoneCall className="h-4 w-4" /> Gọi Floor
          </button>
        </div>

        {!compact && <div className="rounded-xl border border-white/8 bg-black/20 p-3" aria-label="Fallback hand actions">
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="text-[11px] font-semibold text-zinc-300">Fallback thao tác tay</span>
            <span className="text-[10px] text-zinc-500">Không qua Voice</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {MANUAL_FALLBACK_ACTIONS.map(({ action, label, legalKey }) => {
              const isLegal = Boolean(hook.actorViewData?.legal[legalKey]);
              const disabled = manualFallbackBlocked || !hook.actorPlayer || typeof hook.handleDockAction !== "function" || !isLegal;
              return (
                <button
                  key={action}
                  type="button"
                  disabled={disabled}
                  onClick={() => runManualFallback(action)}
                  className="min-h-11 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-xs font-bold text-zinc-200 outline-none transition hover:border-emerald-300/30 hover:bg-emerald-300/[0.08] focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>}

        {providerKind === "mock" && (
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="tracker-voice-mock-transcript">Mock transcript</label>
            <input
              id="tracker-voice-mock-transcript"
              value={mockText}
              onChange={(event) => setMockText(event.target.value)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            />
            <button
              type="button"
              onClick={emitMock}
              disabled={status !== "listening"}
              className="min-h-11 rounded-xl bg-emerald-300 px-4 text-xs font-bold text-emerald-950 disabled:opacity-35"
            >
              Phát final
            </button>
          </div>
        )}

        {bufferedEvents.length > 0 && (
          <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3" aria-live="polite">
            <div className="text-xs font-semibold text-amber-100">
              {bufferedEvents.length} transcript đang chờ Floor
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-100/70">
              {bufferStatus ?? "Không action nào được ghi trong khi correction pending."}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-amber-100/80">
              Nếu hand còn mở, Dealer có thể chuyển sang Thủ công để sửa và tiếp tục. Hand đã lưu cần luồng sửa hand/Floor. Voice vẫn tạm dừng cho tới khi cảnh báo được xử lý.
            </p>
            <button
              type="button"
              onClick={() => { setBufferedEvents([]); setBufferStatus(null); }}
              className="mt-3 min-h-11 w-full rounded-xl border border-amber-200/30 px-3 text-xs font-bold text-amber-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
            >
              Bỏ transcript chờ
            </button>
            <button
              type="button"
              onClick={() => void revalidateBufferedEvent()}
              className="mt-3 min-h-11 w-full rounded-xl border border-amber-200/30 bg-black/20 px-3 text-xs font-bold text-amber-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
            >
              Kiểm tra lại sau khi Floor sửa
            </button>
          </div>
        )}

        <div hidden={streaming && !validationError && !proposal?.ok && !finishAttempt} className={`dealer-voice-proposal rounded-xl border p-3 ${proposalTone(proposal)}`} aria-live="polite" aria-atomic="true">
          <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] opacity-75">
            {proposal?.ok ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            Đề xuất từ mic
          </div>
          <div className="text-sm font-semibold">{proposalLabel}</div>
          {proposal?.ok && "canonicalAction" in proposal && (
            <div className="mt-1 text-xs">Ghế {proposal.actor.seatNumber}{proposal.expectedActionAmount > 0 ? ` · ${proposal.expectedActionAmount.toLocaleString("vi-VN")} chip` : ""}</div>
          )}
          {!compact && finalTranscript && <div className="mt-1 text-[11px] opacity-65">“{finalTranscript}”</div>}
          {proposal?.ok && "intentDomain" in proposal && proposal.intentDomain === "board" && (
            <div className="mt-2 space-y-1 text-[11px] opacity-80">
              <div>Board đã lưu: {proposal.persistedBoardCards.join(" ") || "chưa có"}</div>
              <div>Board đề xuất: {proposal.cumulativeCards.join(" ")}</div>
              <div className="font-semibold text-amber-100">
                {handsFreeAssistEnabled || fastBoard ? "ĐANG GHI BOARD QUA SERVER" : "CẦN CHẠM XÁC NHẬN · CHƯA GHI BOARD"}
              </div>
            </div>
          )}
          {providerConfidence === null && finalTranscript && !fastTurn && !handsFreeAssistEnabled && (
            <div className="mt-2 text-[10px] opacity-70">Provider không trả confidence tương thích: Auto bị khóa.</div>
          )}
          {validationState === "validating" && (
            <div className="mt-2 flex items-center gap-2 text-[11px] opacity-75">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang xác minh assignment và luật action trên server
            </div>
          )}
          {validationState === "validated" && (
            <div className="mt-2 flex items-center gap-2 text-[11px] text-emerald-200">
              <Check className="h-3.5 w-3.5" />
              {validatedReceipt?.execution_result === "alert_opened"
                ? "Alert đã vào hàng đợi Floor."
                : mode === "shadow"
                  ? "Shadow hợp lệ, không gọi server và chưa ghi action."
                  : handsFreeAssistEnabled || fastBoard || fastAction
                    ? "Đã xác minh. Hands-free đang xử lý."
                    : "Đã xác minh, chờ Dealer xác nhận."}
            </div>
          )}
          {handsFreeActionReady
            && actionCountdownMs !== null
            && validatedProposal?.ok
            && "canonicalAction" in validatedProposal && (
              <div className="mt-3 flex items-center gap-3" role="timer" aria-label="Đếm ngược tự ghi action">
                <div
                  className="grid h-12 w-12 shrink-0 place-items-center rounded-full p-[3px]"
                  style={{ background: `conic-gradient(rgb(110 231 183) ${Math.max(0, actionCountdownMs / actionDelay) * 360}deg, rgba(255,255,255,.1) 0deg)` }}
                >
                  <span className="grid h-full w-full place-items-center rounded-full bg-[#07110e] text-base font-black tabular-nums text-emerald-200">
                    {fastAction ? (actionCountdownMs / 1000).toFixed(1) : Math.max(1, Math.ceil(actionCountdownMs / 1000))}
                  </span>
                </div>
                <div className="text-[11px] leading-relaxed text-emerald-100/80">
                  Tự ghi sau 3 giây. Đọc action kế tiếp để chốt ngay, hoặc nói “Báo sai”.
                </div>
              </div>
            )}
          {validationError && <div className="mt-2 text-[11px] text-rose-200">{validationError}</div>}
        </div>

        {privateHoleCardsAttempts.length > 0 && (
          <div
            className="rounded-xl border border-fuchsia-300/35 bg-fuchsia-300/[0.07] p-3 text-fuchsia-50"
            data-testid="voice-private-hole-cards-proposal"
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-fuchsia-200/80">Voice Hole Cards</div>
            <div className="mt-3 space-y-2">
              {privateHoleCardsAttempts.map((attempt) => (
                <div key={attempt.event.providerEventId} className="flex items-center justify-between gap-3 rounded-lg border border-fuchsia-200/20 bg-black/20 p-2">
                  <div className="text-sm font-semibold">
                    Ghế {attempt.proposal.player.seatNumber} · {attempt.proposal.player.playerName}
                  </div>
                  <div className="flex gap-2" aria-label={`Bài tẩy đề xuất cho Ghế ${attempt.proposal.player.seatNumber}`}>
                    {attempt.proposal.command.cards.map((card) => (
                      <span key={card} className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-fuchsia-200/35 bg-black/25 px-3 font-mono text-lg font-black">
                        {formatPrivateCard(card)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] font-semibold text-amber-100">CHƯA GHI BÀI · NÓI “XÁC NHẬN”</p>
            <p className="mt-1 text-[11px] text-fuchsia-100/70">Các transcript riêng tư chỉ giữ trong trình duyệt cho tới khi xác nhận hoặc hủy.</p>
            {mode === "assist" ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void confirmHoleCardsAssist()}
                  disabled={validationState === "committing"}
                  className="min-h-11 rounded-xl bg-fuchsia-200 px-3 text-sm font-bold text-fuchsia-950 outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
                >
                  {validationState === "committing"
                    ? "Đang xác nhận..."
                    : privateHoleCardsAttempts.length === 1
                      ? `Xác nhận bài Ghế ${privateHoleCardsAttempts[0].proposal.player.seatNumber}`
                      : `Xác nhận ${privateHoleCardsAttempts.length} ghế`}
                </button>
                <button
                  type="button"
                  onClick={cancelHoleCardsAssist}
                  disabled={validationState === "committing"}
                  className="min-h-11 rounded-xl border border-white/15 bg-black/20 px-3 text-sm font-bold text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-100 disabled:opacity-50"
                >
                  Hủy
                </button>
                {wagerConfirmationHand.current === hook.handId && <p>Nói “xác nhận bài” để lật bài.</p>}
              </div>
            ) : (
              <p className="mt-3 text-[11px] text-fuchsia-100/70">SHADOW · Không tự ghi bài. Chuyển Assist mới có thể xác nhận.</p>
            )}
          </div>
        )}

        {finishAttempt && (
          <div
            className="rounded-xl border border-amber-300/35 bg-amber-300/[0.07] p-3 text-amber-50"
            data-testid="voice-finish-proposal"
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-200/80">VOICE FINISH ASSIST</div>
            <div className="mt-1 text-sm font-semibold">
              {finishAttempt.receipt.settlement_origin === "engine_fold_win" ? "Fold win đã được engine xác minh" : "Showdown đã được engine xác minh"}
            </div>
            <div className="mt-3 space-y-1 text-[11px] text-amber-50/85">
              <div>Winner: {finishAttempt.receipt.summary.winners.map((winner) => `Ghế ${winner.seat_number}${winner.player_name ? ` · ${winner.player_name}` : ""} +${winner.amount.toLocaleString("vi-VN")}`).join(" | ") || "—"}</div>
              <div>Pot: {finishAttempt.receipt.summary.pots.map((pot) => `${pot.kind === "main" ? "Main" : "Side"} ${pot.amount.toLocaleString("vi-VN")}`).join(" · ") || "—"}</div>
              <div>Ending stack: {finishAttempt.receipt.summary.ending_stacks.map((stack) => `Ghế ${stack.seat_number} ${stack.amount.toLocaleString("vi-VN")}`).join(" | ") || "—"}</div>
              <div>Conservation: {finishAttempt.receipt.summary.conservation_total.toLocaleString("vi-VN")} chip</div>
            </div>
            <p className="mt-3 text-[11px] font-semibold text-amber-100">{validationState === "committing" ? "ĐANG LƯU HAND" : "CHƯA LƯU HAND"}</p>
            {!finishAttempt.autoFinish && <p className="mt-1 text-[11px] font-semibold text-amber-100">CẦN CHẠM XÁC NHẬN</p>}
            {finishAttempt.autoFinish && !validationError ? null : mode === "assist" ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void confirmFinishAssist()}
                  disabled={validationState === "committing"}
                  className="min-h-11 rounded-xl bg-amber-200 px-3 text-sm font-bold text-amber-950 outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
                >
                  {validationState === "committing" ? "Đang xác nhận..." : "XÁC NHẬN LƯU HAND"}
                </button>
                <button
                  type="button"
                  onClick={cancelFinishAssist}
                  disabled={validationState === "committing"}
                  className="min-h-11 rounded-xl border border-white/15 bg-black/20 px-3 text-sm font-bold text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-100 disabled:opacity-50"
                >
                  HỦY
                </button>
              </div>
            ) : (
              <p className="mt-3 text-[11px] text-amber-100/70">SHADOW · Không tự lưu Hand. Chuyển Assist mới có thể xác nhận.</p>
            )}
          </div>
        )}

        {mode === "assist"
          && validationState === "validated"
          && validatedProposal?.ok
          && "canonicalAction" in validatedProposal && (
            <button
              type="button"
              onClick={() => void confirmAssist()}
              className="min-h-11 w-full rounded-xl bg-emerald-300 px-4 text-sm font-bold text-emerald-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-100"
            >
              {handsFreeActionReady ? "Chốt ngay" : "Xác nhận action"}
            </button>
          )}
        {mode === "assist"
          && (!(handsFreeAssistEnabled || fastBoard) || Boolean(validationError))
          && validationState === "validated"
          && validatedProposal?.ok
          && "intentDomain" in validatedProposal
          && validatedProposal.intentDomain === "board" && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={confirmBoardAssist}
                className="min-h-11 rounded-xl bg-emerald-300 px-4 text-sm font-bold text-emerald-950 outline-none focus-visible:ring-2 focus-visible:ring-emerald-100"
              >
                Xác nhận {validatedProposal.expectedStreet === "flop" ? "Flop" : validatedProposal.expectedStreet === "turn" ? "Turn" : "River"}
              </button>
              <button
                type="button"
                onClick={() => {
                  validationGenerationRef.current += 1;
                  setProposal(null);
                  setValidatedProposal(null);
                  setValidatedReceipt(null);
                  setValidationError(null);
                  setValidationState("idle");
                }}
                className="min-h-11 rounded-xl border border-white/15 bg-white/[0.04] px-4 text-sm font-bold text-zinc-200 outline-none focus-visible:ring-2 focus-visible:ring-emerald-100"
              >
                Hủy
              </button>
            </div>
          )}
        {validationState === "committing" && (
          <div className="flex min-h-11 items-center justify-center gap-2 text-xs text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin" /> Đang gửi tới máy chủ
          </div>
        )}
        {validationState === "committed" && (
          <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-300/10 text-xs font-semibold text-emerald-200">
            <Check className="h-4 w-4" /> {confirmedHoleSeat === null
              ? "Máy chủ đã xác nhận lưu"
              : `Đã xác nhận bài Ghế ${confirmedHoleSeat}`}
          </div>
        )}
        {runtimeError && (
          <div className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-[11px] text-amber-100">
            Chỉ xem: {runtimeError}
          </div>
        )}
      </div>
    </section>
  );
}
