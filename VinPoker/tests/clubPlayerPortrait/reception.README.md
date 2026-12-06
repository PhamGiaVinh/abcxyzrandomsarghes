# Current qualification — 2026-12-06

Product lookup f2679365f76abd19d2c376832cd5bb53c3bfd56b, latest TEST driver
b8eb7ef86849a84c979cbc182a1f1c02389f00e9. CI47616457120 and full App
verify47616457200 succeeded. Earlier open UI/wait/cancellation notes below
are historical; use current ledger and the qualifications below.

The related-schema CLI run verifies36 actual portrait API cases,4 lookup/recovery
cases,6 image browser cases (including2 controlled actual two-tab cases), and4
lookup browser cases (2 component entry plus2 ordinary main/App/Router/Layout
/reception cases). The App cases restore the actual password-login session,
search duplicate-name manual/linked guests, verify current club photo/profile
fallback, navigate via the Operations menu, switch club and reload. No photo
writes occur during lookup. The operator page hides player bottom navigation.

Artifacts are under v03-reception-portraits in the existing external evidence
root. Full App shell requests for unrelated minimal-fixture tables/functions
are recorded as failed endpoints, never replaced by fake successful responses.
This is actual route coverage on a RELATED TEST schema, not final420/421 schema,
production rollout, device camera or physical printing acceptance. No hosted
apply/Edge/flag/merge is authorized by these results.

Pending migrations still require catalog/body/owner checks and final promotion
order. Source dependency order is recorded externally, not executable timestamp
replay. In particular card-history010524 requires card011500/profile073000 and
portrait021814 requires reception050000. Existing normalize_phone must match
qualified base catalog; never replay its historical-never-replay archive.

--- Historical development notes retained ---

# Current checkpoint: Reception portrait UI and real Storage

Backend eff46077 passed20 real local Auth/PostgREST/Storage cases, including exact own-upload receipts after replacement and observed read/publication lock waits. Run47603367453; six runtime owner/definer/body pins match. Keep the earlier missing404 and midwait revoke200 failures as RED evidence.

UI b9419d209 mounts a lazy portrait panel in ReceptionDesk under the existing default-off VITE_CLUB_PLAYER_PORTRAITS gate. Reuses actual preparePortrait; explicit public-display consent, JPEG thumbnail only, backend/actor/session/club/member fences, a Web Lock and verified durable intent before writes. Unknown results are read-only reconciled and exact retries retain nonce/baseline/bytes. Settled journals remove image bytes. Current photo changes after selection reject the draft rather than silently advance its baseline. Local related20 cases and full App CI47604806984 passed. These are component/source checks, not native browser PASS.

A new disposable browser acceptance uses the actual AuthProvider, Supabase client and panel against real local GoTrue/PostgREST/Storage, with password login and no injected session. Drops a Storage acknowledgement only after real commit; closes/reopens, reloads, reconciles with no new prepare/upload, checks real JPEG and viewport. It uses a minimal TEST schema and a test-only entry, NOT the complete App route/final420/421. Native ba833f348 run47606042877 passed desktop1280x900 and Chromium viewport390x844: actual chooser, real PNG-to-JPEG384x384 conversion, exactly one prepare/upload despite lost ACK, reopen and full reload, GET-only reconciliation, no overflow and unchanged guest row. Screenshots were inspected. This is viewport/component proof, not physical-device camera or the full App route. It restores only declared API grants after pinned recovery tests in this owned loopback fixture; never apply that restoration on a hosted project.

Still open: club-photo propagation in the actual Reception search, cross-tab/native concurrency, full App/schema browser flow, device camera UAT, final migration ordering and exact critical release approval. No production activation. Do not claim portrait acceptance complete.

Cancellation extension40900 now adds a typed cancelled_at marker and validated CHECK preventing cancelled/publication overlap. Reuses the existing private version rows; consent is also revoked in the captured lease. Unknown reservations receive a tombstone for the same nonce, duplicates preserve the timestamp, published versions stay unchanged. Current-session/current-role/own endpoint/get/photo API grants are checked around waits. The UI only removes JPEG after an exact published/cancelled receipt and fences stale visible intents under the Web Lock.

Source93d2b210a run47610822260 passed36 actual API cases and4 real AuthProvider/Storage browser flows. Six cancellation member-lock waits and both queued real Storage/cancel orderings passed with two reachable waiters observed. At1280/390, lost cancellation ACK survives reload with1 cancellation call; old URL stays readable, cancelled nonce never publishes, and an explicitly chosen new nonce publishes a different image. Local24 related cases plus full App CI passed; a mocked negative control without the stale-intent fence made1 wrong cancellation call, restored source made0. Preserve failed browser runs47609703040/47610405034: they exposed premature measurement before async completion, fixed by waiting for the recovery form. Minimal schema/component proof is still not final App/role-route/physical camera proof.

--- Historical preparation and earlier proofs below ---

# Reception portrait integration — current preparation

Reuse the existing PR1736 club portrait implementation. Its pending source is
`20261122122716_club_member_portraits_v1.sql`; do not edit that source or weaken
its protected apply controller. It already re-encodes a square JPEG thumbnail,
requires display consent, keeps published thumbnails immutable for historical
hands and prevents directory listing/stale publication. Raw camera files stay
on the device. The published thumbnail is public to anyone holding its opaque
URL; preserve the explicit table/spectator display consent.

