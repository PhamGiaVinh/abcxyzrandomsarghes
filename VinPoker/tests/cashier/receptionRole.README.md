# V03 reception role foundation — CRITICAL preparation

This pending contract adds club-specific reception membership without assigning
the global cashier role, editing cashier_club_ids/is_club_cashier, or granting
club money/payroll management RPC access. Owners can assign/revoke their club's reception staff;
super-admins use the existing trusted server role check. Assignment requests have
immutable idempotent receipts. Replaying an old grant after revocation returns
the historical receipt and must never re-enable the current membership.
Owner UI must read current roster state separately from historical receipts.
Assignments require expected revision0 for a new membership, or the current
server revision for a change. Actor/request and club/user locks prevent two
admins from overwriting the same initial or existing state.

Current-session validation is shared by a narrowly scoped customer gate. The
existing card actor helper delegates to this gate, extending only audited card
and customer-handoff operations. Existing cashiers/owners keep those operations.
The predecessor actor body and ownership are pinned; do not relax the pin if a
target differs. This file is unpromoted and has no production authorization.

The lookup RPC searches only club_members in the authorized club. It returns
member identity/contact/CCCD plus a linked public avatar, with no bank, balance,
rake or payroll fields. Results cap at30 and explicitly indicate more matches.
Refine the search when capped. No global profiles fallback grants are added.

Native test `receptionRole.native.mjs` uses four actual GoTrue accounts and real
PostgREST/SDK. It covers owner-only assignment, retry/collision, lookup scope,
unchanged cashier/global capability scope, card and note writers, revocation,
historical grant replay, actual session deletion and existing cashier behavior.
Separate native super-admin cases cover trusted global management, actor-bound
receipt recovery, anonymous/staff denial, concurrent administrators and stale
views. The local source harness/evidence is in
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v03-reception-role/`.
It does not establish payroll/money runtime acceptance or hosted ACL parity.

Recovery revokes the five new public RPC grants and restores the exact pinned
original card actor; memberships, receipts and customer history are retained.
Promotion/version ordering, final-schema compatibility and exact release approval
remain required. Do not replay historical-never-replay migrations.

An initial `/reception` route now uses the existing Auth context and the scoped
reception RPCs, with member identity/contact/CCCD/photo and the existing handoff
panel. `VITE_RECEPTION_DESK_V1` must equal `true`; it remains OFF by default.
No cashier role or global profile fallback is used. Component tests cover club
and actor changes, denied/malformed reads and the exact presentation gate.
An additional isolated native run logs a reception-only account into the actual
App route at 1280/390, searches the scoped customer and linked photo, and creates,
claims and completes a handoff against PostgREST. Browser output and screenshots
are in `v03-reception-role/reception-fullapp-browser-result.json` and adjacent
PNGs. This is Vite development with synthetic data, not a production build or
final-schema proof. Reception now shares the existing operator layout that hides
the player bottom navigation and floating install button. A separate native run
enters through Vận hành CLB → Lễ tân and checks these controls are absent at
1280/390 (`reception-navigation-browser-result.json` and adjacent screenshots).
This fixes the observed overlay; broader mobile UX acceptance remains open.

Navigation reads current reception scope when authenticated and refreshes on
window focus; it drops the old entry on actor/session changes or a denied read.
It grants no authority itself, and the desk/write RPCs retain their own checks.

The owner/Super-only panel reads current assignments and linked active staff
through the existing staff table RLS, selecting only id/club/account/name. It
persists each request before submission, uses a per-actor/club Web Lock, checks
receipt scope/revision, and reads the current roster after recovery. NULL receipt
reads preserve the pending intent; confirmed stale revisions refresh without an
automatic rewrite. Staff candidates currently cap at200 with an explicit warning
when incomplete; a larger-directory picker still needs qualification.
Native owner browser runs at1280/390 hold an assignment response after commit,
close the context with its durable journal, reopen and recover via GET-only RPC,
then revoke using the current roster. Evidence: reception-owner-browser-result.json.
Nine component cases cover journal persistence, scope mismatch, stale revisions,
another-tab lock, unavailable storage, denied roster and linked candidate grants.
The candidate used by the browser fixture already has a cashier role; absence of
cashier grants for reception-only accounts is proven by the separate role suite.

Still to implement before calling this a reception feature: further real multi-tab
assignment coverage, profile/CCCD/photo edit workflow,
night-before registration arrival and boss inbox. Do not route reception through
Cashier or set isCashier to expose this role. No production activation is included.
