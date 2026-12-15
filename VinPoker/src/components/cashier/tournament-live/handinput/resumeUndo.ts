import { deriveResumeStreet, replayActions, type ResumeActionRow, type ResumePlayer } from "./resumeHand";

// A street boundary also has a board write. It must be crossed via street rollback.
export function resumeUndo<T extends ResumePlayer>(
  base: T[],
  rows: (ResumeActionRow & { id?: string })[],
  boardCount: number,
) {
  if (![0,3,4,5].includes(boardCount)) return [];
  const sequence = ["preflop","flop","turn","river"];
  const ceiling = sequence.indexOf(deriveResumeStreet([], boardCount));
  const streets = rows.map(row => sequence.indexOf(row.street ?? ""));
  if (streets.some((s,i)=>s<0 || s>ceiling || (i>0 && s<streets[i-1]))) return [];
  const ids = new Set(base.map((p) => p.player_id));
  if (
    ids.size !== base.length || new Set(rows.map((a) => a.id)).size !== rows.length ||
    rows.some((a, i) =>
      !a.id || !ids.has(a.player_id) || !Number.isSafeInteger(a.action_order) ||
      (i > 0 && rows[i - 1].action_order >= a.action_order)
    )
  ) return [];
  const snapshots = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const street = deriveResumeStreet([row],0);
    if (
      row.street !== street || !["call", "raise", "bet", "fold", "check", "all_in"].includes(row.action_type)
    ) break;
    const players = replayActions(base, rows.slice(0, i));
    if (rows[i - 1]?.street !== street) {
      players.forEach((p) => {
        p.current_bet = 0;
      });
    }
    snapshots.unshift({
      players,
      currentStreet: street,
      nextActionOrder: row.action_order,
      expectedId: row.id,
      index: i,
    });
  }
  return snapshots;
}
