import { validateAction } from "./validateAction.ts";
import { nextToActAtStreet, reduceHandAtStreet } from "./handState.ts";
import { computePotBreakdown, contributionsFromActions } from "./potEngine.ts";
import type { ActionRow, PlayerSeed, Street } from "./types.ts";

// Diagnostic only. Never use a browser preview as evidence to commit a correction.
export interface RepairInput {
  seeds: PlayerSeed[];
  actions: ActionRow[];
  button: number;
  board: string[];
  shown: string[];
  sb?: number | null;
  bb?: number;
  bigBlindAnte?: boolean;
  smallBlind?:number;
  bigBlind?:number;
}
export interface RepairEdit {
  stacks?: Record<string, number>;
  amounts?: Record<number, number>;
  button?: number;
  board?: string[];
  types?: Record<number, ActionRow["action_type"]>;
}
type Conflict = { message: string; order?: number; expected?: number; delta?: number };
export function previewRepair(input: RepairInput, edit: RepairEdit) {
  const button = edit.button ?? input.button;
  const board = edit.board ?? input.board;
  const cards = [...board, ...input.shown];
  const seeds = input.seeds.map((p) => ({
    ...p,
    starting_stack: edit.stacks?.[p.player_id] ?? p.starting_stack,
  }));
  const ring = seeds.map((p) => p.seat_number).sort((a, b) => a - b);
  const after = [...ring.filter((n) => n > button), ...ring.filter((n) => n <= button)];
  const sb = button === input.button && input.sb !== undefined
    ? input.sb
    : ring.length === 2 && ring.includes(button)
    ? button
    : after[0];
  const bb = button === input.button && input.bb != null ? input.bb : sb === button ? after[0] : after[1];
  const bbId = seeds.find((p) => p.seat_number === bb)?.player_id;
  const kept: ActionRow[] = [];
  const fail = (conflict: Conflict) => ({ conflict, accepted: kept.length, sb, bb });
  if (
    !Number.isInteger(button) || button < 1 || button > 10 || ring.length < 2 ||
    new Set(ring).size !== ring.length ||
    new Set(seeds.map((p) => p.player_id)).size !== seeds.length ||
    seeds.some((p) => !Number.isSafeInteger(p.starting_stack) || p.starting_stack <= 0)
  ) {
    return fail({ message: "Kiểm tra lại ghế, BU và stack đầu ván." });
  }
  const delta = seeds.reduce((sum, p, i) => sum + p.starting_stack - input.seeds[i].starting_stack, 0);
  if (delta !== 0) return fail({ message: "Chênh lệch tổng chip. Đối chiếu lại các ghế.", delta });
  if (
    board.length !== input.board.length || ![0, 3, 4, 5].includes(board.length) ||
    cards.some((c) => !/^([2-9TJQKA])[shdc]$/.test(c)) || new Set(cards).size !== cards.length
  ) {
    return fail({ message: "Bài bị trùng hoặc sai định dạng." });
  }
  for (const a of input.actions) {
    const order = a.action_order;
    const type = edit.types?.[order] ?? a.action_type;
    const amount = edit.amounts?.[order] ?? a.action_amount;
    const seat = seeds.find((p) => p.player_id === a.player_id)?.seat_number;
    if (
      !["bet", "raise", "all_in", "call", "check", "fold", "post_sb", "post_bb", "post_ante"].includes(
        type,
      ) || !seat || order <= (kept[kept.length - 1]?.action_order ?? -1) || !Number.isSafeInteger(amount) ||
      amount < 0 ||
      ((type.startsWith("post_") || a.action_type.startsWith("post_")) &&
        (type !== a.action_type || amount !== a.action_amount))
    ) {
      return fail({ order, message: "Kiểm tra thứ tự, người chơi và số chip." });
    }
    if (
      (type === "post_sb" && seat !== sb) || (type === "post_bb" && seat !== bb) ||
      (type === "post_ante" && input.bigBlindAnte && seat !== bb)
    ) {
      return fail({ order, message: "Vị trí blind đã đổi. Kiểm tra lại người đóng chip." });
    }
    const candidate = { ...a, action_amount: amount, action_type: type };
    const result = validateAction(seeds, kept, button, candidate, { enforceTurnOrder: true });
    if (!result.valid) return fail({ order, message: result.message });
    if (amount !== result.normalizedAmount) {
      return fail({ order, message: "Xác nhận lại số chip thực tế.", expected: result.normalizedAmount });
    }
    kept.push(candidate);
  }
  const street: Street = board.length === 5
    ? "river"
    : board.length === 4
    ? "turn"
    : board.length === 3
    ? "flop"
    : "preflop";
  return {
    accepted: kept.length,
    sb,
    bb,
    conflict: null,
    players: reduceHandAtStreet(seeds, kept, button, street).players,
    next: nextToActAtStreet(seeds, kept, button, street),
    pots: computePotBreakdown(contributionsFromActions(kept, input.bigBlindAnte ? bbId : undefined)),
  };
}
