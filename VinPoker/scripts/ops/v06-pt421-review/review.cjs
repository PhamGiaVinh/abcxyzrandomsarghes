// Offline review only. No DB connection, SQL execution or deployment.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const manifest = require('./bundle.json')

function verify(bytes, expected, label) {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, label)
}

function reconstruct(row, bytes) {
  verify(bytes, row.input, row.path)
  let sql = bytes.toString('utf8')
  for (const [before, after] of Object.entries(row.updates)) {
    assert.match(before, /^[a-f0-9]{32}$/)
    assert.match(after, /^[a-f0-9]{32}$/)
    assert(sql.includes(before))
    sql = sql.replaceAll(before, after)
  }
  if (row.snapshot) {
    // Pin the observed explicit postgres-only ACL in catalog assertions only.
    let matched = 0
    const parts = sql.split('$expected$')
    for (let i = 1; i < parts.length; i += 2) {
      const expected = JSON.parse(parts[i])
      const tables = Array.isArray(expected) ? expected : expected.tables
      if (!tables) continue
      for (const entry of tables) {
        if (entry.table !== 'floor_private.fnb_paid_line_snapshot_v1') continue
        assert.equal(entry.acl, null)
        entry.acl = '{postgres=arwdDxtm/postgres}'
        matched++
      }
      parts[i] = JSON.stringify(expected)
    }
    assert(matched > 0)
    sql = parts.join('$expected$')
  }
  verify(sql, row.output, row.path)
  return sql
}

// Reproduce the legacy isolated TEST transaction for comparison only.
// The original fixture used the 304 rollback function, the 284 patch with
// its transaction boundaries moved outside, then the forward 304 function.
function composeTest284(read) {
  function source(path, hash) {
    const bytes = read(path)
    verify(bytes, hash, path)
    return bytes.toString('utf8')
  }
  function core(sql) {
    const matches = sql.match(/CREATE OR REPLACE FUNCTION public\.fnb_settle_bank_paid[\s\S]*?AS \$function\$[\s\S]*?\$function\$;/g)
    assert.equal(matches?.length, 1)
    return matches[0]
  }
  const pre304 = core(source('pending-migrations/ROLLBACK_20270128000304_fnb_cancel_snapshot_cost_v1.sql',
    '1829a465170c9499d3efa4fed5fced088d130dd7e5594ded8a2a8c2fd8f301aa'))
  const patch = source('migrations/20270128000284_fnb_bank_technical_failure_v1.sql',
    '69c5329d041eeccccf6dc203f1b5f6a91fbca0aab0f9078738652e56decb050c')
  const post304 = core(source('migrations/20270128000304_fnb_cancel_snapshot_cost_v1.sql',
    '5973316357ea0bf9bef848f893fc3f50556a83e03695919cdc4a3b3e39353a48'))
  assert.deepEqual(patch.match(/^(?:BEGIN|COMMIT);$/gm), ['BEGIN;', 'COMMIT;'])
  const patch284 = patch.replace(/^(?:BEGIN|COMMIT);$/gm, '')
  const body = { pre304, patch284, post304 }
  return fs.readFileSync(__dirname + '/test284.sql.template', 'utf8')
    .replaceAll('\r\n', '\n').trimEnd()
    .replace(/{{(pre304|patch284|post304)}}/g, (_, name) => body[name])
}

function review(external, read) {
  return manifest.map(row => {
    if (row.externalTEST) {
      const sql = composeTest284(read)
      verify(sql, row.externalTEST, row.path)
      if (external !== undefined) verify(external, row.externalTEST, row.path)
      return { path: row.path, sql }
    }
    return { path: row.path, sql: reconstruct(row, read(row.path)) }
  })
}

if (require.main === module) {
  const [, , fixture, output] = process.argv
  const original = fixture && fixture !== '--from-git' ? fs.readFileSync(fixture) : undefined
  const files = review(original, path =>
    execFileSync('git', ['show', 'HEAD:VinPoker/supabase/' + path], { cwd: __dirname }))
  if (output) fs.writeFileSync(output, JSON.stringify({ testOnly: true, files }, null, 2), { flag: 'wx' })
  console.log(files.length + ' V06 TEST artifacts verified offline')
}

module.exports = { review, reconstruct }
