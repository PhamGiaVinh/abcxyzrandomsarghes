import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {parseSync,transformSync} from '@swc/core';

// Executes actual panel callback, with modeled state/read seams, not React/Auth/HTTP.
const source=readFileSync(new URL('../../src/components/tracker/voice/TrackerVoicePanel.tsx',import.meta.url),'utf8');
const tree=parseSync(source,{syntax:'typescript',tsx:true});let callback,effect,connectCallback,disconnectCallback,deviceEffect,boardCallback,holeCallback,finishCallback,actionCallback;
const slice=node=>Buffer.from(source).subarray(node.span.start-tree.span.start,node.span.end-tree.span.start).toString();
function visit(node){
 if(!node||typeof node!=='object')return;
 if(node.type==='VariableDeclarator'&&node.id.value==='refreshRuntime')callback=node.init.arguments[0].expression;
 if(node.type==='VariableDeclarator'&&node.id.value==='connect')connectCallback=node.init;
 if(node.type==='VariableDeclarator'&&node.id.value==='disconnect')disconnectCallback=node.init;
 if(node.type==='VariableDeclarator'&&node.id.value==='confirmBoardAssist')boardCallback=node.init;
 if(node.type==='VariableDeclarator'&&node.id.value==='confirmHoleCardsAssist')holeCallback=node.init;
 if(node.type==='VariableDeclarator'&&node.id.value==='confirmFinishAssist')finishCallback=node.init;
 if(node.type==='VariableDeclarator'&&node.id.value==='confirmAssist')actionCallback=node.init;
 if(node.type==='CallExpression'&&node.callee.value==='useEffect'){
  const candidate=node.arguments[0]?.expression;
  if(candidate&&slice(candidate).includes('void refreshRuntime();'))effect=candidate;
  if(candidate&&slice(candidate).includes('const handleOffline'))deviceEffect=candidate;
 }
 for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);}
}
visit(tree);assert.ok(callback);assert.ok(effect);
const expression=Buffer.from(source).subarray(callback.span.start-tree.span.start,callback.span.end-tree.span.start).toString();
const code=transformSync('const refresh='+expression+';refresh;',{jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code;
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const observerSource=readFileSync(new URL('../../src/lib/tournament/observeTrackerContextRead.ts',import.meta.url),'utf8');
const observerCode=transformSync(observerSource.replace('export async function','async function')+'\nobserveTrackerContextRead;',{
 jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code;
function observation(){
 const timers=new Map();let id=0;
 const observeTrackerContextRead=runInNewContext(observerCode,{Error,
  setTimeout:(callback,delay)=>{const token=++id;timers.set(token,{callback,delay});return token;},clearTimeout:token=>timers.delete(token)});
 return {observeTrackerContextRead,timers,expire:()=>{assert.equal(timers.size,1,'actual read observer must schedule a deadline');const timer=[...timers.values()][0];assert.equal(timer.delay,10_000);timer.callback();}};
}
function fixture(){
 const first=deferred(),second=deferred(),queue=[first,second],writes=[];
 const runtimeReadGenerationRef={current:0},runtimeScopeRef={current:'scope'};
 const clock=observation();
 const read=runInNewContext(code,{Error,observeTrackerContextRead:clock.observeTrackerContextRead,hook:{tournamentId:'tour',tournamentTableId:'table'},runtimeOverride:null,
  loadRuntimeOverride:()=>queue.shift().promise,runtimeReadGenerationRef,
  runtimeScopeKey:'scope',runtimeScopeRef,
  setRuntime:value=>writes.push(['runtime',value]),setRuntimeError:value=>writes.push(['error',value])});
 return {first,second,read,writes,runtimeReadGenerationRef,runtimeScopeRef,queue,clock};
}
test('old runtime success cannot overwrite a newer verified read',async()=>{
 const f=fixture(),old=f.read(),next=f.read();f.second.resolve({version:2});await next;
 const writes=f.writes.length;f.first.resolve({version:1});assert.equal(await old,null);
 assert.equal(f.writes.length,writes);assert.equal(f.writes[0][1].version,2);
});
test('old runtime rejection cannot erase a newer verified read',async()=>{
 const f=fixture(),old=f.read(),next=f.read();f.second.resolve({version:2});await next;
 const writes=f.writes.length;f.first.reject(new Error('old read failed'));await old;
 assert.equal(f.writes.length,writes);
});
test('invalidated read cannot publish into a replaced panel scope',async()=>{
 const f=fixture(),old=f.read();++f.runtimeReadGenerationRef.current;
 f.first.resolve({version:1});assert.equal(await old,null);assert.deepEqual(f.writes,[]);
});
test('captured callback cannot start an old-scope read after scope replacement',async()=>{
 const f=fixture();f.runtimeScopeRef.current='other-table';assert.equal(await f.read(),null);
 assert.equal(f.queue.length,2);assert.deepEqual(f.writes,[]);
});
test('current successful read and current rejected read still update runtime/error',async()=>{
 const f=fixture(),first=f.read();const runtime={version:1};f.first.resolve(runtime);
 assert.equal(await first,runtime);assert.equal(f.writes[0][1],runtime);
 const next=f.read();f.second.reject(new Error('current network failure'));assert.equal(await next,null);
 assert.equal(f.writes.at(-2)[0],'runtime');assert.equal(f.writes.at(-2)[1],null);
 assert.equal(f.writes.at(-1)[1],'current network failure');
});
test('actual runtime effect cleanup invalidates its unfinished request',async()=>{
 const f=fixture();let pending;
 const effectCode=transformSync('const effect='+slice(effect)+';effect;',{jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code;
 const run=runInNewContext(effectCode,{runtimeReadGenerationRef:f.runtimeReadGenerationRef,refreshRuntime:()=>{pending=f.read();return pending;}});
 const cleanup=run();assert.equal(typeof cleanup,'function');cleanup();f.first.resolve({version:1});
 assert.equal(await pending,null);assert.deepEqual(f.writes,[]);
});
test('hanging runtime read times out, clears stale authority and permits explicit retry only',async()=>{
 const f=fixture(),pending=f.read();f.clock.expire();assert.equal(await pending,null);
 assert.equal(f.queue.length,1);assert.equal(f.writes.at(-2)[1],null);
 assert.match(f.writes.at(-1)[1],/Hết thời gian tải quyền Voice/);assert.equal(f.clock.timers.size,0);
 const writes=f.writes.length;f.first.resolve({version:'late'});await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
 const retry=f.read();const current={version:2};f.second.resolve(current);assert.equal(await retry,current);assert.equal(f.clock.timers.size,0);
});

function connectionFixture(){
 assert.ok(connectCallback);assert.ok(disconnectCallback);
 const pending=deferred(),writes=[],runtime={can_mint_session:true,config:{provider_model:'test'},correction_pending:false};
 let callbacks,waiting=false,connections=0,disconnects=0;
 const refreshRuntime=()=>waiting?pending.promise:Promise.resolve(runtime);
 const provider={kind:'openai_realtime',connect:async handlers=>{connections++;callbacks=handlers;},disconnect:async()=>{disconnects++;}};
 const sandbox={Error,speaking:{current:false},receiveSpeech:{current:()=>false},previewSpeech:{current:()=>{}},performance:{now:()=>1},runtime,runtimeError:null,refreshRuntime,refreshRuntimeRef:{current:refreshRuntime},
  providerOverride:provider,providerRef:{current:provider},hook:{tournamentId:'tour',tournamentTableId:'table',handId:'hand',manualActionGenerationRef:{current:0}},
  manualGeneration:0,captureGeneration:{current:0},handStepRef:{current:'step-1'},revealFlight:{current:null},turnRef:{current:'turn-1'},partialTurnRef:{current:null},uncertainPartial:{current:false},
  connectionGenerationRef:{current:0},connectionScopeKey:'scope',connectionScopeRef:{current:'scope'},runtimeScopeRef:{current:'hand-scope'},
  runtimeReadGenerationRef:{current:0},
  pendingAmountPrefixRef:{current:null},micTestActiveRef:{current:false},micTestFinalCountRef:{current:0},micTestMaxLevelRef:{current:0},
  runtimeRef:{current:runtime},finalReceivedAtRef:{current:new Map()},handsFreeActionCommitRef:{current:null},
  statusRef:{current:'listening'},cancelPendingActionRef:{current:null},
  isTrackerVoiceGeminiLiveModel:()=>false,isIncompleteAmountCommand:()=>false,combineSplitAmountFinal:()=>null,
 };
 for(const name of new Set((slice(connectCallback)+slice(disconnectCallback)+slice(deviceEffect)).match(/\bset[A-Z]\w+/g)))sandbox[name]=value=>writes.push([name,value]);
 const compiled=transformSync('const connect='+slice(connectCallback).replaceAll('import.meta.env.VITE_TRACKER_VOICE_PROVIDER','undefined')+';const disconnect='+slice(disconnectCallback)+';({connect,disconnect});',{
  jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code;
 const functions=runInNewContext(compiled,sandbox);
 const events={};sandbox.window={addEventListener:(name,cb)=>{events[name]=cb;},removeEventListener:(name)=>{delete events[name];}};
 sandbox.navigator={mediaDevices:sandbox.window};
 const effectCode=transformSync('const effect='+slice(deviceEffect)+';effect;',{jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code;
 const mountDevices=()=>runInNewContext(effectCode,sandbox)();
 return {...functions,pending,writes,sandbox,events,mountDevices,disconnects:()=>disconnects,connections:()=>connections,wait:()=>{waiting=true;},emit:()=>callbacks.onTranscript({isFinal:true,providerEventId:'event',transcript:'call',capturedAt:'test'})};
}
test('speaker playback cannot publish a dealer transcript or enqueue a command',async()=>{
 const f=connectionFixture();await f.connect();
 const writes=f.writes.length;
 let received=0;
 f.sandbox.receiveSpeech.current=()=>{received++;return true;};
 f.sandbox.speaking.current=true;
 f.emit();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.writes.length,writes);assert.equal(received,0);
 f.sandbox.speaking.current=false;
 f.emit();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(received,1);
});
test('disconnect prevents pending transcript runtime refresh from creating a late attempt',async()=>{
 const f=connectionFixture();await f.connect();f.wait();f.emit();await f.disconnect();
 const writes=f.writes.length;f.pending.resolve(f.sandbox.runtime);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.writes.length,writes);assert.equal(f.writes.some(([name])=>name==='setFinalAttempt'),false);
});
test('callbacks from the disconnected provider cannot publish a new transcript',async()=>{
 const f=connectionFixture();await f.connect();await f.disconnect();const writes=f.writes.length;
 f.emit();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
});
test('a manual write starting before the next render fences the old microphone callback',async()=>{
 const f=connectionFixture();await f.connect();const writes=f.writes.length;
 ++f.sandbox.hook.manualActionGenerationRef.current;f.emit();
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
});
test('a retained provider accepts the next transcript only after the audio boundary advances',async()=>{
 const f=connectionFixture();await f.connect();
 let received=0;
 f.sandbox.receiveSpeech.current=()=>{received++;return true;};
 ++f.sandbox.hook.manualActionGenerationRef.current;
 f.emit();await new Promise(resolve=>setImmediate(resolve));assert.equal(received,0);
 f.sandbox.captureGeneration.current=f.sandbox.hook.manualActionGenerationRef.current;
 f.emit();await new Promise(resolve=>setImmediate(resolve));assert.equal(received,1);
 assert.equal(f.connections(),1);
});
test('a turn change within the same hand discards the old transcript while runtime is pending',async()=>{
 const f=connectionFixture();await f.connect();f.wait();f.emit();const writes=f.writes.length;
 f.sandbox.turnRef.current='turn-2';f.pending.resolve(f.sandbox.runtime);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
 assert.equal(f.writes.some(([name])=>name==='setFinalAttempt'),false);
});
test('a transcript awaiting a reveal cannot follow a manual action on a retained connection',async()=>{
 const f=connectionFixture();await f.connect();
 const reveal=deferred();f.sandbox.revealFlight.current=reveal.promise;
 f.emit();
 ++f.sandbox.hook.manualActionGenerationRef.current;
 ++f.sandbox.captureGeneration.current;
 f.sandbox.turnRef.current='turn-2';
 reveal.resolve(true);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.writes.some(([name])=>name==='setFinalAttempt'),false);
});
test('a step change while waiting for a showdown reveal drops the pending transcript',async()=>{
 const f=connectionFixture();await f.connect();
 let acknowledge;
 f.sandbox.revealFlight.current=new Promise(resolve=>{acknowledge=resolve;});
 f.emit();f.sandbox.handStepRef.current='step-2';acknowledge(true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.writes.some(([name])=>name==='setFinalAttempt'),false);
});
test('disconnect during initial runtime lookup never starts microphone provider',async()=>{
 const f=connectionFixture();f.wait();const pending=f.connect();await f.disconnect();const writes=f.writes.length;
 f.pending.resolve(f.sandbox.runtime);await pending;assert.equal(f.connections(),0);assert.equal(f.writes.length,writes);
});
test('hand transition while transcript runtime is pending discards the old event',async()=>{
 const f=connectionFixture();await f.connect();f.wait();f.emit();const writes=f.writes.length;
 f.sandbox.runtimeScopeRef.current='next-hand';f.pending.resolve(f.sandbox.runtime);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
 assert.equal(f.writes.some(([name])=>name==='setFinalAttempt'),false);
});
test('ongoing microphone uses latest runtime reader for the next hand without reconnecting',async()=>{
 const f=connectionFixture();await f.connect();f.sandbox.runtimeScopeRef.current='next-hand';
 const fresh={...f.sandbox.runtime,active_hand:{hand_id:'next-hand'}};
 let reads=0;f.sandbox.refreshRuntimeRef.current=async()=>{reads++;return fresh;};
 f.emit();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads,1);assert.equal(f.connections(),1);
 const attempt=f.writes.find(([name])=>name==='setFinalAttempt');assert.ok(attempt);assert.equal(attempt[1].runtimeSnapshot,fresh);
 await f.disconnect();
});
for(const event of ['offline','devicechange'])test(`${event} stops capture and invalidates pending transcript`,async()=>{
 const f=connectionFixture();let cancelled=0;f.sandbox.cancelPendingActionRef.current=()=>cancelled++;
 await f.connect();const cleanup=f.mountDevices();f.wait();f.emit();
 f.events[event]();assert.equal(f.disconnects(),1);const writes=f.writes.length;
 assert.equal(cancelled,1);assert.equal(f.connections(),1);
 f.pending.resolve(f.sandbox.runtime);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.writes.length,writes);
 f.emit();assert.equal(f.writes.length,writes);cleanup();assert.deepEqual(Object.keys(f.events),[]);
});
for(const event of ['offline','devicechange'])test(`${event} while idle does not start or stop a provider`,()=>{
 const f=connectionFixture();f.sandbox.statusRef.current='idle';const cleanup=f.mountDevices();
 f.events[event]();assert.equal(f.disconnects(),0);assert.equal(f.connections(),0);assert.deepEqual(f.writes,[]);cleanup();
});
test('offline during the initial context lookup cancels connection before microphone starts',async()=>{
 const f=connectionFixture();f.sandbox.statusRef.current='idle';f.wait();const cleanup=f.mountDevices();
 const pending=f.connect();f.events.offline();f.pending.resolve(f.sandbox.runtime);await pending;
 assert.equal(f.connections(),0);assert.equal(f.sandbox.statusRef.current,'offline');cleanup();
});
test('actual runtime timeout releases connecting without falsely claiming an assignment failure',async()=>{
 const runtime=fixture(),panel=connectionFixture();panel.sandbox.refreshRuntimeRef.current=runtime.read;
 const pending=panel.connect();runtime.clock.expire();await pending;
 assert.equal(panel.connections(),0);assert.equal(panel.writes.at(-2)[1],'error');
 assert.match(panel.writes.at(-1)[1],/Không xác minh được quyền Voice/);
 assert.doesNotMatch(panel.writes.at(-1)[1],/assignment/);
});

function boardFixture(candidate=boardCallback){
 assert.ok(candidate);
 const build=deferred(),commit=deferred(),writes=[];let calls=0,applied=0;
 const sandbox={Error,streaming:false,proposalProviderEventId:'test',receiptRef:{current:(version,id)=>writes.push(['receipt',version,id])},runtimeScopeKey:'scope',runtimeScopeRef:{current:'scope'},validationGenerationRef:{current:1},connectionGenerationRef:{current:1},
  assistCommitRef:{current:null},validationState:'validated',validatedReceipt:{voice_event_id:'root',state_version:'before',idempotency_key:'key',trace_id:'trace'},
  validatedProposal:{ok:true,intentDomain:'board',command:{rawTranscript:'flop',newCards:['Ah','5s','2d']},expectedWorkflowState:'enter_flop',expectedStreet:'flop',cumulativeCards:['Ah','5s','2d'],expectedExistingBoardCount:0},
  hook:{tournamentId:'tour',tournamentTableId:'table',handId:'hand',applyVoiceBoardReceipt:()=>{applied++;return true;}},
  buildVoiceBoardCanonicalRequest:()=>build.promise,commitBoardOverride:()=>{calls++;return commit.promise;},
  refreshRuntime:async()=>({active_hand:{hand_id:'hand',state_version:'after'}}),runtimeOverride:null};
 for(const name of ['setValidationState','setValidationError','setProposal','setValidatedProposal','setValidatedReceipt'])sandbox[name]=value=>writes.push([name,value]);
 const run=runInNewContext(transformSync('const confirm='+slice(candidate)+';confirm;',{jsc:{parser:{syntax:'typescript'},target:'es2022'}}).code,sandbox);
 return {run,build,commit,writes,sandbox,calls:()=>calls,applied:()=>applied};
}
test('Board double-click while canonical hashing is pending sends one mutation',async()=>{
 const f=boardFixture(),first=f.run(),second=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
 f.commit.resolve({state_version_after:'after'});await Promise.all([first,second]);assert.equal(f.calls(),1);assert.equal(f.applied(),1);
});
test('Board receipt after hand replacement cannot update the new hand',async()=>{
 const f=boardFixture(),pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
 f.sandbox.runtimeScopeRef.current='new-hand';const writes=f.writes.length;
 f.commit.resolve({state_version_after:'after'});await pending;assert.equal(f.applied(),0);assert.equal(f.writes.length,writes);
});
test('Board hashing completed after scope replacement does not send the old mutation',async()=>{
 const f=boardFixture(),pending=f.run();f.sandbox.runtimeScopeRef.current='new-hand';f.build.resolve({});
 // Resolve the modeled transport too so a broken implementation fails rather than hangs.
 f.commit.resolve({state_version_after:'after'});await pending;assert.equal(f.calls(),0);assert.equal(f.applied(),0);
});
test('old Board failure after disconnect does not restore the old proposal or error',async()=>{
 const f=boardFixture(),pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
 ++f.sandbox.connectionGenerationRef.current;const writes=f.writes.length;f.commit.reject(new Error('late network failure'));await pending;
 assert.equal(f.writes.length,writes);assert.equal(f.applied(),0);assert.equal(f.sandbox.assistCommitRef.current,null);
});
test('Board response cannot clear a newer guard while canonical readback is pending',async()=>{
 const f=boardFixture(),read=deferred();f.sandbox.refreshRuntime=()=>read.promise;
 const pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));f.commit.resolve({state_version_after:'after'});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.applied(),1);
 f.sandbox.runtimeScopeRef.current='new-hand';const newer=Promise.resolve(true);f.sandbox.assistCommitRef.current=newer;const writes=f.writes.length;
 read.resolve({active_hand:{hand_id:'hand',state_version:'after'}});await pending;
 assert.equal(f.writes.length,writes);assert.equal(f.sandbox.assistCommitRef.current,newer);
});
test('current Board hashing failure releases guard and preserves a visible retryable proposal',async()=>{
 const f=boardFixture(),pending=f.run();f.build.reject(new Error('hash unavailable'));await pending;
 assert.equal(f.calls(),0);assert.equal(f.sandbox.assistCommitRef.current,null);
 assert.deepEqual(f.writes.slice(-2),[['setValidationState','validated'],['setValidationError','hash unavailable']]);
});

function privateCommitFixture(kind){
 const f=boardFixture(kind==='hole'?holeCallback:finishCallback),s=f.sandbox;
 s.crypto=globalThis.crypto;s.mode='assist';s.providerRef={current:null};s.requestIdentitiesRef={current:new Map()};
 s.muckKey='';
 const attempt={muckedSeats:[],event:{providerEventId:'event',transcript:'test speech'},runtimeSnapshot:{config:{provider_model:'test'}},
  proposal:{expectedStateVersion:'before',command:{cards:['Ah','Kd']},player:{seatNumber:1,playerId:'player',entryNumber:1}},receipt:{settlement_origin:'test',settlement_digest:'digest'}};
 s.privateHoleCardsAttemptsRef={current:[attempt]};s.finishAttempt=attempt;
 for(const name of ['setPrivateHoleCardsAttempts','setConfirmedHoleSeat','setFinishAttempt','setFinalTranscript'])s[name]=value=>f.writes.push([name,value]);
 s.buildVoiceHoleCardsCanonicalRequest=s.buildVoiceFinishCanonicalRequest=()=>f.build.promise;
 let calls=0,applied=0;
 s.commitHoleCardsOverride=s.commitFinishOverride=()=>{calls++;return f.commit.promise;};
 s.hook.applyVoiceHoleCardsReceipt=s.hook.applyVoiceFinishReceipt=()=>{applied++;return true;};
 s.refreshRuntime=async()=>kind==='hole'?{active_hand:{hand_id:'hand',state_version:'after'}}:{active_hand:null};
 return {...f,calls:()=>calls,applied:()=>applied};
}
for(const kind of ['hole','finish']){
 test(`${kind} current-scope commit remains usable`,async()=>{
  const f=privateCommitFixture(kind),pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
  f.commit.resolve({hand_id:'hand',seat_number:1,state_version_after:'after'});await pending;assert.equal(f.applied(),1);assert.equal(f.calls(),1);
 });
 test(`${kind} late receipt cannot apply or restore state after hand replacement`,async()=>{
  const f=privateCommitFixture(kind),pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
  f.sandbox.runtimeScopeRef.current='new-hand';const writes=f.writes.length;
  f.commit.resolve({hand_id:'hand',seat_number:1,state_version_after:'after'});await pending;assert.equal(f.applied(),0);assert.equal(f.writes.length,writes);
 });
 test(`${kind} cancelled hashing cannot send old mutation`,async()=>{
  const f=privateCommitFixture(kind),pending=f.run();await new Promise(resolve=>setImmediate(resolve));
  ++f.sandbox.connectionGenerationRef.current;f.build.resolve({});f.commit.resolve({hand_id:'hand',seat_number:1,state_version_after:'after'});
  await pending;assert.equal(f.calls(),0);assert.equal(f.applied(),0);
 });
 test(`${kind} late failure leaves the new queue and promise guard intact`,async()=>{
  const f=privateCommitFixture(kind),pending=f.run();f.build.resolve({});await new Promise(resolve=>setImmediate(resolve));
  f.sandbox.runtimeScopeRef.current='new-hand';const queue=[];f.sandbox.privateHoleCardsAttemptsRef.current=queue;
  const guard=Promise.resolve(true);f.sandbox.assistCommitRef.current=guard;const writes=f.writes.length;
  f.commit.reject(new Error('late failure'));await pending;assert.equal(f.writes.length,writes);
  assert.equal(f.sandbox.privateHoleCardsAttemptsRef.current,queue);assert.equal(f.sandbox.assistCommitRef.current,guard);
 });
}

function actionFixture(){
 const f=boardFixture(actionCallback);f.sandbox.validatedProposal={ok:true,canonicalAction:'check'};
 f.sandbox.manualGeneration=0;f.sandbox.hook.manualActionGenerationRef={current:0};
 let calls=0;f.sandbox.hook.handleVoiceAction=()=>{calls++;return f.commit.promise;};
 return {...f,calls:()=>calls};
}
test('a validated mic action cannot commit after a manual write begins',async()=>{
 const f=actionFixture();++f.sandbox.hook.manualActionGenerationRef.current;
 assert.equal(await f.run(),false);assert.equal(f.calls(),0);assert.deepEqual(f.writes,[]);
});
test('current action remains single-flight and verifies canonical readback',async()=>{
 const f=actionFixture(),first=f.run(),second=f.run();f.commit.resolve(true);await Promise.all([first,second]);
 assert.equal(f.calls(),1);assert.deepEqual(f.writes.at(-1),['setValidationState','committed']);
});
for(const result of ['success','failure'])test(`old action ${result} cannot publish into a replaced hand`,async()=>{
 const f=actionFixture(),pending=f.run();f.sandbox.runtimeScopeRef.current='next-hand';const writes=f.writes.length;
 const newer=Promise.resolve(true);f.sandbox.assistCommitRef.current=newer;
 if(result==='success')f.commit.resolve(true);else f.commit.reject(new Error('late action error'));
 await pending;assert.equal(f.writes.length,writes);assert.equal(f.sandbox.assistCommitRef.current,newer);
});
test('action readback after disconnect cannot clear the current proposal',async()=>{
 const f=actionFixture(),read=deferred();f.sandbox.refreshRuntime=()=>read.promise;
 const pending=f.run();f.commit.resolve(true);await new Promise(resolve=>setImmediate(resolve));
 ++f.sandbox.connectionGenerationRef.current;const writes=f.writes.length;
 read.resolve({active_hand:{hand_id:'hand',state_version:'after'}});await pending;assert.equal(f.writes.length,writes);
});

test('continuous Board only advances the queue after matching readback',async()=>{
 for(const version of ['after','different']){
  const f=boardFixture();
  f.sandbox.streaming=true;
  f.sandbox.refreshRuntime=async()=>({active_hand:{hand_id:'hand',state_version:version}});
  const pending=f.run();
  f.build.resolve({});
  f.commit.resolve({state_version_after:'after'});
  await pending;
  assert.deepEqual(f.writes.filter(([key])=>key==='receipt'),version==='after'?[['receipt','after','test']]:[]);
 }
});

test('uncertain partial cannot trigger a refresh for a stripped final',async()=>{
 const f=connectionFixture();await f.connect();
 const seen=[];
 f.sandbox.receiveSpeech.current=event=>{seen.push(event);return false;};
 f.sandbox.uncertainPartial.current=true;
 f.emit();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(seen.length,1);
 assert.equal(seen[0].speakerUncertain,true);
 assert.equal(f.sandbox.uncertainPartial.current,false);
 assert.equal(f.writes.some(([name,value])=>name==='setFinalAttempt'&&value),false);
});
