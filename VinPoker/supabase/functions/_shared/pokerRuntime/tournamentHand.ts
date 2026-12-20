// Shared by controlled manual and automatic starts. Context comes from the DB;
// the caller must still pass the same authority to the atomic persistence RPC.
import { createHand, parseChip, type Card } from '../pokerEngine/index.ts';
import { nextButtonFromBlindLineage } from '../pokerEngine/button.ts';
import { TOURNAMENT_ENGINE_VERSION as ENGINE_VERSION } from '../pokerAdapter/dbMap.ts';

interface TournamentLevel {
  level: number;
  smallBlind: string;
  bigBlind: string;
  ante: string;
  durationSeconds: number;
  isBreak: boolean;
}

export interface TournamentStartContext {
  status: string;
  expectedHandNo: string;
  authority: {
    tableId: string; actorId: string; sessionId: string;
    runtimeEpoch: string; tableEpoch: string; leaseEpoch: string; roundNo: string;
  };
  rules: {
    version: string; engineVersion: string; buttonPolicy: string;
    anteMode: string; shortStackPriority: string; maxSeats: number;
    levels: TournamentLevel[];
  };
  level: TournamentLevel;
  seats: { entryId: string; entryEpoch: string; playerId: string; seat: number; stack: string }[];
  previousHand: {
    handNo: string; buttonSeat: number; sbSeat: number | null; bbSeat: number;
    dealtSeats: number[];
    // Required for a previous dead SB; never infer it from adjacent seats.
    sbPosition?: number;
  } | null;
  confirmedPlacement?: {
    decisionId: string; handNo: string; roundNo: string; runtimeEpoch: string; tableEpoch: string;
    buttonSeat: number; sbPosition: number; sbSeat: number | null; bbSeat: number;
    deadButton: boolean; deadSb: boolean;
  } | null;
}

function positiveInteger(value: string, label: string): bigint {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) throw new Error(`invalid ${label}`);
  return BigInt(value);
}

