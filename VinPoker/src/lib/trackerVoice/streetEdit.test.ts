import {expect,it} from "vitest";
import {readStreetEdit, draftAction} from "./streetEdit";
import type {RepairInput} from "../../../supabase/functions/_shared/trackerEngine/repairPreview";
const input:RepairInput={
  button:5,sb:7,bb:8,board:[],shown:[],
  seeds:[4,5,7,8].map(n=>({player_id:"p"+n,seat_number:n,starting_stack:30000})),
  actions:([ [7,"post_sb",100],[8,"post_bb",200],[4,"raise",400],[5,"fold",0],[7,"call",300] ] as const)
    .map(([n,action_type,action_amount],i)=>({player_id:"p"+n,action_type,action_amount,street:"preflop",action_order:i+1})),
};
it("corrects G5 without moving the command to G8 or editing G7",()=>{
  const cmd=readStreetEdit("Sửa preflop, seat 5 call.")!;
  expect(cmd).toMatchObject({seat:5,street:"preflop",type:"call"});
  expect(draftAction(input,cmd,4)).toEqual({types:{4:"call"},amounts:{4:400}});
  expect(draftAction(input,cmd,5)).toBeNull();
  expect(draftAction(input,{...cmd,street:"turn"},4)).toBeNull();
  expect(draftAction(input,{...cmd,total:500},4)).toBeNull();
});
it("keeps unrelated commands out of edits",()=>{
  expect(readStreetEdit("seat 5 call")).toBeNull();
  expect(readStreetEdit("sửa flop call")).toBeNull();
  expect(readStreetEdit("sửa river ghế năm raise 1.600")).toMatchObject({seat:5,total:1600,type:"raise"});
});
