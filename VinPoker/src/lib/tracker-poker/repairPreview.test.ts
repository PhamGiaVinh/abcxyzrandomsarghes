import { expect, it } from "vitest";
import {
  previewRepair,
  type RepairInput,
} from "../../../supabase/functions/_shared/trackerEngine/repairPreview";
const seeds = ["a", "b", "c"].map((player_id, i) => ({
  player_id,
  seat_number: i + 1,
  starting_stack: 3000,
}));
const input: RepairInput = {
  seeds,
  button: 1,
  board: [],
  shown: [],
  actions: [
    { action_type: "post_sb", player_id: "b", action_amount: 50 },
    { action_type: "post_bb", player_id: "c", action_amount: 100 },
    { action_type: "raise", player_id: "a", action_amount: 500 },
    { action_type: "call", player_id: "b", action_amount: 450 },
  ].map((a, i) => ({ ...a, action_order: i + 1, street: "preflop" })) as RepairInput["actions"],
};
it("keeps the original and stops before changing a later call", () => {
  expect(previewRepair(input, {})).toMatchObject({ accepted: 4, next: "c", pots: { totalCommitted: 1100 } });
  expect(previewRepair(input, { amounts: { 3: 600 } })).toMatchObject({
    accepted: 3,
    conflict: { order: 4, expected: 550 },
  });
  expect(input.actions[2].action_amount).toBe(500);
});
it("blocks a duplicated card, chip discrepancy and wrong blind", () => {
  expect(
    previewRepair({ ...input, board: ["As", "2d", "3c"], shown: ["Ks"] }, { board: ["Ks", "2d", "3c"] })
      .conflict,
  ).toBeTruthy();
  expect(previewRepair(input, { stacks: { a: 3300 } }).conflict).toMatchObject({ delta: 300 });
  expect(previewRepair(input, { button: 2 }).conflict).toMatchObject({ order: 1 });
});

it("rejects changes to mandatory posts and invalid physical seats", () => {
  expect(previewRepair(input, { amounts: { 1: 100 } }).conflict).toMatchObject({ order: 1 });
  expect(previewRepair(input, { button: 11 }).conflict).toBeTruthy();
});

import {planActionRepair} from "../../../supabase/functions/_shared/trackerEngine/planActionRepair";
it("requires a valid single edit and stops at the first changed call",()=>{
 expect(planActionRepair(input,{amounts:{3:600}})).toMatchObject({cut:4,dropped:1,total:750,next:"b"});
 expect(planActionRepair(input,{amounts:{4:5}})).toBeNull();
 expect(planActionRepair(input,{amounts:{2:1}})).toBeNull();
 expect(planActionRepair({...input,shown:["Ks"]},{amounts:{3:600}})).toBeNull();
});

it("reassigns the forced posts and requires input at the first changed actor",()=>{
 const h={...input,bigBlind:100,smallBlind:50};
 expect(planActionRepair(h,{button:2})).toMatchObject({setup:{sb:3,bb:1},cut:3,next:"b"});
 expect(planActionRepair(h,{stacks:{a:3100,b:2900}})).toMatchObject({cut:null,total:1100});
 expect(planActionRepair(h,{stacks:{a:3100}})).toBeNull();
});
