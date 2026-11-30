# E05 integration and blocked-CI continuation

The full Goal 0–6 / E01–E10 program remains open. This continuation integrates
dealer payroll #1828 (`fd9b98cedd0e36367bcc4fbbed3c408ff61d6f2f`) and staff payroll
#1829 (`1217d65df599213676198621ab40a82dd8ebbf54`), including their reviewed parent
chains. No product PR merge, production SQL, Edge deployment or flag is authorized.

## Plan and outstanding acceptance

The owner-supplied overall plan is the attachment
`43b064a8-2395-4a46-86c8-4743c84fdb23/pasted-text-1.txt`, SHA-256
`9cc525c91f0101840edae09ad79992dfeea3d4198d905592c7e670eace0d8e00`.
It requires a continuous fixture journey, per-case version bindings, actual
receiver results, rollback compatibility and final web verification.

| Acceptance | Current evidence and remaining work |
|---|---|
| Goal 0 version binding | Two separately qualified payroll source chains now combined; 243 focused tests PASS, one existing optional SKIP. Final CI/native results must be bound to this combined source. |
| E05 FT original 5M, checkout +200k | Existing #1723 real-auth/root journey is historical evidence for its exact bytes. Run integrated native freeze/revision/supplement/concurrency/self-reader coverage; do not call it integrated browser proof. |
| E05 PT daily 700k and monthly no double payment | #1828 has two actual receipt-recovery journeys and unique-UUID totals. Its runtime is unchanged in this integration; shared staff salary receiver code has changed. Requalify relevant cross-chain receiver behavior before full E05 acceptance. |
| E07 / E10c scoped salary authority | #1829 local actual Main/AuthProvider/GoTrue/PostgREST and 25 native cases; final integrated native suite still required. Hosted subscriptions/export and all other module routes are separate. |
| E10a/b payroll recovery/concurrency | Existing source-bound lost-response and two-connection proofs retained. Integrated native CI must execute rather than stop before its tests. This does not qualify bust or ticket recovery. |
| E05 performance and reconciliation | Full workload/p95, bank reconciliation, hosted Auth/Realtime and exact deployed web revision remain unqualified by this packet. No real bank/notification side effect is authorized. |
| E01–E04, E06, E08–E09; E10d/e/f | Not requalified in this payroll continuation. Existing evidence must be matched to each final dependency manifest; payroll PASS cannot close these rows. |

## CI recovery, authorized separately

Owner explicitly approved #1818 at `dfa074657d4a2757bbb27ceef642d4f7e0f1c1cd`
on 2026-11-30. Normal protected merge produced
`1a0663202c46e020d34f59af7b8c2767beb1b2dd`; all four merged file hashes match
the reviewed package. Exactly 34 protected environment inputs were uploaded.
The main-only restriction and required reviewer remain unchanged; the owner
approval was submitted through the normal pending-environment review endpoint.

Recovery run **46372830526 SUCCESS**. Its live-capture job was SKIPPED. Recovered
schema artifact **15354309637** and provenance **15355650370** were downloaded;
schema SHA-256 is exactly
`e07962ab82bc545c3a552c345796b70f48ec95baf544aeaf190f0eb46c3eed1a`
from original run **44484017071**, not a substituted newer schema. Existing
schema-only/secret validation passes. The earlier staff DB run **46370970470**
remains FAILED at artifact download, before any candidate or test ran.

Both staff DB consumers now verify original/recovery run identity, source,
actors, workflow, repository, complete nonexpired artifact metadata and exact
provenance. The existing restore still enforces an empty loopback TEST database
and computes the actual schema checksum against the pinned original hash.
Nineteen positive/negative metadata tests pass. Missing/forged data fails closed.

## Fresh-database dependency defect

First isolated replay failed at `STAFF_SALARY_SELF_READER_SOURCE_DRIFT`: the CI
chain attempted the supplement self-reader upgrade before installing its
`20261119093017_staff_self_ft_payslips_v1.sql` predecessor. The previous expired
artifact failure had hidden this. Both consumers now install that existing
candidate before the FT/supplement chain. The self-reader CI also applies the
final staff authority candidate so employee reads run with the final policies.
No migration guard or existing historical migration was changed.

The first recovered CI runs reached the real tests. They exposed two stale
test expectations: the closed-shift case still required a foreign global
club_admin to read a legacy salary row, and the browser expected the old
"Đã trả" label. The integrated policy intentionally denies that row; the current
UI says "CLB đã ghi chi". Assertions now require the stronger row denial and
the current label plus the saved bank reference. The failed runs are retained
as 46374127385 and 46374127591; no product behavior was weakened to satisfy them.

Private evidence: `D:/Quy-trinh-hud-scale-evidence/payroll-e05-integration-20261130/`
and `D:/Quy-trinh-hud-scale-evidence/nov19-schema-recovery-20261126/`.
Initial failures and paid historical fixtures are retained. Fresh native replay
uses a separate PostgreSQL 17 cluster and fresh databases; no fixture constructor
is replayed against historical paid data.

## Release and rollback

This is a Draft integration packet, not a production release. Before release:
freeze the complete manifest, finish remaining E05/E10 receiver/workload/hosted
evidence, current catalog/preflight and recovery checks, then request approval
for the exact financial package. Preserve narrower backend authority and saved
receipts on frontend rollback; never automatically restore broader access or
overwrite financial history. CI recovery inputs/artifacts can be removed only
within an approved rollback; retain the original provenance and checksums.
