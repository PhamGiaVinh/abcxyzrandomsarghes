import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// Historical qualification only. The composed package still needs its own apply plan.
// prod420-managed-ordered-chain-v1.json at the frozen 742673a2 source.
// Reproduce the projection from report.migrations.map(m=>[m.version,m.name,m.sha256]).
const reportHash='32dee64d88f1bd2f7294564eb576e9daaa723c011ace2677bf86b0e7058d5343';
const orderedHash='e591b517dc7b37aa024cb42415f47bd52223168d3934e6364c7b8bad2d7e4eaa';

export function verifyQualificationOrder(manifest){
  assert.equal(manifest.originalQualification.ordered64ReportSha256,reportHash,'qualification report changed');
  const rows=manifest.canonical64.map(row=>[
    row.qualifiedSource?.version ?? row.version, row.name, row.normalizedSqlSha256,
  ]);
  const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  assert.equal(digest,orderedHash,'canonical64 qualification order or source identity changed');
  return digest;
}
