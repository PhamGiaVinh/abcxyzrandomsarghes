import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const owner = 'PhamGiaVinh';
const originalRun = 44484017071;
const originalSha = '02c4d6cba8678c9d52feea055fc1f0714082bc77';
const recoveryRun = 46372830526;
const recoverySha = '1a0663202c46e020d34f59af7b8c2767beb1b2dd';
const schemaHash = 'e07962ab82bc545c3a552c345796b70f48ec95baf544aeaf190f0eb46c3eed1a';

// Admit only the owner-approved recovery of the original Nov19 bytes. No newer
// schema substitution, discovery of alternative runs, or missing-input fallback.
export function validateRecovery({ original, recovery, artifacts, provenance }) {
  for (const [run, id, sha] of [[original, originalRun, originalSha], [recovery, recoveryRun, recoverySha]]) {
    assert.equal(run.id, id);
    assert.equal(run.status, 'completed');
    assert.equal(run.conclusion, 'success');
    assert.equal(run.head_sha, sha);
    assert.equal(run.head_branch, 'main');
    assert.equal(run.event, 'workflow_dispatch');
    assert.equal(run.path, '.github/workflows/capture-live-public-schema.yml');
    assert.equal(run.actor.login, owner);
    assert.equal(run.triggering_actor.login, owner);
    assert.equal(run.repository.full_name, `${owner}/abcxyzrandomsarghes`);
  }
  assert.equal(artifacts.total_count, artifacts.artifacts.length, 'complete artifact metadata required');
  assert.equal(artifacts.total_count, 2);
  for (const name of ['reviewed-nov19-schema', 'reviewed-nov19-schema-provenance']) {
    const matches = artifacts.artifacts.filter(a => a.name === name);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].expired, false);
    assert.ok(Number.isSafeInteger(matches[0].id) && matches[0].id > 0);
    assert.ok(matches[0].size_in_bytes > 0);
  }
  assert.deepEqual(provenance, { originalCaptureRun: originalRun, originalCaptureSha: originalSha,
    schemaSha256: schemaHash, schemaOnly: true, recoveryRun: String(recoveryRun) });
  return schemaHash;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [metadataDir, provenancePath] = process.argv.slice(2);
  assert.ok(metadataDir && provenancePath, 'metadata directory and provenance path required');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  validateRecovery({ original: read(resolve(metadataDir, 'original.json')),
    recovery: read(resolve(metadataDir, 'recovery.json')),
    artifacts: read(resolve(metadataDir, 'artifacts.json')), provenance: read(provenancePath) });
  console.log('EXACT_NOV19_RECOVERY_PROVENANCE_VERIFIED');
}
