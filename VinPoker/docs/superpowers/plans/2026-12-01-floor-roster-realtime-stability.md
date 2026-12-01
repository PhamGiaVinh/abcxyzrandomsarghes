# Floor: keep roster opening stable under concurrent refresh

Status: local qualification; production approval pending. Parent: Draft #1846,
`3ba7d483f0410e280583bff9e7d2bc93ede1f012`. Full Goal0–6 remains open.

## Observed problems

Six separate real Auth roles reached the actual Main/Ops applications in an
isolated PostgreSQL database. Two club Cashiers recorded separate 100,000 VND
pending-SePay receipts; both have zero remaining due and canonical paid seating.
Floor sometimes failed to open a table after a successful read. A deterministic
regression reproduced a background refresh superseding the click's generation:
29 existing checks passed, the new opening check failed.

The actual Floor CDC channel also returned `system:error`. The reviewed
31-table publication contains seats/chip counts, but not sessions/tables/entries.
Native metadata confirms `table_sessions` denies client SELECT. Do not widen
publication or raw staff access to repair this UI.

## Change

- Keep the requested table opening through superseding reads. Only a current
  verified roster with the same actor/tour/session epoch and table session can
  complete it. It may show a newer control mode/epoch for that same session;
  existing action fences retire old write intents. Failed/replaced scopes retire
  the view request.
- Preserve legacy action-list fencing and fast-bust early roster display.
- Subscribe only to the already-published, client-readable seat/chip sources.
  Retain authorized RPC polling and existing component hints for the other
  changes. This does not provide complete CDC coverage for every staff source.
- No mutation, authorization, schema, grant, policy or financial rule changes.

## Verification and remaining work

Evidence directory:
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-379`.

- `floor-open-race-red-green.json`: deterministic supersession failure and fix.
- `published-subscriptions-red.json`: old five-source subscription fails the
  supported-source contract; `floor-stability-green.json`: all 36 tests pass.
- `role-write-probe-v6.json`: actual UI moves from both Floor identities,
  fresh Dealer Control check-in, saved dealer wage read; original Floor channel
  errors retained. This is an admission probe, not a graded load run.
- `role-write-probe-v7.json`, terminal exit 0: both actual Floor channels report
  PostgreSQL `system:ok` before writes and both receive exact new seat IDs for
  the two successful UI moves. Six independent password sessions remain genuine.
  Seven unrelated staff/alert subscription errors remain explicitly recorded.
  Dealer Control write proof is reused from v6; v7 does not recheck-in that dealer.
- `role-write-probe-v8.json`, terminal exit 0, qualifies the final runtime source
  hash `727378965d50d1793b8c7e52d2e96ea9d875df3dbdc412473aa2068f9c788964`:
  repeats both UI moves and exact dual-channel seat delivery, then has Floor B
  change an empty table through a caller-bound canonical mode RPC while its
  sheet is closed for Floor A. Floor A opens the fresh same-session tracker view
  at revision 2/epoch 2. A new canonical request restores manual mode; no epoch
  reset or financial rewrite. The mode-change transport is native authenticated
  SQL setup, not a claimed browser mode-write or latency sample.
- Full `tsc -b` (4 GB Node heap), production Vite build and focused ESLint pass.
  Exact-head remote checks remain pending until the draft is pushed.
- First candidate CI caught an overstrict view fence: a control-mode change
  while the sheet was closed prevented reopening. Keep the same-session read
  openable with fresh epoch, without replaying any write. All 86 tests across
  the roster suite and existing mobile action suite now pass; the original
  failing CI logs are retained (both Floor contract and mobile legacy runtime
  failed that same reopen case). Final-source typecheck, runtime, ESLint and
  production build (54.17s) pass; exact-head CI is being refreshed.
- `post-probe-invariants.json`: original financial row IDs/counts/hashes remain
  unchanged; all 400 graded payers still have zero entries and all six operator
  accounts still have zero global-role tags.

Prepared TEST capacity is 53 existing physical assets opened canonically (477
seats), 402 synthetic registrations and 200 distinct fresh dealers. Only the two
separate payer probes have been paid. Graded workload has not started. Saved
salary reads do not count as fresh Swing writes or arrival acknowledgements.

Next: resolve the remaining relevant channel admission failures, freeze the
six-role workload protocol, retain all failures, then run the actual per-operation
200-sample cadence. This patch alone does not close six-role/full-goal acceptance.

## Release and rollback

No production merge, DB apply, Edge deploy or live flag activation is authorized
by this local qualification. Release the reviewed frontend revision only within
the full approved manifest. Rollback restores the previously reviewed frontend
revision; no database rollback or financial rewrite is involved. Keep the
remaining subscription gaps and native/managed bootstrap differences visible.
