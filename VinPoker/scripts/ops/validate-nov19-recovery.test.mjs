import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRecovery } from './validate-nov19-recovery.mjs';

const owner = 'PhamGiaVinh';
const sha = '02c4d6cba8678c9d52feea055fc1f0714082bc77';
const hash = 'e07962ab82bc545c3a552c345796b70f48ec95baf544aeaf190f0eb46c3eed1a';
const run = (id, head) => ({ id, conclusion: 'success', status: 'completed',
  head_sha: head, head_branch: 'main', event: 'workflow_dispatch',
  path: '.github/workflows/capture-live-public-schema.yml',
  actor: { login: owner }, triggering_actor: { login: owner },
  repository: { full_name: `${owner}/abcxyzrandomsarghes` } });
function fixture() {
  return { original: run(44484017071, sha),
    recovery: run(46372830526, '1a0663202c46e020d34f59af7b8c2767beb1b2dd'),
    artifacts: { total_count: 2, artifacts: ['reviewed-nov19-schema', 'reviewed-nov19-schema-provenance']
      .map((name, i) => ({ id: i + 1, name, expired: false, size_in_bytes: 100 })) },
    provenance: { originalCaptureRun: 44484017071, originalCaptureSha: sha,
      schemaSha256: hash, schemaOnly: true, recoveryRun: '46372830526' } };
}
test('accepts the exact recovered original snapshot', () => {
  assert.equal(validateRecovery(fixture()), hash);
});
for (const [name, change] of [
  ['original SHA', f => { f.original.head_sha = '0'.repeat(40); }],
  ['recovery SHA', f => { f.recovery.head_sha = sha; }],
  ['owner', f => { f.recovery.actor.login = 'outsider'; }],
  ['rerun owner', f => { f.recovery.triggering_actor.login = 'outsider'; }],
  ['repository', f => { f.recovery.repository.full_name = 'other/repo'; }],
  ['branch', f => { f.recovery.head_branch = 'proposal'; }],
  ['event', f => { f.recovery.event = 'pull_request'; }],
  ['workflow', f => { f.recovery.path = '.github/workflows/other.yml'; }],
  ['failed run', f => { f.recovery.conclusion = 'failure'; }],
  ['expired artifact', f => { f.artifacts.artifacts[0].expired = true; }],
  ['missing artifact', f => { f.artifacts.artifacts.pop(); f.artifacts.total_count--; }],
  ['duplicate artifact', f => { f.artifacts.artifacts[1].name = f.artifacts.artifacts[0].name; }],
  ['truncated metadata', f => { f.artifacts.total_count++; }],
  ['empty artifact', f => { f.artifacts.artifacts[0].size_in_bytes = 0; }],
  ['provenance run', f => { f.provenance.recoveryRun = '1'; }],
  ['provenance source', f => { f.provenance.originalCaptureSha = '0'.repeat(40); }],
  ['schema checksum', f => { f.provenance.schemaSha256 = '0'.repeat(64); }],
  ['data snapshot', f => { f.provenance.schemaOnly = false; }],
]) test(`rejects ${name}`, () => { const f = fixture(); change(f); assert.throws(() => validateRecovery(f)); });
