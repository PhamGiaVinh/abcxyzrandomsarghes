import {describe,it,expect,vi} from 'vitest';
import {parseTournamentHand,readTournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',hand='33333333-3333-4333-8333-333333333333';
const state=()=>({config:{handId:hand,tableId:table,handNo:19,buttonSeat:3,sb:'100',bb:'200',schemaVersion:1},street:'preflop',board:[],seats:[{seat:3,playerId:actor,startingStack:'20000',stack:'19900',committed:'100',totalCommitted:'100',status:'active',hasActedThisRound:false,canRaise:true}],buttonSeat:3,toAct:3,currentBet:'200',lastFullRaiseSize:'200',aggressor:null,pot:'300',sidePots:[],status:'betting'});
const context=()=>({version:1,mode:'tournament',actorId:actor,tableId:table,table:{id:table,name:null,tableNumber:91,tournamentTableId:table,maxSeats:9,sb:'100',bb:'200',status:'open',clubId:hand},tournament:{version:1,tableId:table,tournamentId:hand,phase:'paused',runtimeEpoch:'1',tableEpoch:'1',roundNo:null,handId:null,memberState:null,operator:true,lease:null,entry:null},clock:{status:'unavailable'}});
const fixture=(reply:unknown)=>{
 const rpc=vi.fn(()=>({abortSignal:()=>Promise.resolve(reply)}));const from=vi.fn(()=>{throw Error('GENERIC_SEAT_RAIL_MUST_NOT_BE_READ');});return {client:{rpc,from} as unknown as Parameters<typeof readTournamentFrame>[0],rpc,from};
};
const frame=()=>({version:1,actorId:actor,tableId:table,context:context(),hand:null,cards:null,seats:[]});
describe('controlled public frame',()=>{
 it('uses one canonical server frame RPC and never generic occupancy rails',async()=>{const f=fixture({data:frame(),error:null});const r=await readTournamentFrame(f.client,table,actor,new AbortController().signal);expect(r.seats).toEqual([]);expect(f.rpc).toHaveBeenCalledWith('op_tournament_table_frame_v1',{p_table_id:table,p_expected_actor_id:actor});expect(f.from).not.toHaveBeenCalled();});
 it('keeps a failed canonical read as an error, not verified empty seats',async()=>{const f=fixture({data:null,error:{code:'PGRST000'}});await expect(readTournamentFrame(f.client,table,actor,new AbortController().signal)).rejects.toMatchObject({code:'PGRST000'});});
 it('refuses actor/table/epoch inconsistencies, busted occupancy and numeric chips',async()=>{
  const v=frame();for(const patch of [{actorId:hand},{tableId:hand},{context:{...context(),actorId:hand}},{context:{...context(),table:{...context().table,id:hand}}},{seats:[{seat_no:3,user_id:actor,stack:'0',status:'sitting',entryStatus:'busted',displayName:null}]},{seats:[{seat_no:3,user_id:actor,stack:9007199254740992,status:'sitting',entryStatus:'seated',displayName:null}]}]){const f=fixture({data:{...v,...patch},error:null});await expect(readTournamentFrame(f.client,table,actor,new AbortController().signal)).rejects.toThrow();}
 });
 it('keeps a canonical seated all-in with zero chips',async()=>{const f=fixture({data:{...frame(),seats:[{seat_no:3,user_id:actor,stack:'0',status:'allin',entryStatus:'seated',displayName:'TEST Player'}]},error:null});expect((await readTournamentFrame(f.client,table,actor,new AbortController().signal)).seats[0].stack).toBe('0');});
 it('binds the hand to its exact row and table and strips private overlays',()=>{const s={...state(),myHoleCards:['Ah','Td'],holes:{3:['Ah','Td']}};const r=parseTournamentHand({id:hand,hand_no:'19',state_version:2,state:s},table,9);expect(r.wire.config.tableId).toBe(table);expect(r.wire).not.toHaveProperty('holes');expect(r.wire).not.toHaveProperty('myHoleCards');expect(r.stateVersion).toBe(2);});
 it('refuses stale/mismatched or malformed public frames',()=>{const row={id:hand,hand_no:'19',state_version:2,state:state()};for(const patch of [{id:table},{hand_no:'20'},{state_version:-1},{state:{...state(),config:{...state().config,tableId:hand}}},{state:{...state(),seats:[...state().seats,...state().seats]}},{state:{...state(),pot:300}}])expect(()=>parseTournamentHand({...row,...patch},table,9)).toThrow();});
 it('rejects malformed metadata before reading public rails',async()=>{
  const context={mode:'tournament'};const request={eq:()=>request,in:()=>request,order:()=>request,limit:()=>request,maybeSingle:()=>request,abortSignal:()=>Promise.resolve({data:null,error:{code:'PGRST000'}})};
  const client={rpc:()=>({abortSignal:()=>Promise.resolve({data:context,error:null})}),from:vi.fn(()=>({select:()=>request}))};
  // The malformed context must fail closed before any public rail is used.
  await expect(readTournamentFrame(client as unknown as Parameters<typeof readTournamentFrame>[0],table,actor,new AbortController().signal)).rejects.toThrow();expect(client.from).not.toHaveBeenCalled();
 });
});
