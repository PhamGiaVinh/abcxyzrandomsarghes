# CRM identity/attendance384 — CRITICAL candidate

Trigger: one person can have two verified club profiles and several flight entries. The financial report's registration/payment counters do not establish attendance. This candidate adds an independent server report using immutable Floor received-seat383 events and an owner-authorized, append-only alias merge. It never rewrites money, entries, members or received-seat history.

## Exact scope

- New migration `20270128000384_player_crm_identity_attendance_v1.sql`, normalized SHA256 `0bc41b87070a375463fd2e87a7b924950ae02ee19e9ea39252dedbad2a57196a`.
- New private RLS merge audit, immutable trigger, canonical identity graph and current-owner authority helper. Public RPCs: `get_owner_player_crm_v1` and `resolve_player_crm_merge_v1` only; authenticated EXECUTE, server role checks, no direct application table grants.
- Frontend flag `VITE_PLAYER_CRM_ATTENDANCE_V1`, default OFF. Existing financial mode stays available. CRM mode uses its own read endpoint, typed proof validation and durable actor/club intent journal. Read/cancel never silently creates a merge.
- No Edge changes. Requires arrival383, the existing forward chain and `VITE_FLOOR_ENTRY_ARRIVAL_V1` for new attendance capture. No backfill from payment, auto-seat or hand state.

## Qualified TEST evidence

Evidence root: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-crm-identity-attendance`.

- `crm384-full-replay-v1.json`: complete new migration on a fresh isolated clone; transaction rollback suite passes; function definitions match UI DB.
- `crm-concurrency-v4.json`: one audit under concurrent calls; exact cached receipt; authority withdrawn during actual receipt/reporter waits; withdrawal during persistence rolls back audit and receipt.
- `crm-main-ui-v5.json`: actual Main/Ops quầy → explicit Floor confirmation → report, before any hand. Its subsequent selector failure is retained; it is evidence only for the completed chain assertions.
- `crm-main-ui-v6.json`: final report component's exact hashes, two actual DOMs, one audit, lost-ACK read returns byte-equivalent JSON with the same UUID, source facts conserved, 1/1/2/4. It explicitly reuses the unchanged payment/Floor chain from v5.
- `crm-main-ui-v7.json`: final source, original pending receipt recovery, current ownership withdrawn while open, private data and prior proof cleared; ownership restored and 1/1/2/4 reread. Mobile metrics screenshot inspected.
- `crm384-local-restore-v1.json`: full local synthetic backup/restore, matching financial/entry/arrival/audit/receipt/function-ACL fingerprints; actual authenticated original receipt recovery and 1/1/2/4. This is not a production backup.
- Four affected frontend suites:21 tests. Full typecheck/build and lint results are recorded in the qualification manifest bound to the committed SHA. One inherited financial effect dependency warning remains.

## Release boundary and rollback

No production apply, merge, deployment or flag activation is authorized by this preparation. The combined CRITICAL release still needs exact final SHA, live catalog/privilege preflight, independent review where required, a current production backup, approved TEST write scope and one owner release approval. The full E08 refund-after-play/no-show journeys remain open due to the existing historical-seat chip fence; they require their own qualified correction before E08 acceptance.

Rollback disables `VITE_PLAYER_CRM_ATTENDANCE_V1` and, if needed, revokes authenticated EXECUTE on `public.resolve_player_crm_merge_v1(uuid,uuid,jsonb,text)` through the controlled release procedure. Keep merge audit, receipts and Floor events; do not delete or rewrite immutable history. The authorized read endpoint can remain for reconciliation. Re-enabling requires the approved package and verified current grants.

After approved release, verify the exact revision at `https://vinpoker.vercel.app/club/admin/player-finance?view=attendance`. Owner steps: select the approved TEST club; confirm 1/1/2/4 and both source aliases; open the approved pending merge request and recover its original proof. Do not create new production financial transactions or merges outside the approved fixture. Record agent smoke separately from owner UAT. No full E08/Goal COMPLETE until every required flow and released version is verified.
