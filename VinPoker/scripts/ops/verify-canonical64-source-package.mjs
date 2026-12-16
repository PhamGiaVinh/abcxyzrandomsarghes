// Read-only source qualification. This never authorizes or executes migrations.
import {verifyQualificationOrder} from './canonical64-source-order.mjs';
import {verifyPtSources} from './verify-v01-pt-sources.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {normalizedSqlSha256, readMigrationRows} from '../security/check-migration-control.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const file=resolve(root,'VinPoker/scripts/ops/canonical64-source-package.manifest.json');
const manifest=JSON.parse(readFileSync(file,'utf8'));
assert.equal(manifest.kind,'canonical64-source-qualification-package');
assert.equal(manifest.productionApproved,false);
assert.equal(manifest.productionApplied,false);
assert.equal(manifest.automaticExecutionAllowed,false);
assert.equal(manifest.canonical64.length,64);
assert.equal(new Set(manifest.canonical64.map(x=>x.version)).size,64);
assert.equal(manifest.v04Finance67.files.length,67);

for(const row of manifest.canonical64){
  assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.path),'utf8')),
    row.normalizedSqlSha256,`canonical source drift: ${row.path}`);
}
for(const row of manifest.v04Finance67.files){
  assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.path),'utf8')),
    row.normalizedSqlSha256,`qualified V04 source drift: ${row.path}`);
}
for(const row of manifest.requiredCorrections){
  assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.path),'utf8')),
    row.sha256,`required correction drift: ${row.path}`);
  if(row.equivalentCanonicalVersion){
    assert.equal(row.equivalentCanonicalVersion,'20270128000354');
    const original=manifest.canonical64.find(x=>x.qualifiedSource?.version===row.equivalentCanonicalVersion);
    assert(original,'equivalent canonical source missing');
    const definitions=[row.path,original.path].map(path=>{
      const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');
      const start=sql.indexOf('CREATE OR REPLACE FUNCTION public.record_club_expense(');
      const end=sql.indexOf('$function$;',start);
      assert(start>=0&&end>start,'equivalent expense definition missing');
      return sql.slice(start,end+'$function$;'.length);
    });
    assert.equal(definitions[0],definitions[1],'equivalent354 definition drift');
    assert.equal(createHash('sha256').update(definitions[0]).digest('hex'),row.equivalentDefinitionSha256);
    assert(!row.path.includes(row.equivalentCanonicalVersion),'equivalent source must retain its actual new version');
  }
  if(row.equivalentStorageCanonicalVersion){
    assert.equal(row.equivalentStorageCanonicalVersion,'20270128000362');
    const original=manifest.canonical64.find(x=>x.version===row.equivalentStorageCanonicalVersion);
    assert(original,'equivalent storage source missing');
    const tails=[row.path,original.path].map(path=>{
      const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');
      const start=sql.indexOf('-- Scope raw payroll reads');
      assert(start>=0,'equivalent storage DDL missing');
      return sql.slice(start);
    });
    assert.equal(tails[0],tails[1],'equivalent362 DDL/postchecks drift');
    assert.equal(createHash('sha256').update(tails[0]).digest('hex'),row.equivalentStorageDdlSha256);
    assert(!row.path.includes(row.equivalentStorageCanonicalVersion),'storage successor must retain actual version');
  }
  if(row.equivalentPreviewParents){
    assert.deepEqual(row.equivalentPreviewParents.map(x=>x.version),['20270128000140','20270128000141']);
    const candidate=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n');
    for(const parent of row.equivalentPreviewParents){
      assert.match(parent.path,/^VinPoker\/supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/);
      assert(parent.path.includes(parent.version),'preview parent version mismatch');
      const original=readFileSync(resolve(root,parent.path),'utf8').replace(/\r\n?/g,'\n');
      assert.equal(normalizedSqlSha256(original),parent.sha256,'preview parent source drift');
      assert.equal(original.split('911db1f308e78a06f940a0c80fb850fc').length,2,'preview parent guard shape drift');
      const equivalent=original.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'')
        .replace('911db1f308e78a06f940a0c80fb850fc','17a46472999fcff9150a3e2c168eb952');
      assert(candidate.includes(equivalent),'original preview patch/grants drift');
    }
  }
  if(row.equivalentRpcCanonicalVersion){
    assert.equal(row.equivalentRpcCanonicalVersion,'20270128000363');
    const original=manifest.canonical64.find(x=>x.version===row.equivalentRpcCanonicalVersion);
    assert(original,'equivalent RPC source missing');
    const tails=[row.path,original.path].map(path=>{
      const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');
      const start=sql.indexOf('CREATE OR REPLACE FUNCTION public.assert_payroll_actor(');
      assert(start>=0,'equivalent RPC replacements missing');
      return sql.slice(start);
    });
    assert.equal(tails[0],tails[1],'equivalent363 replacement definitions drift');
    assert.equal(createHash('sha256').update(tails[0]).digest('hex'),row.equivalentRpcReplacementSha256);
    assert(!row.path.includes(row.equivalentRpcCanonicalVersion),'RPC successor must retain actual version');
  }
  if(row.equivalentPtReaderCanonicalVersion){
    assert.equal(row.equivalentPtReaderCanonicalVersion,'20270128000364');
    const original=manifest.canonical64.find(x=>x.version===row.equivalentPtReaderCanonicalVersion);
    assert(original,'equivalent PT reader source missing');
    const installers=[row.path,original.path].map(path=>{
      const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');
      const start=sql.indexOf('DO $install$');
      assert(start>=0,'equivalent PT reader installer missing');
      return sql.slice(start);
    });
    assert.equal(installers[0],installers[1],'equivalent364 installer drift');
    assert.equal(createHash('sha256').update(installers[0]).digest('hex'),row.equivalentPtReaderInstallerSha256);
    assert(!row.path.includes(row.equivalentPtReaderCanonicalVersion),'PT reader must retain actual version');
    assert.deepEqual(row.requiredPtBalanceParents.map(x=>x.version),['20261030092830','20270128000319']);
    for(const parent of row.requiredPtBalanceParents){
      assert.match(parent.path,/^VinPoker\/supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/);
      assert(parent.path.includes(parent.version));
      assert.equal(normalizedSqlSha256(readFileSync(resolve(root,parent.path),'utf8')),parent.sha256);
    }
  }
  if(row.equivalentPtContextCanonicalVersion){
    assert.equal(row.equivalentPtContextCanonicalVersion,'20270128000366');
    const original=manifest.canonical64.find(x=>x.version===row.equivalentPtContextCanonicalVersion);
    assert(original,'equivalent PT context source missing');
    const installers=[row.path,original.path].map(path=>{
      const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');
      const start=sql.indexOf('DO $install$');
      assert(start>=0,'equivalent PT context installer missing');
      return sql.slice(start);
    });
    assert.equal(installers[0],installers[1],'equivalent366 coverage installer drift');
    assert.equal(createHash('sha256').update(installers[0]).digest('hex'),row.equivalentPtContextInstallerSha256);
    assert(!row.path.includes(row.equivalentPtContextCanonicalVersion),'PT context must retain actual version');
    const parent=row.requiredPtStatusReaderParent;
    assert.equal(parent.version,'20261030091334');
    assert.match(parent.path,/^VinPoker\/supabase\/migrations\/20261030091334_[a-z0-9_]+\.sql$/);
    assert.equal(normalizedSqlSha256(readFileSync(resolve(root,parent.path),'utf8')),parent.sha256);
  }
  if(row.equivalentFnbLinkParentVersion){
    assert.equal(row.equivalentFnbLinkParentVersion,'20270128000280');
    assert.match(row.equivalentFnbLinkParentPath,/^VinPoker\/supabase\/migrations\/20270128000280_[a-z0-9_]+\.sql$/);
    assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.equivalentFnbLinkParentPath),'utf8')),row.equivalentFnbLinkParentSha256);
    const installers=[row.path,row.equivalentFnbLinkParentPath].map(path=>{const sql=readFileSync(resolve(root,path),'utf8').replace(/\r\n?/g,'\n');const start=sql.indexOf('CREATE OR REPLACE FUNCTION');assert(start>=0);return sql.slice(start);});
    assert.equal(installers[0],installers[1],'equivalent280 reader installer drift');
    assert.equal(createHash('sha256').update(installers[0]).digest('hex'),row.equivalentFnbLinkInstallerSha256);
    assert(!row.path.includes(row.equivalentFnbLinkParentVersion),'FNB parent must retain actual version');
  }
  if(row.equivalentFnbWriterParents){
    assert.deepEqual(row.equivalentFnbWriterParents.map(r=>r.version),['20270128000150','20270128000278','20270128000281']);
    const installer=row.equivalentFnbWriterParents.map(parent=>{let sql=readFileSync(resolve(root,parent.path),'utf8').replace(/\r\n?/g,'\n');assert.equal(normalizedSqlSha256(sql),parent.sha256);assert(parent.path.includes(parent.version));for(const {from,to}of parent.replacements){assert.equal(sql.split(from).length,2);sql=sql.replace(from,to);}return '-- Exact original parent '+parent.version+' with proved LF preimage pins\n'+sql.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');}).join('\n');
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),start='-- BEGIN EXACT FNB PARENT INSTALLERS\n',end='\n-- END EXACT FNB PARENT INSTALLERS';assert(sql.includes(start)&&sql.includes(end));assert.equal(sql.split(start)[1].split(end)[0],installer);
    assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentFnbWriterInstallerSha256);
    assert(!row.equivalentFnbWriterParents.some(r=>row.path.includes(r.version)),'FNB compound parent retains actual version only');
  }
  if(row.equivalentEventDayParentVersion){
    assert.equal(row.equivalentEventDayParentVersion,'20261029090402');
    let parent=readFileSync(resolve(root,row.equivalentEventDayParentPath),'utf8').replace(/\r\n?/g,'\n');assert.equal(normalizedSqlSha256(parent),row.equivalentEventDayParentSha256);
    const {from,to}=row.rawBodyPreimageReplacement;assert.equal(parent.split(from).length,2);parent=parent.replace(from,to);
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),installer=parent.slice(parent.indexOf('DO $patch$'));assert(parent.includes('DO $patch$')&&sql.includes('DO $patch$'));assert.equal(sql.slice(sql.indexOf('DO $patch$')),installer);
    assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentEventDayInstallerSha256);
    assert(!row.path.includes(row.equivalentEventDayParentVersion),'event-day parent retains actual version only');
  }
  if(row.capturedFloorRosterReadParents){
    const p=row.capturedFloorRosterReadParents;assert.equal(p.whole31And32NotApplied,true);assert.equal(p.existingPrivateParticipationAndDisplayHelpersPreserved,true);
    const s31=readFileSync(resolve(root,p.wrapperSource.path),'utf8').replace(/\r\n?/g,'\n'),s32=readFileSync(resolve(root,p.displaySource.path),'utf8').replace(/\r\n?/g,'\n');assert.equal(normalizedSqlSha256(s31),p.wrapperSource.sha256);assert.equal(normalizedSqlSha256(s32),p.displaySource.sha256);
    const start=s31.indexOf('CREATE OR REPLACE FUNCTION public.get_tournament_participation_v1('),end=s31.indexOf('-- Compatibility read returns only current valid seating.');assert(start>0&&end>start);const wrapper=s31.slice(start,end).trim();assert.equal(createHash('sha256').update(wrapper).digest('hex'),p.wrapperSource.blockSha256);
    assert(s32.includes('$old$'+p.displaySource.oldText+'$old$')&&s32.includes('$new$'+p.displaySource.newText+'$new$'));
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT FLOOR READ INSTALLER\n',b='\n-- END EXACT FLOOR READ INSTALLER';assert(sql.includes(a)&&sql.includes(b));const installer=sql.split(a)[1].split(b)[0];assert(installer.startsWith(wrapper+'\n'));assert.equal(createHash('sha256').update(installer).digest('hex'),p.installerSha256);
    assert.equal(p.wrapperSource.path,'VinPoker/supabase/migrations/20270128000031_tournament_participation_current_scope_v1.sql');assert.equal(p.displaySource.path,'VinPoker/supabase/migrations/20270128000032_tournament_seat_display_preservation_v1.sql');
    const quote=x=>"'"+x.replaceAll("'","''")+"'";
    const patch="DO $read_patch$DECLARE d text;BEGIN SELECT pg_get_functiondef('public.get_floor_tournament_table_roster_v5(uuid)'::regprocedure)INTO d;IF cardinality(string_to_array(d,"+quote(p.displaySource.oldText)+"))<>2 THEN RAISE EXCEPTION 'roster_display_seam_drift';END IF;EXECUTE replace(d,"+quote(p.displaySource.oldText)+','+quote(p.displaySource.newText)+");ASSERT md5(replace(pg_get_functiondef('public.get_floor_tournament_table_roster_v5(uuid)'::regprocedure),chr(13),''))='4849ae19f6f74aadbde26ba4e86c2e8b';END $read_patch$;";
    assert.equal(installer,wrapper+'\n'+patch,'scoped original31/32 read installer drift');
  }
  if(row.floorFastBustAuthority){
    const p=row.floorFastBustAuthority,parent=p.requiredOriginal345Parent;
    assert.equal(parent.path,'VinPoker/supabase/migrations/20270128000345_floor_operator_fast_bust_v1.sql');
    assert.equal(parent.version,'20270128000345');
    const original=readFileSync(resolve(root,parent.path),'utf8').replace(/\r\n?/g,'\n');
    assert.equal(normalizedSqlSha256(original),parent.sha256);
    assert.equal(p.original345NotModified,true);assert.equal(p.protectedLegacy382Required,true);
    assert.equal(p.preNormalizedFullMd5,'4a85de9b27be3a9e3cd1fd6434933692');
    assert.equal(p.postNormalizedFullMd5,'89e005bbacf0fed080dfba623b2556f2');
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),quote=x=>"'"+x.replaceAll("'","''")+"'";
    assert.equal(p.seams.length,2);assert.equal(p.guards.length,2);assert.equal(p.pins.length,7);
    for(let i=0;i<2;i++){
      assert.equal(original.split(p.seams[i]).length,2);
      assert(sql.includes('seam'+i+' constant text:='+quote(p.seams[i])+';'));
      assert(sql.includes('guard'+i+' constant text:='+quote(p.guards[i])+';'));
      assert(p.guards[i].includes('authority_tour.deleted_at IS NULL'));
      assert(p.guards[i].includes('floor_private.floor_table_v3_actor_is_tournament_operator(actor,authority_tour.club_id)'));
    }
    assert(sql.includes('pins constant jsonb:='+quote(JSON.stringify(p.pins))+'::jsonb;'));
    assert(p.pins.some(r=>r.signature==='public.floor_bust_player_v3(uuid,bigint,bigint,integer,uuid,text)'&&r.hash==='bc1e7fa56b7d7f24dc02be506986189f'));
  }
  if(row.baggedReleaseAuthority){
    const p=row.baggedReleaseAuthority;
    assert.deepEqual(p.requiredOriginalParents.map(r=>r.path),['VinPoker/supabase/migrations/20270128000212_multiday_bagged_table_release_v1.sql','VinPoker/supabase/migrations/20270128000213_multiday_bagged_table_context_v1.sql']);
    for(const parent of p.requiredOriginalParents)assert.equal(normalizedSqlSha256(readFileSync(resolve(root,parent.path),'utf8')),parent.sha256);
    assert.equal(p.original212213Unchanged,true);assert.equal(p.lockedBagReleaseRuntimeQualified,false);assert.equal(p.concurrencyQualified,false);
    assert.equal(p.preNormalizedFullMd5,'2def3d435c90a7567a9bf3a9ba5660ca');assert.equal(p.postNormalizedFullMd5,'0afd2a3ebb2d2e85788e6e6f458f5902');
    const original=readFileSync(resolve(root,p.requiredOriginalParents[0].path),'utf8').replace(/\r\n?/g,'\n'),sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),quote=x=>"'"+x.replaceAll("'","''")+"'";
    assert.equal(p.seams.length,2);assert.equal(p.guards.length,2);assert.equal(p.pins.length,9);
    for(let i=0;i<2;i++){
      assert.equal(original.split(p.seams[i]).length,2);assert(sql.includes('seam'+i+' constant text:='+quote(p.seams[i])+';'));assert(sql.includes('guard'+i+' constant text:='+quote(p.guards[i])+';'));
      assert(p.guards[i].includes('authority_tour.deleted_at IS NULL'));assert(p.guards[i].includes('floor_private.floor_table_v3_actor_is_tournament_operator(v_actor,authority_tour.club_id)'));assert(p.guards[i].includes('authority_gate.enabled AND authority_tour.club_id=ANY(authority_gate.allowed_club_ids)'));
    }
    assert(sql.includes('pins constant jsonb:='+quote(JSON.stringify(p.pins))+'::jsonb;'));
  }
  if(row.equivalentDeferredBreakParentVersion){
    assert.equal(row.equivalentDeferredBreakParentVersion,'20270128000029');
    assert.equal(row.equivalentDeferredBreakParentPath,'VinPoker/supabase/migrations/20270128000029_floor_deferred_break_intent_v1.sql');
    let parent=readFileSync(resolve(root,row.equivalentDeferredBreakParentPath),'utf8').replace(/\r\n?/g,'\n');
    assert.equal(normalizedSqlSha256(parent),row.equivalentDeferredBreakParentSha256);
    const {from,to}=row.rawConsumerPreimageReplacement;
    assert.equal(from,'ed7983412e3eca2d7a0554441be78cb2');assert.equal(to,'f3752a7203b642ae2a6108a586c12e77');
    assert.equal(parent.split(from).length,2);
    parent=parent.replace(from,to).replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'').trim();
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT DEFERRED BREAK INSTALLER\n',b='\n-- END EXACT DEFERRED BREAK INSTALLER';
    assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],parent);
    assert.equal(createHash('sha256').update(parent).digest('hex'),row.equivalentDeferredBreakInstallerSha256);
    assert(!row.path.includes(row.equivalentDeferredBreakParentVersion),'actual LF successor must not alias old29');
  }
  if(row.capturedMissingDisplayParents){
    const p=row.capturedMissingDisplayParents,hash=s=>createHash('sha256').update(s).digest('hex');
    assert.equal(p.whole30And32NotApplied,true);assert.equal(p.existingDisplayHelperAndCurrentReadersPreserved,true);assert.equal(p.pins.length,10);
    assert.equal(p.source30.path,'VinPoker/supabase/migrations/20270128000030_tracker_roster_intent_fence_v1.sql');assert.equal(p.source32.path,'VinPoker/supabase/migrations/20270128000032_tournament_seat_display_preservation_v1.sql');
    const s30=readFileSync(resolve(root,p.source30.path),'utf8').replace(/\r\n?/g,'\n'),s32=readFileSync(resolve(root,p.source32.path),'utf8').replace(/\r\n?/g,'\n');
    assert.equal(hash(s30),p.source30.sha256);assert.equal(hash(s32),p.source32.sha256);
    const readers=s30.slice(s30.indexOf('CREATE FUNCTION floor_private.tracker_roster_seat_token_v1('),s30.indexOf('CREATE FUNCTION public.set_tracker_table_roster_seat_v2(')).trim(),preserve=s32.slice(s32.indexOf('CREATE FUNCTION floor_private.preserve_tournament_seat_display_v1()'),s32.indexOf('-- Forward-only reader patches.')).trim(),originalLoop=s32.slice(s32.indexOf('DO $readers$'),s32.indexOf('$readers$;',s32.indexOf('DO $readers$'))+'$readers$;'.length);
    assert.equal(hash(readers),p.source30.blockSha256);assert.equal(hash(preserve),p.source32.preserveBlockSha256);assert.equal(hash(originalLoop),p.source32.originalLoopSha256);
    assert.equal(p.seam,'  SELECT * INTO proc FROM pg_proc WHERE oid=fn;');assert.equal(originalLoop.split(p.seam).length,2);
    const skip="  IF r.signature IN ('public.get_floor_tournament_table_roster_v5(uuid)','floor_private.tournament_participation_v1(uuid)') THEN\n   IF (r.signature='public.get_floor_tournament_table_roster_v5(uuid)'AND md5(replace(proc.prosrc,chr(13),''))='eb9f0a1a53ade72c1602fa401fa5a954')\n    OR(r.signature='floor_private.tournament_participation_v1(uuid)'AND md5(replace(proc.prosrc,chr(13),''))='b9624adaa8d7bb35713917486c40fe67')THEN CONTINUE;\n   ELSE RAISE EXCEPTION 'captured_display_already_current_reader_drift';END IF;\n  END IF;";
    assert.equal(p.skip,skip);
    const installer=[readers,preserve,originalLoop.replace(p.seam,()=>p.seam+'\n'+skip)].join('\n'),sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT MISSING DISPLAY INSTALLER\n',b='\n-- END EXACT MISSING DISPLAY INSTALLER',quote=x=>"'"+x.replaceAll("'","''")+"'";
    assert.equal(hash(installer),p.installerSha256);assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);assert(sql.includes('pins constant jsonb:='+quote(JSON.stringify(p.pins))+'::jsonb;'));
  }
  if(row.equivalentEdgeCanonicalVersion){
    assert.equal(row.equivalentEdgeCanonicalVersion,'20270128000396');
    const original=manifest.canonical64.find(r=>r.version===row.equivalentEdgeCanonicalVersion);assert(original);
    let installer=readFileSync(resolve(root,original.path),'utf8').replace(/\r\n?/g,'\n');
    assert.deepEqual(row.rawSchedulerPreimageReplacements,[{from:'226bcfd1212ac8f0b7a054470de0c0e0',to:'04f7c4305f56fd422cf430882ddce17e'},{from:'559981eb96b549856c39c14c8a74ab1a',to:'2fe6bfac6a13773356f24e2f17b5f9f9'}]);
    for(const {from,to}of row.rawSchedulerPreimageReplacements){assert.equal(installer.split(from).length,2);installer=installer.replace(from,to);}
    installer=installer.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'').trim();
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT EDGE396 INSTALLER\n',b='\n-- END EXACT EDGE396 INSTALLER';
    assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentEdgeInstallerSha256);
    assert(!row.path.includes(row.equivalentEdgeCanonicalVersion),'LF successor must retain its actual version');
  }
  if(row.equivalentPtCashCanonicalVersion){
    assert.equal(row.equivalentPtCashCanonicalVersion,'20270128000417');
    const original=manifest.canonical64.find(r=>r.version===row.equivalentPtCashCanonicalVersion);assert(original);
    let installer=readFileSync(resolve(root,original.path),'utf8').replace(/\r\n?/g,'\n');
    assert.deepEqual(row.rawPtCashPreimageReplacements,[{from:'05f2f114e3cae4cc9f2176c1e16fcefa',to:'8698c69fd9c885dbb7fdf0e11a178036'},{from:'680c8bd3b1d35ad7a64cbc5fa8f23ef9',to:'1e782ef7572000335d88f2982b0a6a28'},{from:'2d38704980a33f5f6a6e98345e0a4349',to:'6e50425deb32527e1784a56ecc88307e'}]);
    for(const{from,to}of row.rawPtCashPreimageReplacements){assert.equal(installer.split(from).length,2);installer=installer.replace(from,to);}
    installer=installer.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'').trim();
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT PT417 INSTALLER\n',b='\n-- END EXACT PT417 INSTALLER';
    assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);
    assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentPtCashInstallerSha256);
    assert(!row.path.includes(row.equivalentPtCashCanonicalVersion),'LF successor must retain its actual version');
  }
  if(row.equivalentExpenseCashCanonicalVersion){
    assert.equal(row.equivalentExpenseCashCanonicalVersion,'20270128000418');
    const original=manifest.canonical64.find(r=>r.version===row.equivalentExpenseCashCanonicalVersion);assert(original);
    let installer=readFileSync(resolve(root,original.path),'utf8').replace(/\r\n?/g,'\n');
    assert.deepEqual(row.rawExpenseCashPreimageReplacements,[{from:'7d502166c6b8d558dacdc7da40e77f25',to:'7973198771e0899022887f9b7b38d8f0',occurrences:1},{from:'eca5ffe7c0adaac347944e24a970b1c5',to:'2b9f851b8645463d85bf8031b459c44f',occurrences:1},{from:'05f2f114e3cae4cc9f2176c1e16fcefa',to:'8698c69fd9c885dbb7fdf0e11a178036',occurrences:2},{from:'21190bf2f850451ef744e5dbccfbfab4',to:'c9529334e0312839750f31ed528aee44',occurrences:1}]);
    for(const{from,to,occurrences}of row.rawExpenseCashPreimageReplacements){assert.equal(installer.split(from).length,occurrences+1);installer=installer.replaceAll(from,to);}
    installer=installer.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'').trim();
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT EXPENSE418 INSTALLER\n',b='\n-- END EXACT EXPENSE418 INSTALLER';
    assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);
    assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentExpenseCashInstallerSha256);
    assert(!row.path.includes(row.equivalentExpenseCashCanonicalVersion),'LF successor must retain its actual version');
  }
  if(row.equivalentExpenseAuthorityCanonicalVersion){
    assert.equal(row.equivalentExpenseAuthorityCanonicalVersion,'20270128000420');
    const original=manifest.canonical64.find(r=>r.version===row.equivalentExpenseAuthorityCanonicalVersion);assert(original);
    let installer=readFileSync(resolve(root,original.path),'utf8').replace(/\r\n?/g,'\n');
    assert.deepEqual(row.rawExpenseAuthorityPreimageReplacement,{from:'15d1b9d63df67e34ee1d999adc7ffe08',to:'dec24c008519d1c6b2145f775fad0c7d'});
    const{from,to}=row.rawExpenseAuthorityPreimageReplacement;assert.equal(installer.split(from).length,2);installer=installer.replace(from,to);
    installer=installer.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'').trim();
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n'),a='-- BEGIN EXACT EXPENSE420 INSTALLER\n',b='\n-- END EXACT EXPENSE420 INSTALLER';
    assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);
    assert.equal(createHash('sha256').update(installer).digest('hex'),row.equivalentExpenseAuthorityInstallerSha256);
    assert(!row.path.includes(row.equivalentExpenseAuthorityCanonicalVersion),'LF successor must retain its actual version');
  }
  if(row.fullPtAuthorityAndKeyParents){
    assert.deepEqual(row.fullPtAuthorityAndKeyParents.map(p=>p.path),['VinPoker/supabase/pending-migrations/20261208122113_finance_pt_authority_after_wait_v2.sql','VinPoker/supabase/pending-migrations/20261208130444_finance_pt_statement_key_scope_v1.sql']);
    assert.deepEqual(row.rawPtActorPreimageReplacement,{from:'b14c69740dafc537e82f3f7e514ce0df',to:'f9d4ed9fc8c5ee5b8e0f07b92711c9ca',occurrencesPerBlock:2});
    const sql=readFileSync(resolve(root,row.path),'utf8').replace(/\r\n?/g,'\n');
    for(const p of row.fullPtAuthorityAndKeyParents){
      const original=readFileSync(resolve(root,p.path),'utf8').replace(/\r\n?/g,'\n');assert.equal(normalizedSqlSha256(original),p.sha256LF);
      const{from,to,occurrencesPerBlock}=row.rawPtActorPreimageReplacement;assert.equal(original.split(from).length,occurrencesPerBlock+1);
      const installer=original.replace(/^BEGIN;/m,'').replace(/^COMMIT;\s*$/m,'').replaceAll(from,to).trim(),a='-- BEGIN EXACT '+p.marker+' INSTALLER\n',b='\n-- END EXACT '+p.marker+' INSTALLER';
      assert(sql.includes(a)&&sql.includes(b));assert.equal(sql.split(a)[1].split(b)[0],installer);assert.equal(createHash('sha256').update(installer).digest('hex'),p.installerSha256LF);
    }
    assert(!row.path.includes('20270128000421'),'archived original421 must never become an executable alias');
  }
  if(row.holdPath || row.holdSha256){
    assert.match(row.holdPath,/^VinPoker\/supabase\/maintenance\/[a-z0-9_]+\.sql$/);
    assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.holdPath),'utf8')),
      row.holdSha256,`required hold drift: ${row.holdPath}`);
  }
  if(row.recoveryPath || row.recoverySha256){
    assert.match(row.recoveryPath,/^VinPoker\/supabase\/pending-migrations\/recovery\/\d{14}_[a-z0-9_]+\.rollback\.sql$/);
    assert.equal(normalizedSqlSha256(readFileSync(resolve(root,row.recoveryPath),'utf8')),
      row.recoverySha256,`required recovery drift: ${row.recoveryPath}`);
  }
}
const orderedQualificationSha256=verifyQualificationOrder(manifest);
const excluded=manifest.originalPrepared421Excluded;
assert.equal(excluded.neverApply,true);
assert.equal(createHash('sha256').update(readFileSync(resolve(root,excluded.path))).digest('hex'),excluded.sha256);

