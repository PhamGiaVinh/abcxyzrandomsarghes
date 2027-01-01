# V02/V05 — authoritative receipt notices without a cash/seat push dependency

Status: CRITICAL Draft preparation. Genuine native Cashier/receipt/outbox recovery and same-nonce concurrency are qualified locally. Actual recipient notification, inbox/browser, push transport, Cron, 100-account latency and production release remain OPEN. This does not replace the full Goal0–6/E01–E10/V01–V16 acceptance plan.

## Reproduced failures

1. `TournamentRegistrationsTab` confirms through the authorized RPC, then attempts a browser INSERT into another user's `notifications`. Genuine Cashier SDK reproduction returns HTTP 403/42501 under current RLS. Keep RLS intact.
2. `cashier_try_seat_paid_v1` also INSERTs a notification synchronously after its seat operation. On the owned pg_net-free cluster, the existing push trigger raises. The outer Cashier function retains the 560,000 cash movement but rolls the seat/receipt back and returns paid/needs_review. The original result is retained in `customer-ek-red-runtime.json`, not relabeled as success.

## Implementation and boundaries

- CLI-created pending `20261208010000_registration_receipt_notice_v1.sql` guards the exact existing Cashier/confirmation bodies and collisions. It changes no notification RLS/grants, payment formula, actor guard, public RPC signature or push trigger.
- An AFTER INSERT receipt trigger captures a private event in the same transaction. It accepts only issued club-backed receipts created by trusted DB-owner RPCs and validates registration/entry/player/tournament/physical-seat relationships. Legacy direct table writes retain their existing RLS behavior and do not originate notices. No old receipts are backfilled.
- The immutable outbox is keyed by receipt ID, with recipient derived from the server receipt/registration. It carries identifiers, not QR values, names, prices or arbitrary client recipients. Per-club delivery defaults false. Attempt history is immutable and records only safe SQLSTATE for failures.
- The guarded Cashier patch removes only its synchronous notice INSERT. Its source hash, exact seam and ACL are checked. The existing actor/price/movement/seat transaction remains authoritative; receipt insertion now records the intent without contacting push transport.
- The private DB-owner delivery worker rechecks current receipt/registration identity under locks in registration-before-receipt order. It skips cancelled/unavailable receipts and missing app accounts. It creates a generic in-app notice addressed to the canonical player; external push delivery is not asserted by `IN_APP_CREATED`. Failed writes roll back and retry no sooner than 15 minutes. Terminal event receipts prevent successful/skip replay. All non-owner execute/table privileges are revoked.
- The browser stops attempting the forbidden INSERT, still opens the authoritative seat receipt, and maps only validated server receipt-notice metadata to the existing `/tournament/:id` route. It makes no claim that the message was already delivered.
- Inactive Cron and compensation scripts are prepared. The candidate cadence is 10 seconds, not a latency qualification. Compensation disables new delivery while preserving paid seats, receipts and audit; it must not reattach synchronous push to money commits.

## Evidence and exact continuation

Owned EK was cloned once from the accepted EG operational state. Before the patch, two new registrations were reserved through the actual service RPC. The second was paid through a genuine Cashier JWT and reproduced paid/needs_review with 560,000 retained and no entry/receipt. The third stayed pending for positive qualification. Never replay those payments or reseed this database.

The first EK prototype was applied before a new private worker's lock-order correction. Final source was then applied fresh to EL. Only that new private worker was normalized on EK; all three capture/worker/Cashier function hashes were compared to fresh EL and matched (`customer-ek-final-function-binding.json`). No legacy push function or trigger was replaced.

EM continued on the actual RED state. Normal Cashier confirmation recovered the second paid registration without another payment and captured one event. Two concurrent, same-request full payments for the third created one movement, one entry, one receipt and one event; its status is confirmed with no seating error. Confirmation replay created no extra event. Delivery defaulted OFF; when explicitly enabled only in the owned fixture, the unchanged push path failed with 3F000 and wrote two failure audits while all accepted money/seats/receipts remained. No customer was notified.

Native rollback contract fixtures reject a mismatched registration/receipt tuple, reject outbox identity updates, skip a cancelled administrative fixture receipt, and preserve terminal skip idempotency. These are contract fixtures, not actual cancellation/refund or Auth proof. Genuine EM checks cover the actual finance/receipt path and private worker grants.

Two UI regressions failed before correction: the browser still INSERTed the notice and the new kind opened `/`. After correction, 42 hook/bell/confirmation tests passed, plus focused typecheck and lint. An unsupported testing-library `exact` option was removed after a typecheck failure; the string accessible-name matcher remains exact by default. Build and actual Cashier/customer browser proof are still required for this checkpoint.

Next: bind all source bytes and fresh catalog/function checks, qualify compensation and missing-Cron guard, build the final source, then run the actual operator/recipient browser flow only on an appropriately configured TEST transport. Do not install a network stub, disable the existing push trigger, broaden RLS, or mark customer notification/100-account acceptance complete because outbox capture passes. Preserve the prior EG/EH/EI reconciliation and full-plan remaining cases.
