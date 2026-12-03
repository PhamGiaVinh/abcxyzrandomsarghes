# Satellite reversal and finance classification · 414

CRITICAL / Draft. No production approval or apply. Frontend remains the tested
`f9de6b564bf552cfe96379f12377dd26b105e440`; this package adds a private DB reader fix.

An owner-approved reversal cancels an unused target registration and records a
conserved compensating transfer. The old revenue reader only recognized cash
refunds. Two genuine reversed tickets therefore produced `unavailableBuys=2`
and blocked the entire current-month owner finance report despite valid prices.

414 excludes that cancelled registration from active purchases and unavailable
receipts only when its original reversal/transfer prove matching registration,
ticket, club, source/target tournaments, frozen price components and full value
conservation. It does not count a ticket reversal as a cash refund. A ticket ID
or cancelled status alone is insufficient. Existing prices, registrations,
entries, transfers, reversals, cash refunds and closed revenue snapshots remain
unchanged. The existing API shape, authorization, writes and flags stay intact.

## Exact artifacts

- Migration: `20270128000414_satellite_reversed_ticket_revenue_v1.sql`.
- SHA-256: `d7f095b20881a1dcae0cf8840d5ce2703b71a0c7e05c874cb986c218d629d575`.
- Only changed function: `floor_private.tour_revenue_live_source_v1(uuid)`.
- Parent normalized definition MD5: `f2910dffa900cac31c60216e2b8e08b9`.
- New normalized definition MD5: `3002fb38096ee7248b00b115f9334f97`.
- Owner `postgres`, stable, security definer, empty search path, execute granted
  only to `postgres`. The migration rejects any parent or authority drift.
- Rollback: `satellite414-reversed-ticket-revenue-rollback.sql`, pinned to the new
  definition. It restores the parent reader and the old reversal-report defect,
  while preserving every business document. No migration-ledger repair.

Apply only after the canonical Satellite reversal/transfer schema and the pinned
finance reader are present. Use the controlled DB runbook, current production
catalog and recoverable backup. No Edge deployment, frontend release, flag or
business write is required by this migration. Production apply still needs the
owner's approval for the final combined package.

## TEST evidence

Receipts are under
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/real-network-396-v1/`.

- `runtime414-satellite-reversal-revenue-red-v1.json`: original two canonical
  reversals incorrectly leave three paid buys and two unavailable receipts.
- `runtime414-apply-reversal-revenue-v1.json`: WSL PostgreSQL17 TEST now reports
  one active buy, zero cash refunds, zero unavailable receipts and100000 target
  value. All457 application tables and the function's authority remain exact.
- `runtime414-native-reversal-revenue-v1.json`: native PostgreSQL17 final-fault
  atomicity, forward regression, exact parent rollback with the original failure,
  reapply, parent-drift refusal and authenticated private-reader denial. Only one
  of1452 application functions changes;457 application tables remain exact.
- `runtime414-negative-reversal-revenue-v2.json`: rolled-back receipts with a
  real ticket ID but no matching reversal, and with a malformed ticket ID, remain
  unavailable and still block finance. The earlier SQL-signature harness failure
  is retained as v1.
- `runtime414-authority-and-postconditions-v1.json`: actual authenticated HTTP
  reads succeed for the owner on both TEST origins; the foreign owner receives
  `42501` with no data. The two reader definitions and authority match, and all457
  native application tables still match after the negative-fixture rollbacks.
- `ui414-e06-current-owner-finance-v1.json`: original authenticated month report
  refuses `finance_report_receipt_price_unavailable`.
- `ui414-e06-current-owner-finance-v2.json` and its PNG: actual Ops owner page now
  shows F&B200000, COGS90000, saved payroll500000 and the unchanged revision1 wage
  allocation300000/100000/100000. No capture, payment, export or source write.

The8 F&B UI sources and9 catalog functions also match their retained functional
proofs. Current independent owner X/Y pages show200000/70000 with matching frozen
source revisions and genuine CDC registration; see
`ui414-e04-current-owner-reports-v2.json`. This is functional TEST evidence, not
staff200-sample qualification, production capacity, release or owner UAT.

## Post-apply smoke to include in the approval

1. Read the previously blocked owner month report and its affected tournament:
   exact remaining purchase count, no unavailable-price error, no invented cash
   refund and unchanged cash/rake/fee totals.
2. Read a scope containing a genuinely unsupported price: keep the existing
   unavailable state. Confirm a foreign owner cannot read the affected club.
3. Confirm the exact function definition/authority, immutable source documents
   and closed snapshots. These are reads; no production reversal is requested.

Full Goal0–6/E01–E10 remains open, including staff workload, original pre03 CI
artifact provenance, final release package, production smoke and owner UAT.
