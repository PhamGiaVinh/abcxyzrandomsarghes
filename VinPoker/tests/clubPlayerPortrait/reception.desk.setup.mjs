// TEST-only related schema extension after the minimal portrait API acceptance.
// Install actual source functions, not authorization stubs. This is not full schema.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),db=new URL(env.DB_URL);assert.equal(db.hostname,'127.0.0.1');
const source=path=>readFileSync(new URL('../../supabase/'+path,import.meta.url),'utf8').replaceAll('\r\n','\n');
const base=source('migrations/20260422080820_3a5b8632-fcad-4a7a-b145-52f9b7abd222.sql');
const cashier=source('migrations/20260512184948_5e5b9bcb-7545-4dbd-a047-5fe6e2d2b698.sql');
const reception=source('pending-migrations/20261206050000_reception_staff_v1.sql');
const statement=(text,pattern)=>{const result=text.match(pattern)?.[0];assert(result,'source declaration required');return result;};
function definition(text,name,hash){
 const fn=statement(text,new RegExp('CREATE (?:OR REPLACE )?FUNCTION public\\.'+name+'\\([\\s\\S]*?AS \\$\\$[\\s\\S]*?\\$\\$;','i'));
 assert.equal(createHash('md5').update(fn.slice(fn.indexOf('AS $$')+5,fn.lastIndexOf('$$;'))).digest('hex'),hash,'qualified function body required');return fn;
}
const statements=[
 "DO $$ BEGIN IF current_user<>'postgres' OR to_regclass('public.profiles') IS NOT NULL OR to_regclass('public.user_roles') IS NOT NULL OR to_regtype('public.app_role') IS NOT NULL THEN RAISE EXCEPTION 'owned desk fixture must be fresh';END IF;END $$;",
 statement(base,/CREATE TYPE public\.app_role AS ENUM[^;]*;/),
 statement(base,/CREATE TABLE public\.user_roles \([\s\S]*?\n\);/),
 statement(base,/CREATE TABLE public\.profiles \([\s\S]*?\n\);/),
 // These projected fields come from canonical club_members20260512211631 and profiles20260513142022.
 "ALTER TABLE public.club_members ADD COLUMN member_card_id text,ADD COLUMN phone text,ADD COLUMN cccd text;",
 "UPDATE public.club_members SET member_card_id='TEST-'||id::text;ALTER TABLE public.club_members ALTER COLUMN member_card_id SET NOT NULL;",
 "ALTER TABLE public.club_members ADD CONSTRAINT reception_desk_fixture_card UNIQUE(club_id,member_card_id);",
 "ALTER TABLE public.clubs ADD COLUMN name text NOT NULL DEFAULT 'TEST Club';",
 "ALTER TABLE public.profiles ADD COLUMN onesignal_external_user_id text;",
 "ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;ALTER TABLE public.club_members ENABLE ROW LEVEL SECURITY;",
 "REVOKE ALL ON public.club_members FROM PUBLIC,anon,authenticated;",
 // Same own-role/public-profile/own-profile semantics as the source; no business writer grant.
 "CREATE POLICY desk_fixture_own_roles ON public.user_roles FOR SELECT TO authenticated USING(user_id=auth.uid());",
 "CREATE POLICY desk_fixture_public_profile ON public.profiles FOR SELECT TO authenticated USING(true);",
 "CREATE POLICY desk_fixture_own_profile ON public.profiles FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());",
 "CREATE POLICY desk_fixture_owned_clubs ON public.clubs FOR SELECT TO authenticated USING(owner_id=auth.uid());",
 "GRANT SELECT ON public.user_roles,public.profiles,public.clubs TO authenticated;GRANT UPDATE(onesignal_external_user_id) ON public.profiles TO authenticated;",
 definition(base,'has_role','dae5cfc5a8d92461a428f6702e4e65af'),
 definition(cashier,'is_club_cashier','1aec6322d94543227ecd2bf70d1eb2aa'),
 definition(reception,'_club_customer_actor_v1','4eb14deed2e78793f76bf0fff7c80832'),
 definition(reception,'reception_club_scope_v1','fa0b1d2039864acc295941089f43effa'),
 definition(reception,'lookup_reception_members_v1','a34e1d4b2c5337ab2e8a3cb7276bee4e'),
 "REVOKE ALL ON FUNCTION public._club_customer_actor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;",
 "REVOKE ALL ON FUNCTION public.reception_club_scope_v1(),public.lookup_reception_members_v1(uuid,text) FROM PUBLIC,anon,service_role;GRANT EXECUTE ON FUNCTION public.reception_club_scope_v1(),public.lookup_reception_members_v1(uuid,text) TO authenticated;",
 // Original photo acceptance deliberately ended with these APIs revoked. Restore only in this owned fixture.
 "GRANT EXECUTE ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid),public.reception_portrait_receipt_v1(uuid,uuid,uuid),public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) TO authenticated;",
 source('pending-migrations/20261206053751_reception_lookup_portrait_v1.sql').replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),
 "NOTIFY pgrst,'reload schema';",
];
try{execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1'],{input:'BEGIN;\n'+statements.join('\n')+'\nCOMMIT;',stdio:['pipe','pipe','pipe']});console.log('Owned related Desk fixture installed from pinned source; no hosted target.');}
catch(error){const detail=String(error.stderr??'SQL setup failed').replaceAll(env.DB_URL,'[fixture-db]').replaceAll(db.href,'[fixture-db]').slice(0,1200);throw new Error('Owned Desk fixture setup failed: '+detail);}
