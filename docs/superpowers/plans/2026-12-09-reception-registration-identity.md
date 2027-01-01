# V03 — private identity for an existing app registration

Owner rules: unpaid/partial requests stay waiting; recorded full payment is
registered. A request, payment or handoff never implicitly enrolls a member.
This tranche completes the missing portrait/CCCD handoff for an original app
request, using the same intent before/after payment and later staff sessions.
CRITICAL source/local qualification only; existing release gates remain.

## Scope and reuse

- Reuse existing current-session reception/club actor authority and exact V04
  intent-to-club/tour/player join. Keep every existing business row and all old functions except a scoped queue-reader search extension.
- New private record belongs to the original intent; CCCD and distinguishing
  note describe that registration's reception check, not the global app profile
  or an authoritative club membership profile. Do not add document scans or KYC
  verification claims. Photo is a resized JPEG for private visual identification.
- Private identity rows, immutable before/after events, and captured-session
  portrait requests. One actor/request key fences text and photo operations.
  Profile revision CAS and row locks decide concurrent edits/publication.
- Four public APIs: get current/history (keyset30), save details or prepare a
  photo with the same complete payload, recover exact actor-only request, cancel
  an unpublished photo. Photo upload commits details+photo atomically through a
  guarded Storage trigger; no partial identity publication. Published receipts
  remain immutable after later edits, including unknown ACK recovery.
- New private JPEG bucket, opaque immutable filenames, current-role RLS and
  operation-aware restrictive fences. Allow authenticated downloads, prohibit
  signing/listing/upsert/update/delete via clients; do not change old policies
  for any other bucket. Recheck session/role/endpoint availability after waits.
- Reuse preparePortrait/portrait byte validation and existing durable Web Lock
  journal patterns. Mount new identity panel only on real original intent; bind
  actor/session/backend/club/intent. Preserve it across waiting-to-paid remounts.
  Download authenticated blobs, revoke object URLs and evict parent data on
  authority denial. Never log photos/CCCD/tokens or export them into notices.

## Work and verification

1. Inspect source/catalog and old proof; create owned clone from retained DB.
   Scaffold a forward migration via installed CLI, leave old migrations intact.
2. Native RED for missing identity APIs, then candidate DDL and smallest API/
   Storage contract. Pin exact parent/storage catalog and postimages, reject
   namespace drift; outer rollback and all-old-row/function fingerprints.
3. Native behavior: actor/tenant/session, revision races, actor-only recovery,
   same-key payload/subject/mode conflict, prepared/published/cancelled behavior,
   pagination, endpoint HOLD and role revocation after observed waits. No money,
   quota, seat, membership or notification effects. Test signing/listing denial.
4. UI RED/GREEN for scope changes, private reads, stale/malformed data, durable
   lost ACK and retained original intent. Appropriate typecheck/serial build.
5. Genuine Auth/PostgREST/Storage and ordinary App: identify the same named TEST
   customer without a member; private photo+CCCD before payment, same record
   after actual TEST funding and later receptionist read/update. Foreign/customer
   denied, late revocation/HOLD evicts; actual file publication/download and
   immutable receipt validated. New constructors once; never replay old payments.
6. Guarded endpoint HOLD preserves rows/images/history. Commit/push exact scope,
   Draft1896 and40-row ledger evidence/handoff. Do not promote whole V03/Goal or
   claim final canonical64/420/421+V04/web/physical/restore acceptance.

## References

Supabase Storage access-control and authenticated-download documentation checked
2026-12-09. Existing operation helpers are present on owned DA; actual service
behavior must still be qualified. Public portrait/display buckets and global
avatar upload do not provide private CCCD identity storage.

Search integration: extend the existing queue reader only with exact normalized current private CCCD matching, retaining its packet, payment stages and original request time. No CCCD is emitted in a queue row. Capture/recheck identity read availability so a HOLD cannot leak a late search match; new identity helper also respects both existing reception reader grants/full39 HOLD. Recovery must pin the composed reader; prior895 standalone queue HOLD is superseded after this candidate.

## Native backend checkpoint — not feature completion

