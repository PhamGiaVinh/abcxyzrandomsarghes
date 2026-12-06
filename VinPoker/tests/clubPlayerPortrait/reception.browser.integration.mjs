import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {chromium} from '@playwright/test';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),api=new URL(env.API_URL),db=new URL(env.DB_URL),app='http://127.0.0.1:5610';
for(const url of [api,db])assert.equal(url.hostname,'127.0.0.1','owned loopback fixture only');
const sql=query=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const privateValues=new Set([env.ANON_KEY,env.SERVICE_ROLE_KEY,env.DB_URL]);
const safe=value=>{let s=String(value??'');for(const secret of privateValues)if(secret)s=s.replaceAll(secret,'[fixture-credential]');return s.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[fixture-jwt]').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi,'[fixture-id]');};
async function signup(label){const email=`portrait-browser-${label}-${randomUUID()}@example.test`,password=randomBytes(24).toString('hex');privateValues.add(password);const r=await fetch(new URL('/auth/v1/signup',api),{method:'POST',headers:{apikey:env.ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});assert(r.ok,'owned GoTrue signup');const data=await r.json();assert(data.user?.id,'actual user required');return {id:data.user.id,email,password};}
const results=[];let browser,stage='setup',diagnostics={};
// Restore only declared API grants after the separate pinned recovery acceptance.
// Never apply this TEST restoration to a hosted project.
const server=spawn(process.platform==='win32'?'node.exe':'node',['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5610','--strictPort'],{stdio:'ignore',env:{...process.env,VITE_SUPABASE_URL:api.href.replace(/\/$/,''),VITE_SUPABASE_PUBLISHABLE_KEY:env.ANON_KEY,VITE_CLUB_PLAYER_PORTRAITS:'true'}});
try{
 sql("GRANT EXECUTE ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid),public.reception_portrait_receipt_v1(uuid,uuid,uuid),public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) TO authenticated");
 let ready=false;for(let i=0;i<80;i++){try{ready=(await fetch(app+'/tests/clubPlayerPortrait/browser.fixture.html')).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready,'owned Vite fixture ready');
 browser=await chromium.launch({headless:true});
 for(const [label,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){
  stage=label+'_real_auth_storage_lost_ack_reopen';const owner=await signup(label+'-owner'),reception=await signup(label+'-reception'),club=randomUUID(),member=randomUUID();
  sql(`INSERT INTO public.clubs(id,owner_id) VALUES('${club}','${owner.id}');INSERT INTO public.club_members(id,club_id,full_name,player_user_id,member_card_id) VALUES('${member}','${club}','TEST Browser Guest',NULL,'TEST-${member}');INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by) VALUES('${club}','${reception.id}',true,'${owner.id}')`);
  const before=sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),context=await browser.newContext({viewport});
  try{
   let storagePosts=0,prepares=0,lost=false,abortNextUpload=false,dropCancelAck=false,cancelCalls=0,blockedUpload=null;
   diagnostics={pageErrors:[],httpErrors:[],storageCommitStatus:null};
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!['127.0.0.1','localhost'].includes(url.hostname))return route.abort('blockedbyclient');
    if(url.pathname==='/rest/v1/rpc/club_player_portrait_v1'&&request.method()==='POST'){try{if(request.postDataJSON().p_action==='prepare')prepares++;}catch{}}
    if(url.pathname.startsWith('/storage/v1/object/club-player-portraits/')&&request.method()==='POST'){
     storagePosts++;if(abortNextUpload){abortNextUpload=false;blockedUpload=url.pathname.split('/').at(-1).replace(/[.]jpg$/,'');return route.abort('failed');}if(!lost){lost=true;const response=await route.fetch();diagnostics.storageCommitStatus=response.status();if(!response.ok())return route.fulfill({response});return route.abort('failed');}
    }
    if(url.pathname==='/rest/v1/rpc/cancel_reception_portrait_v1'&&request.method()==='POST'){cancelCalls++;if(dropCancelAck){dropCancelAck=false;const response=await route.fetch();diagnostics.cancelCommitStatus=response.status();if(!response.ok())return route.fulfill({response});return route.abort('failed');}}
    return route.continue();
   });
   const page=await context.newPage();
   page.on('pageerror',error=>diagnostics.pageErrors.push(safe(error.message)));
   page.on('response',response=>{if(response.status()>=400){const url=new URL(response.url());diagnostics.httpErrors.push({path:safe(url.pathname),status:response.status()});}});
   await page.goto(app+'/tests/clubPlayerPortrait/browser.fixture.html?club='+club+'&member='+member);
   await page.getByLabel('Email TEST').fill(reception.email);await page.getByLabel('Mật khẩu TEST').fill(reception.password);await page.getByRole('button',{name:'Đăng nhập TEST'}).click();
   await page.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await page.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});
   await page.waitForFunction(()=>document.querySelector('input[type=file]:not([capture])')?.disabled===false);
   assert.equal(await page.locator('input[capture]').getAttribute('capture'),'environment');
   const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const g=canvas.getContext('2d');g.fillStyle='#246456';g.fillRect(0,0,640,480);return canvas.toDataURL('image/png').split(',')[1];});
   const pick=async(data=png)=>{const picker=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Chọn ảnh',exact:true}).click();await (await picker).setFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});};await pick();
   await page.getByAltText('Ảnh xem trước',{exact:true}).waitFor();assert(await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).isDisabled(),'explicit consent required');assert.equal(storagePosts,0);
   await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).click();await page.getByRole('button',{name:'Xác nhận lượt tải'}).waitFor();assert.equal(storagePosts,1);assert.equal(prepares,1);
   await page.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await page.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await page.getByRole('button',{name:'Xác nhận lượt tải'}).waitFor();assert.equal(storagePosts,1);assert.equal(prepares,1);
   await page.reload();await page.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await page.getByRole('button',{name:'Xác nhận lượt tải'}).waitFor();assert.equal(storagePosts,1);assert.equal(prepares,1);
   await page.getByRole('button',{name:'Xác nhận lượt tải'}).click();await page.getByRole('button',{name:'Xác nhận lượt tải'}).waitFor({state:'detached'});await page.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});await page.getByText('Đã xác nhận ảnh đã lưu.',{exact:true}).waitFor();
   const journal=await page.evaluate(()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('vinpoker:reception-portrait:v1:'));return key?JSON.parse(localStorage.getItem(key)):null;});assert.equal(journal?.state,'settled');assert(!('jpeg' in journal.intent),'settled storage drops JPEG');
   const id=journal.intent.id;assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${id}' AND club_id='${club}' AND member_id='${member}' AND actor_id='${reception.id}' AND published_at IS NOT NULL AND is_current`),'1');
   const image=await fetch(new URL('/storage/v1/object/public/club-player-portraits/'+id+'.jpg',api));assert.equal(image.status,200);assert.match(image.headers.get('content-type'),/image\/jpeg/);const bytes=new Uint8Array(await image.arrayBuffer());assert(bytes.length>0&&bytes.length<=131072);assert.equal(bytes[0],255);assert.equal(bytes[1],216);
   await page.getByAltText('Ảnh ở danh sách khách',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow');
   await page.waitForFunction(()=>{const img=document.querySelector('img[alt="Ảnh ở danh sách khách"]');return img?.complete&&img.naturalWidth>0;});
   const dimensions=await page.getByAltText('Ảnh ở danh sách khách',{exact:true}).evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight}));assert(dimensions.width>0&&dimensions.width<=384);assert.equal(dimensions.width,dimensions.height);
   assert.equal(sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),before);assert.equal(storagePosts,1);assert.equal(prepares,1);
   await page.screenshot({path:process.argv[3].replace(/\.json$/,'.'+label+'.png'),fullPage:true});results.push({name:stage,status:'PASS',viewport,storagePosts,prepareCalls:prepares,fullReloadReadOnlyRecovery:true,actualAuth:'GoTrue signup and password login through real AuthProvider; no injected session',jpegBytes:bytes.length,dimensions,scope:'Actual component/Auth/Storage on owned minimal schema, not full App route/final420/421/device camera'});
   stage=label+'_real_cancel_lost_ack_reload_and_new_nonce';abortNextUpload=true;dropCancelAck=true;
   await pick();await page.getByAltText('Ảnh xem trước',{exact:true}).waitFor();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).click();await page.getByRole('button',{name:'Hủy lượt tải đang chờ'}).waitFor();await page.getByRole('button',{name:'Tải lại đúng ảnh'}).waitFor();assert.equal(storagePosts,2);assert.equal(prepares,2);assert(blockedUpload);
   await page.getByRole('button',{name:'Hủy lượt tải đang chờ'}).click();await page.getByRole('button',{name:'Xác nhận hủy'}).waitFor();assert.equal(cancelCalls,1);
   await page.reload();await page.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await page.getByRole('button',{name:'Xác nhận hủy'}).waitFor();assert.equal(cancelCalls,1);assert.equal(storagePosts,2);assert.equal(prepares,2);
   await page.getByRole('button',{name:'Xác nhận hủy'}).click();await page.getByRole('button',{name:'Xác nhận hủy'}).waitFor({state:'detached'});await page.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});
   const cancelledJournal=await page.evaluate(()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('vinpoker:reception-portrait:v1:'));return JSON.parse(localStorage.getItem(key));});assert.equal(cancelledJournal.state,'cancelled');assert.equal(cancelledJournal.intent.id,blockedUpload);assert(!('jpeg' in cancelledJournal.intent));
   assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${blockedUpload}' AND cancelled_at IS NOT NULL AND published_at IS NULL AND NOT is_current`),'1');assert.equal(sql(`SELECT id FROM floor_private.club_member_portrait_versions WHERE club_id='${club}' AND member_id='${member}' AND is_current`),id);assert(!(await fetch(new URL('/storage/v1/object/public/club-player-portraits/'+blockedUpload+'.jpg',api))).ok);
   const replacementPng=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const g=canvas.getContext('2d');g.fillStyle='#bc6530';g.fillRect(0,0,640,480);return canvas.toDataURL('image/png').split(',')[1];});
   await pick(replacementPng);await page.getByAltText('Ảnh xem trước',{exact:true}).waitFor();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).click();await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).waitFor({state:'detached'});await page.getByText('Đã xác nhận ảnh đã lưu.',{exact:true}).waitFor();await page.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});
   const replacement=await page.evaluate(()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('vinpoker:reception-portrait:v1:'));return JSON.parse(localStorage.getItem(key));});assert.equal(replacement.state,'settled');assert.notEqual(replacement.intent.id,blockedUpload);assert.notEqual(replacement.intent.id,id);assert.equal(storagePosts,3);assert.equal(prepares,3);assert.equal(cancelCalls,1);
   const replacementImage=await fetch(new URL('/storage/v1/object/public/club-player-portraits/'+replacement.intent.id+'.jpg',api));assert.equal(replacementImage.status,200);const replacementBytes=Buffer.from(await replacementImage.arrayBuffer());assert.notEqual(Buffer.compare(Buffer.from(bytes),replacementBytes),0,'new nonce publishes the newly selected image');
   assert.equal((await fetch(new URL('/storage/v1/object/public/club-player-portraits/'+id+'.jpg',api))).status,200);assert.equal(sql(`SELECT md5(to_jsonb(m)::text) FROM public.club_members m WHERE id='${member}'`),before);
   await page.waitForFunction(expected=>{const img=document.querySelector('img[alt="Ảnh ở danh sách khách"]');return img?.src===expected&&img.complete&&img.naturalWidth>0;},new URL('/storage/v1/object/public/club-player-portraits/'+replacement.intent.id+'.jpg',api).href);
   await page.screenshot({path:process.argv[3].replace(/[.]json$/,'.'+label+'.cancel.png'),fullPage:true});results.push({name:stage,status:'PASS',viewport,cancellationCalls:cancelCalls,fullReloadReadOnlyRecovery:true,abortedUnpublishedAttempt:1,successfulPublishedPhotos:2,totalPrepareCalls:prepares,totalStorageAttempts:storagePosts,oldPublishedUrlPreserved:true,guestRowUnchanged:true,scope:'Actual component/Auth/Storage; minimal schema, not final App route/device camera'});
   stage=label+'_native_two_tab_stale_cancel_cannot_cancel_new_intent';
   // Gate just before acquiring the real Web Lock to reproduce a suspended tab.
   // Both tabs use the real shared journal and AuthProvider; no journal/session injection.
   abortNextUpload=true;await pick();await page.getByAltText('Ảnh xem trước',{exact:true}).waitFor();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Lưu ảnh hồ sơ'}).click();await page.getByRole('button',{name:'Tải lại đúng ảnh'}).waitFor();
   const staleId=blockedUpload,peer=await context.newPage();
   await peer.goto(page.url());await peer.getByRole('button',{name:'Ảnh hồ sơ khách'}).click();await peer.getByRole('button',{name:'Hủy lượt tải đang chờ'}).waitFor();
   await page.evaluate(()=>{const original=navigator.locks.request.bind(navigator.locks);navigator.locks.request=async(...args)=>{navigator.locks.request=original;window.__portraitLockPaused=true;await new Promise(resolve=>{window.__releasePortraitLock=resolve;});return original(...args);};});
   await page.getByRole('button',{name:'Hủy lượt tải đang chờ'}).click();await page.waitForFunction(()=>window.__portraitLockPaused===true);
   await peer.getByRole('button',{name:'Hủy lượt tải đang chờ'}).click();await peer.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});
   abortNextUpload=true;const chooser=peer.waitForEvent('filechooser');await peer.getByRole('button',{name:'Chọn ảnh',exact:true}).click();await (await chooser).setFiles({name:'synthetic-peer.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
   await peer.getByAltText('Ảnh xem trước',{exact:true}).waitFor();await peer.getByRole('checkbox').check();await peer.getByRole('button',{name:'Lưu ảnh hồ sơ'}).click();await peer.getByRole('button',{name:'Tải lại đúng ảnh'}).waitFor();
   const newId=blockedUpload;assert.notEqual(newId,staleId);const cancelBefore=cancelCalls,prepareBefore=prepares,postsBefore=storagePosts;
   const versionsBefore=sql(`SELECT md5(string_agg(to_jsonb(v)::text,',' ORDER BY id)) FROM floor_private.club_member_portrait_versions v WHERE club_id='${club}' AND member_id='${member}'`);
   await page.evaluate(()=>window.__releasePortraitLock());await page.getByText('Lượt tải đã thay đổi từ phiên khác. Hãy xác minh lại trước khi thao tác.',{exact:true}).waitFor();
   assert.equal(cancelCalls,cancelBefore,'stale tab must issue no cancellation for newer journal');assert.equal(prepares,prepareBefore);assert.equal(storagePosts,postsBefore);
   assert.equal(sql(`SELECT md5(string_agg(to_jsonb(v)::text,',' ORDER BY id)) FROM floor_private.club_member_portrait_versions v WHERE club_id='${club}' AND member_id='${member}'`),versionsBefore);
   assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id='${newId}' AND cancelled_at IS NULL AND published_at IS NULL`),'1');
   await page.screenshot({path:process.argv[3].replace(/[.]json$/,'.'+label+'.two-tab.png'),fullPage:true});
   await peer.getByRole('button',{name:'Hủy lượt tải đang chờ'}).click();await peer.getByLabel('Chọn ảnh',{exact:true}).waitFor({state:'attached'});await peer.close();
   assert.equal(sql(`SELECT count(*) FROM floor_private.club_member_portrait_versions WHERE id IN ('${staleId}','${newId}') AND cancelled_at IS NOT NULL AND published_at IS NULL`),'2');
   assert.equal((await fetch(new URL('/storage/v1/object/public/club-player-portraits/'+replacement.intent.id+'.jpg',api))).status,200);
   results.push({name:stage,status:'PASS',viewport,actualPages:2,sharedRealAuthAndJournal:true,controlledInterleaving:'suspend selected action before real Web Lock; peer cancels old and prepares new via UI; resume stale action',staleActionCancellationCalls:cancelCalls-cancelBefore-1,staleActionWrites:0,newerIntentPreserved:true,bothPendingAttemptsExplicitlyCancelled:true,currentPublishedImagePreserved:true,scope:'Actual two-page component/Auth/Storage on related TEST schema; not final App route/device'});
  }finally{await context.close();}
 }
}catch(error){results.push({name:stage,status:'FAIL',error:safe(error?.message),stack:safe(error?.stack),diagnostics});process.exitCode=1;}
finally{await browser?.close();server.kill();writeFileSync(process.argv[3],JSON.stringify({scope:'Owned loopback real AuthProvider/component/Storage browser fixture; no production or final App-schema claim',results},null,2));console.log(JSON.stringify(results.map(({name,status,error})=>({name,status,error}))));}