const current=readMigrationRows([
  resolve(root,'VinPoker/supabase/migrations'),
  resolve(root,'VinPoker/supabase/pending-migrations'),
]);
verifyPtSources(manifest,current,root,path=>normalizedSqlSha256(readFileSync(path,'utf8')));
// Canonical IDs refer to frozen qualification inputs. Only the pending IDs may
// identify these files in the composed tree. This is not an apply order.
const moved=manifest.canonical64.filter(row=>row.qualifiedSource);
assert.equal(moved.length,7);
for(const [index,row] of moved.entries()){
  const {qualifiedSource:original,retainedMigration:tracker}=row;
  assert.equal(original.head,'d61fa5825a11e330a0a1b818118b28b502202727');
  assert.equal(original.version,String(20270128000354+index));
  assert.equal(row.version,String(20270128000501+index));
  assert.equal(original.path,'VinPoker/supabase/pending-migrations/'+original.version+'_'+row.name+'.sql');
  assert.equal(row.path,original.path.replace(original.version,row.version));
  assert.equal(row.normalizedSqlSha256,original.normalizedSqlSha256,'rekey changed qualified SQL');
  const occupied=current.filter(candidate=>candidate.version===original.version);
  assert.equal(occupied.length,1,'expected one retained Tracker migration at '+original.version);
  assert.equal(occupied[0].path,resolve(root,'VinPoker/supabase/migrations',tracker.filename));
  assert.equal(occupied[0].normalizedSqlSha256,tracker.normalizedSqlSha256,'retained Tracker SQL drift');
}
for(const row of manifest.canonical64){
  const matches=current.filter(x=>x.version===row.version);
  assert.equal(matches.length,1,`canonical version missing or duplicated: ${row.version}`);
  assert.equal(matches[0].path,resolve(root,row.path));
  assert.equal(matches[0].normalizedSqlSha256,row.normalizedSqlSha256);
}
assert(!current.some(x=>x.normalizedSqlSha256===excluded.sha256), 'excluded old421 is executable');

