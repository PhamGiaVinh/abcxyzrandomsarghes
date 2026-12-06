# Print job UI integration contract — V07 remains open

Implement sequentially in the current Draft1890 worktree. This is CRITICAL; no production merge/apply/Edge/flag until the final package is approved. Keep existing shared-config UI, receipt tests and pending SQL20261206115947. New pending20261206123044 is additive and depends on the exact config API definitions. Never edit released migration history.

## Server contract implemented

- `fnb_create_print_job_v1(p_club_id,p_order_id,p_point,p_expected_actor,p_request_id,p_config_revision,p_copy_numbers,p_original_job_id)` returns `{ok,job,events,replayed}`. Request UUID is durable, actor/payload bound. Same intent recovers the same job even if current config changed later; that does **not** authorize a dispatch. A point/order has one original job. Further attempts must name that original, never silently create another original.
- Job fields: id, club_id, order_id, point, request_id, created_by, created_at, receipt_snapshot, config_snapshot, copy_numbers, original_job_id. Private request_payload is not returned.
- Receipt snapshot contains order_id, club_id, club_name, reference, paid_at, table_label, customer_name, payment_method, complimentary, total, items[{id,name,quantity,unit_price}]. It comes from paid/shipped server data under order/line locks. No client price, total, winner, money or stock calculation.
- Config snapshot contains point, revision and **all original numbered copies**. A reprint uses the original frozen config even when today's configuration has fewer copies. Its selected numbers must be a subset of the original job's selected numbers. First UI batch should use all configured copies; do not let an arbitrary partial first batch make other required copies unreachable without explicitly addressing that workflow.
- `fnb_get_print_job_v1(p_club_id,p_request_id,p_expected_actor)` returns `{ok,job:null,events:[]}` only for verified absence. Current club owner/cashier can review historical jobs; read errors are not absence.
- `fnb_list_print_jobs_v1(p_club_id,p_order_id,p_expected_actor)` returns `{ok,jobs:[{ok,job,events}]}` newest first, max50. History remains readable after order cancellation; it does not authorize printing.
- `fnb_claim_print_dispatch_v1(p_club_id,p_job_id,p_expected_actor)` checks job creator, current role, paid/shipped receipt equality and (for original jobs) current config revision. It returns `{ok,job,events,dispatch_granted:true}` only for the first grant. Concurrent calls/retries return false. Reprints preserve original config. A different current operator must create their own linked reprint attempt, not claim another actor's job.
- `fnb_record_print_observation_v1(p_club_id,p_job_id,p_expected_actor,p_event_request_id,p_event,p_copy_number,p_reason)` returns `{ok,event,replayed}`. Allowed events: browser_dialog_opened (creator only, copy null/reason null); paper_confirmed (selected copy, reason null, browser event required); print_failed (selected copy, reason1–240). Immutable unique semantic event and request key. Paper/failure events are **operator reports**, never hardware telemetry.

## Required client sequence

1. Use existing actor/club/order/point keyed lifetime, Web Lock/intent patterns; persist request and exact selected copies/config before the first create. Keep draft if storage fails. Do not send client snapshots as authority.
2. Open an empty browser popup only from a user gesture. Create the frozen job. On lost ACK, look up the exact request. Review the recovered snapshot before any next action; no new nonce just because the response expired.
3. For a new dispatch, obtain `dispatch_granted:true`. Before the native browser call persist a local stage marking possible dispatch. **Never call native print on a false/replayed grant.** Lost grant ACK means uncertain dispatch; show history/review and require an explicit linked reprint decision. A grant alone cannot prove a print occurred. Do not auto-claim again and auto-print.
4. Render selected copies from the frozen job snapshot, including original numbers/count, order/point/job identity, original job reference and reprint mark. Current config edits must not rename an old reprint. Escape customer/menu/copy strings through React; no untrusted innerHTML.
5. After the browser print API call, record browser_dialog_opened with durable event intent. A failed observation ACK must recover/replay that same event; **never call print again** to retry its audit write.
6. Offer per-copy operator confirmation or failure, keeping requested/granted/browser-observed/paper-reported separate. Never label a browser event as printer received or actual paper proof. Reprint only the missing selected copy, linked to its original job, with a fresh durable attempt nonce.
7. Ignore retired actor/club/order/point/read generations and stop popup work on unmount. Preserve existing authorization and original order/stock history.

