// TEST-only API restoration after pinned recovery acceptance; full source package
// was already installed before API tests, never replace helpers or role tables.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const env=JSON.parse(readFileSync(process.argv[2],'utf8')),db=new URL(env.DB_URL);assert.equal(db.hostname,'127.0.0.1');
const sql=`BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.lookup_reception_members_v1(uuid,text)')) IS DISTINCT FROM 'a4bbbafdb32301a8a212d52bc71d0885'
 OR to_regclass('public.member_creation_requests') IS NULL OR to_regclass('public.member_handoff_tasks') IS NULL OR to_regprocedure('public.list_reception_member_card_history_v1(uuid,uuid,timestamptz,uuid)') IS NULL
 THEN RAISE EXCEPTION 'full reception package required';END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid),public.reception_portrait_receipt_v1(uuid,uuid,uuid),public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;`;
try{execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1'],{input:sql,stdio:['pipe','pipe','pipe']});console.log('Full pending package checked; TEST API restoration complete.');}
catch(error){throw new Error('Owned full package restore failed: '+String(error.stderr??error.message).replaceAll(env.DB_URL,'[fixture-db]').replaceAll(db.href,'[fixture-db]').slice(0,1200));}