Evidence: D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v03-arrival-identity-20261209/. Forward migration20:20:24 UTC was created by installed CLI2.101 then moved to pending. Twelve new functions, three private tables, private JPEG bucket and eight restrictive/permissive Storage policies. Only the existing queue-reader body changes among4,658 old functions; all other4,657 metadata and all2,732 existing rows in452 tables are preserved at install.46 native behavior checks,7 guard/install and7 HOLD checks pass on owned DF. Native SQL object rows are not actual file/Storage or genuine Auth evidence.

Original DE fixture TV insert helper was a blanket SELECT false stub. Native upload failed closed. DF clones DE, restores only the exact existing canonical source predicate/owner/ACL block from20260924065041; release rows/hash unchanged, normal new bucket allowed and real TV path still denied. Product candidate does not replace TV helper and rejects DE's unqualified stub. Keep this separate source composition explicit.

Retained harness failures: literal SQL generation incorrectly expanded a JS replacement dollar suffix (fixed with literal slicing); extracted function lacked its terminating semicolon (fixed without changing guards); direct SQL deletion hit Storage protect_delete. The deletion assertion now accepts actual refusal and checks retained data; no delete guard or RLS policy was removed to pass.

UI/genuine Auth/actual Storage/private bytes, concurrency/after-wait, complete before/after payment journey, current CI/final source composition and production remain OPEN. Do not rerun native constructors against a dirty subject or reapply the installed candidate to DF; use rollback-only regression or read existing effects. DE/DB/DA and prior money/task fixtures remain separate unchanged controls.

Partial-capability regression: DF reproduced CCCD lookup remaining active with only save API held. DG corrected composition requires all four identity grants and rechecks after the final authority helper. Numeric identity query when unavailable raises denial; ordinary VINQ lookup remains available. Latest DG native qualification: 59 behavior, 7 guard/install and 7 HOLD checks; actual Auth/Storage/App still open.

## Real-service startup and observed concurrency checkpoint

DH clones qualified DG for actual cached Storage startup. Node18 ESM failure and Node24 wrong-cwd failure retained without catalog mutation. Correct Node24/app cwd runs normal migrations with strict hashes, then fails at migration38: baseline storage.buckets_analytics.id is UUID while its required foreign key is text. DH retains38 successfully applied migration records and partial catalog; failing migration rolled back; service stopped. Do not call it file-service PASS, restart blindly, fake history or weaken schema/RLS. DG remains unchanged.

Independent DI clone tests use separate PG connections and observed relation/advisory waits. Four scoped checks pass: permission revoked during audit wait rolls back profile+event; two distinct revision0 requests produce one receipt and one PT409; concurrent identical actor/request yields one identical immutable receipt; money, quota, registration, membership and notifications unchanged. DI retains private profile revision2/events2; B intentionally disabled revision2. No constructors/payments replayed; native session claims are not genuine Auth evidence. Actual Auth/Storage/App and final release remain open.

DJ clone adds8 genuine GoTrue password-session/PostgREST checks: exact current identity, text save plus exact retry/ACK receipt, later staff same record with actor-only recovery, CCCD search without projection/member link, customer/wrong-club403, changed replay409, current role revoke403 on same token, and unchanged money/membership/notices/sourceDG. Services stopped; profile1/event1 retained only in DJ. This is not private Storage/App or new unpaid→paid journey qualification. Evidence bi-auth-api.json.

## Ordinary Reception UI implementation — WIP qualification

Added lazy original-intent identity panel to request rows, preserving server waiting/registered presentation. Journal key is backend/actor/club/original intent/player; mount key also includes current session incarnation. New sessions can recover/cancel existing captures, while server decides upload retry permission. Pending complete text/photo payload is persisted under exact Web Lock before transport, blocks replacement, and is removed from journal only after an exact terminal receipt. Current/history/receipt scope, revision, payload, photo and cursor validated. History is paginated with duplicate/change refusal.

States: closed lazy; initial/current/history loading; explicit empty history; ready details; private image/preview; consent; preparation busy; permission/contract/read failure; unknown write; explicit exact retry; prepared cancellation; saved/cancelled confirmation; corrupt/unavailable journal/unsupported Web Locks; late image discard; actor/session/backend/club/player remount. No write on open/focus/storage event. Current private images use authenticated/no-store fetch with captured bearer and existing bounded wait helper; no public/signed URL. Cleanup revokes Blob URLs; permission denial clears private fields and parent search results. Unprepared unknown photo can be prepared and cancelled without sending image bytes.

