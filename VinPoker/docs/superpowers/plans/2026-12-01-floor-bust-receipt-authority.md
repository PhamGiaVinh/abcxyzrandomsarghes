# Floor bust receipt authority

Based on Draft #1850 / aa547904c38e3782ff84cdbe91388dda7d034e93.

A saved bust receipt was returned before checking current club authority. The
first TEST patch checked authority before waiting for the receipt lock. A
retained three-connection TEST case showed that revocation during that wait
still returned the receipt. Migration 382 checks authority after acquiring the
receipt lock and before reading the saved result. The ordinary new-write path
retains its existing authority check after the tournament lock.

## Verification

- Native PostgreSQL TEST, database vinpoker_staff_six379_20261201 on loopback
  port 5549. Verified database name and data directory before applying.
- Migration apply and replay passed. Normalized writer definition hash is
  bc1e7fa56b7d7f24dc02be506986189f.
- In-flight revocation now returns actor_not_allowed. Fixture membership was
  restored and the before/after business facts fingerprint matches.
- Authorized replay returns exactly the original receipt. Wrong intent returns
  IDEMPOTENCY_CONFLICT. Revoked and actual foreign-club callers are denied.
  Completed-tournament replay preserves the original receipt; deleted resources
  are denied. Function metadata and business facts remain equal.
- Exact rollback was verified within a rolled-back transaction. Owner/ACL and
  definition drift are rejected. Migration control, catalog and static promotion
  checks pass.
- Evidence directory is
  D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-379.
  Key files are bust-authority-inflight-green.json,
  bust-authority-postlock-native-qualification.json and
  bust-authority-postlock-apply.json. Original failed cases remain retained.
- The historical qualification baseline predates later bust rehearsals. The
  postlock qualification captures current business facts and reconstructs the
  original function inside a rolled-back transaction. PostgreSQL definition
  line endings are checked against that baseline. Earlier harness failures
  from stale baseline/line-ending expectations are not runtime passes.

## Release

This is a CRITICAL Draft packet. Production approval remains required for the
exact candidate, migration hash, rollout order and smoke scope. It closes the
receipt-lock revocation case only. Full E10, the staff workload and Goal 0–6
remain open. Prior #1850 browser evidence is scoped to its qualified source.

Rollback requires the qualified normalized definition above, removes only the
inserted authorization guard, and must restore normalized definition
600302fcabe7dbc237ccd585e8b6b6ce. This restores the known authority gap and
requires controlled release approval. Preserve all financial and receipt data.
