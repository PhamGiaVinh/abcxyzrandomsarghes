import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from '@playwright/test';

const env=JSON.parse(readFileSync(process.argv[2],'utf8')),state=JSON.parse(readFileSync(process.argv[3],'utf8')),api=new URL(env.API_URL),app='http://127.0.0.1:5610';assert.equal(api.hostname,'127.0.0.1');
const safe=value=>{let text=String(value??'');for(const secret of [env.ANON_KEY,env.SERVICE_ROLE_KEY,env.DB_URL,state.password])if(secret)text=text.replaceAll(secret,'[fixture-credential]');return text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[fixture-jwt]').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi,'[fixture-id]');};
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5610','--strictPort'],{stdio:'ignore',env:{...process.env,VITE_SUPABASE_URL:api.href.replace(/\/$/,''),VITE_SUPABASE_PUBLISHABLE_KEY:env.ANON_KEY,VITE_CLUB_PLAYER_PORTRAITS:'true',VITE_RECEPTION_DESK_V1:'true'}});
const results=[];let browser,stage='setup';
try{
 let ready=false;for(let i=0;i<80;i++){try{ready=(await fetch(app+'/tests/clubPlayerPortrait/browser.fixture.html')).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,250));}assert(ready,'owned Desk Vite fixture');assert.equal(server.exitCode,null);
 browser=await chromium.launch({headless:true});
 for(const [label,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){
  stage=label+'_actual_workspace_search_photos_fallback_club_switch_and_reload';const context=await browser.newContext({viewport});
  try{
   let writes=0,lookups=0;const errors=[];
   await context.addInitScript(()=>localStorage.setItem('vinpoker.lang','vi'));
   await context.route('**/*',route=>{const r=route.request(),url=new URL(r.url());if(!['127.0.0.1','localhost'].includes(url.hostname))return route.abort('blockedbyclient');if(url.pathname==='/rest/v1/rpc/lookup_reception_members_v1')lookups++;if(url.pathname.startsWith('/storage/v1/object/')&&r.method()==='POST')writes++;if(url.pathname==='/rest/v1/rpc/club_player_portrait_v1'&&r.method()==='POST'&&r.postDataJSON()?.p_action!=='read')writes++;return route.continue();});
   const page=await context.newPage();page.on('pageerror',e=>errors.push(safe(e.message)));
   await page.goto(app+'/tests/clubPlayerPortrait/browser.fixture.html?mode=desk');await page.getByLabel('Email TEST').fill(state.email);await page.getByLabel('Mật khẩu TEST').fill(state.password);await page.getByRole('button',{name:'Đăng nhập TEST'}).click();
   const select=page.locator('select').first();await select.selectOption(state.clubA);
   const search=async()=>{await page.getByLabel('Tìm khách',{exact:true}).fill('DUPLICATE');await page.getByRole('button',{name:'Tìm khách',exact:true}).click();};
   const article=card=>page.locator('article').filter({hasText:'Mã thẻ: '+card});
   const verifyA=async()=>{
    await article('TEST-MANUAL-A').waitFor();assert.equal(await page.locator('article').count(),3);
    assert.equal(await article('TEST-MANUAL-A').locator('img').first().getAttribute('src'),state.portraits[state.manual]);
    assert.equal(await article('TEST-FALLBACK-A').locator('img').first().getAttribute('src'),state.fallbackOwner);
    assert.equal(await article('TEST-OVERRIDE-A').locator('img').first().getAttribute('src'),state.portraits[state.override]);
    assert.equal(await article('TEST-OTHER-B').count(),0);assert.equal(await article('TEST-DENIED-C').count(),0);
   };
   await search();await verifyA();assert.equal(writes,0);
   // This is the actual Workspace/Desk consuming actual lookup DTOs, not a photo callback.
   await select.selectOption(state.clubB);assert.equal(await page.locator('article').count(),0);await search();await article('TEST-OTHER-B').waitFor();assert.equal(await page.locator('article').count(),1);assert.equal(await article('TEST-OTHER-B').locator('img').first().getAttribute('src'),state.portraits[state.otherClubMember]);
   await page.reload();await page.locator('select').first().selectOption(state.clubA);await search();await verifyA();assert.equal(writes,0);assert(lookups>=3);assert.equal(errors.length,0,'no component runtime errors');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'actual workspace search has no horizontal overflow');
   await page.screenshot({path:process.argv[4].replace(/[.]json$/,'.'+label+'.png'),fullPage:true});results.push({name:stage,status:'PASS',viewport,lookupCalls:lookups,photoWrites:writes,duplicateNameHits:3,manualPhoto:true,linkedFallback:true,clubPhotoOverridesProfile:true,clubSwitchClearsRows:true,reloadRestoresCorrectLookup:true,scope:'Actual ReceptionWorkspace/Desk/AuthProvider and source-backed RPC/Storage on related schema; test entry is not full App router/final420/421.'});
   stage=label+'_actual_app_reception_route_lookup_reload_and_navigation';
   // Continue with the real session from password login; load the ordinary HTML
   // entry/main/App/Router/Layout, rather than the component test entry.
   const shellResponses=[];page.on('response',response=>{const u=new URL(response.url());if(response.status()>=400&&u.hostname==='127.0.0.1')shellResponses.push({path:u.pathname,status:response.status()});});
   await page.goto(app+'/reception',{waitUntil:'domcontentloaded'});await page.locator('select').first().selectOption(state.clubA);await search();await verifyA();
   await page.waitForFunction(()=>[...document.querySelectorAll('article img')].every(img=>img.complete&&img.naturalWidth>0));
   assert.equal(new URL(page.url()).pathname,'/reception');assert.equal(await page.locator('nav.fixed.bottom-0').count(),0,'operator route hides player bottom navigation');
   await page.getByRole('button',{name:'Vận hành CLB',exact:true}).click();await page.getByRole('menuitem',{name:'Lễ tân',exact:true}).click();await page.locator('select').first().selectOption(state.clubB);await search();await article('TEST-OTHER-B').waitFor();assert.equal(await page.locator('article').count(),1);
   await page.reload();await page.locator('select').first().selectOption(state.clubA);await search();await verifyA();
   assert.equal(writes,0);assert.equal(errors.length,0,'no full App runtime errors');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'actual App route has no horizontal overflow');
   await page.screenshot({path:process.argv[4].replace(/[.]json$/,'.'+label+'.full-app.png'),fullPage:true});results.push({name:stage,status:'PASS',viewport,actualMainAppRouterLayout:true,actualSessionRestored:true,operationsMenuNavigation:true,playerBottomNavHidden:true,photoWrites:writes,lookupCalls:lookups,missingUnrelatedShellEndpoints:shellResponses,scope:'Ordinary main/App/Router/Layout/Reception route with real GoTrue session and source-backed lookup/Storage on related schema. Missing unrelated shell endpoints are recorded, not stubbed. Not final420/421/production/device.'});
  }catch(error){const active=context.pages().at(-1);if(active){const diagnostics={url:safe(active.url()),body:safe(await active.locator('body').innerText().catch(()=>'' )).slice(0,4000)};await active.screenshot({path:process.argv[4].replace(/[.]json$/,'.'+label+'.failure.png'),fullPage:true}).catch(()=>{});throw new Error(safe(error.message)+'\n'+JSON.stringify(diagnostics));}throw error;}finally{await context.close();}
 }
}catch(error){results.push({name:stage,status:'FAIL',error:safe(error.message),stack:safe(error.stack)});process.exitCode=1;}
finally{await browser?.close();server.kill();writeFileSync(process.argv[4],JSON.stringify({scope:'Owned actual Workspace/Desk search with real GoTrue password login and RPCs; related TEST schema only.',results},null,2));console.log(JSON.stringify(results.map(({name,status,error})=>({name,status,error}))));}
