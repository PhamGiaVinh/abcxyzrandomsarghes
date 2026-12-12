import type { Card } from '@/components/shared/CardSlotPicker';
const RANK_VAL: Record<string, number> = {
  "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
  T: 10, J: 11, Q: 12, K: 13, A: 14,
};

/* ---------------- Hand evaluator ---------------- */
function kCombinations(n: number, k: number): number[][] {
  const res: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) { res.push(cur.slice()); return; }
    for (let i = start; i < n; i++) { cur.push(i); rec(i + 1); cur.pop(); }
  };
  rec(0);
  return res;
}

function evaluate5(cards: Card[]): number {
  const ranks = cards.map((c) => RANK_VAL[c[0]]).sort((a, b) => b - a);
  const suits = cards.map((c) => c[1]);
  const counts: Record<number, number> = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts)
    .map(([r, c]) => ({ r: +r, c }))
    .sort((a, b) => (b.c - a.c) || (b.r - a.r));
  const isFlush = suits.every((s) => s === suits[0]);
  const uniq = Array.from(new Set(ranks));
  let isStraight = false;
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) { isStraight = true; straightHigh = uniq[0]; }
    else if (uniq[0] === 14 && uniq[1] === 5 && uniq[2] === 4 && uniq[3] === 3 && uniq[4] === 2) {
      isStraight = true; straightHigh = 5;
    }
  }
  const tiebreak = (arr: number[]) => arr.reduce((acc, v) => acc * 15 + v, 0);
  if (isStraight && isFlush) return 8e10 + straightHigh;
  if (groups[0].c === 4) return 7e10 + groups[0].r * 15 + groups[1].r;
  if (groups[0].c === 3 && groups[1].c === 2) return 6e10 + groups[0].r * 15 + groups[1].r;
  if (isFlush) return 5e10 + tiebreak(ranks);
  if (isStraight) return 4e10 + straightHigh;
  if (groups[0].c === 3) return 3e10 + groups[0].r * 225 + tiebreak(groups.slice(1).map((g) => g.r));
  if (groups[0].c === 2 && groups[1].c === 2) {
    const high = Math.max(groups[0].r, groups[1].r);
    const low = Math.min(groups[0].r, groups[1].r);
    return 2e10 + high * 225 + low * 15 + groups[2].r;
  }
  if (groups[0].c === 2) return 1e10 + groups[0].r * 3375 + tiebreak(groups.slice(1).map((g) => g.r));
  return tiebreak(ranks);
}

export function evaluate7(cards: readonly Card[]): number {
  let best = 0;
  const combos = kCombinations(cards.length, 5);
  for (const c of combos) {
    const v = evaluate5(c.map((i) => cards[i]));
    if (v > best) best = v;
  }
  return best;
}