The current Reception workbench uses the separate club_reception_staff role.
The old portrait staff helper recognizes Floor, cashier and club owner only.
It does not establish the new managed-session/current-role contract. The old
editor also keeps uncertain uploads only in memory and is not mounted in the
new ReceptionDesk. These are gaps; finding old portrait source does not complete
Reception photo acceptance.

First diagnostic: reception-portrait-storage.yml starts a fresh loopback-only
Supabase on a GitHub runner using the existing pinned CLI2.101.0. It preserves
the legacy Storage acceptance workflow. The test uses actual GoTrue accounts,
checks Auth.sessions, uploads a real JPEG as club owner, downloads identical
bytes and then expects the assigned Reception actor to read that same member.
The latter is deliberately RED on the unchanged legacy portrait contract.
Do not turn a failed assertion into PASS; implement the missing permission path.

The TEST-only probe records SQL/JWT role labels, whether a session claim is
present and owner equality booleans during actual Storage metadata writes.
It never records JWTs, API keys, passwords or session UUIDs. Only this diagnostic
JSON is uploaded as a CI artifact, not the CLI status file or startup logs.
Inspect that real Storage execution context before deciding where current-session
checks must run: do not assume the final metadata transaction has the same role
or claims as the client request. A mocked storage.objects row is not Storage PASS.

After the RED run, prepare a new pending migration with source/body dependency
guards, exact actor/member/club scope, current role/session checks at publication
and source-pinned recovery. Add actual Reception upload/receipt, wrong scope,
role/session removal, replay/concurrent replacement cases on real Storage.
Preserve old Floor/cashier/owner behavior and immutable hand snapshots.
Do not use AvatarUploader: it writes the signed-in operator's global profiles row.

Then build the Reception UI using existing preparePortrait JPEG preparation and
target member UUID. Fence actor/session/backend/club/member. Persist a recoverable
exact upload intent before side effects; unknown publication must be reconciled
read-only before a new intent or retry. Close/reopen and receipt/current-version
behavior need actual Auth/App/Storage browser proof, not the old mocked E2E.
Keep display consent explicit and never infer app identity from name or CCCD.

No production bucket/policy/migration/Edge/flag activation is authorized by these
tests. Both portrait/reception flags remain under the critical release gate.
Final420/421/hosted privileges, physical camera/device UAT and the full operating
Goal0–6/E01–E10/V01–V16 remain open. Current branch is stacked on card-history7bc.

RED evidence on d9b2e8d5c: run47596595546 owner JPEG/control passed, assigned
Reception read returned403. Legacy Storage run47596595421 passed. The probe
confirmed final metadata INSERT runs with SQL/JWT service_role and no user
session claim. Keep red-d9/reception-portrait-probe.json; do not relabel it PASS.

Candidate extension20261206021814 was generated by CLI and kept pending. It
requires exact existing portrait/helper bodies and the qualified current-session
helper from Reception050000. The CI fixture installs that helper directly from
its actual source with the pinned body MD5, not a fabricated identity stub.
The new wrapper requires display consent, records actor/session server-side in
private capture_context and rechecks current identity/role. Storage authorization
and commit check the captured Auth session and current club role, including after
publication waits. No token is stored or returned. Published read-only receipts
and thumbnail URLs remain; a pure unchanged-content last-access metadata update
is not a new publication. The pending reservation is a30-minute scoped lease.
Active legacy reservations block apply instead of being silently invalidated.

This is backend preparation. Actual new-role Storage/runtime checks are pending
on the candidate commit. Two existing mock-client iPad/iPhone portrait browser
cases passed after adding the consent field; these are not new-role Storage or
new ReceptionDesk proof. Protected old-controller tests2PASS/1nativeSKIP.
The current Reception editor/journal/receipt/cancel/reopen integration, actor and
scope boundaries, true mid-publication revocation and actual browser/Storage flow
still require work. Do not mark portrait acceptance or the full goal complete.

On208b2c7fe, real Storage run47598793351 passed6 cases: existing owner,
assigned Reception read, Reception JPEG upload/download byte equality, server
consent enforcement, role revocation, and actual Auth.session deletion denying
read/unpublished upload. Old Storage run47598793503 also passed. Both successful
metadata writes still ran service_role without user-session claims; the server
capture, rather than that service identity, authorizes the human publication.
This proof remains minimal-schema/API scope and does not complete the new UI.

A pinned recovery now revokes the photo RPC/upload authorization without deleting
records or thumbnails. The captured-session guard also checks the RPC grant so
revoking it invalidates an existing prepared publication lease. The new runtime
case first verifies a valid lease, applies exact-body-pinned revoke, checks RPC
and upload denial, keeps both published URLs readable and compares member/version
fingerprints unchanged. Actual mid-publication wait/revocation still needs its
own observation; prepared-request denial alone must not be called that proof.
The shared portrait component path is now covered by the existing full App
CI workflow, retaining its required tests/typecheck/build instead of relying on
Vercel readiness. These new recovery/full-build checks are pending for this delta.
