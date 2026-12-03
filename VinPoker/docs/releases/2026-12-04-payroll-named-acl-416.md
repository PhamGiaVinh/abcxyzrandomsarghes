# Payroll authority: named ACL compatibility 416

Draft / CRITICAL. No production merge, DB apply, Edge deployment or critical flag
activation is authorized by these results.

The populated production351 snapshot exposed a deployment-path difference that
the earlier schema-only administrator rehearsal did not cover. When migration360
creates a salary-adjustment function as the actual `postgres` role, its default
privileges produce the same EXECUTE grants in a different ACL array order.
Migration367 refuses that exact privilege set because it compares raw ACL text.
Its failed transaction creates no receipt.

Replacement416 compares exact grantee, grantor, privilege and grant-option tuples,
ordered by role names with `COLLATE "C"`. It retains the full definition, owner,
policy and dependency guards. Its authority helper and policy DDL are byte-for-byte
identical to367. It does not add a grant, change a role/default privilege, calculate
salary or rewrite historical rows. Original367 is archived unchanged and forbidden
from the active catalog. No367 receipt is invented; existing TEST installs remain.

The twelve-file payroll package now contains356–366 followed by416. The combined
candidate order is **355–366 → 368–370 → 372–388 → 390–416**. New416 has no later
candidate migration dependent on its output fingerprint. Keep affected release
features held until the narrower authority and all package postchecks are installed.
Do not infer approval from the preparation-only manifest: apply remains disabled.

## Verification and preserved failures

- A fresh encrypted logical export used one exported read-only snapshot at
  **2026-12-03 20:58:29.634692 UTC**. Its selected application/Auth/Storage scopes
  restored locally with all464 exact table counts and14 protected history hashes
  matching. The825 original migration rows were restored as data, never replayed.
  The AES-256-GCM archive/key stay private; the key is Windows CurrentUser DPAPI
  protected. No plaintext archive or business row is committed or uploaded.
- Under captured `postgres` role attributes/default privileges, old367 refuses
  after12 successful atomic migrations. A later separate run preserves that failure
  and proceeds with independent work; it does not record a367 success.
- New416 accepts reordered exact grants. Extra anonymous EXECUTE, missing
  authenticated EXECUTE, an unexpected grant option, extra accountant-function
  permission and altered helper body each refuse. Every test transaction rolls back.
- An injected error before the canonical416 receipt insert rolls back both the
  narrowed authority and receipt. The real58-migration independent run commits416
  and confirms all825 original ledger rows and14 protected historical tables remain
  unchanged, projecting original columns where new columns were added.
- **370 remains held in the historical Native populated rehearsal.** Native PostgreSQL correctly
  refuses policy DDL on Storage's managed table. Read-only source metadata confirms
  hosted `supautils.policy_grants` grants this capability to `postgres`; Native
  PostgreSQL does not implement it. No owner change, membership grant, superuser
  retry or permission bypass was used. The previous administrator/schema-only
  result does not qualify this managed deployment path or a full populated59 run.
- Catalog regression was observed failing before the new367 prohibition, then
  passing with it. Payroll manifest source/hash integrity and static catalog checks
  pass. Immutable receipt hashes are in `payroll416-upgrade-qualification.json`.

These are local compatibility results, not hosted runtime or production acceptance.
The export excludes managed cron/net/realtime data and Storage object bytes; a
completed provider physical recovery point was inspected separately. Reassess
writes since the snapshot and obtain an appropriate fresh pre-apply recovery point.
The selected logical export alone is not a complete whole-project recovery proof.

The missing originalpre03 CI artifact, qualified staff200 workload,
exact combined release approval and hostname/role acceptance remain
open. Preserve all prior failure receipts. Hold new salary actions if postchecks
fail; retain immutable financial history and narrower authority. Do not restore
broad club-admin authorization as an automatic rollback.

## Subsequent populated managed-capability rehearsal

At source `5c22f3e7e1c95bbeb0309b3bf972fa5bafe8362b`, a separate private
PostgreSQL17.11 cluster loads official supautils3.2.2 source pinned to commit
`64792e14681bba81c9adccdcfd598715cd052eb5`, compiled with `TEST=0`.
Captured source role attributes, memberships/grantors and policy-capability GUCs
are reproduced; source LOGIN is disabled. Seven real boundary cases pass before
private data is restored, including unmapped-role/table denials, session-setting
denials and actor restoration after an expression error.

The selected actual351 snapshot then restores with all464 table counts and14
protected history hashes exact. **All59 ordered migrations, including370, pass
as NOSUPER `postgres`**, each SQL and receipt in one transaction. Postchecks compare
all464 original tables through their original columns:462 are entirely unchanged;
the other two retain all825 original ledger rows and original bucket rows, adding
only59 exact receipts and one expected media bucket. No367/371/389 receipt exists.
All59 source SQL hashes match the gated manifest. No selected SQL references
`cron.`, `net.` or `vault.`. The owned cluster is gracefully parked with private
data and encrypted archive retained. Independent read-only review finds no blocker
for this local capability/data-preservation claim.

This closes the local populated59 rehearsal gap without altering the historical
58 result or retrying370 as superuser. It does **not** establish hosted binary or
whole-platform parity: production is PostgreSQL17.6, and the local extension is a
pinned-source build. Realtime schema-only prerequisites were captured separately
from the selected data snapshot; no whole-project point-in-time claim follows.
Originalpre03 provenance, staff200, fresh pre-apply recovery, production approval,
correct-role hostname checks and owner acceptance remain open.

Immutable receipt hashes and all59 SQL pins are in
`managed370-populated-upgrade-qualification.json`. The older
`payroll416-upgrade-qualification.json` retains the historical58-run evidence.

Managed policy capability reference:
[Supabase supautils policy grants](https://github.com/supabase/supautils#manage-policies).