/** Build with the real engine, preserving both context and injected deck. */
export function buildTournamentHand(context: TournamentStartContext, handId: string, deck: Card[]) {
  if (context.status !== 'ready') throw new Error('tournament context not ready');
  const { rules, level, authority, previousHand, confirmedPlacement } = context;
  if (rules.version !== 'online-tournament-rules-v1' || rules.engineVersion !== ENGINE_VERSION ||
      rules.buttonPolicy !== 'dead-button-v1') throw new Error('unsupported tournament engine/rules');
  if (!Number.isInteger(rules.maxSeats) || rules.maxSeats < 2 || rules.maxSeats > 10) throw new Error('invalid seat capacity');
  const frozen = rules.levels[level.level - 1];
  const levelKeys: (keyof TournamentLevel)[] = ['level', 'smallBlind', 'bigBlind', 'ante', 'durationSeconds', 'isBreak'];
  if (!Number.isInteger(level.level) || level.level < 1 || !frozen ||
      levelKeys.some(key => frozen[key] !== level[key]) || level.isBreak !== false ||
      !Number.isInteger(level.durationSeconds) || level.durationSeconds <= 0) throw new Error('invalid frozen level');
  const sb = parseChip(level.smallBlind), bb = parseChip(level.bigBlind), ante = parseChip(level.ante);
  if (sb <= 0n || bb < sb || ante < 0n) throw new Error('invalid level blinds');
  if (!['none', 'big-blind'].includes(rules.anteMode) ||
      !['blinds_first', 'ante_first'].includes(rules.shortStackPriority) ||
      (rules.anteMode === 'none' && ante !== 0n)) throw new Error('invalid ante policy');
  const handNoValue = positiveInteger(context.expectedHandNo, 'hand number');
  if (handNoValue > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('unsafe hand number');
  for (const key of ['runtimeEpoch', 'tableEpoch', 'leaseEpoch', 'roundNo'] as const) positiveInteger(authority[key], key);
  if (!handId || !authority.tableId || !authority.actorId || !authority.sessionId) throw new Error('missing hand authority');
  const seats = [...context.seats].sort((a, b) => a.seat - b.seat);
  if (seats.length < 2 || seats.length > rules.maxSeats ||
      new Set(seats.map(s => s.seat)).size !== seats.length ||
      new Set(seats.map(s => s.playerId)).size !== seats.length ||
      new Set(seats.map(s => s.entryId)).size !== seats.length) throw new Error('invalid or duplicate seats');
  const inputs = seats.map(s => {
    if (!Number.isInteger(s.seat) || s.seat < 1 || s.seat > rules.maxSeats || !s.entryId || !s.playerId) throw new Error('invalid seat');
    positiveInteger(s.entryEpoch, 'entry epoch');
    const stack = parseChip(s.stack);
    if (stack <= 0n) throw new Error('invalid seat stack');
    return { seat: s.seat, playerId: s.playerId, stack };
  });
  let blindPlacement;
  if (handNoValue === 1n) {
    if (confirmedPlacement) throw new Error('unexpected confirmed placement for initial hand');
    if (previousHand !== null) throw new Error('unexpected previous hand lineage');
  } else {
    if (!previousHand || positiveInteger(previousHand.handNo, 'previous hand') !== handNoValue - 1n ||
        new Set(previousHand.dealtSeats).size !== previousHand.dealtSeats.length ||
        previousHand.dealtSeats.some(s => !Number.isInteger(s) || s < 1 || s > rules.maxSeats)) throw new Error('missing or invalid blind lineage');
    if (confirmedPlacement) {
      const occupied = seats.map(s => s.seat), nextAfter = (seat: number) => occupied.find(value => value > seat) ?? occupied[0];
      const button = confirmedPlacement.buttonSeat;
      const sbSeat = occupied.length === 2 ? button : nextAfter(button), bbSeat = nextAfter(sbSeat);
      const knownBb = Number.isInteger(previousHand.bbSeat) && previousHand.bbSeat >= 1 && previousHand.bbSeat <= rules.maxSeats
        && previousHand.dealtSeats.includes(previousHand.bbSeat);
      if (typeof confirmedPlacement.decisionId !== 'string' || !confirmedPlacement.decisionId.trim() ||
          confirmedPlacement.handNo !== context.expectedHandNo || confirmedPlacement.roundNo !== authority.roundNo ||
          confirmedPlacement.runtimeEpoch !== authority.runtimeEpoch || confirmedPlacement.tableEpoch !== authority.tableEpoch ||
          !Number.isInteger(button) || button < 1 || button > rules.maxSeats ||
          (occupied.length === 2 && !occupied.includes(button)) ||
          confirmedPlacement.sbSeat !== sbSeat || confirmedPlacement.sbPosition !== sbSeat || confirmedPlacement.bbSeat !== bbSeat ||
          confirmedPlacement.deadButton !== !occupied.includes(button) || confirmedPlacement.deadSb !== false ||
          (knownBb && bbSeat !== nextAfter(previousHand.bbSeat))) throw new Error('invalid confirmed blind placement');
      blindPlacement = { buttonSeat: button, sbSeat, bbSeat, deadButton: confirmedPlacement.deadButton, deadSb: false };
    } else {
      blindPlacement = nextButtonFromBlindLineage({
        maxSeats: rules.maxSeats, occupiedSeats: seats.map(s => s.seat),
        previousDealtSeats: previousHand.dealtSeats, previousButtonSeat: previousHand.buttonSeat,
        previousSbPosition: previousHand.sbSeat ?? previousHand.sbPosition ?? null,
        previousBbSeat: previousHand.bbSeat,
      });
    }
    if (!blindPlacement) throw new Error('blind lineage requires placement confirmation');
  }
  const built = createHand({
    handId, tableId: authority.tableId, handNo: Number(handNoValue),
    buttonSeat: blindPlacement?.buttonSeat ?? seats[0].seat, sb, bb,
    ...(blindPlacement ? { blindPlacement } : {}),
    ...(ante > 0n ? { schemaVersion: 2, bigBlindAnte: {
      amount: ante, priority: rules.shortStackPriority as 'blinds_first' | 'ante_first',
    } } : {}),
  }, [...deck], inputs);
  if (built.error) throw new Error(`tournament hand build rejected: ${built.error}`);
  const posted = built.events.find(event => event.type === 'blinds_posted');
  const sbPosition = confirmedPlacement?.sbPosition ?? (blindPlacement
    ? inputs.length === 2 ? blindPlacement.sbSeat : previousHand?.bbSeat
    : posted?.payload.sbSeat);
  if (typeof sbPosition !== 'number' || !Number.isInteger(sbPosition) || sbPosition < 1 || sbPosition > rules.maxSeats) {
    throw new Error('missing recorded small blind position');
  }
  return {
    ...built,
    events: built.events.map(event => event.type === 'blinds_posted'
      ? { ...event, payload: { ...event.payload, sbPosition } }
      : event),
  };
}
