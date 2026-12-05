import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// NEW disposable TEST tournament only. This regression deliberately fails on the
// old policy, which allocates the quota while creating an unpaid registration.
// The harness provides actual Auth actors, real server-role RPC and an independent
// SQL observer. It must never rewrite old quotes or financial history.
export async function pendingRegistrationMustNotAllocateFreeRake({rpc,sql,users,club,observe}) {
 const tour=randomUUID();
 sql(`INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
 VALUES('${tour}','${club}','Free Rake Settlement TEST','registering','registering',clock_timestamp()+interval '1 day',100000,10000,2500,true,20,0);
 INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES('${club}',true);`);
 const before=Number(sql(`SELECT free_rake_used FROM public.tournaments WHERE id='${tour}'`));
 const response=await rpc(users.server,'cashier_create_app_registration_v1',{p_tournament_id:tour,p_player_id:users.foreign.id});
 assert.equal(response.status,200,JSON.stringify(response.data));assert.equal(response.data.ok,true);
 const state=JSON.parse(sql(`SELECT jsonb_build_object('quotaUsed',t.free_rake_used,'pendingRows',(SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=t.id AND status='pending'),'buyinMovements',(SELECT count(*) FROM public.cashier_buyin_movements WHERE tournament_id=t.id AND purpose='buyin'),'usedFreeRake',r.used_free_rake,'status',r.status) FROM public.tournaments t JOIN public.tournament_registrations r ON r.id='${response.data.registration_id}' WHERE t.id='${tour}'`));
 observe({tour,before,after:state,scope:'Actual server-role registration core on a fresh synthetic tournament. Not Edge Auth, buy-in/payment or migration-transition proof.'});
 assert.equal(state.buyinMovements,0);assert.equal(state.pendingRows,1);assert.equal(state.status,'pending');
 assert.equal(state.quotaUsed,before,'Unpaid pending registration must not allocate free-rake quota');
 assert.equal(state.usedFreeRake,false,'Pending registration must not claim a finalized waiver');
 return {status:'PASS',...state};
}
