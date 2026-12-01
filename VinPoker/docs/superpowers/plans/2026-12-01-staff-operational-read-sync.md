# Staff operational read synchronization

CRITICAL, isolated TEST qualification. Parent Draft #1847 is frozen at
`c89b6c900f8c94f0a6ae47cb7a67561aefd5b13c` with all applicable CI and Vercel checks
successful. Full Goal0–6 and production acceptance remain open.

Cashier A records a 100,000 VND pending-SePay receipt in club TEST X. Cashier B,
already viewing that exact registration, must see its server-confirmed payment
and seat without refreshing manually. Dealer Control must also keep its current
authorized roster and schedule visible while private metadata is reconciled.

## Failures and bounded change

- Actual UI baseline: actor confirmation 212.8ms; peer registration/seat repaint
  10,512.3ms. The worklist waited 10 seconds between successful reads. Change its
  completion-based interval to 2 seconds, preserving the 10-second error deadline,
  abort, actor/club guards, hidden/offline pause and failure recovery.
- Seven actual subscription errors came from unpublished staff/alert sources.
  Keep existing published attendance/assignment/table hints, without widening
  publication, SELECT grants or RLS. Private metadata stays behind authorized
  reads; metadata-only fallbacks in the general Swing hooks still use their
  existing cadence, so this is not a blanket 2-second freshness claim.
- Rotation uses published assignment/attendance hints plus 2-second private
  schedule reconciliation. Permit one read per current auth/club generation;
  reuse the existing 10-second context-read bound, abort both queries on timeout
  or retirement, and pause interval work while hidden/offline. A slow read must
  finish or time out rather than being superseded forever by polling.
- Alert rows remain private. Published authorized hand events only request
  reconciliation; 2-second polling also covers private transitions. Polls and
  unrelated public hints leave an in-flight verified read alone. Explicit
  refresh/resume and transition recovery retain stronger queued invalidation.
  A regression reproduces two successful slow reads under continuous hints;
  they must publish without overlapping or starving. Failed reads still fence
  retained rows until a subsequent successful verification.
- No change to financial intents, price, payment, rest markers, assignment,
  payroll calculation, write authorization, DB objects, Edge code or flags.

## Evidence and remaining qualification

Directory:
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-379`.

- `peer-bank-red-v1.json`: real two-Cashier UI failure; receipt/entry remain
  correct, read-only peer repaints after 10.5 seconds.
- Four subscription/alert failures, private rotation refresh failure and peer
  worklist failure were reproduced before their fixes. The final targeted run
  has 120 passing tests across four files, including slow/timeout/StrictMode/
  hidden rotation cases and slow alert polling with continuous public hints.
- `staff-read-sync-native-v1.json`: six genuine Auth sessions, native UI Floor
  moves, a distinct fresh Dealer Control check-in, a fresh saved salary read,
  zero rejected subscriptions and peer Cashier repaint at 2,087.4ms. This is an
  admission probe, not a 200-sample p95 result.
- The alert slow-read regression was added after native v1. Final-source native
  v2 and diagnostic v3 both exit 0: real upstream alert responses delayed by
  2.5 seconds still render; their bodies are not replaced. Both report zero
  rejected subscriptions. V2 retains an unattributed generic observer parse-error
  flag; do not claim its entire observer stream was clean. Fresh v3 adds exception
  metadata and records zero observer exceptions over seven delayed responses;
  it does not retroactively explain the v2 flag. Reuse unchanged Cashier/Rotation/Control proofs
  only when their source hashes match; do not charge or check-in those probes
  again. Such fault admission is separate from healthy performance grading.
- Final-source full typecheck and production Vite build (59.23s) pass. Another
  51 related tests across four files pass. Initial CI found one stale static
  inventory check requiring the rejected private bindings. Update that contract
  to the published hints while retaining its authoritative RPC and fast-poll
  checks; all four inventory contract tests pass. Total: 175 tests in nine files.
  Whole-file ESLint still reports the same 26 errors and 17 warnings as parent
  #1847; the per-file rule/message/severity baseline comparison adds none. Do
  not call whole-file lint clean or change rules to suppress this legacy debt.
  Independent read-only review passes for the scoped source changes, including
  the slow-read fix; its observer caveat is retained above. Exact-head CI and
  workload performance remain pending.

The draft workload protocol declares six writer identities plus one existing
owner identity with five read-only receiver views. It must freeze actual device,
browser, visibility, memory, DB size/row counts, RTT, server/seed and all source
hashes before grading. Retain every missed slot, error and wrong/missing render.
No graded payer or dealer may be replaced by an already-used admission probe.
Saved wage reads do not stand in for Swing writes or arrival acknowledgements.

## Release and rollback

Prepare this as a Draft PR stacked on #1847. No production approval, merge,
DB apply, Edge deployment or critical flag activation follows from TEST results.
Rollback restores the prior qualified frontend; no financial or schema rewrite.
The new read cadences need fresh qualification for these exact UI paths and
actual observer count. They do not replace the separately frozen FNB/revenue
20-minute workload, and do not prove full CDC coverage or production capacity.
