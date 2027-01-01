import assert from "node:assert/strict";
import {examples} from "../../supabase/functions/telegram-player-assistant/conversationExamples.ts";

export function conversationMatrix(sql, run) {
  assert.equal(sql("SELECT current_database()='vp_ai_00' AND current_user='vp_fixture' AND inet_server_addr()='127.0.0.1' AND inet_server_port()=56483").trim(),"t");
  const a="92000000-0000-4000-8000-000000000001";
  const b="92000000-0000-4000-8000-000000000002";
  const publish=body=>sql(`BEGIN;

    SET LOCAL request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
    DO $$
    DECLARE lang text; price text; flight text; plane text; play text; ta uuid; tb uuid;
    BEGIN
      SELECT tournament_id INTO STRICT ta FROM public.assistant_faq_versions
       WHERE club_id='${a}' AND article_id='switch-A' AND locale='vi' AND revision=1;
      SELECT tournament_id INTO STRICT tb FROM public.assistant_faq_versions
       WHERE club_id='${a}' AND article_id='switch-B' AND locale='vi' AND revision=1;
      SET LOCAL ROLE authenticated;
      FOR lang,price,flight,plane,play IN SELECT x->>0,x->>1,x->>2,x->>3,x->>4
       FROM jsonb_array_elements('${JSON.stringify(examples).replaceAll("'","''")}'::jsonb) x LOOP
        ${body}
      END LOOP;
    END $$;
    COMMIT;`);
  publish(`
    PERFORM public.assistant_publish_faq('${a}','switch-A',lang,1,'schedule',ARRAY[price],'100 TEST',now()+interval '1 day',ta,'2099-01-01 12:00Z');
    PERFORM public.assistant_publish_faq('${a}','switch-B',lang,1,'schedule',ARRAY[price],'200 TEST',now()+interval '1 day',tb,'2099-01-01 12:00Z');
    PERFORM public.assistant_publish_faq('${a}','matrix-start',lang,0,'schedule',ARRAY[play,flight],'12:00 UTC+7',now()+interval '1 day',ta,'2099-01-01 12:00Z');
    PERFORM public.assistant_publish_faq('${a}','switch-air',lang,1,'transport',ARRAY[plane,flight],'16:00 UTC+7',now()+interval '1 day');`);
  run("initial");
  publish(`
    PERFORM public.assistant_publish_faq('${a}','matrix-start',lang,1,'withdraw',NULL,NULL,NULL);
    PERFORM public.assistant_publish_faq('${a}','switch-B',lang,2,'schedule',ARRAY[price],'300 TEST',now()+interval '1 day',tb,'2099-01-01 12:00Z');`);
  run("changed");
  assert.equal(sql(`UPDATE public.tournaments SET name='Flight B' WHERE club_id='${a}' AND name='Flight A' RETURNING name`).trim(),"Flight B");
  run("duplicate");
  const replies=JSON.parse(sql(`SELECT jsonb_object_agg(event_key,jsonb_build_object('club',club_id,'chat',chat_id,
    'locale',locale,'sources',sources,'message',message_id,'state',state,'clarification',clarification,
    'options',candidate_refs,'staff',needs_staff)) FROM public.assistant_replies WHERE chat_id BETWEEN 9001 AND 9162`));
  const refs={start:{id:"matrix-start",version:1},plane:{id:"switch-air",version:2},a:{id:"switch-A",version:2},b:{id:"switch-B",version:2}};
  let count=0;
  for (const [i,[lang]] of examples.entries()) for(let n=1;n<=12;n++){
    const number=i*30+n, ticket="T"+String(number).padStart(3,"0");
    const key=10000+number*10;
    const row=replies[(n===10?"712:":"711:")+(key+2)];
    assert.ok(row,ticket);
    assert.equal(row.club,n===10?b:a,ticket);
    assert.equal(row.chat,9000+number,ticket);
    assert.equal(row.locale,n===11?examples[(i+1)%6][0]:lang,ticket);
    assert.equal(row.message,key+3,ticket);
    assert.equal(row.state,"accepted",ticket);
    assert.deepEqual(row.sources,({3:[refs.a],4:[refs.plane],5:[refs.start,refs.plane],7:[refs.b],12:[refs.plane]})[n]??[],ticket);
    if(n===5){
      const joined=replies["711:"+key];
      assert.deepEqual([joined.club,joined.chat,joined.locale,joined.message,joined.state,joined.staff,joined.sources],
        [a,row.chat,lang,key+1,"accepted",false,[refs.plane,refs.start]],ticket);
    }
    if(n===1||n===6) assert.equal(row.clarification,"event",ticket);
    if(n===2) assert.equal(row.clarification,"flight",ticket);
    if(n<=7||n===12) assert.equal(row.staff,false,ticket);
    if([2,3,6,7,8,9,10,11,12].includes(n)){
      const seed=replies["711:"+key];
      assert.equal(seed.state,"accepted",ticket);
      assert.equal(seed.chat,row.chat,ticket);
      assert.equal(seed.message,key+1,ticket);
      if(n<=6) assert.deepEqual(seed.sources,[refs.start],ticket);
      else assert.deepEqual(seed.options.sort((x,y)=>x.id.localeCompare(y.id)),[refs.a,{...refs.b,version:n===9?3:2}],ticket);
    }
    count++;
  }
  assert.equal(count,72);
  assert.equal(Object.keys(replies).length,132);
  console.log("PASS 6 additional joined questions, reversed sources and replay");
  console.log("PASS 72 conversation outcomes, 54 context receipts, 6 locales, two clubs");
}
