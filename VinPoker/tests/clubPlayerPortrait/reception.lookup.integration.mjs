import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),api=new URL(env.API_URL),db=new URL(env.DB_URL);for(const url of [api,db])assert.equal(url.hostname,'127.0.0.1');
const secrets=new Set([env.ANON_KEY,env.SERVICE_ROLE_KEY,env.DB_URL]);
const safe=value=>{let text=String(value??'');for(const s of secrets)if(s)text=text.replaceAll(s,'[fixture-credential]');return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[fixture-jwt]').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi,'[fixture-id]');};
const sql=q=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function signup(label){const email=`desk-${label}-${randomUUID()}@example.test`,password=randomBytes(24).toString('hex');secrets.add(password);const r=await fetch(new URL('/auth/v1/signup',api),{method:'POST',headers:{apikey:env.ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});assert(r.ok,'real owned GoTrue signup');const d=await r.json();assert(d.user?.id&&d.access_token);return {id:d.user.id,token:d.access_token,email,password};}
const headers=user=>({apikey:env.ANON_KEY,Authorization:'Bearer '+user.token,'Content-Type':'application/json'});
async function rpc(user,name,args={}){const r=await fetch(new URL('/rest/v1/rpc/'+name,api),{method:'POST',headers:headers(user),body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});return {status:r.status,data:await r.json()};}
const results=[];let stage='setup';
try{
 const owner=await signup('owner'),reception=await signup('reception'),clubA=randomUUID(),clubB=randomUUID(),clubDenied=randomUUID();
 const fallback=randomUUID(),override=randomUUID(),otherClubMember=randomUUID(),deniedMember=randomUUID();
 const fallbackOwner='http://127.0.0.1:5610/tests/clubPlayerPortrait/swatch.jpg?profile=owner',fallbackReception='http://127.0.0.1:5610/tests/clubPlayerPortrait/swatch.jpg?profile=reception';
 sql(`INSERT INTO public.clubs(id,owner_id,name) VALUES('${clubA}','${owner.id}','TEST CLB A'),('${clubB}','${owner.id}','TEST CLB B'),('${clubDenied}','${owner.id}','TEST CLB denied');
 INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${clubA}','${reception.id}',true,'${owner.id}'),('${clubB}','${reception.id}',true,'${owner.id}');
 INSERT INTO public.profiles(user_id,display_name,avatar_url) VALUES('${owner.id}','TEST Linked Owner','${fallbackOwner}'),('${reception.id}','TEST Linked Reception','${fallbackReception}');
 INSERT INTO public.club_members(id,club_id,full_name,player_user_id,member_card_id,phone,cccd) VALUES
 ('${fallback}','${clubA}','DUPLICATE TEST','${owner.id}','TEST-FALLBACK-A','TEST-PHONE-2','TEST-CCCD-2'),('${override}','${clubA}','DUPLICATE TEST','${reception.id}','TEST-OVERRIDE-A','TEST-PHONE-3','TEST-CCCD-3'),('${otherClubMember}','${clubB}','DUPLICATE TEST',NULL,'TEST-OTHER-B','TEST-PHONE-4','TEST-CCCD-4'),('${deniedMember}','${clubDenied}','DUPLICATE TEST',NULL,'TEST-DENIED-C','TEST-PHONE-5','TEST-CCCD-5');`);
 stage='fixture_direct_role_table_writes_cannot_elevate_reception';
 for(const table of ['club_cashiers','club_floors','club_reception_staff']){const response=await fetch(new URL('/rest/v1/'+table,api),{method:'POST',headers:headers(reception),body:JSON.stringify({club_id:clubDenied,user_id:reception.id,...(table==='club_reception_staff'?{enabled:true,updated_by:reception.id}:{})})});assert.equal(response.status,403,'fixture role table cannot grant itself authority');}
 assert.equal(sql(`SELECT count(*) FROM public.club_cashiers WHERE user_id='${reception.id}'`),'0');assert.equal(sql(`SELECT count(*) FROM public.club_floors WHERE user_id='${reception.id}'`),'0');results.push({name:stage,status:'PASS'});
 stage='full_package_create_guest_and_card_before_real_storage_publication';
 const created=await rpc(reception,'create_reception_member_v1',{p_club_id:clubA,p_request_id:randomUUID(),p_member_card_id:'TEST-MANUAL-A',p_full_name:'DUPLICATE TEST',p_phone:'0900000101',p_cccd:null,p_reason:'TEST create guest before portrait'});assert.equal(created.status,200);const manual=created.data.member_id;assert.equal(created.data.profile.player_user_id,null);assert.equal(created.data.card_issuance.member.id,manual);assert.equal(created.data.card_issuance.state,'print_requested');
 const cardHistory=await rpc(reception,'list_reception_member_card_history_v1',{p_club_id:clubA,p_member_id:manual});assert.equal(cardHistory.status,200);assert.equal(cardHistory.data.events.length,1);assert.equal(cardHistory.data.events[0].member.id,manual);results.push({name:stage,status:'PASS'});
 const jpeg=readFileSync(new URL('./swatch.jpg',import.meta.url));const portraits={};
 for(const [club,member] of [[clubA,manual],[clubA,override],[clubB,otherClubMember]]){
  const id=randomUUID(),prepared=await rpc(reception,'club_player_portrait_v1',{p_context:{kind:'member',club,member,expected_member:member,allow_table_display:true},p_action:'prepare',p_expected:null,p_upload:id});assert.equal(prepared.status,200);
  const response=await fetch(new URL('/storage/v1/object/club-player-portraits/'+id+'.jpg',api),{method:'POST',headers:{...headers(reception),'Content-Type':'image/jpeg','x-upsert':'false'},body:jpeg});assert(response.ok,'actual Storage JPEG fixture');portraits[member]=new URL('/storage/v1/object/public/club-player-portraits/'+id+'.jpg',api).href;
 }
 stage='lookup_manual_guest_returns_actual_current_club_portrait';
 const found=await rpc(reception,'lookup_reception_members_v1',{p_club_id:clubA,p_term:'DUPLICATE'});assert.equal(found.status,200);assert.equal(found.data.hits.length,3);assert.equal(found.data.has_more,false);assert.equal(found.data.hits.find(h=>h.id===manual).avatar_url,portraits[manual],'manual guest search must return its actual club photo without an app profile');results.push({name:stage,status:'PASS'});
 stage='lookup_duplicate_names_keep_member_images_and_linked_fallback_distinct';
 assert.equal(found.data.hits.find(h=>h.id===fallback).avatar_url,fallbackOwner);assert.equal(found.data.hits.find(h=>h.id===override).avatar_url,portraits[override]);assert(found.data.hits.every(h=>h.club_id===clubA));assert.equal(new Set(found.data.hits.map(h=>h.id)).size,3);assert.equal(sql(`SELECT avatar_url FROM public.profiles WHERE user_id='${reception.id}'`),fallbackReception);results.push({name:stage,status:'PASS'});
 stage='lookup_assigned_other_club_and_unassigned_club_are_scoped';
 const other=await rpc(reception,'lookup_reception_members_v1',{p_club_id:clubB,p_term:'DUPLICATE'});assert.equal(other.status,200);assert.equal(other.data.hits.length,1);assert.equal(other.data.hits[0].id,otherClubMember);assert.equal(other.data.hits[0].avatar_url,portraits[otherClubMember]);assert.equal((await rpc(reception,'lookup_reception_members_v1',{p_club_id:clubDenied,p_term:'DUPLICATE'})).status,403);results.push({name:stage,status:'PASS'});
 stage='lookup_recovery_revokes_only_lookup_and_preserves_photos';
 const fingerprint=sql("SELECT md5(string_agg(row_to_json(v)::text,',' ORDER BY id)) FROM floor_private.club_member_portrait_versions v");
 sql(readFileSync(new URL('../../supabase/pending-tests/reception_lookup_portrait_v1_revoke_rollback.sql',import.meta.url),'utf8'));
 assert.equal((await rpc(reception,'lookup_reception_members_v1',{p_club_id:clubA,p_term:'DUPLICATE'})).status,403);
 assert.equal(sql("SELECT md5(string_agg(row_to_json(v)::text,',' ORDER BY id)) FROM floor_private.club_member_portrait_versions v"),fingerprint);
 assert.equal((await fetch(portraits[manual])).status,200);
 sql('GRANT EXECUTE ON FUNCTION public.lookup_reception_members_v1(uuid,text) TO authenticated;');
 assert.equal((await rpc(reception,'lookup_reception_members_v1',{p_club_id:clubA,p_term:'DUPLICATE'})).status,200);results.push({name:stage,status:'PASS'});
 // Private runner file only; never included in artifact patterns. No bearer saved.
 writeFileSync(process.argv[4],JSON.stringify({email:reception.email,password:reception.password,clubA,clubB,manual,fallback,override,otherClubMember,portraits,fallbackOwner,fallbackReception},null,2),{mode:0o600});
}catch(error){results.push({name:stage,status:'FAIL',error:safe(error.message),stack:safe(error.stack)});process.exitCode=1;}
finally{writeFileSync(process.argv[3],JSON.stringify({scope:'Actual source-backed role/scope/lookup functions and real GoTrue/Storage on related TEST schema; not final schema.',results},null,2));console.log(JSON.stringify(results.map(({name,status,error})=>({name,status,error}))));}
