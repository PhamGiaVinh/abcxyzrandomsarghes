# Floor387 — current read authority and a narrow release gate

CRITICAL stacked candidate on1859. No production application, flag activation or owner UAT is claimed. Goal0–6/E01–E10 remain open.

The prior Floor refund reader checks permission before its aggregate. A real lock wait followed by role withdrawal still returned success. Forward387 checks current Floor authority again after the read and returns actor/club/tournament identity with the rows. Registration joins require matching club and tournament. No payment, chip, historical fact or385 write function changes.

The Floor component now scopes all data and in-flight work to actor/session/club/tournament. It rejects mismatched or malformed responses; denied/error/hidden and scope changes clear private rows. Read requests are bounded, aborted on disposal and not allowed to overlap; polling/focus/resume only read. A lost clearance reply triggers a fresh read and never automatically resubmits the write.

`VITE_FLOOR_REFUND_CLEARANCE_V2=true` enables only this Floor panel and its parent consumer. The shared Cashier money gate stays unchanged. The existing explicit two-value TEST preview gate remains compatible. New gate defaults OFF; production must not be labelled preview.

Migration `20270128000387_floor_refund_clearance_scope_v2.sql`, normalized SHA256 `426802ff69d0d89c5ea802a8cd21fddfad4aeb8640a9e321dbc446f7f69a13af`. Existing function `cashier_floor_refunds_v1(uuid)` predecessor normalized prosrc MD5 `101bfcdac1525fc5e788a93cd3a6ae21`; qualified body `4437e625a1861d9345aa8ba1a98ce62f`. CLI scaffold20261201184506 and checked forward387 slot. Authenticated EXECUTE only, no Edge or new table.

Evidence root `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/e08-floor-refund-387`:

- `floor387-read-red-v1.json` reproduces the authority gap using an actual PostgreSQL lock. `floor387-read-green-v1.json` proves denial after the identical role withdrawal, with independent other-club Floor rights retained and exact membership restoration.
- `floor387-ui-red-v2.log` reproduces three private-row lifecycle failures. `floor387-tests-v1.log` passes11 cases covering lifecycle and exact narrow/default/preview gate values. A first mock-client and a command-directory harness error are retained separately.
- `floor387-native-v1.log` verifies scoped requested/cleared reads, Cashier/anonymous refusal and no money change; fixture writes roll back.
- `floor387-main-ui-v1.json` runs actual Main/Ops/Auth/REST/Realtime with the narrow flag ON, shared Cashier mutations OFF and UAT preview OFF. Real Cashier A3 request, real Floor clearance with intentionally lost ACK, read-only status recovery, open-row revocation and restored read all pass. Exactly one clearance request; no refund outflow; income and measured historical facts unchanged; zero page errors. Inspected375px screenshot shows the actual cleared request. An inherited helper metadata sentence about the formerly missing production gate is superseded by the captured explicit flag values and these cases.
- Full TypeScript4096MB and Vite54.75s pass; version JSON restored byte for byte; affected ESLint and migration catalog/control/static promotion pass.
- `floor387-suspend-resume-v1.json` proves authenticated denial during read suspension, current scoped read after resumption and unchanged financial fingerprint.
- `floor387-local-restore-v1.json` proves full local synthetic dump/restore with matching money/refund/entry/seat/arrival/alias/function/ACL fingerprint `bd9fe10fa4ec0241ac5dfe02de59b8f9`, authenticated Floor read of the cleared A3 request and identical Cashier paid-proof/read/retry without additional money. This is not a production backup.

Controlled scripts `sql/2026-12-02-floor387-rollback.sql` and `sql/2026-12-02-floor387-resume.sql` guard exact qualified body and owner. Rollback disables the narrow frontend flag and suspends this reader; retain the current authority check and all data. Do not restore the predecessor read with its demonstrated authority gap.

Source/CI and exact production revision/role checks remain separate gates.1859 isolated-e2e currently cannot download the exact pre-Cashier-03 owner artifact from run35982674365; retain that failure and recover its original provenance instead of substituting a current schema. These local functional tests are not200-sample staff workload or production acceptance.
