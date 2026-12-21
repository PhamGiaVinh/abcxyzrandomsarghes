const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { existsSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')

function parts(path) {
  const file = resolve(__dirname, '../../../supabase', path)
  const sql = existsSync(file) ? readFileSync(file, 'utf8') :
    execFileSync('git', ['show', 'HEAD:VinPoker/supabase/' + path], { cwd: __dirname, encoding: 'utf8' })
  const normalized = sql.replaceAll('\r\n', '\n').replace(/^(?:--[^\n]*\n)+/, '')
  assert(normalized.startsWith('BEGIN;'))
  return normalized.split('$expected$')
}

const bank = 'pending-migrations/20261212064500_captured_fnb_pending_bank_amendment_v3.sql'
const holds = 'maintenance/captured_fnb_pending_bank_amendment_api_hold'
const inputs = [bank, holds + '_v3.sql', holds + '_after_guest_credit_v1.sql']
const outputs = [
  'pending-migrations/20261222035613_fnb_pending_bank_owner_snapshot_v1.sql',
  'maintenance/fnb_bank_owner_snapshot_hold_v1.sql',
  'maintenance/fnb_bank_owner_snapshot_after_credit_hold_v1.sql',
]
const canonical = JSON.parse(parts(bank)[1])

for (const [index, output] of outputs.entries()) {
  test(output + ' retains executable SQL and pins exact snapshot and reader state', () => {
    const before = parts(inputs[index])
    const after = parts(output)
    assert.equal(after.length, before.length)
    for (let i = 0; i < before.length; i++) {
      if (i % 2 === 0) {
        assert.equal(after[i], before[i])
        continue
      }
      // A repeated hold must accept the exact held catalog, including guest credit.
      const expected = JSON.parse(before[index === 2 && i === 3 ? 5 : i])
      if (index === 2) {
        for (const f of expected.functions) {
          if (!['sepay_parse_reference_code(text)', 'is_club_fnb_kind(uuid,uuid,fnb_role_kind)'].includes(f.signature)) continue
          const parent = canonical.find(x => x.signature === f.signature)
          f.sourceMd5 = parent.sourceMd5
          f.definitionMd5 = parent.definitionMd5
        }
      }
      if (index || i !== 1) {
        const snapshot = (expected.tables || expected).find(t => t.table === 'floor_private.fnb_paid_line_snapshot_v1')
        assert.equal(snapshot.owner, 'postgres')
        assert.equal(snapshot.rls, true)
        snapshot.acl = '{postgres=arwdDxtm/postgres}'
      }
      assert.deepEqual(JSON.parse(after[i]), expected)
    }
    if (index) assert.deepEqual(JSON.parse(after[3]), JSON.parse(after[5]))
  })
}
