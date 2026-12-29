// Actual PostgreSQL locks, separate backend PIDs. Run only on the named owned TEST clone.
import fs from 'node:fs';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const distro='PokerVision-P16-4C-Eval',database='vinpoker_media_club_v1_20261130';
const args=['-d',distro,'-u','postgres','--','/usr/lib/postgresql/17/bin/psql','-XqAt','-h','/tmp','-p','5548','-d',database,'-v','ON_ERROR_STOP=1'];
const sql=q=>{const r=cp.spawnSync('wsl.exe',args,{input:q,encoding:'utf8',timeout:20000,maxBuffer:2000000});if(r.status!==0)throw Error(JSON.stringify({status:r.status,signal:r.signal,error:r.error?.message,stderr:r.stderr,stdout:r.stdout}));return r.stdout.trim();};
assert.equal(sql('SHOW data_directory;'),'/tmp/vinpoker-l02-closed-20261126.eX6eAP');
const prefix=crypto.randomBytes(4).toString('hex'),id=n=>`${prefix}-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),actor=id(3),club=id(11),tour=id(21),photo=id(51),post=id(61),path=tour+'/'+id(41)+'.png',postPath=club+'/'+post+'/'+id(42)+'.png';
const sourceHashes=Object.fromEntries(['368_club_registry_owner_status_authority','369_club_media_membership_posts','370_club_media_storage_gallery'].map(name=>{
 const path=new URL('../../supabase/migrations/20270128000'+name+'_v1.sql',import.meta.url);
 return [path.pathname.split('/').pop(),crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')];
}));
const installedFunctions=JSON.parse(sql(`SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'definition_md5_lf',md5(replace(pg_get_functiondef(p.oid),chr(13),'')),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text) ORDER BY p.oid::regprocedure::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='floor_private' AND p.proname IN('guard_club_registry_authority_v1','club_media_can_manage_v1','club_media_can_publish_v1','club_media_storage_path_v1','club_media_storage_delete_guard_v1')) OR (n.nspname='public' AND p.proname IN('get_my_club_media_scope_v1','media_club_ids','publish_club_media_post_v1','get_club_media_posts_v1','publish_club_gallery_photo_v1','remove_club_gallery_photo_v1'));`));
const receipt={production:false,database,prefix,sourceHashes,installedFunctions,cases:[]};const children=[];
const acting=`SET LOCAL request.jwt.claim.sub='${actor}'; SET LOCAL request.jwt.claims='{"sub":"${actor}","role":"authenticated"}'; SET LOCAL ROLE authenticated;`;
const publish=`SELECT public.publish_club_gallery_photo_v1('${tour}','${photo}','${path}');`;
const remove=`SELECT public.remove_club_gallery_photo_v1('${tour}','${photo}','${path}');`;
const publishPost=`SELECT public.publish_club_media_post_v1('${club}','${post}','Lock test','Public TEST',ARRAY['${postPath}']);`;
const grant=()=>sql(`INSERT INTO public.club_media(club_id,user_id,granted_by) VALUES('${club}','${actor}','${owner}') ON CONFLICT DO NOTHING;`);
const revoke=()=>sql(`DELETE FROM public.club_media WHERE club_id='${club}' AND user_id='${actor}';`);
const count=(table,where)=>sql(`SELECT count(*) FROM ${table} WHERE ${where};`);
const key=`SELECT pg_advisory_xact_lock(hashtextextended('club-gallery:${tour}',0));`;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function session(name,commands,hold=false){const child=cp.spawn('wsl.exe',args,{windowsHide:true});const s={child,name,out:'',err:'',done:null,hold};children.push(s);child.stdout.on('data',b=>{s.out+=b;});child.stderr.on('data',b=>{s.err+=b;});s.done=new Promise(r=>child.once('close',code=>r(code)));child.stdin.write(`\\set VERBOSITY verbose\nSET application_name='${name}';\nBEGIN;\n${commands}\n`);if(hold)child.stdin.write('\\echo OWNED_LOCK_READY\n');else child.stdin.end('COMMIT;\n');return s;}
async function held(s){for(let i=0;i<60;i++){if(s.out.includes('OWNED_LOCK_READY'))return;if(s.child.exitCode!==null)throw Error(s.err);await wait(50);}throw Error('lock session not ready '+s.name);}
async function waiting(s){for(let i=0;i<60;i++){if(sql(`SELECT count(*) FROM pg_stat_activity WHERE application_name='${s.name}' AND wait_event_type='Lock';`)==='1')return;if(s.child.exitCode!==null)throw Error('caller did not wait '+s.err+s.out);await wait(50);}throw Error('no observed PostgreSQL lock wait');}
async function release(s){s.child.stdin.end('COMMIT;\n');assert.equal(await s.done,0,s.err);}
async function denied(s,state='42501'){assert.notEqual(await s.done,0,s.out+s.err);assert.ok(s.err.includes(state),s.err);}
const pass=name=>{receipt.cases.push({name,status:'PASS'});console.log(name+' PASS');};
try{
 sql(`BEGIN; INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES('${owner}','${prefix}-lock-owner@example.test','{}'),('${actor}','${prefix}-lock-media@example.test','{}'); INSERT INTO public.clubs(id,name,owner_id,region,status) VALUES('${club}','Media lock TEST','${owner}','TEST','approved'); INSERT INTO public.tournaments(id,club_id,name,live_status) VALUES('${tour}','${club}','Media lock TEST','registering'); INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('tournament-photos','${path}','{"mimetype":"image/png","size":68}'),('club-media-posts','${postPath}','{"mimetype":"image/png","size":68}'); COMMIT;`);grant();
 let blocker=session(prefix+'-hold-advisory',key,true);await held(blocker);let caller=session(prefix+'-publish-revoke',acting+publish);await waiting(caller);revoke();await release(blocker);await denied(caller);assert.equal(count('public.tournament_photos',`id='${photo}'`),'0');pass('gallery publication rechecks membership after advisory wait');
 grant();sql('BEGIN;'+acting+publish+'COMMIT;');blocker=session(prefix+'-hold-remove',key,true);await held(blocker);caller=session(prefix+'-remove-revoke',acting+remove);await waiting(caller);revoke();await release(blocker);await denied(caller);assert.equal(count('public.tournament_photos',`id='${photo}'`),'1');pass('gallery removal rechecks membership after advisory wait');
 grant();blocker=session(prefix+'-hold-gallery-row',`SELECT id FROM public.tournament_photos WHERE id='${photo}' FOR UPDATE;`,true);await held(blocker);caller=session(prefix+'-row-remove-revoke',acting+remove);await waiting(caller);revoke();await release(blocker);await denied(caller);assert.equal(count('public.tournament_photos',`id='${photo}'`),'1');pass('gallery removal rechecks membership after metadata row wait');
 grant();sql('BEGIN;'+acting+remove+'COMMIT;');blocker=session(prefix+'-hold-object',`SELECT id FROM storage.objects WHERE bucket_id='tournament-photos' AND name='${path}' FOR UPDATE;`,true);await held(blocker);caller=session(prefix+'-object-revoke',acting+publish);await waiting(caller);revoke();await release(blocker);await denied(caller);assert.equal(count('public.tournament_photos',`id='${photo}'`),'0');pass('gallery publication rechecks membership after object wait');
 grant();blocker=session(prefix+'-hold-post-object',`SELECT id FROM storage.objects WHERE bucket_id='club-media-posts' AND name='${postPath}' FOR UPDATE;`,true);await held(blocker);caller=session(prefix+'-post-revoke',acting+publishPost);await waiting(caller);revoke();await release(blocker);await denied(caller);assert.equal(count('public.club_media_posts',`id='${post}'`),'0');pass('post publication rechecks membership after object wait');
 grant();blocker=session(prefix+'-publish-hold',acting+publishPost,true);await held(blocker);caller=session(prefix+'-delete-post-image',`SET LOCAL storage.allow_delete_query='true';`+acting+`DELETE FROM storage.objects WHERE bucket_id='club-media-posts' AND name='${postPath}';`);await waiting(caller);await release(blocker);await denied(caller);assert.equal(count('public.club_media_posts',`id='${post}'`),'1');assert.equal(count('storage.objects',`bucket_id='club-media-posts' AND name='${postPath}'`),'1');pass('waiting Storage deletion cannot remove a newly published post image');
 // Match the transaction-local setting used by official Storage's delete query.
 blocker=session(prefix+'-gallery-hold',acting+publish,true);await held(blocker);caller=session(prefix+'-delete-gallery-image',`SET LOCAL storage.allow_delete_query='true';`+acting+`DELETE FROM storage.objects WHERE bucket_id='tournament-photos' AND name='${path}';`);await waiting(caller);await release(blocker);await denied(caller);assert.equal(count('public.tournament_photos',`id='${photo}'`),'1');assert.equal(count('storage.objects',`bucket_id='tournament-photos' AND name='${path}'`),'1');pass('waiting Storage deletion cannot remove a newly published gallery image');
 receipt.result='PASS';
}catch(e){receipt.result='FAIL';receipt.error=e.stack;console.error(e.stack);process.exitCode=1;}
finally{for(const s of children){if(s.child.exitCode===null){try{s.child.stdin.end('ROLLBACK;\n');}catch{}s.child.kill();}}if(process.env.CLUB_MEDIA_EVIDENCE_PATH)fs.writeFileSync(process.env.CLUB_MEDIA_EVIDENCE_PATH,JSON.stringify(receipt,null,2)+'\n');}
