import {previewRepair,type RepairEdit,type RepairInput} from "./repairPreview.ts";
import {isBettingRoundComplete,reduceHandAtStreet} from "./handState.ts";
import {STREET_ORDER} from "./types.ts";

// An invalid edited action is never an instruction to delete subsequent actions.
// Only permit an explicit cut at the first incompatible continuation.
export function planActionRepair(input:RepairInput,edit:RepairEdit) {
  if(input.shown.length || !input.actions.length)return null;
  if(edit.button!==undefined||edit.stacks){
    if(Object.keys(edit).some(k=>!["button","stacks"].includes(k)))return null;
    const button=edit.button??input.button;
    const seeds=input.seeds.map(p=>({...p,starting_stack:edit.stacks?.[p.player_id]??p.starting_stack}))
      .sort((a,b)=>a.seat_number-b.seat_number);
    if(seeds.some(p=>!Number.isSafeInteger(p.starting_stack)||p.starting_stack<=0||p.starting_stack>2147483647)||
      seeds.reduce((s,p)=>s+p.starting_stack,0)!==input.seeds.reduce((s,p)=>s+p.starting_stack,0))return null;
    const positions=previewRepair(input,{button});
    const sb=seeds.find(p=>p.seat_number===positions.sb);
    const bb=seeds.find(p=>p.seat_number===positions.bb);
    if(!bb||!Number.isInteger(button)||button<1||button>10||(!sb&&button!==input.button))return null;
    if(button!==input.button&&seeds.length===2&&!seeds.some(p=>p.seat_number===button))return null;
    const posts=input.actions.filter(a=>a.action_type.startsWith("post_"));
    if(posts.some((a,i)=>input.actions[i]!==a)||posts.filter(a=>a.action_type==="post_bb").length!==1||
      posts.filter(a=>a.action_type==="post_sb").length!==Number(!!sb))return null;
    const amounts=posts.map(a=>a.action_amount);
    const paidBB=amounts[posts.findIndex(a=>a.action_type==="post_bb")];
    if(!input.bigBlind||paidBB!==input.bigBlind||bb.starting_stack<paidBB)return null;
    if(input.bigBlindAnte&&posts.filter(a=>a.action_type==="post_ante").length!==1)return null;
    if(posts.some(a=>a.action_type==="post_ante"&&(!input.bigBlindAnte||a.action_amount!==paidBB||bb.starting_stack<2*paidBB)))return null;
    if(sb&&posts.find(a=>a.action_type==="post_sb")?.action_amount!==input.smallBlind)return null;
    const forced=posts.map(a=>({...a,player_id:a.action_type==="post_sb"?sb!.player_id:bb.player_id}));
    const actions=[...forced,...input.actions.slice(posts.length)];
    const rebuilt={...input,button,seeds,actions,sb:positions.sb,bb:positions.bb};
    const result=previewRepair(rebuilt,{});
    if(result.accepted<posts.length)return null;
    const accepted=result.accepted;
    const cut=actions[accepted]?.action_order??null;
    const cap=[0,0,0,1,2,3][input.board.length];
    let boundary=cap;
    for(let i=0;i<cap;i++){
      const prefix=actions.slice(0,accepted).filter(a=>STREET_ORDER.indexOf(a.street)<=i);
      if(!isBettingRoundComplete(reduceHandAtStreet(seeds,prefix,button,STREET_ORDER[i]))){boundary=i;break}
    }
    const board=input.board.slice(0,[0,3,4,5][boundary]);
    const valid=previewRepair({...rebuilt,board,actions:actions.slice(0,accepted)},{});
    if(!("pots" in valid))return null;
    return {order:null,type:null,amount:null,board,cut,dropped:actions.length-accepted,next:valid.next??null,total:valid.pots.totalCommitted,
      setup:{button,sb:positions.sb,bb:positions.bb,seeds,posts:forced.map(a=>({n:a.action_order,player:a.player_id}))}};
  }
  if(input.shown.length || Object.keys(edit).some(k=>!["amounts","types"].includes(k)))return null;
  const changes=new Set([...Object.keys(edit.amounts??{}),...Object.keys(edit.types??{})]);
  const edited=input.actions.filter(a=>changes.has(String(a.action_order)));
  if(edited.length!==changes.size||edited.some(a=>a.action_type.startsWith("post_")))return null;
  const updates=edited.map(a=>({
    order:a.action_order,
    type:edit.types?.[a.action_order]??a.action_type,
    amount:edit.amounts?.[a.action_order]??a.action_amount,
  })).filter((row,i)=>row.type!==edited[i].action_type||row.amount!==edited[i].action_amount);
  if(!updates.length)return null;
  const {order,type,amount}=updates[0];
  const before=input.actions.find(a=>a.action_order===order)!;
  const last=input.actions.findIndex(a=>a.action_order===updates[updates.length-1].order);
  const result=previewRepair(input,edit);
  if(result.accepted<=last)return null;
  let count=result.accepted;
  const cap=[0,0,0,1,2,3][input.board.length];
  if(cap==null)return null;
  let boundary=cap;
  const rows=input.actions.slice(0,count).map(a=>({...a,
    action_type:edit.types?.[a.action_order]??a.action_type,
    action_amount:edit.amounts?.[a.action_order]??a.action_amount,
  }));
  for(let i=STREET_ORDER.indexOf(before.street);i<cap;i++){
    const prefix=rows.filter(a=>STREET_ORDER.indexOf(a.street)<=i);
    const state=reduceHandAtStreet(input.seeds,prefix,input.button,STREET_ORDER[i]);
    if(state.players.filter(player=>!player.is_folded).length<2 || !isBettingRoundComplete(state)){
      boundary=i;count=prefix.length;break;
    }
  }
  const board=input.board.slice(0,[0,3,4,5][boundary]);
  if(count<=last)return null;
  const prefix={...input,board,actions:input.actions.slice(0,count)};
  const final=previewRepair(prefix,edit);
  if(!("pots" in final))return null;
  return {order,type,amount,...(updates.length>1?{changes:updates}:{}),board,cut:input.actions[count]?.action_order??null,
    dropped:input.actions.length-count,next:final.next??null,total:final.pots.totalCommitted};
}
