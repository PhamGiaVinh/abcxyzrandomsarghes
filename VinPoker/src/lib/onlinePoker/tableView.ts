import type {LiveTableMeta,LiveSeat} from './client';
import type {PublicHandView,PublicSeatView} from './types';

/** Merge public hand and verified current seats; never calculate chips or results. */
export function buildRingView(meta: Pick<LiveTableMeta,'id'|'maxSeats'>, hand: PublicHandView | null, seats: LiveSeat[], mySeatNo: number | null): PublicHandView {
  const handByNo = new Map<number, PublicSeatView>();
  if (hand) for (const s of hand.seats) handByNo.set(s.seat, s);
  const liveByNo = new Map<number, LiveSeat>();
  for (const s of seats) liveByNo.set(s.seatNo, s);

  const ringSeats: PublicSeatView[] = [];
  for (let n = 1; n <= meta.maxSeats; n++) {
    const hs = handByNo.get(n);
    if (hs) {
      // Keep the HAND seat intact (revealedCards / status / settled stack must NOT be
      // lost at showdown); only borrow the live displayName so the felt + winner panel
      // can name the player.
      const ls = liveByNo.get(n);
      ringSeats.push(ls?.displayName && !hs.displayName ? { ...hs, displayName: ls.displayName } : hs);
      continue;
    }
    const ls = liveByNo.get(n);
    if (ls) {
      ringSeats.push({ seat: n, playerId: ls.userId, displayName: ls.displayName, stack: ls.stack, committed: '0', status: 'sitting_out' });
    } else {
      ringSeats.push({ seat: n, playerId: null, stack: '0', committed: '0', status: 'empty' });
    }
  }

  return {
    handId: hand?.handId ?? '',
    tableId: meta.id,
    handNo: hand?.handNo ?? 0,
    street: hand?.street ?? 'preflop',
    board: hand?.board ?? [],
    pot: hand?.pot ?? '0',
    toActSeat: hand?.toActSeat ?? null,
    buttonSeat: hand?.buttonSeat ?? 0,
    status: hand?.status ?? 'complete',
    seats: ringSeats,
    // Carry the server settlement so the felt can glow the winner + the result panel
    // can announce the pot. Preserved through the merge (never recomputed client-side).
    ...(hand?.result ? { result: hand.result } : {}),
    myHoleCards: hand?.myHoleCards,
    mySeat: hand?.mySeat ?? mySeatNo ?? undefined,
  };
}

// Completed hands remain available for the result panel. Their seat identities
// stop describing the current table once a player moves or is eliminated.
export function buildTournamentRingView(
  meta: Pick<LiveTableMeta,'id'|'maxSeats'>,
  hand: PublicHandView | null,
  seats: LiveSeat[],
  mySeatNo: number | null,
): PublicHandView {
  if (hand?.status === 'complete') {
    const occupied = hand.seats.filter(s => s.playerId != null);
    const changed = occupied.length !== seats.length || occupied.some(
      prior => !seats.some(now => now.seatNo === prior.seat && now.userId === prior.playerId),
    );
    if (changed) return buildRingView(meta, null, seats, mySeatNo);
  }
  return buildRingView(meta, hand, seats, mySeatNo);
}
