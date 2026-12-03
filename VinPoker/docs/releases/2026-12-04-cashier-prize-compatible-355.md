# Manual-bank prerequisite replacement 355

Subsequent populated/actual-role qualification found the independent payroll367
ACL-order incompatibility. The current candidate replaces367 with416; see
[the416 qualification and remaining managed370 limit](2026-12-04-payroll-named-acl-416.md).
The59-migration schema-only result below records the earlier6444 candidate and is
not a full populated qualification of the updated package.

The actual production ledger ends at `20270128000351`. Its movement CHECK
already supports cash `prize_payout`; its hash is
`a9adb6bb4765ebf05e08b81d266fc5ef`. Migration 371 expects an older CHECK and
refuses this catalog. The four guarded cashier routine definitions match.
The failure was reproduced after 356–370 on an isolated copy of the actual
production application schema, and confirmed by a read-only production query.

New migration 355 replaces unapplied 371. The vacant slot follows production
351 and precedes its consumers. Independent dependency review found no
dependency on 356–370 and no version collision in the captured 825-row ledger.
The original 371 is preserved byte-for-byte in `migration-archive/never-apply`;
no 371 history receipt is fabricated. Existing TEST installations are retained.

355 pins the exact current CHECK instead of the obsolete hash. It extends the
entire existing expression, including `prize_payout`, with the manual-bank
branch. That branch additionally requires `prize_payment_id IS NULL`, so a
buyin cannot also consume a prize-payment reference. This is an explicit
integrity change, not a byte-identical business-DDL substitution. All original
routine definition, owner, ACL, actor, tenant, intent and drift guards remain.

The normalized source SHA-256 is
`fefaaa1d418c20fa051f05e8da428bca0ff804c5080736082fa009e24348a912`.
The archived 371 retains
`66d00f56d95abfc656e60b15d839328fa1fde54cf7a4c20b147545f4639e98a4`.

## Isolated verification

Receipts are under
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e09-deno-runtime/real-network-396-v1/`.

- `upgrade351-ordered-chain-v1.json` retains the original 371 refusal.
- `prod371-prerequisite-readonly-v1.json` confirms the exact live parent hashes
  and existing prize-compatible CHECK without a production write.
- `manual355-fresh351-atomic-refusals-v1.json`: changed CHECK, parent definition
  and unexpected EXECUTE grant each refuse; an injected final-write fault
  restores the routine/relation/constraint catalog and 825-row fixture ledger.
- `manual355-shape-green-v2.json`: the real installed CHECK passes 15 cases,
  including original cash/bank buyins, refunds, drawer adjustment, cash prize
  payout, manual bank, and rejection of mixed/manual/prize/event sources.
- `manual355-routine-parity-v2.json`: all 11 introduced/patched routine
  definitions, owners and ACLs match the retained qualified manual-bank runtime.
- `upgrade351-ordered-chain-v3.json`: all 59 selected migrations commit their
  SQL and exact source receipt atomically, in order
  `355–370 → 372–388 → 390–415`. Neither 371 nor 389 is applied.

The fixture starts with the captured production application schema and exact
managed prerequisites needed by the guards. The 825 historical ledger rows
contain captured version/name metadata, not replayed historical statements.
1,254 application routine definitions/owners/ACLs match production; 31
`pg_trgm` extension routines retain local platform owner/ACL differences.
Captured spectator catalog and external foreign keys match; retention schema
is restored separately. Local service-role attributes and hosted services are
not claimed equivalent to Supabase production.

Earlier bootstrap failures remain recorded: local lock exhaustion, missing
extension prerequisites, and a public-schema default ACL omitted by manually
recreating that schema. The corrected fresh fixture restores the exact
captured public-schema ACL before starting the successful 59-migration run.
The Storage direct-delete guard was retained; the final fixture is empty and
requires no Storage data deletion.

## Release boundary and recovery

This is a schema-upgrade rehearsal, not a populated production-data restore,
staff workload qualification, hosted runtime check, or release approval.
The original pre03 CI artifact remains a separate required provenance gate.
No product merge, production migration, Edge deployment or critical flag
activation is authorized by these results.

Before application, obtain a fresh recoverable production backup, qualified
workload and required checks, independent review of the exact package, and
one owner approval for the exact SHA/migrations/Edge/flags/smoke scope.
Rollback is HOLD new manual-bank issuance using the existing server gate;
retain compatible readers/reconciliation, immutable receipts and worker
protection. Do not drop receipt history or restore the older worker/constraint.
