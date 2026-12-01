# Floor refund read scope and release gate

Continue from1859, one writer, CRITICAL and default OFF. No production action.

1. Reproduce old Floor rows surviving actor/club/tournament changes, read denial and page hide. Reproduce an actual PostgreSQL read waiting while the Floor role is revoked.
2. Forward387, CLI scaffold20261201184506, replaces only existing Floor refund reader after exact predecessor guard. Return actor/club/tournament envelope, validate ownership joins and recheck current Floor authority after aggregate waits. Preserve money/history and existing385 write guards.
3. Add narrow exact-true `VITE_FLOOR_REFUND_CLEARANCE_V2` gate while retaining explicit TEST preview behavior. Never change the shared Cashier money gate or label production as preview.
4. Scope the component by actor/session/club/tournament; reject mismatched DTO and late reads, clear private rows on denied/error/hidden, abort on teardown, bound reads, serialize writes. Poll/focus only read and never repeat an unknown Floor approval automatically.
5. Unit red/green, real native authority wait, actual role UI with only narrow production-style flag enabled, fresh A3 request/clearance and revoked/read cases; full compile/build, catalog/control checks, safe suspend/resume and versioned evidence. Draft PR and handoff, Goal remains open.
