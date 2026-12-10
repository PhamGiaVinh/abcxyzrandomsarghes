// Disposable current Auth journey only. Replay exact guarded candidates, never
// reconstruct ranking bodies or relax the original predecessor/ACL checks.
// Apply the separately guarded Floor-scope patch after the original family.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';

const output=process.argv[2];
assert.equal(process.argv.length,3);
assert.ok(output&&isAbsolute(output)&&output.endsWith('results-runtime-dependencies.sql'));
const inputs=[
 ['migrations/20270128000123_tournament_close_official_results_v1.sql','8a5ce9fca6af9793ef5a8b91a224fffbf00d182f4b0728a072c3df7e546c33c8'],
 ['migrations/20270128000180_tournament_finalizer_one_survivor_v1.sql','a9bfffbd3a96630f03236ad142ac8985e51884d2d5ec39a48b185c876edeb2f2'],
 ['migrations/20270128000181_tournament_finalizer_serialization_v1.sql','3a251a6620b77bb5cc954a9177adb7a345f2e0f352c4db3c6d124d71948fccba'],
 ['migrations/20270128000182_tournament_finalizer_server_only_v1.sql','020d1c74e4d9224776746edf757fe9745fc620afc75e2282187f63c47ce19f4e'],
 ['migrations/20270128000296_manual_ranking_review_v1.sql','d786e04b14c42eaeb0832b97ea47f992eacd755ad1e94d9022f6a28920c778bd'],
 ['pending-migrations/20270128000424_tournament_results_handoff_v1.sql','5f9e456edfbe3f40884b71bdd1dcb5c6bb7ff2ca21830aab894db535999dcfcd'],
 ['pending-migrations/20270128000425_tournament_results_readiness_handoff_v1.sql','d33611563980e2e365d984d70813177df81d4f65082eab8c2615a0e85995a384'],
 ['pending-migrations/20261210181248_ranking_review_floor_scope_v1.sql','b4cc947f83a6736a6d97a7f9b4e49647486fe9ffbdd5766737e67ab4c06a62c1'],
 ['pending-migrations/20261210205643_results_explicit_floor_scope_v1.sql','15d4251109ad51130e0023395ac47f187a5a510d7a92c1f5db34b53b540a284a'],
].map(([file,expected])=>{
 const sql=readFileSync(new URL('../../supabase/'+file,import.meta.url),'utf8').replace(/\r\n?/g,'\n');
 assert.equal(createHash('sha256').update(sql).digest('hex'),expected,`ranking dependency source drift:${file}`);
 return {file,sha256LF:expected,sql};
});
const guard=`BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR current_database()<>'postgres'
 OR current_setting('vinpoker.isolated_results_fixture',true) IS DISTINCT FROM 'current-auth-ranking-425'
 OR NOT EXISTS(SELECT 1 FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
  WHERE t.id='a3000000-0000-4000-8000-000000000001' AND t.name='Cashier Edge TEST Tour'
   AND c.id='a2000000-0000-4000-8000-000000000001' AND c.name='Cashier Edge TEST')
 OR EXISTS(SELECT 1 FROM public.tournaments WHERE id='a3000000-0000-4000-8000-000000000005')
 THEN RAISE EXCEPTION 'ranking_dependencies_require_unadmitted_owned_fixture';END IF;
END $$;
COMMIT;
`;
writeFileSync(output,guard+inputs.map(i=>i.sql).join('\n')+"\nNOTIFY pgrst,'reload schema';\n",{flag:'wx'});
console.log(JSON.stringify({kind:'OWNED_AUTH_CANONICAL_RANKING_DEPENDENCIES',sources:inputs.map(({sql,...item})=>item),productionChanged:false,qualification:false}));
