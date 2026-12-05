# Reception member creation — CRITICAL preparation

The new pending create RPC accepts a staff-entered/scanned card code, name,
optional phone/CCCD and required reason. Card codes follow the existing explicit
card/import contract; no new numbering scheme is inferred. Existing rows are
never upserted. Existing per-club card and canonical-phone constraints reject
duplicates. Equal card/phone values in another club remain separate identities.

Server-generated member IDs and actor/request locks give one result for retries
and concurrent same-request calls. An INSERT creates an unlinked member with
source `manual`; it does not create an Auth account or link an app account.
The existing audited card writer runs inside the same transaction and must
return the exact matching `print_requested` receipt. The current member is then
read again for its final profile version and the immutable creation receipt.
The member, audited print request and creation receipt commit or roll back as
one unit. No paper, printer delivery or guest handover is claimed.

The migration pins five qualified helper bodies/owners/definer modes before
adding the contract. It changes none of those helpers. The creation audit reuses
the existing immutable-history trigger and has no client table grants.
Receipt recovery is original-actor/club bound and checks current authority.
Replaying a creation after later profile edits returns the original receipt
without restoring older member data. An unknown receipt remains NULL.

Nineteen native business cases use four actual local GoTrue accounts and
SDK/PostgREST. They include same-request convergence, two-actor card/phone races,
existing-member preservation, normalized phone identity, invalid input, two
injected audit-storage failures, historical retries and current role/session
revocation. Raw evidence lives in the local `v03-reception-create` directory;
the missing-RPC red run is retained. This is an owned synthetic schema clone,
not final finance420/421, hosted ACL parity or a production release.

Recovery checks both exact new RPC bodies then revokes execution, preserving all
created members, creation receipts and card requests. Do not remove those records
to roll back the feature. Source is pending/unpromoted and needs final-schema
qualification and exact approved critical release.

Still open: create/recovery UI with durable device journal, confirmed-receipt card
preview/print using current components, mobile/browser and printer acceptance,
portrait capture/storage, app-account linking/online arrivals and boss inbox.
Do not use the cashier-only bulk sync path or auto-merge guests by name/CCCD.
This preparation does not complete reception/V03 or the full operating goal.
