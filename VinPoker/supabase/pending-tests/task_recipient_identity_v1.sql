\set ON_ERROR_STOP on
-- Fresh isolated PG17 only. Reuse the transfer, account and department changes.
\ir task_recipient_v2.sql
\ir ../migrations/20270129004852_task_history_v1.sql
\ir ../migrations/20270129004866_task_recipient_identity_v1.sql
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ DECLARE h jsonb; BEGIN
 SELECT entry->'history' INTO STRICT h FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Manual';
 IF h#>>'{0,recipientName}' IS DISTINCT FROM 'A' OR h#>'{1,recipientName}' IS DISTINCT FROM 'null'::jsonb
 OR h#>>'{0,recipientMember}' IS DISTINCT FROM u(31)::text
 OR h#>'{1,recipientMember}' IS DISTINCT FROM 'null'::jsonb
 OR h->2 ?| ARRAY['recipientName','recipientMember'] THEN RAISE EXCEPTION 'manager history / department'; END IF;
END $$;
RESET ROLE;
UPDATE public.staff SET department='service',full_name='A' WHERE id=u(32);
SET LOCAL ROLE authenticated;
DO $$ DECLARE h jsonb; BEGIN
 SELECT entry->'history' INTO STRICT h FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Manual';
 IF h#>>'{1,recipientName}' IS DISTINCT FROM 'A'
 OR h#>>'{1,recipientMember}' IS DISTINCT FROM u(32)::text
 OR h#>>'{0,recipientMember}' IS DISTINCT FROM u(31)::text THEN RAISE EXCEPTION 'transfer'; END IF;
 IF EXISTS (SELECT FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Check seats' AND (entry#>>'{history,0,recipientName}' IS NOT NULL
 OR entry#>>'{history,0,recipientMember}' IS NOT NULL))
 THEN RAISE EXCEPTION 'relinked account'; END IF;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000043';
DO $$ DECLARE h jsonb; BEGIN
 SELECT entry->'history' INTO STRICT h FROM jsonb_array_elements(public.club_task_board_v1(u(1))->'tasks') entry
 WHERE entry->>'description'='Manual';
 IF EXISTS(SELECT FROM jsonb_array_elements(h) e WHERE e ?| ARRAY['recipientName','recipientMember']) THEN RAISE EXCEPTION 'worker scope'; END IF;
END $$;
ROLLBACK;
\ir ../pending-migrations/ROLLBACK_20270129004866_task_recipient_identity_v1.sql
DO $$ BEGIN
 IF public.club_task_board_v1(u(1))::text LIKE '%recipientMember%'
 OR public.club_task_board_v1(u(1))::text NOT LIKE '%recipientName%'
 OR (SELECT count(*) FROM private.task_history_v1)<>5
 THEN RAISE EXCEPTION 'identity rollback'; END IF;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004852_task_history_v1.sql
DO $$ BEGIN
 IF public.club_task_board_v1(u(1))::text LIKE '%recipientName%' OR (SELECT count(*) FROM private.task_history_v1)<>5
 THEN RAISE EXCEPTION 'history rollback'; END IF;
END $$;
\echo PASS manager recipients and rollback
