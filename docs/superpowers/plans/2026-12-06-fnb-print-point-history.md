# F&B print history by point

The old order-wide newest50 API can omit the original after repeated printing or activity at another counter. A missing original prevents the operator from selecting a valid frozen reprint. Preserve that API and the existing immutable records.

New pending migration `20261206140055_fnb_print_point_history_v1.sql` adds only `fnb_list_print_jobs_for_point_v1(club,order,point,expected_actor)`. It checks the existing actor/club policy and order membership, applies the existing point validation, and returns the original plus newest49 linked jobs for that exact point. It remains bounded at50. Only authenticated receives execute; anon/service_role/PUBLIC do not. The hook uses this API and retains the original when a newly selected/created job enters its bounded local history. No payment, stock, grant or observation write path changes.

Dependencies: shared config115947 and print audit123044 unchanged. The migration checks exact existing actor/receipt helper function definitions and rejects namespace collisions. HOLD script `rollback_fnb_print_point_history_v1.sql` revokes only the new API and preserves records. Apply/hold requires the existing critical release gate. Frontend depends on this API and must not be released ahead of it. Restoring the prior frontend is required before holding the API for operational use.

Verification: new hook regression failed against old API, then passed after correction. Isolated CJ cloned CI; SQL role test creates60 linked jobs through the real create API, reproduces the original falling outside the old API, checks bounded original retention, cross-point isolation, actor/tenant/order rejection and unchanged business fingerprint. This SQL role test alone is not an HTTP login proof.

Actual GoTrue/PostgREST App CJ then confirms forbidden kitchen/outsider and actor mismatch, loads50 history entries with the original, and prints only frozen copy3/4 from the390px Cashier UI after60 reprints. Exactly one original Chromium native print invocation and two appended grant/browser events; no finance/order/stock change. Screenshot inspected. Final CJ:71jobs/21events. Evidence `e09-deno-runtime/fnb-print-history-cj-runtime.json` and `fnb-print-history-cj.log`. Headless print invocation is not physical printer acknowledgement or paper proof.

Previous53555311b receipt CI passed tests/targeted tsc/build; the full-app typecheck caught an untyped Promise in the panel unmount test. The test Promise is now explicitly boolean and the targeted typecheck includes all seven print test files so this check is covered locally. Required CI remains intact.

Still open: actual-panel changed/cancelled-order and late scope/revocation cases, physical printer transport/paper, final420/421 catalog, production release approval/UAT and the other original goal requirements. CI/CIB source binding remains historical; CJ is the proof for this new history path, not a repeat of all lost-ACK cases.
