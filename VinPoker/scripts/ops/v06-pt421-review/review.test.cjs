const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { reconstruct, review } = require('./review.cjs')
const rows = require('./bundle.json')
const read = path => execFileSync('git', ['show', 'HEAD:VinPoker/supabase/' + path], { cwd: __dirname })

test('rebuild all pinned Git inputs, including six TEST variants and post-credit hold', () => {
  const local = rows.filter(row => !row.externalTEST)
  assert.equal(local.length, 20)
  assert.equal(local.filter(row => row.input !== row.output).length, 6)
  for (const row of local) reconstruct(row, read(row.path))
})

test('reject changed input or incomplete replacement map', () => {
  const row = rows[0]
  const bytes = read(row.path)
  assert.throws(() => reconstruct(row, Buffer.concat([bytes, Buffer.from(' ')])), /228_fnb/)
  assert.throws(() => reconstruct({ ...row, updates: {} }, bytes), /228_fnb/)
})

test('the regular 284 migration cannot stand in for the TEST fixture', () => {
  assert.throws(() => review(read('migrations/20270128000284_fnb_bank_technical_failure_v1.sql'), read),
    /ee-bank284-source-order/)
})