RED records BL missing intent module, BN missing component, BP desk integration2 failures, BQ preparation-busy failure, BS unprepared cancellation failure, BU invalid-scope endless-loading failure. BM early1/12 failure was a bad test substring overlapping actor UUID; changed assertion to absence of CCCD field in terminal persisted object. BZ final61/61 related tests pass. BR typecheck default2GB OOM retained; BV4GB reveals unsupported SDK download headers argument, corrected with authenticated fetch. BX2 UI failures came from JSDOM missing AbortSignal.timeout; reused existing bounded wait helper rather than changing tests to hide it. Current exact final source capture CA; fresh typecheck/build/main-App browser still pending. Actual Storage startup blocker DH and native/API controls DG/DI/DJ remain unchanged. No production release/CI/commit claim.

Final current-source UI qualification: BZ61/61; CA captured six UI/test LF hashes and fresh tsconfig.app typecheck4096MB exit0; BW serial Vite build2560MB exit0. Actual ordinary main App uses genuine GoTrue/PostgREST and retained DJ paid original intent; receptionist A opens private CCCD/note and one immutable event, screenshots390/1440 visually checked, no horizontal overflow. Monetary/member/notification facts and all identity records unchanged; write-boundary gateway forwards no business writer, outbound requests blocked, auxiliary integrations explicitly unavailable. Helpers stopped, generated flag/version files restored byte-exact. No replay of existing constructors/payments/tasks. This proves only text-read UI, not genuine private image bytes, App write/ACK/role paths, new unpaid→paid identity journey, final composition/CI/release. Source remains11 uncommitted paths at base1d6761037.

## Genuine App writes and after-write HTTP waits

CG/DK clone of untouched DG runs6 actual ordinary App checks on unchanged captured source: A durable text save, real commit then injected503; fresh genuine same-actor session restores only exact pending journal and resolves by GET, clears sensitive payload; later B reads/updates same intent to revision2 with A/B audit; A refresh receives B current state while A original receipt stays immutable revision1; genuine owner staff API revoke makes B same-session identity403 evict parent data; all money/registration/member/notice facts unchanged. New isolated credential configuration required its own serial build, not a repeat source-check claim.6 screenshots; later-staff mobile and revoked desktop visually inspected. No old constructors/payments/tasks replayed; private profile2/events2/Bdisabled2 retained only in DK.

CI/DL uses genuine GoTrue/PostgREST (not native JWT fixtures), separate PG connections, SHARE lock on event table: SELECT remains possible, profile writes proceed, audit INSERT waits. Observed profile RowExclusive granted + event RowExclusive not granted verifies after-write phase.5 checks: distinct A/B revision0 one200/one409 after transactionid wait; same A/request retry one new event/identical receipts after advisory wait; owner revoke while B audit INSERT waits yields403/full profile+event rollback; exact guarded5-endpoint HOLD while A waits likewise rolls back, future GET403; original money/member/notice/DG unchanged. DL retains profile2/events2/Bdisabled2/APIheld5. Helpers stopped. Never replay constructors or reapply preflight to installed/held DBs.

## Real canonical Storage foundation — still not image feature PASS

MCP read-only production Storage metadata was denied (-32600 permission); recorded CH, no alternate transport/bypass. DM normal empty template0 startup applies75 genuine migrations and reaches READY; DN repeats under existing NOLOGIN supabase_storage_admin via per-connection role (no shared-role installation), matches original owner and two pinned operation function contracts exactly. DO uses supported migration73 freeze,74 genuine records, excludes74 transition trigger. Corrected initial expectation: stock pre74 does NOT create native buckets_versioning_dark_check; that is an additional app guard to preserve/add explicitly during composition. Both current constraints and native guard are documented, no manual migration rows added. All services stopped. Runtime reports0.0.0; CQ hashes current cached entry and migration files, do not assert an unverified upstream version.

CK/CM/CP comparison: core columns match DG exactly; functions match with DN/DO owner. Table ACL, app policies/triggers/constraints differ. Native schema alone has no migration history, causing replay38 type failure. Build a NEW canonical Storage + exact VinPoker business fixture; preserve genuine history and stricter Stock privileges, restore application guards/TV/portrait policies as source requires, and inspect exact catalog before changing product pre/post expectations. Do not copy broad native ACL merely to fit a guard or weaken Stock guard. Do not backfill old DG/DH history, use Stock-only READY as identity/photo evidence, or claim production compatibility while live metadata read is unavailable. Existing DG/DF/DE/DH/DJ/DI proof lineage remains separate.


