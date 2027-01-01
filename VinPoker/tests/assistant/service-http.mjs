import assert from "node:assert/strict";
import {cases,scripts} from "../../supabase/functions/telegram-player-assistant/serviceExamples.ts";

export function serviceMatrix(sql,run) {
  assert.equal(sql("SELECT current_database()='vp_ai_00' AND current_user='vp_fixture' AND inet_server_addr()='127.0.0.1' AND inet_server_port()=56483").trim(),"t");
  const club="92000000-0000-4000-8000-000000000001";
  const publish=body=>sql(`BEGIN;
    SET LOCAL request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
    SET LOCAL ROLE authenticated;
    DO $$
    DECLARE x jsonb;
    BEGIN
      FOR x IN SELECT value FROM jsonb_array_elements('${JSON.stringify(scripts).replaceAll("'","''")}'::jsonb) LOOP
        ${body}
      END LOOP;
    END $$;
    COMMIT;`);
  publish(["policy","room","menu"].map((topic,i)=>`
    PERFORM public.assistant_publish_faq('${club}','svc-${topic}',x->>0,0,'${topic}',
      ARRAY[x->>${1+i*2}],x->>${2+i*2},now()+interval '1 day');`).join("\n"));
  run("consent");
  run("public");
  run("joined");
  const snapshot=()=>JSON.parse(sql(`SELECT coalesce(jsonb_agg(item),'[]') FROM jsonb_array_elements(public.assistant_read_faq('${club}')) item
    WHERE item->>'id'='svc-room'`));
  const before=snapshot();
  const combined=JSON.parse(sql(`SELECT jsonb_agg(item) FROM jsonb_array_elements(public.assistant_read_faq('${club}')) item
    WHERE item->>'id' IN ('svc-room','svc-menu','svc-policy')`));
  assert.equal(combined.length,18);
  assert.equal(before.length,6);
  publish(`PERFORM public.assistant_publish_faq('${club}','svc-room',x->>0,1,'withdraw',NULL,NULL,NULL);`);
  assert.deepEqual(snapshot(),[]);
  run("withdrawn",JSON.stringify(before));
  run("partial",JSON.stringify(combined));

  const rows=JSON.parse(sql(`SELECT jsonb_object_agg(event_key,jsonb_build_object('club',club_id,'chat',chat_id,
    'locale',locale,'sources',sources,'message',message_id,'state',state,'staff',needs_staff,'outcome',support_outcome,'offer',offer_key))
    FROM public.assistant_replies WHERE event_key LIKE '716:%'`));
  const opened=JSON.parse(sql(`SELECT jsonb_object_agg(decision_key,jsonb_build_object('club',club_id,'chat',chat_id,
    'offer',offer_key,'state',state)) FROM public.assistant_support_cases WHERE bot_id=716`));
  assert.equal(Object.keys(rows).length,126);
  assert.equal(Object.keys(opened).length,18);
  for(const [i,[locale]] of scripts.entries()) for(let n=19;n<=30;n++) {
    assert.equal(cases[i][0],locale);
    const number=i*30+n, chat=30000+number, base=30000+number*10;
    const key="716:"+base, decision="716:"+(base+2);
    const refs=[["policy"],["room","menu"],["menu","policy"],["room"],["policy"],[]][n-25]??[];
    const sources=refs.map(topic=>({id:"svc-"+topic,version:1}));
    const first={chat,club,locale,sources,message:base+1,state:"accepted",staff:n<=24||n>=28,outcome:null,offer:null};
    assert.deepEqual(rows[key],first,key);
    if(n===26) assert.deepEqual(rows["716:"+(base+4)],{...first,message:base+5,
      sources:["room","menu","policy"].map(topic=>({id:"svc-"+topic,version:1}))},key);
    if(n===30){
      const offer="716:"+(base+4), consent="716:"+(base+6);
      assert.deepEqual(rows[offer],{...first,message:base+5,
        sources:["menu","policy"].map(topic=>({id:"svc-"+topic,version:1}))},offer);
      assert.deepEqual(rows[consent],{...first,message:base+7,staff:false,outcome:"waiting",offer},consent);
      assert.deepEqual(opened[consent],{club,chat,offer,state:"waiting"},consent);
    }
    if(n<=24){
      const outcome=n>=23?null:n%2?"waiting":"declined";
      assert.deepEqual(rows[decision],{...first,message:base+3,staff:n>=23,outcome,offer:outcome?key:null},decision);
      if(outcome==="waiting") assert.deepEqual(opened[decision],{club,chat,offer:key,state:"waiting"},decision);
      else assert.equal(opened[decision],undefined);
    }
  }
  console.log("PASS 72 service outcomes, 6 joined and 6 partial checks, 126 receipts, 18 waiting cases, 6 locales");
}
