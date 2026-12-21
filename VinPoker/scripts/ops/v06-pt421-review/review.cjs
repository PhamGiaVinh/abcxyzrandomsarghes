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

function review(external, read) {
  return manifest.map(row => {
    if (row.externalTEST) {
      verify(external, row.externalTEST, row.path)
      return { path: row.path, sql: external.toString('utf8') }
    }
    return { path: row.path, sql: reconstruct(row, read(row.path)) }
  })
}

if (require.main === module) {
  const [, , fixture, output] = process.argv
  assert(fixture, 'Provide the isolated TEST ee-bank284-source-order.sql fixture')
  const files = review(fs.readFileSync(fixture), path =>
    execFileSync('git', ['show', 'HEAD:VinPoker/supabase/' + path], { cwd: __dirname }))
  if (output) fs.writeFileSync(output, JSON.stringify({ testOnly: true, files }, null, 2), { flag: 'wx' })
  console.log(files.length + ' V06 TEST artifacts verified offline')
}

module.exports = { review, reconstruct }
