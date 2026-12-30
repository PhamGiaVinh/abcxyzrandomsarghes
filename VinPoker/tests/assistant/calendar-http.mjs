import assert from "node:assert/strict";
import {phrases} from "../../supabase/functions/telegram-player-assistant/calendarExamples.ts";

export function calendarMatrix(sql,run) {
  assert.equal(sql("SELECT current_database()='vp_ai_00' AND current_user='vp_fixture' AND inet_server_addr()='127.0.0.1' AND inet_server_port()=56483").trim(),"t");
  const club="92000000-0000-4000-8000-000000000001";
  const dates=sql(`SELECT timezone,(now() AT TIME ZONE timezone)::date,(now() AT TIME ZONE timezone)::date+1
    FROM public.club_settings WHERE club_id='${club}'`).trim().split("|");
  assert.match(dates[0],/^Etc\/GMT[+-]?\d*$/);
  run("13,14",...dates);
  sql("UPDATE public.tournaments SET status='scheduled' WHERE name='matrix-C'");
  run("15",...dates);
  sql("UPDATE public.tournaments SET status='cancelled' WHERE name IN ('matrix-A','matrix-C')");
  run("16",...dates);
  sql(`UPDATE public.club_settings SET timezone='Unknown/Test' WHERE club_id='${club}'`);
  run("17",...dates);
  sql(`UPDATE public.club_settings SET timezone='${dates[0]}' WHERE club_id='${club}'`);
  assert.equal(sql("SELECT public.assistant_read_faq('92000000-0000-4000-8000-000000000002')::text LIKE '%matrix-Other%'").trim(),"t");
  run("18",...dates);
  const rows=JSON.parse(sql(`SELECT jsonb_object_agg(event_key,jsonb_build_object('club',club_id,'chat',chat_id,
    'locale',locale,'sources',sources,'message',message_id,'state',state,'staff',needs_staff))
    FROM public.assistant_replies WHERE chat_id BETWEEN 20013 AND 20168`));
  assert.equal(Object.keys(rows).length,36);
  const ref=code=>({id:"matrix-"+code,version:1,dayOffset:code==="B"?1:0});
  for(const [i,[locale]] of phrases.entries()) for(let n=13;n<=18;n++){
    const chat=20000+i*30+n;
    const sources=[[ref("A")],[ref("B")],[ref("C"),ref("A")]][n-13]??[];
    assert.deepEqual(rows["715:"+chat],{chat,club,locale,sources,message:chat+1,state:"accepted",staff:n>=16});
  }
  assert.equal(sql("SELECT count(*) FROM public.assistant_support_cases WHERE chat_id BETWEEN 20013 AND 20168").trim(),"0");
  console.log("PASS 36 calendar outcomes, 6 locales, two clubs");
}
