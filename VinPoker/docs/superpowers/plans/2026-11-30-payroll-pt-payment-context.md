# E05 — Verify club and covered interval before finalized PT payment

CRITICAL, stacked on #1826. The actual Cashier route could finalize700000 and
show the payment confirmation's dealer, amount, method and reference, but not
club or covered interval. Original Goal1/L02 requires explicit payment context.
No new money rule or writer authority is introduced.

## Change and compatibility

Additive status-reader fields `covered_from`/`covered_to` come from the exact
statement/club/dealer-linked PT settlement. STRICT linkage, matching frozen
amount and ordered non-null interval are required. Original actor helper and
execute ACL remain pinned. No statement, settlement, payment, hash, amount or
writer function is changed by this migration. Target bodyMD5
ed1d9fec9f9d98db3cca6f59a228ba04, definition a35d62fe59067893dcae90e32449c837.

Reader fields are optional only for compatibility with stored older intents.
Before any payment, a fresh read must contain verified coverage. If the retained
intent already has coverage, it must match; before/after reads must also match.
Old intents keep their original key and serialized value, including when a
write response is lost or verification fails. No clearing or rotating a pending
key to escape an unresolved result. Older paid and unpaid intent recovery is
tested against the new current reader; invalid/missing/inverted coverage blocks.

Cashier now shows CLB, recipient, covered interval, frozen amount, paid/outstanding,
statement ID, method and reference in the payment dialog. Without verified
coverage, payment remains disabled. Parent supplies the current fetched club
name, with club ID as identity fallback. All amounts still come from server.

## Verification

Private packet: D:/Quy-trinh-hud-scale-evidence/payroll-pt-finalized-20261130/.
Actual baseline CUA confirmed missing context, finalized one statement/settlement
but cancelled payment; that unpaid fixture remains unchanged. Native metadata
RED confirms the prior reader omitted interval. New native10 cases PASS with
actual finalize/status functions, correct A700000/B300000, foreign-pair/role/noactor
denials, null request behavior, unchanged hashes/rows, no payments and rollback.
Other public/private function fingerprints remain unchanged after local apply.

UI/helper RED5fail/22pass; final30 PASS adds legacy unpaid intent recovery,
inverted-range denial and retained intent after post-commit metadata mismatch.
Target lint0; parent lint baseline0/current0. The parent dialog-preservation
fixture requires the newly verified coverage fields; the old fixture correctly
keeps the pay dialog disabled and is updated to the current reader contract.
Parent suite13/13 PASS after that fixture update, with its original assertions
unchanged. These13 and the30 UI/helper cases were run separately; CI runs them
in the complete compatibility suite.
Six drift negatives reject and
rollback; CRLF/reapply PASS. Independent read-only source audit PASS. Compatibility
checks for the parent component and exact-head CI are required separately.

Actual Main/AuthProvider + native GoTrue/PostgREST runtime49c9020f: CUA Cashier
finalized700000; confirmation displayed club A, dealer, real interval and statement
dad6c60d-0819-44bd-81a8-779a8471e978, bank method, TEST reference. One confirmation
recorded payment789b104f-d37a-4def-9910-8ef0487548a1/700000. Statement hash stayed
unchanged, settlement became paid and all three linked that payment ID. Native
authenticated employee RPC returned same ID/method/reference, balance0; actual
employee `/dealer/salary` displayed Chuyển khoản700000 and balance0. Both actors
used native password-session bootstrap; actual SDK logouts/tab cleanup verified.
No password-login UI, external bank transfer or Telegram claim.

Existing P2 found in the same journey: Cashier header Đã trả(phiên này) still0
after finalized payment, while statement card/DB correctly show700000. The old
counter increments only in the legacy payment handler. Record as separate
follow-up; full Cashier/E05 completion is not claimed by this context packet.

## Release and rollback

DB-first dependency: owner-approved apply/verify this additive reader before
deploying UI; old UI accepts extra fields. New UI intentionally cannot pay on an
old reader with no coverage. Rollback retains additive reader and old UI while
preserving all pending intents/receipts. Drift requires reviewed new baseline,
not a weaker guard. No production merge/apply/deploy/live flag permission inferred.
No local full build/type rerun under the known host RAM failure; actual Main
compiled, exact-head CI is reported independently. Hosted/full E05/p95 remain open.
