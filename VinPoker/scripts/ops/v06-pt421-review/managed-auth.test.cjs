const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { existsSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')

function sql(path) {
  const file = resolve(__dirname, '../../../supabase', path)
  // Sparse worktrees may omit the original candidates.
  const text = existsSync(file) ? readFileSync(file, 'utf8') :
    execFileSync('git', ['show', 'HEAD:VinPoker/supabase/' + path], { cwd: __dirname, encoding: 'utf8' })
  return text.replaceAll('\r\n', '\n')
}

const cases = [
  ['pending-migrations/20261209010107_fnb_payment_quote_v1.sql',
    'pending-migrations/20261222034930_fnb_payment_quote_managed_auth_v1.sql', 2],
  ['maintenance/fnb_payment_quote_api_hold_v1.sql',
    'maintenance/fnb_payment_quote_managed_auth_api_hold_v1.sql', 1],
  ['pending-migrations/20261209023805_fnb_pending_line_amendment_v1.sql',
    'pending-migrations/20261222035308_fnb_pending_line_amendment_managed_auth_v1.sql', 2],
  ['maintenance/fnb_pending_line_amendment_api_hold_v1.sql',
    'maintenance/fnb_pending_line_amendment_managed_auth_api_hold_v1.sql', 1],
]

const managed = new Map()
for (const [original, variant, repetitions] of cases) {
  test(variant + ' preserves SQL and every non-Auth expectation', () => {
    const parts = sql(variant).split('\n').slice(3).join('\n').split('$expected$')
    assert(sql(variant).split('\n').slice(0, 3).every(line => line.startsWith('-- ')))
    const expected = sql(original).split('$expected$')
    const counts = new Map()
    for (let i = 1; i < parts.length; i += 2) {
      const entries = JSON.parse(parts[i])
      if (!Array.isArray(entries)) continue
      const prior = JSON.parse(expected[i])
      for (const [j, entry] of entries.entries()) {
        const key = entry.signature || entry.table
        if (!['auth.uid()', 'auth.jwt()', 'auth.sessions', 'auth.users'].includes(key)) continue
        assert.equal(entry.owner, 'supabase_auth_admin')
        assert.equal(typeof entry.acl, 'string')
        const fields = entry.signature ? ['acl','owner','source_md5','definition_md5'] : ['acl','owner']
        const pin = Object.fromEntries(fields.map(field => [field, entry[field]]))
        if (!managed.has(key)) managed.set(key, pin)
        assert.deepEqual(pin, managed.get(key))
        for (const field of fields) entry[field] = prior[j][field]
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      parts[i] = JSON.stringify(entries)
    }
    assert.equal(counts.size, 4)
    for (const count of counts.values()) assert.equal(count, repetitions)
    assert.deepEqual(parts, expected)
  })
}
