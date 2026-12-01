# Floor roster: avoid compilation on the short read path

Mode: CRITICAL. This is a function-local database configuration change. Production
requires the exact reviewed packet, owner GO, controlled application and live checks.
It changes no financial rule, seat mutation, permissions, publication or frontend flag.

## Observed problem and bounded fix

The six-operator/eleven-screen TEST rehearsal completed its operations but missed
the five-second Floor dispatch cadence. Diagnostic HTTP measurements isolated
`get_floor_tournament_table_roster_v6` at roughly 1–1.5 seconds under that load;
the underlying v5/v4 roster and participation functions each took about 10–13 ms
in separate caller-bound native measurements.

The actual v6 query plan spent 349.442 ms compiling JIT out of 384.240 ms total.
Five alternating native pairs returned the same 53-table content hash:
JIT on took 291.682–317.306 ms; JIT off took 7.224–7.411 ms. These are diagnostic
native samples, **not** a 200-sample HTTP or UI p95 qualification.

Migration380 sets `jit=off` only for this exact existing function. The original
body, return contract, owner, security-definer property, empty search path and ACL
remain intact. No index or query rewrite is warranted by the evidence.
PostgreSQL documents the compilation cost for short queries and supports a
[function-local setting](https://www.postgresql.org/docs/17/sql-alterfunction.html);
see also [when to use JIT](https://www.postgresql.org/docs/17/jit-decision.html).

## Packet and preconditions

- Parent: Draft1848, qualified head464c5ea6f766ca8906bf29ac02276525c5fafab5.
- CLI scaffold20261201114329 was moved forward to unused version20270128000380
  after checking the current379 catalog. No existing migration was edited.
- Source SQL SHA256:9403593d048a28865835cbb488bade544a2fb9a9752c673d4fdf2afc4f632d8e.
- The guard requires postgres, the exact reviewed function definition and only
  the original empty search path plus an optional existing `jit=off` setting.
- Replaying the packet is idempotent. The after-check compares every pg_proc
  property other than the single intended configuration entry.
- Production applicability is UNVERIFIED. Inspect its actual definition, owner,
  ACL, configuration and platform version before requesting GO. Do not relax the
  guard to accommodate unknown drift.

## Native verification already completed

On loopback-only database `vinpoker_staff_six379_20261201`, PostgreSQL17.11:

- Apply and replay PASS; no migration-ledger entry was fabricated.
- Owner and both Floor callers return identical complete roster JSON before/after.
- Foreign-club owner and employee remain denied; anon still cannot execute.
- pg_proc body/ACL/owner/volatility and every other property remain identical.
- Wage, registration, entry, forecast, seat and bank facts keep identical hashes.
- Function-local setting does not leak: the calling session still reports JIT on.
- Controlled `RESET jit` restores the exact original definition inside a transaction;
  that transaction is rolled back, preserving the qualified TEST setting.
- Extra unknown function configuration is rejected and rolled back.
- Five subsequent native calls with session JIT on took19.043–23.611 ms and
  returned53 tables. Separate connections include cold-plan overhead.
- Catalog, migration control, static promotion, credential guard and34 catalog/control
  tests PASS. This SQL-only packet reuses unchanged frontend source/build evidence
  from1848; it does not claim another UI or performance PASS from those checks.

Evidence directory:
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-379`.
Relevant artifacts: `floor-roster-jit-paired-profile.json`,
`floor-roster-body-explain-jit-on.json`, `floor-jit-native-qualification.json`,
`floor-jit-applied-performance.json`. All earlier failed rehearsal receipts are retained.

## Required remaining work

Run the same eleven-screen rehearsal with fresh separate inputs and measured
preparation/API timing. Close harness identity and expected-cancellation attribution
gaps, then freeze source/DB/config/input/environment/collector/protocol before any
graded write. The400 grade payers and200 grade dealers remain unused.
All healthy-cohort requirements, per-type200 samples, five-second cadence, own p95
2 seconds and receiver p953 seconds still apply. Resource-constrained diagnostics
are never healthy qualification or production-capacity evidence.

## Rollback and release gate

After verifying the exact applied function metadata, the reviewed rollback is
`ALTER FUNCTION public.get_floor_tournament_table_roster_v6(uuid) RESET jit;`.
This restores compilation behavior; it does not alter saved business facts.
Production apply/rollback remains behind owner GO and the release runbook.
No production merge, application, deployment or live-flag change has occurred.
