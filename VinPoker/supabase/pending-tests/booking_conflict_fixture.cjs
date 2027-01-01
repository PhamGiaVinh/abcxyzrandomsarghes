// Disposable test_booking_support_image_v1 only. Run generated SQL with psql from VinPoker.
const {execFileSync}=require('node:child_process');
const base=execFileSync(process.execPath,['supabase/pending-tests/booking_guards_fixture.cjs'],{encoding:'utf8'})
 .replaceAll('\r\n','\n').split('DO $$ DECLARE mode text; BEGIN');
if(base.length!==2)throw Error('booking guard fixture drift');
console.log(base[0],String.raw`
SELECT public.set_booking_agent_v1(u(1),u(32),u(42),true);
\i supabase/migrations/20270129004868_booking_conflict_v1.sql
`);
if(!process.argv.includes('--http'))console.log(String.raw`
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000041';
SELECT public.booking_support_act_v1(u(1),u(51),0,'claim',u(81));
SET test.actor='00000000-0000-4000-8000-000000000042';
DO $$ DECLARE detail text; BEGIN
 BEGIN
  PERFORM public.booking_support_act_v1(u(1),u(51),0,'claim',u(82));
  RAISE EXCEPTION 'second claim';
 EXCEPTION WHEN SQLSTATE 'PGRST' THEN
  GET STACKED DIAGNOSTICS detail=PG_EXCEPTION_DETAIL;
  IF (detail::jsonb->>'status') IS DISTINCT FROM '409'
  OR (SQLERRM::jsonb @> '{"code":"40001","message":"booking_changed"}') IS NOT TRUE
  THEN RAISE EXCEPTION 'conflict contract'; END IF;
 END;
END $$;
RESET ROLE;
\i supabase/pending-migrations/ROLLBACK_20270129004868_booking_conflict_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.booking_event_v1)<>1
 OR EXISTS(SELECT FROM private.booking_guards_4860 WHERE installed IS DISTINCT FROM pg_get_functiondef(signature::regprocedure))
 THEN RAISE EXCEPTION 'rollback drift'; END IF;
END $$;
`);
