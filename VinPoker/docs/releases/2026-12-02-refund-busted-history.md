# Refund385 — terminal bust history and current authority

CRITICAL server candidate on Draft1857. Full E01/E08/E10 and production release remain open.

## Problem and behavior

Canonical Floor bust ends the entry at stack zero and marks the final seat inactive/busted, while retaining the last chip value on historical seats. The old refund gate requires every historical seat to be zero, so it rejects a genuine completed bust. A moved player can have both a moved-out seat and a final busted seat retaining their old values.

The new predicate allows those inactive historical values only when they belong to the exact entry/player/tournament/entry number and the entry has an explicit terminal bust, stack zero, timestamp and matching final inactive/busted seat. Active seats, missing terminal markers, inconsistent stacks and stale Floor clearance still refuse payout. No chip or history correction is performed.

The two existing functions also recheck current role after business locks and the cash till lock. If authority disappears while persistence waits, the function rolls back its writes and returns denial. This fixes reproduced cases where a revoked Floor/Cashier could otherwise finish after a tournament wait. Independent rights in another club remain valid.

## Exact package

- Migration `20270128000385_cashier_refund_busted_history_v1.sql`, normalized SHA256 `b49c741590fa872b9c2b1ff8948af0de201232a9ad1c80d8f169b57f064d030f`.
- Only `cashier_floor_clear_refund_v1(uuid)` and `cashier_complete_refund_v1(uuid,bigint,bigint,text,text)` change. No new RPC, Edge, frontend, price, payout computation or source-history rewrite.
- Exact predecessor body guards: Floor `5b5ab6947a38231341481573d5470dfb`; Cashier `aa34172eb2e61aa940a3125170bb8d08`. Live catalog/body/owner/ACL preflight is still required; do not assume native TEST matches production.
- Qualified new normalized bodies: Floor `2b642547e99a0802cd61cc69a4c0992d`; Cashier `e68dbd09a76dab380b133a9358c6eece`.

## Evidence and limits

Local evidence root: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-refund-history-385`.

- `refund385-red-v2.log`: old retained-chip gate fails the intended actual paid/busted fixture. The initial schema typo is retained separately.
- `refund385-expanded-final-v2.log` and `refund385-split-native-v1.log`: played/no-show/moved refunds; Floor/Cashier/foreign-owner boundaries; active, inconsistent and stale-clearance refusals; exact refund retry; split cash40000/bank60000; total300000; CRM1/1/2/4 and all measured historical entry/seat/chip/arrival/alias facts preserved. Caller transactions roll back fixture writes.
- `refund385-authority-v1.json` preserves the demonstrated pre-fix authority failure; `refund385-authority-v2.json` passes proven actual tournament waits with authenticated callers and independent other-club rights.
- `refund385-persistence-v1.json`: current rights after a real till wait; actual movement unique-index wait followed by revocation rolls back all writes even when the caller commits; two authenticated cashiers produce exactly one100000 refund.
- `refund385-split-rollback-v1.json`: cash40000 is ordered before the blocked bank60000 insert; late role loss rolls back the entire split operation, with no financial or history delta despite caller commit.
- `refund385-full-replay-rollback-v1.json`: complete migration on exact predecessor bodies and native suite. Its predecessor-body rollback strategy is superseded by the safe suspend/resume rehearsal below; the forward migration remains unchanged.
- `refund-main-ui-v2.json`: actual Floor approval and Cashier payment commit once, then intentionally lost reply exposes a **FAIL** in UI recovery. The two-second worklist drops the cancelled registration before the ten-second refund reader can show its proof.
- `refund-main-ui-v3.json`: normal no-show/moved flows through distinct real Floor/Cashier sessions and owner report;500000 incoming,300000 refunds,200000 net; historical facts unchanged; CRM1/1/2/4. An actual authenticated REST read sees the prior paid proof, so the lost-ACK failure is retained as a client recovery defect. No full E08/Goal or recovery PASS is claimed.

The actual Floor screen was enabled only by the existing TEST pair `VITE_OPS_CASHIER_MUTATIONS=preview` / `VITE_FLOOR_UAT_ENV=preview`. The first attempt correctly found it hidden without that flag and made no refund write. This is not a production rollout configuration. A narrow production UI gate, Floor read revocation lifecycle and durable Cashier refund recovery are the next dependent package. These remain required before feature acceptance/release.

Frontend source is unchanged from ac01ef6795f2291a0b16827343a6a45f9269ebde, so its qualified typecheck/build/tests are reused by source fingerprint; only affected SQL/catalog checks run here. These UI flows are functional tests, not200-sample load or p95 evidence. No external payment transport or production writes are exercised.

## Controlled rollback and resume

`sql/2026-12-02-refund385-rollback.sql` suspends authenticated EXECUTE on the two refund writes after exact new-body guards. It retains the qualified current-authority checks and every financial/history row. Do not restore predecessor bodies with the demonstrated authority gap. Authorized reads can continue; refund approvals/payments are intentionally suspended.

`sql/2026-12-02-refund385-resume.sql` restores only the existing authenticated EXECUTE grants after exact-body guards and a separately approved resumption scope. Neither script changes the migration ledger or reapplies an old migration. `refund385-suspend-resume-v2.json` proves actual authenticated denial during suspension, successful authorized resumption, unchanged function/data fingerprints, and no anon/service-role grant.

Release still requires the completed dependent UI/recovery package, reviewed exact final SHA/migration/flag set, current production backup, scoped owner approval and real role verification at vinpoker.vercel.app. No production action is authorized by this note.
