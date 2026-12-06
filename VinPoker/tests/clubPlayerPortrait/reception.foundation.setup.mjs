// TEST-only baseline catalog plus ALL12 unchanged pending migration files.
// Install actual source functions, not authorization stubs. This is not full schema.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),db=new URL(env.DB_URL);assert.equal(db.hostname,'127.0.0.1');
const source=path=>readFileSync(new URL('../../supabase/'+path,import.meta.url),'utf8').replaceAll('\r\n','\n');
const base=source('migrations/20260422080820_3a5b8632-fcad-4a7a-b145-52f9b7abd222.sql');
const cashier=source('migrations/20260512184948_5e5b9bcb-7545-4dbd-a047-5fe6e2d2b698.sql');
const statement=(text,pattern)=>{const result=text.match(pattern)?.[0];assert(result,'source declaration required');return result;};
function definition(text,name,hash){
 const fn=statement(text,new RegExp('CREATE (?:OR REPLACE )?FUNCTION public\\.'+name+'\\([\\s\\S]*?AS \\$\\$[\\s\\S]*?\\$\\$;','i'));
 assert.equal(createHash('md5').update(fn.slice(fn.indexOf('AS $$')+5,fn.lastIndexOf('$$;'))).digest('hex'),hash,'qualified function body required');return fn;
}
const pending=[
  {
    "file": "20261122122716_club_member_portraits_v1.sql",
    "sha256LF": "4bf394e95d2723b2f4a1e764922ae7c0f197b2cb0cb2be3ab6257ba0c3b220ff"
  },
  {
    "file": "20261206011500_member_card_issuance_v1.sql",
    "sha256LF": "8afd922c1f19cd0524ad8d25fdf999e728b2e9299b58285948ea2da16035704a"
  },
  {
    "file": "20261206021000_member_handoff_v1.sql",
    "sha256LF": "6446be8a691689529c768ca31e97cab7a09572bd0a773ac5d6d7dee0100c38fd"
  },
  {
    "file": "20261206050000_reception_staff_v1.sql",
    "sha256LF": "6a02a913dc32605570182ea54f3481c1e5b45c06fef43385e2319db9baa71e24"
  },
  {
    "file": "20261206073000_reception_member_profile_v1.sql",
    "sha256LF": "b0f6312da3531dee7b4df9e150c642c6835b7d5d0b4c6cac9a960697d675d5bd"
  },
  {
    "file": "20261206074500_reception_profile_history_v1.sql",
    "sha256LF": "644acd2efb81db8095eec3fe9b4eba6de2b31b7769ed16f530388ae94dcab336"
  },
  {
    "file": "20261206083000_reception_member_create_v1.sql",
    "sha256LF": "62aa0d08e7843c47cdbdbd98d1a0363afbc212f5b9a558ce9b86c734413d1059"
  },
  {
    "file": "20261206010524_reception_member_card_history_v1.sql",
    "sha256LF": "5621bde83ac62e3dd2245c492d24b3549456f9cf1dea10f21959e28a7340d25f"
  },
  {
    "file": "20261206021814_reception_portrait_sessions_v1.sql",
    "sha256LF": "52948cbd3c4b7d68920431ff7b8a055517549a857755a627efdfe357bee4dadc"
  },
  {
    "file": "20261206031434_reception_portrait_receipt_v1.sql",
    "sha256LF": "a4769faf8557bdd9c1427ce820019a41a4e295b66cb157f69e0ff231ca7c5a23"
  },
  {
    "file": "20261206040900_reception_portrait_cancel_v1.sql",
    "sha256LF": "4fbaeafce4f51be455783bfbd300ef4af6c2496e2b5e0a6952b6dfca58e82d20"
  },
  {
    "file": "20261206053751_reception_lookup_portrait_v1.sql",
    "sha256LF": "ca8af6aa98eee5f46e63c3ddb097dfe44615aa4d6644648e0d7c48f098288c2e"
  }
];
const normalize=`CREATE OR REPLACE FUNCTION public.normalize_phone(p text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE d text;
BEGIN
  d := regexp_replace(COALESCE(p, ''), '[^0-9]', '', 'g');
  IF d = '' THEN
    RETURN NULL;
  END IF;
  IF left(d, 2) = '84' THEN
    d := '0' || substr(d, 3);
  ELSIF length(d) = 9 AND left(d, 1) <> '0' THEN
    d := '0' || d;
  END IF;
  RETURN d;
END;
$function$;`;
// Exact existing base-catalog snapshot observed on owned d23 clone20261206.
// Not a historical migration replay and not an authorization stub.
assert.equal(createHash('md5').update(normalize.split('$function$')[1]).digest('hex'),'87d0a9c9c02769807e19f460880a32a8');
const statements=[
 "DO $$ BEGIN IF current_user<>'postgres' OR to_regclass('public.profiles') IS NOT NULL OR to_regclass('public.user_roles') IS NOT NULL OR to_regtype('public.app_role') IS NOT NULL OR to_regclass('public.club_reception_staff') IS NOT NULL THEN RAISE EXCEPTION 'fresh owned package fixture required';END IF;END $$;",
 statement(base,/CREATE TYPE public\.app_role AS ENUM[^;]*;/),
 statement(base,/CREATE TABLE public\.user_roles \([\s\S]*?\n\);/),
 statement(base,/CREATE TABLE public\.profiles \([\s\S]*?\n\);/),
 "ALTER TABLE public.club_members ADD COLUMN member_card_id text NOT NULL DEFAULT ('TEST-'||gen_random_uuid()::text),ADD COLUMN phone text,ADD COLUMN cccd text,ADD COLUMN phone_canonical text,ADD COLUMN source text NOT NULL DEFAULT 'manual',ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();",
 "ALTER TABLE public.club_members ADD CONSTRAINT reception_package_fixture_card UNIQUE(club_id,member_card_id);",
 "ALTER TABLE public.clubs ADD COLUMN name text NOT NULL DEFAULT 'TEST Club';ALTER TABLE public.profiles ADD COLUMN onesignal_external_user_id text;",
 "ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;ALTER TABLE public.club_members ENABLE ROW LEVEL SECURITY;REVOKE ALL ON public.club_members FROM PUBLIC,anon,authenticated;",
 "ALTER TABLE public.club_cashiers ENABLE ROW LEVEL SECURITY;ALTER TABLE public.club_floors ENABLE ROW LEVEL SECURITY;REVOKE ALL ON public.club_cashiers,public.club_floors FROM PUBLIC,anon,authenticated;",
 "CREATE POLICY package_own_roles ON public.user_roles FOR SELECT TO authenticated USING(user_id=auth.uid());CREATE POLICY package_public_profile ON public.profiles FOR SELECT TO authenticated USING(true);CREATE POLICY package_own_profile ON public.profiles FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());CREATE POLICY package_owned_clubs ON public.clubs FOR SELECT TO authenticated USING(owner_id=auth.uid());GRANT SELECT ON public.user_roles,public.profiles,public.clubs TO authenticated;GRANT UPDATE(onesignal_external_user_id) ON public.profiles TO authenticated;",
 definition(base,'has_role','dae5cfc5a8d92461a428f6702e4e65af'),
 definition(cashier,'is_club_cashier','1aec6322d94543227ecd2bf70d1eb2aa'),normalize,
];
let stage='base_catalog';const proof={scope:'All12 unchanged pending migration SQL on fresh owned related schema; actual Auth/Storage acceptance follows. Not final420/421.',steps:[]};
const sql=input=>execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1'],{input,stdio:['pipe','pipe','pipe']});
try{
 sql('BEGIN;\n'+statements.join('\n')+'\nCOMMIT;');
 for(const step of pending){stage=step.file;const text=source('pending-migrations/'+step.file);assert.equal(createHash('sha256').update(text).digest('hex'),step.sha256LF,'unchanged qualified pending file required');sql(text);proof.steps.push({...step,status:'PASS'});}
 stage='metadata_observation_probe';const probe=source('../tests/clubPlayerPortrait/reception-fixture.sql');sql(probe.slice(probe.indexOf('-- Observe')));console.log('All12 full pending migration files applied on owned related TEST schema; no hosted target.');proof.status='PASS';
}catch(error){const detail=String(error.stderr??error.message).replaceAll(env.DB_URL,'[fixture-db]').replaceAll(db.href,'[fixture-db]').slice(0,1400);proof.status='FAIL';proof.failedStage=stage;proof.error=detail;throw new Error('Full package setup failed at '+stage+': '+detail);}finally{if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(proof,null,2));}
