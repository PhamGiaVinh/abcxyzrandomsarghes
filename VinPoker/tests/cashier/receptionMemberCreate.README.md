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

The `/reception` desk now mounts a create panel with a backend/actor/club-bound
durable journal and Web Lock. It retains uncertain requests, retries the same
intent and supports GET-only recovery. A confirmed receipt is followed by a
current-profile read; the form and customer card display current server values.
The pending device journal contains entered contact/CCCD until confirmation and
no bearer token. It is removed after a validated receipt. Creating another guest
is a separate explicit action after confirmation.

Printing requires an explicit action. Current name/card/account linkage must
match the confirmed receipt, both before preparing assets and immediately before
calling the browser print dialog. Unavailable metadata/images or denied current
authority block printing while preserving the saved guest. No paper/delivery
status is recorded. The front/back components, uploaded design renderer and
per-device/club back/design configuration are shared with the existing cashier
screen; its configuration semantics and four default rules are preserved.
Screen previews scale to available width; the isolated print surfaces remain
85.6×54mm and start at the page origin. Contact/CCCD inputs are hidden in print.
Existing custom front-image behavior is retained; actual club designs, long-name
truncation, physical pagination and printer alignment still need owner/device UAT.

Twelve creation component cases cover journal/storage/lock/receipt failure and
current-authority print checks. A related80-case suite passed; the earlier19 create
and existing cashier save-before-print cases were rerun after preview changes.26new
labels exist in all six locales; previous translations are preserved. Native App
browser F at1280/390 creates a guest, holds the response after commit, closes and
reopens retained storage, recovers without resubmission, and dispatches virtual
print only after a click. It verifies current guest/form, shared default/custom
back config, whole-card screen preview, two CR80 surfaces and hidden contact
inputs. Failed C/D harness/print-layout runs and intermediate E are retained.
Evidence: local `v03-reception-create/create-browser-f.json`,
`create-fullapp-browser-result.json`, print-layout JSON and PNGs. A stubbed
window.print proves dispatch and DOM/media behavior, never physical paper.

A four-field backend/actor/club/request reference survives settled context closure.
The explicit Open last created guest action performs receipt/current-profile GETs
under the same Web Lock, with no creation resubmission or automatic print. It
retains no guest name, phone, CCCD or token. Native browser G at1280/390 proves
settled reopen and explicit virtual reprint with one creation per guest.
Three added component cases cover remount recovery, NULL and actor mismatch.
Still open: all-guest/other-staff completed-receipt history/reprint entry,
existing-guest card operations, actual creation multi-tab/late-revocation browser
coverage, physical/device printer acceptance, portrait capture/storage,
app-account linking/online arrivals and boss inbox. Prior effa CI completed successfully; updated UI-head CI is pending.
Do not use the cashier-only bulk sync path or auto-merge guests by name/CCCD.
This preparation does not complete reception/V03 or the full operating goal.
