import {parseVoiceCommand} from "./parser";
import {normalizeTrackerVoiceTranscript as normalize} from "./transcriptHardener";
import {validateAction} from "../../../supabase/functions/_shared/trackerEngine/validateAction";
import type {RepairEdit, RepairInput} from "../../../supabase/functions/_shared/trackerEngine/repairPreview";

export type StreetEdit={street:string;seat:number;type:"fold"|"check"|"call"|"all_in"|"raise"|"bet";total?:number};

export function readStreetEdit(text:string):StreetEdit|null {
  const m=normalize(text).match(/^sua (pre[ -]?flop|flop|turn|river) (.+)$/);
  if(!m)return null;
  const cmd=parseVoiceCommand(m[2].replace(/^(?=\d+ )/,"seat "),{spokenAmountUnit:1,amountUnitConfirmed:true});
  if(!cmd?.spokenSeatNumber || cmd.riskTier!=="EXACT" || cmd.requiresConfirmation || cmd.amount?.ambiguous)return null;
  const type=cmd.kind==="bet_to"?"bet":cmd.kind==="raise_to"?"raise":cmd.kind;
  if(type==="call_floor"||type==="report_wrong_action")return null;
  return {type,street:m[1].replace(/[ -]/g,""),seat:cmd.spokenSeatNumber,total:cmd.amount?.value??undefined};
}

export function draftAction(input:RepairInput, cmd:StreetEdit, order:number):RepairEdit|null {
  const i=input.actions.findIndex(a=>a.action_order===order);
  const row=input.actions[i];
  if(!row || row.street!==cmd.street || row.action_type.startsWith("post_")
    || !input.seeds.some(s=>s.player_id===row.player_id && s.seat_number===cmd.seat))return null;
  const prior=input.actions.slice(0,i);
  const paid=prior.filter(a=>a.street===row.street && a.player_id===row.player_id && a.action_type!=="post_ante")
    .reduce((n,a)=>n+a.action_amount,0);
  const amount=cmd.type==="raise"||cmd.type==="bet"?(cmd.total??0)-paid:0;
  const check=validateAction(input.seeds,prior,input.button,{...row,action_type:cmd.type,action_amount:amount},{enforceTurnOrder:true});
  if(!check.valid || (cmd.total!=null && cmd.total!==paid+check.normalizedAmount))return null;
  return {types:{[order]:cmd.type},amounts:{[order]:check.normalizedAmount}};
}
