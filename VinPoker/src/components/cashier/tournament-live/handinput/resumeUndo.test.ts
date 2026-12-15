import { expect, it } from "vitest";
import { resumeUndo } from "./resumeUndo";
const seed = {
  player_id: "a",
  starting_stack: 100,
  current_stack: 100,
  current_bet: 0,
  total_bet: 0,
  is_all_in: false,
  is_folded: false,
};
const fold = {
  id: "x",
  action_type: "fold",
  player_id: "a",
  action_order: 5,
  action_amount: 0,
  street: "flop",
};
it("recovers only same street voluntary actions, even across order gaps", () => {
  const rows = [{
    ...fold,
    id: "y",
    action_order: 2,
    action_type: "post_bb",
    action_amount: 10,
    street: "preflop",
  }, fold];
  const snaps = resumeUndo([seed], rows, 3);
  expect(snaps).toHaveLength(1);
  expect(snaps[0]).toMatchObject({
    expectedId: "x",
    nextActionOrder: 5,
    players: [{ current_bet: 0, current_stack: 90, is_folded: false }],
  });
  expect(resumeUndo([seed], rows, 4)).toEqual(snaps);
  expect(resumeUndo([seed], rows, 0)).toEqual([]);
  const history = [...rows, {...fold,id:"z",action_type:"check",action_order:6,street:"turn"}];
  expect(resumeUndo([seed], history, 4).map(s=>s.currentStreet)).toEqual(["flop","turn"]);
});
it("requires unambiguous player and event identity", () => {
  expect(resumeUndo([seed], [fold, fold], 3)).toEqual([]);
  expect(resumeUndo([seed], [{ ...fold, player_id: "missing" }], 3)).toEqual([]);
});