## Canonical private-byte qualification and current App failure

DR composes normal Stock migration73 freeze (74 genuine history records) with exact DE business archive and app Storage guards. CY pins actual parent ACL/ownership without widening canonical CRUD or private intent privileges. DH pins postimage; DJ install7 preserves453 old tables/2806 rows and4657/4658 old function metadata, changing only queue reader. DS native62 and DL HOLD7 pass; marker-refusal DT retained.

Actual Storage permission probes write incomplete metadata then roll back. Old immediate publisher failure retained DE/DQ. Publisher is now an AFTER INSERT DEFERRABLE INITIALLY DEFERRED constraint trigger, requiring backend service_role SQL/JWT role and object.upload. Captured immutable original actor/session/payload authorize final commit; expiry is capped by original JWT expiry and30min. Original live session/role and CAS checked; all three request claim GUCs restored on success/error. PostgreSQL17 semantics: https://www.postgresql.org/docs/17/sql-createtrigger.html and https://www.postgresql.org/docs/17/sql-set-constraints.html .

DO real JPEG1512bytes upload, immutable receipt and exact-byte authenticated read PASS on DS. DP six real privacy checks PASS: A/B same private bytes; customer/foreign/public denied; sign/list/update/remove deny and preserve row/history/file; another actor/new genuine session cannot publish old capture; owner revoke and exact HOLD5 deny while preserving physical bytes. DS retains profile1/event1/published1/cancelled1/object1, Bdisabled2/HOLD5; services stopped. Native helper rows alone are not byte proof.

DQ UI RED exposed semantic Storage403 in HTTP400 and opaque400 on read. Panel now checks status and statusCode and revalidates exact scoped identity API after private-image failure. DR64/64 related units and app typecheck4096 exit0; DU fresh serial build2560 exit0. Actual App DU/DT failed after preparation success: browser image upload HTTP400, no event/object committed; pending original capture retained, services stopped. Screenshot visually checked: correct waiting/registered groups and retained unresolved-write controls. Preserve failure, inspect actual response before source fix. Do not replay original capture/payment or claim photo App PASS. DW new owned clone adds bounded upload-error/service logging to diagnose; use its result only after reading actual artifact.

Still open: genuine photo publication after-write concurrent/revoke/HOLD rollback; fresh unpaid intent identity/photo then one TEST funding and later staff; final canonical64/420/421+V04 integration, required CI/owner baseline, recoverable backup, exact critical approval and live screens. Historical DG/DP native and DK/DL text proof remains scoped to its source; never promote it to current deferred-photo proof.


DW diagnoses browser multipart400 as cached Storage UPLOAD_FILE_SIZE_LIMIT missing (NaN), not product auth. DX sets strict131072 cap: actual browser Storage200/event1/receipt, but harness sampled receipt before async callback completed. Both failed artifacts retained, helpers stopped; DT/DW prepared1, DX published1. No product change to hide failures. DY waits for exact receipt and clones clean DR once. Reuses DX built product artifact, replaces only its public ephemeral anon key in an isolated copied dist; checked one unique old anon and current six source hashes. This is environment rebinding, not a fresh build or production deployment.

DY six actual App photo checks PASS: one durable prepared command, actual uploaded private JPEG+commit then injected lostACK; new genuine same-actor session restores only original pending journal and GET-recovers, erases sensitive payload; actual Blob image renders and bytes equal journal JPEG; later B edits same intent to revision2 with A/B history; A receives B current state while original A photo receipt stays revision1; owner revokes B after successful snapshot but held private-image GET, Storage400 then scoped API403 evicts both groups without empty success and retains query. Money/registration/member/notice/sourceDR unchanged. Current DY retains profile2/events2/object1/Bdisabled2; services stopped. Mobile390 and denied desktop1440 visually inspected. DU/DX builds exit0, current64 units/typecheck still valid unchanged UI source. Full V03/Goal remains open.


## Actual photo commit concurrency and fresh unpaid-to-paid journey

