-- Disable workChatReplies on all clients before rollback. Keep original messages and audit links.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(
  SELECT FROM (VALUES
   ('public.work_reply_v1(uuid,text,text,uuid,bigint)'::regprocedure,'622d78e87f93067c488c9236d5b47a1ec2f8561b1e7e53882be039b7799338ad'),
   ('public.work_page_v2(uuid,text,bigint)'::regprocedure,'766a76d57dd16e680dc04746f04594e9bd72b0d6e52c93879f8b30aea4e75886')
  ) AS expected(fn,digest) JOIN pg_proc p ON p.oid=expected.fn
  WHERE encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')<>expected.digest
 ) THEN RAISE EXCEPTION 'work_reply_rollback_drift'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.work_reply_v1(uuid,text,text,uuid,bigint),public.work_page_v2(uuid,text,bigint)
 FROM PUBLIC,anon,authenticated;
LOCK TABLE private.work_reply_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.work_reply_v1) THEN
  RAISE NOTICE 'Access disabled. Existing links retained. Stop before rolling back 4835.';
 ELSE
  DROP FUNCTION public.work_reply_v1(uuid,text,text,uuid,bigint),public.work_page_v2(uuid,text,bigint);
  DROP TABLE private.work_reply_v1;
 END IF;
END $$;
COMMIT;