// Names are review hints only. Dynamic function patches and table/constraint
// changes require actual isolated composition; this is not an apply-order solver.
const names=path=>[...readFileSync(resolve(root,path),'utf8').matchAll(
  /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+((?:"[^"\r\n]+"|[a-z_][a-z0-9_]*)\s*\.\s*(?:"[^"\r\n]+"|[a-z_][a-z0-9_]*))\s*\(/gi,
)].map(x=>x[1].replace(/["\s]/g,'').toLowerCase());
const canonical=new Map();
for(const row of manifest.canonical64)for(const name of names(row.path)){
  canonical.set(name,[...(canonical.get(name)??[]),row.version]);
}
const overlap=[];
for(const row of manifest.v04Finance67.files)for(const name of names(row.path)){
  if(canonical.has(name))overlap.push({functionName:name,canonicalVersions:canonical.get(name),v04Path:row.path});
}
console.log(JSON.stringify({
  status:'SOURCE_BINDINGS_VERIFIED_RUNTIME_COMPOSITION_PENDING',
  ptSourceBindings:Object.keys(manifest.v01PtSources).length,
  orderedQualificationSha256,canonicalSources:64,v04FinanceSources:67,requiredCorrections:manifest.requiredCorrections.length,
  excludedPrepared421:true,currentCanonicalVersionCollisions:0,
  originalCommittedSources:manifest.originalQualification.committedSources,
  originalQualifiedUncommittedSources:manifest.originalQualification.qualifiedUncommittedFreezeSources,
  explicitFunctionOverlapReviewHints:overlap,
  runtimeCompositionQualified:false,productionReady:false,
  unresolved:manifest.unresolved,
},null,2));