EC five behavior checks PASS with genuine GoTrue/PostgREST/Storage, separate PG connections and observed after-profile-write audit-INSERT waits: distinct A/B revision0 one object/event and one PT409 (cached Storage maps to DatabaseError500); same-object retry blocks on unique-object transactionid, one object/event and identical recovered immutable revision2 receipt; owner revoke and exact guarded HOLD after profile write return semantic403 and roll back object/profile/event/publication; business facts/sourceDR unchanged. ED independently verifies raw EC completed5 checks, final profile2/events2/objects2/captures5(published2/prepared3), and exactly two physical1512byte matching-JPEG files. Raw EC overall FAIL retained because Storage launch PID was corrupted by JS replacement-string dollar handling; verified exact owned PID1635358 from log/ps, TERM, terminal exec70767 and missing process confirmed separately. Do not rewrite raw failure or replay effects. EA CAS expected wrong HTTP status and launcher cleanup; EB wrong wait assumption/finally scope failure retained. All helper processes stopped. No product fix required.

EF creates a new tournament under existing TEST club and genuine customer App quote/acceptance through exact current Deno Edge (only localhost serve option differs), sees waiting-only original intent, saves real private JPEG/event while money/registration/member0. At cashier stage retained harness404; no cash command. EH proper isolated cashier flag production build passes; one intentional A text recheck revision2 saved/lostACK while unpaid. Harness still404 because /ops incorrectly served main index.html; no cash command. EG stopped during build before business after static review found absent buyer session; not build PASS. Corrected EI uses exact EH built source, only ephemeral public anon rebound, and proper existing ops.html route fallback. No product fallback/flag source changes.

EI GET-resumes exact EF original intent/photo/immutable receipt; actual Cashier UI one510k synthetic TEST record creates one allocation/commit/quota/registration, no seat/member; genuine buyer API receipt received/applied510k/unallocated0. Reception moves waiting→registered retaining original intent/request time/photo, no identity write during transition; B reads same customer/club/tour/registration/photo and edits note revision3 with A/A/B immutable history. EF2 initial checks + EI4 completion checks PASS; old monetary facts and global membership/notices/sourceDR unchanged. Release gate restored exact old row; all services/Edge/browser stopped. Mobile unpaid waiting, final receiving photo/history and cashier paid screens visually inspected. Shared pre-existing TEST till now includes its original510k plus new510k, correctly1.02m; never claim a fresh till or physical cash proof.

Remaining special integration case: original EF/EH browser contexts closed before payment, so EI does NOT prove live pending identity journal survives waiting→paid remount. DY proves photo lostACK/new-session recovery independently. Keep that explicit case open for next fresh full operator journey; never replay already funded EF. Final integration64/420/421+V04, required CI/owner baseline, recoverable backup, exact release approval and production screens/UAT/all original criteria remain open.


## Uninterrupted actual pending journal through payment remount qualified

EK new owned DR clone, new TEST tour/request once, no old business replay. Same unchanged EH product artifact reconfigured only for ephemeral public anon; existing ops.html fallback and isolated cashier flag production retained. Five genuine ordinary-App checks PASS, all helpers/Edge/browser stopped: customer exact Edge quote/accept waiting-only; real private JPEG/event then injected lostACK; one cashier510k synthetic TEST record→one allocation/commit/quota/registration and no seat/member, customer's still-open dialog refresh confirms fully paid waiting seat; paid row preserves exact original intent/time/photo and original browser pending-journal SHA, then GET-only receipt recovery erases cccd/note/reason/jpeg/revision payload with one upload and one A save total; later B adds only revision2 note/A-B audit, original A receipt and old money/global members/notices/sourceDR unchanged. Receipt transport is explicitly503 unavailable until paid row and unchanged journal are observed, preventing background focus recovery from consuming the pending state before the required boundary; no successful result is mocked. Journal hashes equal before/after funding. Screens unknown-ACK waiting390, paid same photo390, later-staff1440 visually inspected. This closes the special local integration case left open in EJ; EF/EH historical failures remain unchanged.

Final source/catalog64/420/421+V04, required CI/owner baseline, recoverable backup, exact release approval, final production screens/UAT and original provider/physical/restore/workloads remain OPEN. Draft source preparation is not production completion.
