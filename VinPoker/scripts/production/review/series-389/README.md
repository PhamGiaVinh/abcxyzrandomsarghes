# Series baseline 389 for the managed Supabase project

This draft stages the managed candidate in the active catalog for review only.
Production apply remains gated. The original TEST SQL is preserved byte for byte
with LF normalization in reference.sql.review, outside both migration directories.
It targets the VinPoker production project reviewed on 2026-12-15. Role OIDs
affect ACL ordering. Never refresh expected hashes from a deployment target
during release or change managed permissions to force a match.

## Review

The reference from f5793a575 keeps its original digest. Both 59-object manifests
pin four different dependency hashes for auth, auth.uid(), extensions and
public. All 15 owned checks, business SQL, access checks, collision handling
and rollback controls remain intact. The candidate SHA-256 with LF endings
is `263fd43eae5d1a75d1f9aa5eac21397b561191b39293dfa2b9aebdf81d9d6774`.

Run `node --test tests/security/series-managed-389.test.mjs` from VinPoker.
The tests also reject changes outside the manifests and mismatched gates.

## Release boundary

- Follow CONTROLLED_DB_APPLY.md. Require a reviewed active catalog with
  exactly one version 20270128000389, a verified fresh backup, independent
  review, collision and ledger checks and explicit owner approval of the
  final package. Never promote the reference and candidate together.
- Confirm 375 through 378 in order. The read-only preflight currently
  reports a mismatch on public.series_forecast_snapshots before 378.
  Recheck against the actual project after the parents. A clean first
  install requires 44 matched dependencies and all 15 owned objects absent.
  Stop on any other state. An installed package must match all 59 objects.
- Keep research flags off until separately covered by the approved scope.
  For rollback, stop new issuance with the reviewed series-baseline-389-suspend
  control and retain historical snapshots, receipts and reads. Verify the
  exact state before using the resume control. No object deletion or backfill.

## Evidence and limits

PG17 synthetic tests covered the full parent chain on a schema copy, drift
rejections for each managed dependency and the snapshots table before and
after install, repeat application, owner retry and read, Floor denial, and
suspend/read/resume. Chromium recovered one committed receipt after a lost
reply. The isolated cluster used a distinct bootstrap role. Matching object
metadata does not establish hosted authentication or full role inheritance.
Production was queried read-only. No live forecast sample was available.
