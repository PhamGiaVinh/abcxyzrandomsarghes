-- Fix the actual useTableHand channel: it subscribes hands, seats AND tables.
-- Reproduced native UI system error: online_poker_tables missing from publication.
-- Created with Supabase CLI, then sequenced after observed pending migration378.
-- Public table metadata only. No cards, deck, actions, wallet, RLS/grant or row changes.
-- ROLLBACK: only if release preflight proved membership was previously absent,
-- remove public.online_poker_tables from supabase_realtime. Keep all saved rows,
-- existing publication members, replica identities, permissions and flags unchanged.

BEGIN;
DO $publication$
DECLARE
  allowed_columns constant text[] := ARRAY[
    'id','club_id','name','max_seats','sb','bb','min_buyin','max_buyin',
    'starting_stack_default','act_timeout_secs','status','created_by','created_at','host_user_id'
  ];
BEGIN
  IF to_regclass('public.online_poker_tables') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    RAISE EXCEPTION 'online_poker_table_publication_requires_existing_platform';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.online_poker_tables'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'online_poker_table_publication_requires_rls';
  END IF;
  -- Reject unknown columns rather than accidentally publishing a future private field.
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid='public.online_poker_tables'::regclass
        AND attnum>0 AND NOT attisdropped) <> cardinality(allowed_columns)
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.online_poker_tables'::regclass
        AND attnum>0 AND NOT attisdropped AND NOT(attname=ANY(allowed_columns))) THEN
    RAISE EXCEPTION 'online_poker_table_publication_unreviewed_columns';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
       AND schemaname='public' AND tablename='online_poker_hand_secrets') THEN
    RAISE EXCEPTION 'online_poker_private_secrets_must_not_be_published';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
       AND schemaname='public' AND tablename='online_poker_tables') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.online_poker_tables;
  END IF;
END;
$publication$;
COMMIT;