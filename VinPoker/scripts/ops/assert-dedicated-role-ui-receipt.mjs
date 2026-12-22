import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(r.kind,'ACTUAL_DEDICATED_FLOOR_TRACKER_READ_UI');
assert.equal(r.sha,process.argv[3]);
assert.equal(r.phase,'passed');
assert.equal(r.tournamentId,'a3000000-0000-4000-8000-000000000007');
assert.equal(r.clubId,'a2000000-0000-4000-8000-000000000001');
for(const key of ['physical','logical','session'])assert.match(r[key],/^[a-f0-9-]{36}$/);
assert.equal(r.epoch,2);
assert.deepEqual(r.actors.map(a=>a.role),['floor','tracker','foreign_tracker']);
assert.equal(new Set(r.actors.map(a=>a.userId)).size,3);
for(const actor of r.actors){
 assert.match(actor.userId,/^[a-f0-9-]{36}$/);
 assert.equal(actor.floor,actor.role==='floor');
 assert.equal(actor.tracker,actor.role==='tracker');
 assert.equal(actor.foreignDenied,actor.role==='foreign_tracker');
 for(const key of ['contextRead','rosterRead','visible'])assert.equal(actor[key],actor.role!=='foreign_tracker');
 assert.equal(actor.floorLink,actor.role==='floor');
 assert.equal(actor.normalModeVisible,actor.role==='floor');
 assert.equal(actor.startControlAbsent,actor.role==='floor');
 assert.equal(actor.trackerModeEnabled,actor.role==='tracker');
 assert.equal(actor.writerContextRead,actor.role==='tracker');
 assert.equal(actor.writerContextHttpStatus,actor.role==='tracker'?200:null);
 assert.equal(actor.manualCardHint,actor.role==='foreign_tracker'?null:actor.role==='tracker');
}
assert.equal(r.rosterUnchanged,true);assert.equal(r.handsUnchanged,true);
assert.equal(r.qualification,false);assert.equal(r.productionChanged,false);
