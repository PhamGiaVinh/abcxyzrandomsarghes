import assert from 'node:assert/strict';
import {resolve} from 'node:path';

// Source identities only. Existing installations must check catalog state before any apply.
export const ptFiles = {
  attendance: 'migrations/20270128000014_dealer_checkin_club_shift_receipt_v1.sql',
  checkout: 'migrations/20270128000289_dealer_checkout_atomic_v1.sql',
  finalize: 'migrations/20270128000314_dealer_pt_finalize_wait_authority_v1.sql',
  coverage: 'pending-migrations/20261211011747_captured_pt_statement_covered_context_v1.sql',
  authority: 'pending-migrations/20261211060449_captured_pt_authority_and_key_scope_v1.sql',
  method: 'pending-migrations/20261216055450_pt_statement_paid_method_v1.sql',
  rollback: 'maintenance/pt_statement_paid_method_v1.rollback.sql',
};

export function verifyPtSources(manifest, current, root, digest) {
  const sources = manifest.v01PtSources;
  assert.deepEqual(Object.keys(sources).sort(), Object.keys(ptFiles).sort());
  for (const [role, file] of Object.entries(ptFiles)) {
    const path = 'VinPoker/supabase/' + file;
    const row = sources[role];
    assert.equal(row.path, path);
    const absolute = resolve(root, path);
    assert.equal(digest(absolute), row.sha256, 'PT source drift: ' + role);
    if (role === 'rollback') continue;
    const version = file.split('/')[1].slice(0, 14);
    const matches = current.filter(x => x.version === version);
    assert.equal(matches.length, 1, 'Missing or duplicate PT version: ' + version);
    assert.equal(matches[0].path, absolute);
    assert.equal(matches[0].normalizedSqlSha256, row.sha256);
    if (role === 'coverage' || role === 'authority') {
      assert.equal(manifest.requiredCorrections.find(x => x.path === path)?.sha256, row.sha256);
    }
  }
}
