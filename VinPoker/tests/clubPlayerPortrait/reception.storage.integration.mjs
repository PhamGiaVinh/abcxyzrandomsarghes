import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),base=new URL(env.API_URL),database=new URL(env.DB_URL);
for(const url of [base,database])assert.equal(url.hostname,'127.0.0.1','owned loopback fixture required');
const jpeg=readFileSync(new URL('./swatch.jpg',import.meta.url)),results=[];
const sql=query=>execFileSync('psql',[database.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim();
async function signup(label){
 const response=await fetch(new URL('/auth/v1/signup',base),{method:'POST',headers:{apikey:env.ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:`portrait-${label}-${randomUUID()}@example.test`,password:randomBytes(24).toString('hex')})});
 assert(response.ok,`local signup HTTP ${response.status}`);const session=await response.json();assert(session.user?.id&&session.access_token);const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${session.user.id}'`),'1');return {id:session.user.id,token:session.access_token};
}
const headers=user=>({apikey:env.ANON_KEY,Authorization:'Bearer '+user.token,'Content-Type':'application/json'});
const club=randomUUID(),member=randomUUID(),upload=randomUUID();let stage='setup';
async function rpc(user,action,expected=null,id=null){const response=await fetch(new URL('/rest/v1/rpc/club_player_portrait_v1',base),{method:'POST',headers:headers(user),body:JSON.stringify({p_context:{kind:'member',club,member,expected_member:member,allow_table_display:true},p_action:action,p_expected:expected,p_upload:id})});const data=await response.json();return {status:response.status,data};}
try{
 const owner=await signup('owner'),reception=await signup('reception');
 sql(`INSERT INTO public.clubs(id,owner_id) VALUES('${club}','${owner.id}');INSERT INTO public.club_members VALUES('${member}','${club}','TEST Reception Portrait',NULL);INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${reception.id}',true,'${owner.id}');`);
 stage='existing_owner_storage_control';assert.equal((await rpc(owner,'prepare',null,upload)).status,200);
 const response=await fetch(new URL('/storage/v1/object/club-player-portraits/'+upload+'.jpg',base),{method:'POST',headers:{...headers(owner),'Content-Type':'image/jpeg','x-upsert':'false'},body:jpeg});assert(response.ok,`owner JPEG upload HTTP ${response.status}`);
 const saved=await rpc(owner,'read');assert.equal(saved.status,200);assert.equal(saved.data.version,upload);assert.equal(new URL(saved.data.url).origin,base.origin);const image=await fetch(saved.data.url);assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),jpeg);results.push({name:stage,status:'PASS'});
 stage='assigned_reception_reads_exact_member_portrait';const read=await rpc(reception,'read');assert.equal(read.status,200,`assigned Reception must read its club member portrait, HTTP ${read.status}`);assert.equal(read.data.member,member);assert.equal(read.data.version,upload);results.push({name:stage,status:'PASS'});
}catch(error){results.push({name:stage,status:'FAIL',error:error instanceof Error?error.message:'fixture failed'});throw error;}
finally{
 const probe=JSON.parse(sql("SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM floor_private.reception_storage_probe p"));writeFileSync(process.argv[3],JSON.stringify({scope:'Owned minimal portrait fixture with real GoTrue/PostgREST/Storage; no final app-schema or browser proof.',results,storageDatabaseContext:probe},null,2));
}
