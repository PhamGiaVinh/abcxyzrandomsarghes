import {describe,it,expect,vi} from 'vitest';
import {makeDeck} from '@engine/index.ts';
import {buildTournamentHand,type TournamentStartContext} from '../../supabase/functions/_shared/pokerRuntime/tournamentHand.ts';
import {serializeAuthoritative} from '../../supabase/functions/_shared/pokerAdapter/serialize.ts';
import {handleTournamentAction} from '../../supabase/functions/_shared/pokerRuntime/tournamentActions.ts';
import type {AdminClient} from '../../supabase/functions/_shared/pokerRuntime/dealNextHand.ts';

describe('controlled legal-menu snapshot',()=>{
 it('rejects a changed login before any action or receipt lookup',async()=>{
  const client={rpc:vi.fn(),from:vi.fn()} as AdminClient;
  for(const op of ['tournament_submit_action','get_tournament_action_receipt'] as const){
   const reply=await handleTournamentAction(client,client,'second',{
    op,expectedActorId:'first',handId:'hand',expectedStateVersion:1,seat:1,type:'fold',
    idempotencyKey:'same-intent',tournament:{tableId:'table',entryId:'entry',entryEpoch:'1',
     runtimeEpoch:'1',tableEpoch:'1',roundNo:'1',leaseEpoch:'1'},
   },(data,status)=>Response.json(data,{status}),vi.fn());
   expect(reply.status).toBe(403);
   expect(await reply.json()).toMatchObject({code:'actor_context_changed'});
  }
  expect(client.rpc).not.toHaveBeenCalled();
  expect(client.from).not.toHaveBeenCalled();
 });
 it('identifies the exact server hand/version without returning private engine state',async()=>{
  const level={level:1,smallBlind:'50',bigBlind:'100',ante:'0',durationSeconds:1200,isBreak:false};
  const context:TournamentStartContext={status:'ready',expectedHandNo:'1',authority:{tableId:'table',actorId:'floor',sessionId:'session',runtimeEpoch:'1',tableEpoch:'1',leaseEpoch:'1',roundNo:'1'},rules:{version:'online-tournament-rules-v1',engineVersion:'ge-1.7',buttonPolicy:'dead-button-v1',anteMode:'big-blind',shortStackPriority:'blinds_first',maxSeats:9,levels:[level]},level,seats:[1,2].map(seat=>({entryId:'entry'+seat,entryEpoch:'1',playerId:'player'+seat,seat,stack:'1000'})),previousHand:null};
  const built=buildTournamentHand(context,'hand',makeDeck()),wire=serializeAuthoritative(built.state);
  const rpc=vi.fn(async()=>({data:{outcome:'ok',state:wire.stateJson,live_deck:wire.liveDeck,holes:wire.holes,state_version:7},error:null}));
  const admin={rpc,from:vi.fn(()=>{throw Error('UNEXPECTED_GENERIC_READ');})} as AdminClient;
  const reply=await handleTournamentAction(admin,admin,'player1',{op:'tournament_legal_actions',expectedActorId:'player1',handId:'hand',tournament:{tableId:'table',entryId:'entry1',entryEpoch:'1',runtimeEpoch:'1',tableEpoch:'1',roundNo:'1',leaseEpoch:'1'}},(data,status=200)=>new Response(JSON.stringify(data),{status}),vi.fn());
  expect(reply.status).toBe(200);const body=await reply.json();
  expect(body).toMatchObject({ok:true,handId:'hand',stateVersion:7,mySeat:1,legal:{seat:1}});
  expect(Object.keys(body).sort()).toEqual(['handId','legal','mySeat','ok','stateVersion']);
  expect(JSON.stringify(body)).not.toMatch(/holes|live_deck|boardFuture|myHoleCards|cards/);
  expect(rpc).toHaveBeenCalledTimes(1);
 });
});
