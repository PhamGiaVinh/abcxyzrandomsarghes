import { evaluate7 } from './evaluate';
import type { Card } from '@/components/shared/CardSlotPicker';

export interface EquityInput {
  players: { id: string; cards: string[] }[];
  eligibleIds: string[];
  board: string[];
  knownDead: string[];
}
export interface EquityRow {
  id: string;
  equity: number;
  leadOuts: string[];
  tieOuts: string[];
  status?: 'runner-runner' | 'drawing-dead' | 'tie-only';
}
export interface EquityResult { approximate: boolean; rows: EquityRow[] }

export function normalizeCard(value: string): Card {
  const card = value.trim().replace('10', 'T').replace('♠', 's').replace('♥', 'h').replace('♦', 'd').replace('♣', 'c');
  const normalized = card.slice(0, 1).toUpperCase() + card.slice(1).toLowerCase();
  if (!/^[2-9TJQKA][shdc]$/.test(normalized)) throw new Error('Invalid public card');
  return normalized as Card;
}

/** Retains ownership and pot eligibility. A flat set of cards is not a cache key. */
export function equityKey(input: EquityInput): string {
  return JSON.stringify({
    players: input.players.map(p => ({ id: p.id, cards: p.cards.map(normalizeCard).sort() })).sort((a,b) => a.id.localeCompare(b.id)),
    eligibleIds: [...input.eligibleIds].sort(), board: input.board.map(normalizeCard),
    knownDead: input.knownDead.map(normalizeCard).sort(), mode: input.board.length >= 3 ? 'exact' : 'seeded-4000',
  });
}

/** Display-only odds. Never chooses a stored winner or changes a settlement. */
export function calculateSpectatorEquity(input: EquityInput): EquityResult {
  const players = input.players.map(p => ({ id: p.id, cards: p.cards.map(normalizeCard) }));
  const eligible = players.filter(p => input.eligibleIds.includes(p.id));
  const board = input.board.map(normalizeCard);
  const dead = input.knownDead.map(normalizeCard);
  if (eligible.length < 2 || eligible.length !== input.eligibleIds.length || players.some(p => p.cards.length !== 2)) throw new Error('Incomplete public hands');
  if (![0,3,4,5].includes(board.length)) throw new Error('Incomplete street');
  const known = [...board, ...players.flatMap(p => p.cards), ...dead];
  if (new Set(known).size !== known.length) throw new Error('Duplicate public cards');
  const deck = [...'23456789TJQKA'].flatMap(r => [...'shdc'].map(s => (r+s) as Card)).filter(c => !known.includes(c));
  const shares = eligible.map(() => 0), wins = eligible.map(() => 0), ties = eligible.map(() => 0);
  const leadOuts: Card[][] = eligible.map(() => []), tieOuts: Card[][] = eligible.map(() => []);
  const leaders = (cards: Card[]) => {
    const scores = eligible.map(p => evaluate7([...p.cards, ...cards]));
    const best = Math.max(...scores);
    return scores.map((s,i) => s === best ? i : -1).filter(i => i >= 0);
  };
  const currentlyBehind = board.length >= 3 ? eligible.map((_,i) => !leaders(board).includes(i)) : eligible.map(() => false);
  if (board.length === 3 || board.length === 4) {
    for (const card of deck) {
      const top = leaders([...board, card]);
      top.forEach(i => { if (currentlyBehind[i]) (top.length === 1 ? leadOuts[i] : tieOuts[i]).push(card); });
    }
  }
  let trials = 0;
  const observe = (runout: Card[]) => {
    const top = leaders([...board, ...runout]);
    for (const i of top) { shares[i] += 1 / top.length; (top.length === 1 ? wins : ties)[i]++; }
    trials++;
  };
  if (board.length === 5) observe([]);
  else if (board.length === 4) deck.forEach(c => observe([c]));
  else if (board.length === 3) {
    for (let i=0; i<deck.length; i++) for (let j=i+1; j<deck.length; j++) observe([deck[i],deck[j]]);
  } else {
    let seed = 2166136261;
    for (const ch of equityKey(input)) seed = Math.imul(seed ^ ch.charCodeAt(0),16777619) >>> 0;
    const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    for (let t=0;t<4000;t++) {
      const remaining = [...deck], runout: Card[] = [];
      for (let n=0;n<5;n++) runout.push(remaining.splice(Math.floor(random()*remaining.length),1)[0]);
      observe(runout);
    }
  }
  if (!trials) throw new Error('No valid runouts');
  return { approximate: board.length < 3, rows: eligible.map((p,i) => ({
    id:p.id, equity:100*shares[i]/trials, leadOuts:leadOuts[i], tieOuts:tieOuts[i],
    status: board.length < 3 || board.length === 5 ? undefined
      : wins[i] === 0 ? ties[i] === 0 ? 'drawing-dead' : 'tie-only'
      : board.length === 3 && currentlyBehind[i] && leadOuts[i].length === 0 ? 'runner-runner' : undefined,
  })) };
}