## Required evidence before closing this part

- Real current App Owner/Cashier3/4-copy journey and selected-copy reprint from frozen job, genuine Auth/REST, exact final source.
- Concurrent tabs/actors, double click, create lostACK, dispatch grant lostACK, observation lostACK, changed/cancelled order before dispatch, changed config, role revocation and late prior-scope reply.
- No duplicate job for same intent; no second grant; no second native print merely to retry an audit write. Every displayed status must match server events.
- Real physical printer transport/ACK/paper checks remain open separately; never simulate hardware PASS.
- SQL contract regression is separate from real GoTrue/PostgREST runtime. SourceCD initial native matrix was green but an added adversarial selected-copy test correctly failed: it allowed copy3 from an original selecting only1. Retain CD failure. The current pending candidate adds the subset guard and is fully tested on fresh CE cloned from CA; never repair old CD rows or rerun CA payments.

This document does not claim the new APIs are wired into the receipt dialog yet. The previous UI currently uses shared configuration and native browser printing without these jobs. Do not claim completed V07 or release the audit feature until the client sequence is implemented and proven.

## Client controller prepared; actual panel still required

`src/lib/fnbPrintJobIntent.ts` decodes server snapshots/events and maintains two scoped local journals (print intent and observation). Keys include normalized backend + actor + club + order + point. It rejects corrupt storage, actor/tenant/point/request mismatches, stage regression and overwriting a pending nonce. No receipt/customer payload or credential is persisted. Job receipt values are mapped from the server without client money calculations.

`src/hooks/useFnbPrintJobs.ts` now exposes:

- `start({configRevision,copyNumbers,originalJobId}, nativePrint)`: new durable intent; only a fresh successful create and fresh grant can invoke the callback. A recovered create waits for explicit continuation.
- `continuePrint(nativePrint)`: existing verified local intent only. An existing/replayed/lost grant is never permission to call native print.
- `recover()`: history/exact-key reconciliation; when needed it retries only the same create/event key. This is not necessarily read-only, so label it “Đối chiếu / gửi lại cùng mã”. It never receives or calls a native print callback.
- `observe(receipt,'paper_confirmed'|'print_failed',copyNumber,reason)`: journal and verify an operator report; missing browser prerequisite is refused before a paper-intent write. Audit ACK loss never repeats the native print call.
- `reviewed()`: explicit operator reconciliation releases only this local print slot. It does **not** cancel a server request or prove paper output. Never invoke it automatically on error.
- `select(receipt)`, `history`, `current`, `pending`, `observation`, `loading`, `verified`, `blocked`, `busy`, `accessDenied`, `error` drive the panel. Do not interpret a false/undefined operation return as “not printed”; audit may still be pending after a successful native call.

Client unit22 checks cover durable ordering, unknown create/grant/audit ACKs, missing event retry, sibling slot blocking, stale history, permissions, storage failure after grant, no false paper event and an existing other-operator report without replacing its reporter. CH read-only real GoTrue/API bridge decodes all4 actual CE frozen jobs for Cashier and Owner; this proves packet compatibility of the pure decoder, **not** App/hook runtime. The hook is not imported by the actual receipt dialog yet.

Next implementation: extract current safe React receipt sheet/CSS to `FnbReceiptSheet.tsx`; add `FnbAuditedPrintPanel.tsx` keyed by point and pass the current actor/backend/club/order. Replace the dialog's old direct-print path entirely, with no unaudited fallback. Keep shared configuration editing. First original batch uses all configured copies; subsequent selection comes from the frozen original job and always marks linked reprints. Render job/order/original identity and distinct grant/browser/employee-paper statuses. Close popup work on unmount; callback must print only its frozen job. Per-copy confirmation/failure requires a real operator gesture.

Use a fresh owned clone of CE with its existing paid CA order; configure a new TEST point through the real Owner UI to get an empty audit history. Do not create/pay another order to test printing. Actual browser tests must inject create, grant and observation ACK loss separately and count native calls. Missing a receipt is not verified failure; storage or Web Lock absence blocks writes. The52 unit cases (including existing receipt coverage) and required CI do not replace this App journey or physical printer pilot. Add new panel/sheet paths and their tests to the existing receipt workflow when they are implemented.
