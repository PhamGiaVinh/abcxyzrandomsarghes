// Generate SQL for an empty test_task_recipient_v2 database. Run from VinPoker.
const src=require('node:fs').readFileSync('supabase/pending-tests/task_recipient_v2.sql','utf8')
 .split('\\if :{?recipient_race}');
if(src.length!==2)throw Error('task fixture drift');
console.log(src[0].replaceAll('\\ir ../migrations/','\\i supabase/migrations/'),String.raw`
\i supabase/migrations/20270129004869_task_conflict_v1.sql
`);
if(!process.argv.includes('--http'))console.log(String.raw`
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ DECLARE t uuid; detail text; BEGIN
 t:=public.club_task_create_v2(u(1),u(31),u(41),'service','Check',u(901),NULL,'normal',NULL,false,NULL,NULL);
 BEGIN
  PERFORM public.club_task_act_v2(u(1),t,1,'transfer',u(902),u(31),u(44),'service',NULL);
  RAISE EXCEPTION 'wrong recipient';
 EXCEPTION WHEN SQLSTATE 'PGRST' THEN
  GET STACKED DIAGNOSTICS detail=PG_EXCEPTION_DETAIL;
  IF (detail::jsonb->>'status') IS DISTINCT FROM '409'
   OR SQLERRM::jsonb->>'message' IS DISTINCT FROM 'task_recipient_changed' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.club_task_act_v2(u(1),t,0,'transfer',u(903),u(31),u(41),'service',NULL);
  RAISE EXCEPTION 'wrong revision';
 EXCEPTION WHEN SQLSTATE 'PGRST' THEN
  IF SQLERRM::jsonb->>'message' IS DISTINCT FROM 'task_revision_changed' THEN RAISE; END IF;
 END;
END $$;
RESET ROLE;
\i supabase/pending-migrations/ROLLBACK_20270129004869_task_conflict_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.task_history_v1)<>1 THEN RAISE EXCEPTION 'history'; END IF;
END $$;
`);
