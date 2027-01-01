import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

// Disposable quality fixture after HTTP checks. T500 has been returned to the queue.
export async function raceCaseRevision(context) {
  const {sql} = context;
  const overlap = overlappingTransactions(context);
  const actor = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';";
  const club = "92000000-0000-4000-8000-000000000001";
  const id = sql("SELECT id FROM public.assistant_support_cases WHERE decision_key='721:1500' AND state='waiting'").trim();
  assert.match(id,/^[0-9a-f-]{36}$/);
  const revision = () => JSON.parse(sql(actor+"SELECT public.assistant_inbox('"+club+"')")).find(row => row.id===id).actionRevision;
  const action = (name,rev) => "public.assistant_case_action('"+club+"','"+id+"','"+name+"','"+rev+"')";
  const current = revision();
  assert.match(current,/^[1-9]\d*$/);
  assert.equal(sql("SELECT max(id)<99 FROM public.assistant_case_events").trim(),"t");
  sql("ALTER TABLE public.assistant_case_events ALTER COLUMN id RESTART WITH 99;"+actor+"SELECT "+action("take",current));
  assert.equal(revision(),"99");
  const returning = actor+"SELECT "+action("return",99)+"; SELECT to_json(true);";
  const owner = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';";
  const stale = rev => owner+"DO $$ BEGIN PERFORM "+action("take",rev)+
    "; RAISE EXCEPTION 'stale take'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'refresh ticket' THEN RAISE; END IF; END $$; SELECT to_json(true);";
  const [first,second] = await overlap(returning,stale(99));
  assert.equal(first.read(),true);
  assert.equal(second.read(),true);
  assert.equal(revision(),"100");
  const take = actor+"SELECT "+action("take",100)+"; SELECT to_json(true);";
  const [winner,duplicate] = await overlap(take,stale(100));
  assert.equal(winner.read(),true);
  assert.equal(duplicate.read(),true);
  assert.equal(revision(),"101");
  assert.equal(sql("SELECT string_agg(action,',' ORDER BY id) FROM public.assistant_case_events WHERE id>=99 AND case_id='"+id+"'").trim(),"take,return,take");
  console.log("PASS blocked stale take after return 99 to 100 and simultaneous take at 100");
}
