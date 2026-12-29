import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceCategories(context) {
  const {sql} = context;
  const overlap = overlappingTransactions(context);
  const a = "92000000-0000-4000-8000-000000000001";
  const b = "92000000-0000-4000-8000-000000000002";
  const ticket = sql("SELECT id FROM public.assistant_support_cases WHERE decision_key='111:772';").trim();
  assert.match(ticket,/^[0-9a-f-]{36}$/);
  const user = n => `SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-00000000000${n}';`;
  const inbox = (n=2) => JSON.parse(sql(user(n)+`SELECT public.assistant_inbox('${a}');`)).find(t=>t.id===ticket);
  const classify = (rev,kind,club=a,n=2) => user(n)+`SELECT to_json(public.assistant_classify_case('${club}','${ticket}','${kind}','${rev}'));`;
  const act = action => user(2)+`SELECT public.assistant_case_action('${a}','${ticket}','${action}'); SELECT to_json(true);`;
  const run = cmd => JSON.parse(sql(cmd));
  sql(String.raw`\i supabase/pending-migrations/20270129000147_assistant_staff_assignment.sql`);
  assert.equal(sql("SELECT has_function_privilege('authenticated','public.assistant_enqueue_staff_reply(uuid,uuid,uuid,text)','EXECUTE');").trim(),"f");
  const request = sql("SELECT gen_random_uuid();").trim();
  const send = choice => user(2)+`SELECT to_json(public.assistant_staff_send('${a}','${ticket}','${request}','TEST','${choice.categoryRevision.split(":")[0]}'));`;
  const first = inbox();
  assert.equal(first.category,null);
  assert.match(first.categoryRevision,/^[1-9]\d*:0$/);
  assert.equal(run(classify(first.categoryRevision,"complaint",b)),false);
  assert.equal(run(classify(first.categoryRevision,"complaint",a,1)),false);
  assert.equal(run(classify(first.categoryRevision,"payout")),false);
  const [won,lost] = await overlap(classify(first.categoryRevision,"complaint"),classify(first.categoryRevision,"support"));
  assert.equal(won.read(),true);
  assert.equal(lost.read(),false);
  const complaint = inbox();
  assert.equal(complaint.category,"complaint");
  assert.equal(inbox(1).category,undefined);
  assert.equal(run(classify(complaint.categoryRevision,"complaint")),true);
  assert.equal(run(act("return")),true);
  assert.equal(inbox().category,undefined);
  assert.equal(run(act("take")),true);
  assert.equal(run(classify(complaint.categoryRevision,"support")),false);
  const next = inbox();
  assert.equal(next.category,"complaint");
  assert.notEqual(next.categoryRevision,complaint.categoryRevision);
  assert.equal(run(send(first)),"stale");
  assert.equal(sql(`SELECT count(*) FROM public.assistant_staff_outbox WHERE case_id='${ticket}';`).trim(),"0");
  const replies = await overlap(send(next),send(next));
  assert.deepEqual(replies.map(r=>r.read()),["queued","queued"]);
  assert.equal(sql(`SELECT count(*) FROM public.assistant_staff_outbox WHERE case_id='${ticket}';`).trim(),"1");
  assert.equal(run(classify(next.categoryRevision,"support")),true);
  const corrected = inbox();
  assert.equal(corrected.category,"support");
  const [closed,late] = await overlap(act("close"),classify(corrected.categoryRevision,"complaint"));
  assert.equal(closed.read(),true);
  assert.equal(late.read(),false);
  assert.equal(sql(`SELECT state FROM public.assistant_staff_outbox WHERE request_id='${request}';`).trim(),"suppressed");
  console.log("PASS stale assignment blocked, simultaneous retry queued once and close suppressed the reply");
  assert.equal(inbox(),undefined);
  assert.equal(sql(`SELECT string_agg(c.category,',' ORDER BY c.id)
    FROM public.assistant_case_categories c JOIN public.assistant_case_events e ON e.id=c.assignment
    WHERE c.ticket='${ticket}' AND e.case_id=c.ticket AND e.actor=c.actor AND e.action='take';`).trim(),"complaint,support");
  assert.equal(sql(`SELECT has_table_privilege('authenticated','public.assistant_case_categories','SELECT')
    OR has_function_privilege('service_role','public.assistant_classify_case(uuid,uuid,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.assistant_case_category(uuid,uuid)','EXECUTE');`).trim(),"f");
  console.log("PASS case classification, concurrent edits, new assignment, correction history, close race and grants");
}
