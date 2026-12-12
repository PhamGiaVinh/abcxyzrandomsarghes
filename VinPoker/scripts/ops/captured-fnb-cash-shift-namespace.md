# Current captured FNB shift namespace

The finance composition has current money writers with the club gate and comp timestamp already present, but lacks the shift tables, capture trigger and actor-bound shift APIs. Original migration 279 expects older writer definitions and must reject this parent. It must not be replayed or edited.

`20261211162254_captured_fnb_cash_shift_namespace_v1.sql` admits exactly the four observed current writer definitions, owners, ACLs and function configuration, plus the existing private club gate. It installs the unchanged table/trigger/API statements from 279, omits the already-present comp writer edit, and checks that all four writers remain unchanged. Namespace collisions, unknown overloads and catalog drift fail closed. It creates no shift, payment, membership or historical assignment.

The canonical64 manifest remains unchanged. This is a separate pending dependency delta, not proof of an approved complete release composition.

## Native verification

The native runner is restricted to the owned X TEST database on loopback5669 and its exact cluster path/marker. It refuses external HTTP/cron extensions. Supply the existing TEST preparation file containing club and actor IDs; credentials are neither needed nor printed.

```powershell
$env:VINPOKER_FNB_SHIFT_NAMESPACE_NATIVE = 'owned-v07-x-only'
node VinPoker/tests/ops/capturedFnbShiftNamespace.native.mjs <owned-TEST-preparation.json>
```

Run it before installing the namespace: every case uses an outer rollback. It checks original279 refusal, exact-parent admission, repeated installation, body/owner/ACL drift, private gate drift, overloads, installer identity and complete catalog/table restoration. Its behavior case uses the original quote-v1 prerequisite and existing TEST session records: stale quote refusal, refreshed-price collection, retry conservation, exact shift close, tenant denial, immutable history, no-open-shift gap and a three-copy print-job from the same paid order. SQL claims and print-job creation do not prove genuine Auth, browser observations or paper output.

## Composition and HOLD

The owned TEST composition adds the existing card issuance, handoff and reception-role modules before this namespace, then original payment-quote-v1. Preserve the original guards. For SQL transport use canonical LF bytes and record both original-file and LF hashes: the historical native fixtures include CRLF-only function-body differences. TEST bootstrap representation reconciliation must prove exact original definitions and unchanged owner/ACL/configuration; it is not a production Auth migration.

The full table/cash-v3 and bank-amendment composition, genuine Auth/HTTP/browser journey, actual concurrency and physical paper remain separate acceptance work. The original guard and namespace rollback proofs do not close those items.

`fnb_cash_shift_captured_namespace_hold_v1.sql` retires the five shift mutation signatures while retaining report and intent reads. It retains payment capture, orders, frozen reports, intents and event history. It does not undo a payment or automatically resolve an open shift. Its exact namespace guard rejects drift and repeat use. Apply or reverse production behavior only within an explicitly approved CRITICAL release scope, with a current catalog and operational decision for any open shifts.

After the namespace and quote prerequisite have been installed on the exact owned X TEST target, test HOLD separately. This also runs inside an outer rollback:

```powershell
$env:VINPOKER_FNB_SHIFT_NAMESPACE_HOLD_NATIVE = 'owned-v07-x-only'
node VinPoker/tests/ops/capturedFnbShiftNamespaceHold.native.mjs <owned-TEST-preparation.json>
```

No production apply, Edge deploy, flag or frontend release is authorized by this preparation. The original pre03 capture, full composition, recoverable backup, exact release approval and final web evidence remain required.
