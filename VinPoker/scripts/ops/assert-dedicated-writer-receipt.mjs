import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(r.kind,'ACTUAL_DEDICATED_TRACKER_HAND_WRITER_UI_HTTP');
assert.equal(r.sha,process.argv[3]);assert.equal(r.phase,'passed');
assert.equal(r.tournamentId,'a3000000-0000-4000-8000-000000000005');
assert.equal(r.clubId,'a2000000-0000-4000-8000-000000000001');
assert.deepEqual(r.actors.map(a=>a.role),['floor','tracker','foreign_tracker']);
assert.equal(new Set(r.actors.map(a=>a.userId)).size,3);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
for(const a of r.actors){assert.match(a.userId,uuid);assert.equal(a.clubId,a.role==='foreign_tracker'?'ad200000-0000-4000-8000-000000000002':r.clubId);}
const writer=r.actors.find(a=>a.role==='tracker');
assert.deepEqual(r.denials.map(d=>d.role),['floor','foreign_tracker']);
for(const d of r.denials){assert.equal(d.userId,r.actors.find(a=>a.role===d.role).userId);assert.equal(d.transport,'rpc');assert.equal(d.httpStatus,200);assert.equal(d.error,'actor_not_allowed');assert.match(d.bodySha256,/^[a-f0-9]{64}$/);assert.equal(d.occupiedContext,true);assert.equal(d.stateUnchanged,true);}
for(const key of ['route','contextRead','buttonConfirmed','startClicked','edgeRequest','intentTupleVerified','visibleStarted'])assert.equal(r.ui[key],true);
assert.equal(r.ui.edgeHttpStatus,200);assert.equal(r.ui.edgeCode,null);assert.match(r.ui.bodySha256,/^[a-f0-9]{64}$/);
for(const key of ['physical','logical','session','handId'])assert.match(r.ui[key],uuid);
assert.ok(Number.isSafeInteger(r.ui.epoch)&&r.ui.epoch>0);
assert.ok(Number.isSafeInteger(r.ui.buttonSeat)&&r.ui.buttonSeat>=1&&r.ui.buttonSeat<=9);
assert.deepEqual(r.hands.map(h=>h.number),[880001,880002,880003]);
assert.equal(new Set(r.hands.map(h=>h.handId)).size,3);assert.equal(r.hands[0].handId,r.ui.handId);
for(const [index,h]of r.hands.entries()){
 assert.match(h.handId,uuid);assert.equal(h.actorId,writer.userId);
 assert.equal(h.handTableId,r.ui.logical);assert.equal(h.buttonSeat,r.ui.buttonSeat);
 for(const key of ['physical','logical','session','epoch'])assert.equal(h[key],r.ui[key]);
 for(const key of ['createdByVerified','lockOwnerVerified','actionRetriesSafe','finishRetriesSafe','chipsConserved'])assert.equal(h[key],true);
 assert.ok(Number.isSafeInteger(h.actionCount)&&h.actionCount>0);
 assert.equal(h.cardsCommitted,index>0);assert.equal(h.entries.length,3);
 assert.equal(new Set(h.entries.map(e=>e.entryId)).size,3);assert.equal(new Set(h.entries.map(e=>e.playerId)).size,3);
 for(const e of h.entries){assert.match(e.entryId,uuid);assert.match(e.playerId,uuid);assert.ok(Number.isSafeInteger(e.entryNo)&&e.entryNo>0);assert.ok(Number.isSafeInteger(e.startingStack)&&e.startingStack>0);}
 assert.equal(h.entries.reduce((n,e)=>n+e.startingStack,0),60000);
 const identities=entries=>entries.map(e=>[e.entryId,e.playerId,e.entryNo]).sort((a,b)=>a[0].localeCompare(b[0]));
 assert.deepEqual(identities(h.entries),identities(r.hands[0].entries));
}
const handoff=r.resultsHandoff;assert.ok(handoff,'actual official-results receiver proof required');
for(const key of ['actorId','reviewRequestId','finalizationRequestId'])assert.match(handoff[key],uuid);
assert.notEqual(handoff.actorId,writer.userId);assert.notEqual(handoff.reviewRequestId,handoff.finalizationRequestId);
assert.equal(handoff.actorId,r.actors.find(a=>a.role==='floor').userId);
assert.equal(r.finalizationIntent.actor_id,handoff.actorId);assert.equal(r.finalizationIntent.request_id,handoff.finalizationRequestId);
assert.equal(r.finalizationIntent.tournament_id,r.tournamentId);assert.equal(r.finalizationIntent.expected_source_hash,handoff.sourceHash);
assert.match(r.cashier.actorId,uuid);assert.match(r.cashier.ownerActorId,uuid);
assert.notEqual(r.cashier.actorId,r.cashier.ownerActorId);assert.ok(!r.actors.some(a=>a.userId===r.cashier.actorId));
assert.equal(r.cashier.realAuth,true);assert.equal(r.cashier.withoutFloorOrTracker,true);
assert.match(handoff.sourceHash,/^[a-f0-9]{32}$/);
assert.equal(handoff.orderedEntryIds.length,3);assert.equal(new Set(handoff.orderedEntryIds).size,3);
assert.deepEqual([...handoff.orderedEntryIds].sort(),r.hands[0].entries.map(e=>e.entryId).sort());
for(const key of ['reviewUi','finalizationUi','officialRead','retryReceiptMatch','noPrematurePaymentOrClose'])assert.equal(handoff[key],true);
assert.equal(r.cashierPaidScreen,true);assert.equal(r.finalConserved,true);
assert.equal(r.qualification,false);assert.equal(r.productionChanged,false);
