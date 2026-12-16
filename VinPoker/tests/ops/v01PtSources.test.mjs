import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {verifyPtSources} from '../../scripts/ops/verify-v01-pt-sources.mjs';

const load = () => JSON.parse(readFileSync(new URL('../../scripts/ops/canonical64-source-package.manifest.json', import.meta.url), 'utf8'));
const pt = load().v01PtSources;
const catalog = Object.entries(pt).filter(([key]) => key !== 'rollback').map(([, row]) => ({
  version: row.path.split('/').at(-1).slice(0, 14),
  path: resolve(row.path), normalizedSqlSha256: row.sha256,
}));
const digest = path => Object.values(pt).find(x => resolve(x.path) === path)?.sha256;
const verify = (m, rows = catalog) => verifyPtSources(m, rows, '.', digest);

test('requires all PT sources and the exact rollback', () => {
  verify(load());
  for (const role of Object.keys(pt)) {
    const missing = load();
    delete missing.v01PtSources[role];
    assert.throws(() => verify(missing));
    const drift = load();
    drift.v01PtSources[role].sha256 = '0'.repeat(64);
    assert.throws(() => verify(drift));
  }
});

test('rejects conflicting PT identities and stale correction bindings', () => {
  assert.throws(() => verify(load(), [...catalog, catalog[0]]));
  assert.throws(() => verify(load(), catalog.slice(1)));
  const changed = load();
  changed.requiredCorrections.find(x => x.path === pt.authority.path).sha256 = '0'.repeat(64);
  assert.throws(() => verify(changed));
});
