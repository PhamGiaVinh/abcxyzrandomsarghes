import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";

// Runs after the native-off rehearsal has rolled back. No Telegram, pg_net or production data.
export async function agendaRace(context) {
  const {sql}=context;
  const [club,other,owner,staff,second]=Array.from({length:5},()=>randomUUID());
  const uuid=()=>randomUUID();
  const actor=id=>`SET request.jwt.claim.sub='${id}'; SET request.jwt.claims='{"role":"authenticated","sub":"${id}"}'; SET ROLE authenticated; `;
  const read=(as,query)=>JSON.parse(sql(actor(as)+"SELECT "+query+";"));
  const denied=(as,query,reason)=>assert.throws(()=>read(as,query),reason);
  const state=id=>`public.assistant_tour_agenda('${id}')`;
  const when=new Date(Date.now()+86400000).toISOString();
  const until=new Date(Date.now()+3600000).toISOString();
  const row={club_id:club,name:"Day 1 TEST",start_time:when,buy_in:100000,starting_stack:20000,game_type:"nlh",location:null};
  const rows=[row,{...row,name:"Side TEST",game_type:"plo",buy_in:0}];
  const draft=(rev,id,body=rows,expiry=until)=>`public.assistant_propose_agenda('${club}',${rev},'${id}','${JSON.stringify(body)}','${expiry}')`;
  const action=(id,rev,decision)=>`public.assistant_decide_agenda('${club}','${id}',${rev},'${decision}')`;
  const count=()=>Number(sql("SELECT count(*) FROM public.tournaments"));
  sql(`DO $$ BEGIN
    IF current_database()<>'vinpoker_ops_ai_archive' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
       OR inet_server_port()<>56483 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
       OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local archive required'; END IF;
    END $$;
    CREATE SCHEMA vault;
    CREATE VIEW vault.decrypted_secrets AS SELECT NULL::text AS name,NULL::text AS decrypted_secret WHERE false;
    CREATE SCHEMA IF NOT EXISTS net;
    CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}',params jsonb DEFAULT '{}',headers jsonb DEFAULT '{}',timeout_milliseconds integer DEFAULT 1000)
     RETURNS bigint LANGUAGE sql AS 'SELECT 1::bigint';
    INSERT INTO auth.users(id) VALUES('${owner}'),('${staff}'),('${second}');
    INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES('${club}','${owner}','Agenda TEST','TEST','approved'),
      ('${other}','${second}','Agenda TEST','TEST','approved');
    INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES('${club}','${staff}');
    INSERT INTO public.club_settings(club_id) VALUES('${club}'),('${other}') ON CONFLICT(club_id) DO NOTHING;`);
  denied(staff,state(club),/agenda unavailable/);
  sql(`INSERT INTO public.assistant_agenda_clubs(club_id) VALUES('${club}'),('${other}')`);
  assert.equal(read(second,state(other)).revision,0);
  denied(second,state(club),/agenda unavailable/);
  if (context.agendaBrowser) {
    // Same identity adapter as archived-owner.pg17.sql for the disposable archive.
    sql(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $auth$
      SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
        nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
    $auth$;`);
    const {httpFixture}=await import("./http-fixture.mjs");
    const {default:run}=await import("./agenda-route.local.cjs");
    const result=await httpFixture({...context,archivedOwner:true,agendaBrowser:async rpc=>{
      const foreign=await rpc(second,"assistant_tour_agenda",{p_club:club});
      assert.equal(foreign.status,403);
      const draft=await run({club,other,staff,owner,rpc});
      assert.equal((await rpc(staff,"assistant_decide_agenda",{
        p_club:club,p_id:draft.id,p_revision:1,p_action:"approve",
      })).status,403);
      return draft;
    }});
    assert.equal(count(),1);
    assert.equal(read(second,state(other)).revision,0);
    const final=read(owner,state(club));
    assert.equal(final.actor,staff);
    assert.equal(final.reviewer,owner);
    assert.equal(final.revision,1);
    assert.equal(final.decision,"approve");
    assert.equal(final.id,result.id);
    assert.deepEqual(final.receipt,result.receipt);
    assert.equal(sql("SELECT count(*) FROM public.assistant_agenda_publications").trim(),"1");
    assert.equal(sql("SELECT count(*) FROM public.assistant_agenda_reviews").trim(),"1");
    const native=JSON.parse(sql("SELECT json_build_object('id',id,'club',club_id,'name',name,'start',start_time,'buy',buy_in) FROM public.tournaments"));
    assert.equal(native.id,final.receipt.tournaments[0].tournament_id);
    assert.equal(native.club,club);
    assert.equal(native.name,"Weekend Deepstack TEST");
    assert.equal(native.buy,1500000);
    assert.equal(new Date(native.start).toISOString(),"2032-03-30T13:00:00.000Z");
    assert.deepEqual(read(owner,action(final.id,1,"publish")).receipt,final.receipt);
    assert.equal(count(),1);
    sql("\\i supabase/pending-migrations/ROLLBACK_20270130000037_assistant_tour_agenda.sql");
    denied(owner,action(final.id,1,"publish"),/permission denied/);
    assert.deepEqual(read(owner,state(club)).receipt,final.receipt);
    assert.equal(count(),1);
    console.log("PASS local browser agenda | two clubs, native tournament, approved revision, replay, retained receipt after rollback");
    return;
  }
  denied(owner,draft(0,uuid()),/staff required/);
  for (const invalid of [[{...row,club_id:other}],[row,row],[{...row,rake_amount:1}],[{...row,buy_in:1.5}],[{...row,start_time:"tomorrow"}]]) {
    denied(staff,draft(0,uuid(),invalid),/invalid agenda/);
  }
  denied(staff,draft(0,uuid(),rows,when),/invalid agenda/);
  const id=uuid(), next=uuid();
  const current=read(staff,draft(0,id));
  assert.equal(current.id,id);
  assert.deepEqual(current.rows,rows);
  assert.deepEqual(read(staff,draft(0,id)),current);
  denied(staff,draft(0,id,[row]),/request conflict/);
  denied(staff,action(id,1,"approve"),/owner required/);
  denied(second,action(id,1,"approve"),/agenda unavailable/);
  denied(owner,action(id,1,"publish"),/approval required/);
  assert.equal(read(owner,action(id,1,"approve")).decision,"approve");
  denied(owner,action(id,1,"reject"),/decision conflict/);
  read(staff,draft(1,next,[row]));
  denied(owner,action(id,1,"publish"),/refresh agenda/);
  assert.equal(read(owner,action(next,2,"reject")).decision,"reject");
  denied(owner,action(next,2,"publish"),/approval required/);
  assert.equal(count(),0);
  const expiring=uuid();
  read(staff,draft(2,expiring,rows,new Date(Date.now()+1100).toISOString()));
  read(owner,action(expiring,3,"approve"));
  sql("SELECT pg_sleep(1.2)");
  denied(owner,action(expiring,3,"publish"),/expired/);
  const last=uuid();
  read(staff,draft(3,last));
  const overlap=overlappingTransactions({...context,archive:true});
  const cmd=(op)=>actor(owner)+"SELECT "+action(last,4,op)+";";
  const [a,b]=await overlap(cmd("approve"),cmd("approve"));
  assert.deepEqual(a.read(),b.read());
  sql(`DELETE FROM public.club_dealer_controls WHERE club_id='${club}' AND user_id='${staff}'`);
  denied(owner,action(last,4,"publish"),/staff access changed/);
  assert.equal(count(),0);
  sql(`INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES('${club}','${staff}')`);
  const [first,duplicate]=await overlap(cmd("publish"),cmd("publish"));
  const published=first.read();
  assert.deepEqual(duplicate.read(),published);
  assert.deepEqual(read(owner,action(last,4,"publish")),published);
  assert.equal(count(),2);
  assert.equal(published.receipt.count,2);
  assert.deepEqual(published.receipt.tournaments.map(t=>t.tournament_id).sort(),
    sql(`SELECT id FROM public.tournaments WHERE club_id='${club}' ORDER BY id`).trim().split(/\r?\n/));
  assert.equal(sql("SELECT sum(buy_in) FROM public.tournaments").trim(),"100000");
  assert.equal(read(second,state(other)).revision,0);
  const copy=uuid();
  read(staff,draft(4,copy,[row]));
  read(owner,action(copy,5,"approve"));
  denied(owner,action(copy,5,"publish"),/already scheduled/);
  assert.equal(count(),2);
  assert.deepEqual(read(owner,action(last,4,"publish")),published);
  assert.throws(()=>sql("SET ROLE service_role; SELECT "+state(club)),/permission denied/);
  sql("\\i supabase/pending-migrations/ROLLBACK_20270130000037_assistant_tour_agenda.sql");
  denied(owner,action(copy,5,"publish"),/permission denied/);
  assert.equal(read(owner,state(club)).revision,5);
  assert.equal(count(),2);
  assert.equal(sql("SELECT count(*) FROM public.assistant_agenda_publications").trim(),"1");
  console.log("PASS agenda TEST | disabled, two clubs, staff/owner, version, rejection, expiry, revoked staff, concurrent approval and publication, 2 native tournaments, retry, rollback");
}
