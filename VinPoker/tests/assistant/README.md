# VP-AI-00 · Local Cashier integration

From VinPoker, put PostgreSQL 17 binaries on PATH, point TEMP and TMP at a
writable drive with room for a fresh cluster, then run
`node tests/assistant/run-local.mjs`. Port 56483 on loopback must be free.
The runner creates a dedicated cluster and database, restarts it for the
readback, stops it and prints the retained evidence directory. Run only
the runner, never import these SQL files into a shared database.

The fixture uses the project disposable Cashier baseline and the existing
20270115000003 migration. Each club shares a synthetic player and has a
distinct owner. Replaying registration and cash intents must not consume
another discount or create extra events. After restart the test joins
events to original movements, checks pending paid state and verifies
authenticated role filtering. The event table and its policy are local test
objects only. The baseline simulates unavailable tables. This does not
validate real seat assignments, linked Supabase state or live delivery.

After restart the runner also installs the operator function extracted from
the V3 Floor contract and applies the unchanged seat reader migration 44.
Its catalog guard verifies the function body. The synthetic session fixture
exercises both readers with a current seat and rejects a missing assignment
proof, a foreign owner, a player, a moved entry and a closed session.
This exercises the real read RPC on synthetic rows, not the live seating
writer or a player-facing API. The synthetic seat changes are rolled back.

## VP-AI-01 ? Approved knowledge

Run `node tests/assistant/run-local.mjs --knowledge` under the same isolated
conditions. It loads the disposable baseline plus the deleted_at column from
20260505200127, then tests both FAQ migrations. Actor identity is simulated via auth.uid.
The isolated schedule test uses the status values from 20260422080820
to check publication, suspension and cancellation on synthetic records.
The webhook tests inject a PostgREST transport and do not exercise live HTTP.

The publication RPC is owner-only. Use expected revision 0 to create and the
last accepted revision to replace or withdraw a locale. The server reads the
latest revision only, then checks the source again before queuing. Do not
enable delivery without revalidating pending jobs at dispatch. To disable the
DB interface, revoke the publication grant from authenticated and the reader
grant from service_role while preserving the revision table.

### VP-AI-01 dispatch

Run `node tests/assistant/run-local.mjs --dispatch` for the PostgreSQL 17
queue, including overlapping psql sessions and a restart after claim. This
includes the knowledge tests. The Deno worker tests use a mocked grammY
transport and mocked PostgREST. No live Telegram receipt is asserted.

The server webhook writes source references. An independent, server-only
worker calls dispatchOne with the same initialized customer bot and club.
The database checks club approval and resolves current FAQ and schedule
versions at claim. A revision invalidated after claim can still race with
the external send. Do not add automatic send retries. No scheduler or
production credentials are configured here.

* accepted means the API returned a matching message receipt. It does not
  prove reading, unique reach or CS resolution.
* suppressed means the queued reply was no longer eligible at claim.
* unknown and interrupted sending rows require manual reconciliation.
  Never release them to the queue automatically.
* Rollback stops the worker and revokes all three service_role RPC grants.
  Keep the table for reconciliation.

### VP-AI-01 HTTP integration

Run `node tests/assistant/run-local.mjs --http` with PostgreSQL 17,
PostgREST 14.1 and Deno 2.8 on PATH. Cache localHttp.ts with
`deno cache --frozen localHttp.ts` in the assistant function directory first.
Requires free loopback ports 56483 (PG), 56484 (PostgREST) and 56485 (Deno).
Use an isolated machine. The runner creates ephemeral local credentials,
checks anonymous denial, and stops the two servers. No project key is used.

Two synthetic clubs share the same inbound chat and question, with distinct
bot IDs and scheduled hours. Exercise a real webhook socket, private RPCs,
duplicate updates, two workers, disable before intake and after enqueue,
missing webhook secret, replay, and final SQL receipt reconciliation.
Telegram sendMessage is intercepted by a grammY transformer. Deno network
permissions are limited to the two local HTTP endpoints. The fixture grants
only the needed tournament columns to the local service role.

The runtime switch gates new work. It does not cancel a send already in
flight. While off, HTTP 503 permits upstream retries. This does not prove
continuity of Cashier, Dealer Swing, Tournament or F&B on a running deployment.
The hosted Supabase gateway, production RLS, bot initialization, live Telegram,
model inference, scheduler and owner UAT are outside this test.

VP-AI-01 follow-ups use an explicit Telegram reply to one accepted answer
within 30 minutes. This conservative test window is configurable by a future
policy change. Match bot, club, private chat, receipt, current article version
and locale. Use only an unambiguous schedule binding among matching FAQs.
The HTTP fixture checks competing flight prices and a foreign club lookup.
It does not prove general conversational memory or live price calculation.

modelEval.ts contains 18 synthetic local selector probes, independent of
T001-T180. Do not count them as passed without a model run. The deterministic
FAQ path supports multiple question marks and line breaks, omits duplicate
articles and escalates missing or oversized parts without clipping an answer.

VP-AI-01 conversation matrix: conversation_test.ts assigns the first six
cases of each 30-case block (T001-006 vi, T031-036 en, T061-066 zh-CN,
T091-096 ko, T121-126 ja, T151-156 th). In order these cover ambiguous
price, tournament vs airline, scoped price, arrival time, two questions,
and superseded parent. These are synthetic FAQ checks, not 36 UAT passes.
The HTTP fixture separately verifies a Vietnamese event clarification through
the full local queue. It checks the message has no price and the persisted
record has neither FAQ sources nor a staff referral. A clarification is
awaiting customer input, not a resolved case or a handoff. The dispatch
fixture also tries conflicting retries and an invalid template.

VP-AI-01 pending event selection adds positions 07-12 in each 30-case
language block. These cover exact name, stale source, duplicate name,
different club, different language and a new topic. With positions 01-06
this makes 72 synthetic FAQ scenarios. They are not channel UAT.

Only the latest accepted event clarification can supply pending choices.
Store 2-20 FAQ id/version pairs, never the incoming question. Resolve names
from current scheduled tournaments. A matching Telegram private message
must be newer than the receipt and arrive within the 30-minute context
window. A newer queue entry, changed option or cancellation prevents reuse.
An explicit reply to a different message does not inherit this question.
Use the complete tournament name. No fuzzy flight selection is attempted.
The HTTP fixture now checks five delivery receipts and resolves Flight B.

VP-AI-01 calendar adds positions 13-18 per language. These cover local today,
tomorrow across New Year, sorting with fees excluded, past events, missing
timezone and nonpublic/foreign articles. The server reads club_settings.timezone
and uses the club calendar date at midnight, independently of Owner reporting.
For daily lists publish one schedule FAQ per event per locale containing the
literal {{club_start}} once, e.g. Main Event - {{club_start}}. The server
renders the bound start time and zone, then checks the relative day again at
claim. Static fee FAQs are excluded. The answer shows up to five events and
offers staff assistance for overflow. The HTTP fixture now reconciles six
receipts, including local midnight, and separately checks invalid zones and
rollover suppression. Missing timezone settings disable calendar templates.

VP-AI-01 support and read-only services: positions 19-24 in each language
block check affirmative, negative, polite variants, question and conditional
responses. Positions 25-30 cover policy, room plus menu, reordered duplicate
topics, quote plus booking request, private seat plus public policy and price
withdrawal mid-turn. These 72 cases use a grammY webhook with a simulated
server transport. Combined with 108 FAQ/calendar cases they cover T001-180
in synthetic checks. No live channel, model or business UAT is implied.

For a private chat, an explicit yes/no only applies to the latest accepted
front desk offer in the same club, bot, chat and language for 30 minutes.
The decision RPC checks ordering and quoted receipt. It records the response
and waiting case atomically. Replays preserve the first outcome. A declined
offer never opens a case. Neither decision authorizes a booking or payment.
The HTTP test now reconciles 10 replies and one waiting case. Staff assignment,
staff notifications and actual handoff are separate work in phase 02.

## VP-AI-02 support handoff

Run `node tests/assistant/run-local.mjs --handoff` for the isolated PG17
handoff test. It uses the dispatch baseline plus two authenticated actors,
including overlapping psql transactions. The --http test also takes the
waiting case and delivers a duplicate private follow-up through PostgREST.
Both Telegram sends and local auth identities remain synthetic.

For the test policy only, an approved club owner can delegate inbox access
to an existing club cashier. Cashier membership alone grants no inbox access.
The list contains a case ID, timestamps, state, locale and source references.
Only the current assignee can read post-take inbound text. Revoking access
does not silently hand the chat back to AI. The owner can return it to the
waiting queue or close it. Take is blocked while a bot reply is sending.
A bot job still queued at takeover is suppressed when claimed. An assigned
inbound message is recorded once, including after replay following closure.
A failed route check retries rather than sending customer text to a model.
No Chatwoot sync or production transport is enabled.

Staff replies use assistant_staff_send with the assigned case and a fresh
request UUID per draft. Reuse that UUID for a retry of identical content.
The private dispatchStaffOne worker reads the recipient from the case and
checks assignment and current authorization. The transition guard suppresses
queued replies on return or close and blocks handoff during a send. Unknown
receipts require manual review. The message body is separate from the receipt.
The HTTP fixture submits as a local SQL actor and then uses PostgREST for
claim and completion with a simulated Telegram receipt. The --handoff suite
also checks conflicting retries, revoked rights, handoff and mismatched receipts.

Open work includes inbox UI, pre-assignment summary,
payload retention/deletion and resolving intake that overlaps the transition
between routing and bot enqueue. This test does not certify those cases.

The --http identity checks use locally signed synthetic authenticated and
service roles. For each club, two simultaneous private updates compete for
one challenge, then two confirmations compete for one proof. Verify one
delivery, one binding, actor resolution and immediate revocation. The HTTP
fixture adapts auth.uid() to PostgREST claims in the disposable database.
Telegram delivery is intercepted by grammY. This does not exercise hosted
Auth, a real Telegram account, or the browser.

### Internal daily Telegram delivery

Run node tests/assistant/run-local.mjs --owner-http with the same local
dependencies as --http. The fixture invokes the scheduled callback directly
against loopback PostgREST and isolated PG17. It recreates the service and
races two instances, checks a single stored Telegram receipt and intercepts
all Telegram calls. It does not run pg_cron, start a live bot or test a
process reboot.

ownerMain.ts is a separate long-running Deno process per club, with
--unstable-cron. It needs a dedicated private bot, VP_OWNER_ENABLED=true,
VP_OWNER_CLUB, VP_OWNER_BOT_ID, VP_CUSTOMER_BOT_ID, VP_OWNER_WEBHOOK_SECRET,
VP_OWNER_BOT_TOKEN, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from trusted
server configuration. Never use client variables for credentials. Restrict
network permissions to loopback port 8091, Telegram and the approved backend.
Expose only /telegram/owner through HTTPS. Keep customer credentials separate.
Production activation needs CRITICAL approval. No webhook is registered by
this entry point.

After owner account linking and daily schedule opt-in, send /daily_on in
the dedicated private chat. Use /daily_off to stop. Pending 20270130000017
requires the seven-argument subscription RPC and matching Owner worker.
Stop the internal bot during the change. Confirm PostgREST schema reload and
the customer bot ID before starting it. The original five-argument RPC is
no longer callable by service_role. If rolling back, stop the bot first,
use the paired rollback and keep it stopped pending compatibility review.
Existing subscriptions and receipts are retained.

Commands must postdate the current binding. Opt-in must also follow schedule
activation and reach PostgreSQL within two minutes. Telegram timestamps have
second precision. If sent during the same second as linking or scheduling,
a command may need to be sent again after the rejection notice. Allow up to
five seconds of forward clock skew. Later opt-outs remain valid on the same
binding unless superseded by a newer command. The internal worker
polls at minutes 1,6,...,56 after the database schedule at 0,5,...,55.
The server limits eligibility to the prior business day from 07:00 club
time. A missed day needs manual review. Stop the process to disable sending.
Inspect sending and unknown receipts before any recovery. Never retry an
ambiguous send automatically.

### Initial registration in a private customer chat

The runtime requires an explicit registrationEnabled callback. It defaults
to off. For isolated tests run node tests/assistant/run-local.mjs --register-http
with the --http dependencies. The test sends /register and selects a synthetic
tournament from up to eight eligible choices, presses the returned button twice concurrently and checks
that both edits report the single committed Cashier reference. The grammY
transport is intercepted. Prices are shown in VND and times in UTC. No
payment or seat is promised. Re-entry requires a separate operation.

### Re-entry

Use /reentry in a linked private chat. The separate reentryEnabled switch
defaults off. The menu checks the latest busted entry, registration window,
active seats and existing registrations. The quote includes the source entry
and full fees. Confirmation compares the server price snapshot again.

node tests/assistant/run-local.mjs --reentry uses the function body from 115
in a disposable PG17 fixture with synthetic auth and registration closure.
This is not a catalog test of 115, 233 or the full Floor dependency chain.
Require the reviewed Cashier deployment and closed-window guard on target
before enabling the consumer.

### VP-AI-05 / club allotments, first checkpoint
Base 10634b122, migration 20270129000025. Local PG17 synthetic fixture,
node tests/assistant/run-local.mjs --journey, D:/wt/vp-ai-deno-cache/vp-ai-00-9d5SSq.
Passed mixed-club rejection, retry, peer checks, revocation, partial sale,
whole-stay price recheck and expiry. Quotes are VND, one unit per slot,
fixed 24h room nights, no pre-confirmation hold. Confirmed totals are
reservations only, never payment receipts. Remaining work includes concurrent
clients, event attribution, inventory UI, Telegram selection, staff recovery,
F&B and Cashier coordination. No external supplier, production or UAT.

### VP-AI-05 / concurrent confirmations and receipt recovery
Base 571ed911d, migrations 25-26. PG17 --journey evidence vp-ai-00-13zjd5
in D:/wt/vp-ai-deno-cache. Two linked players, observed pg_blocking_pids
before commit, exactly one purchase of remaining ride + both nights, both
replays stable. Read-only status checked before and after confirmation,
expiry without mutation, wrong chat/club and revocation. Deno cached tests
journey_test, registration_test and serverWebhook_test passed (7). Journey
coverage in Deno is renderer only. /journey UUID opt-in, not activated.
Live chat, end-to-end transport, inventory selection and attribution pending.

### VP-AI-05 / room and ride selection
Base 1368147cb + migration 27. PG17 --journey vp-ai-00-fnubul passed
menu scope, stale request, sold-out filtering and prior race checks.
Deno cached booking_test, journey_test, registration_test, serverWebhook_test
8 passed. Intercepted grammY and mock RPCs cover /book, selecting both
items, rejecting wrong total and wrong sender, lost confirmation and
/journey partial receipt. Opt-in only. First 8 available slots per type,
UTC, 120s menu freshness, quote valid 5 minutes. No end-to-end PostgREST
or live Telegram proof for booking. Inventory admin, pagination, F&B,
Cashier coordination, staff follow-up and Owner attribution still pending.

### VP-AI-05 / actual customer transport
Base 5070d90cb. Run node tests/assistant/run-local.mjs --journey-http
with local PG17, PostgREST 14 and cached Deno. Red vp-ai-00-fuH1W9:
customer transport rejected the menu. Green vp-ai-00-CzKR4D after
allowing the four explicit customer journey RPCs. Deno type check passed.
On loopback the webhook selected ride + two nights, submitted the same
confirmation concurrently, and fetched /journey. One persisted journey
for that binding, total 1081 synthetic VND and reserved sum 3 -> 6.
Telegram API intercepted. No supplier payment, live transport or UAT.

### VP-AI-05 / service booking snapshot
Base 22e878308 + 20270129000028. PG17 --registration-digest isolated
vp-ai-00-nYJae3 passed synthetic order attribution, room count vs nights,
partial outcome, exclusive 06:00 boundary and unchanged earlier snapshot.
OwnerSupportDay.test.tsx 4 passed. ownerRuntime_test.ts 1 passed with
intercepted aggregate payload. Review means at confirmation time, not
current backlog. Bookings are not revenue. New owner claim still needs
integrated delivery proof. No physical device, production or UAT proof.

### VP-AI-05 / delivery and owner inventory
Base 166c88d18. PG17 --booking-owner-http vp-ai-00-b17gGv with PostgREST
and intercepted Telegram validated synthetic revision 2, room/ride and
review counts, no extra UUID in message, one accepted receipt across
overlapping ticks and restart. Revision seeded directly for this test.
PG17 --inventory vp-ai-00-JTkFM0 on migration 29 verified owner grants,
tenant scope, retry, stale edits, reserved floor and audit. Admin RPCs
only. No admin screen, live messages, production, or physical device UAT.

### VP-AI-05 / owner inventory web
Base 0dfda4350. Owner daily digest requires VITE_ASSISTANT_OWNER and
VITE_ASSISTANT_INVENTORY, both true, plus existing owner guard. Seven-day
UTC calendar, explicit preview/save, version conflict, next room night.
tsconfig.assistant-owner passed. Vitest 3 inventory + 4 report cases.
node tests/assistant/owner-ui.local.cjs passed esbuild/Chromium fixture
390, 820, 1440 px; D:/wt/vp-ai-deno-cache/vp-owner-QUQQzW. Mock RPC,
not physical devices or integrated web DB test. No full production build,
flag activation, deployment or UAT.

### VP-AI-05 / seat-bound F&B menu
Base 2cb94c59e + migration 30. PG17 run-local.mjs vp-ai-00-bC4f3K
passed Floor seat proof, moved guest denial, chat, guest enablement and
menu field filtering alongside Cashier regression. Guest lookup and QR
tables are synthetic contracts, not a full F&B deployment. Deno menu,
serverWebhook and booking tests 5 passed (intercepted). /menu plus
registration reference requires menuEnabled. No order creation yet.
Revalidate destination, active pricing and inventory at confirmation.

### VP-AI-05 / seat-bound cash order quote and confirm
Base 8d26b6b75 + migration 31. Local PG17 run-local.mjs vp-ai-00-8eU1lG
verified server pricing, duplicate items, changed price, expired offer,
wrong chat, retry and moved seat. Downstream guest writer is a synthetic
contract, not the deployed F&B catalog. Deno menu, booking and webhook
tests 6 passed with intercepted API including bad totals and lost response.
Requires menuEnabled + foodOrdersEnabled, both disabled by default.
Cash only, one cart per 12-item page. No payment assertion. Real F&B
stock and order validation, combined journeys, fulfillment after seat
changes, Owner attribution and end-to-end HTTP still need verification.

### VP-AI-05 / service location after ordering
Base 3a95933a7 + migration 32. PG17 LocalAppData/Temp/vp-ai-00-AoWF9C
run-local.mjs verified scope, pending, stale seat hidden after move, terminal
status, unlink and private staff response. Synthetic F&B writer and role
helpers, real local assistant and Floor readers. 50 Vitest cases across
ServiceLocation, FnbMutationOutcome and FnbQueueReadError, 6 Deno cases
menu_test and serverWebhook_test, tsc -p tsconfig.assistant-food.json passed.
Staff lookup is manual, result clears after 15s. Original payment and
shipping remain unchanged. /food uses quote ID. No actual Telegram, physical
device, full build, real F&B catalog or production acceptance.

### VP-AI-05 / Owner food order milestones
Base cad791220 + migration 33. --booking-owner-http PG17/PostgREST with
intercepted Telegram, LocalAppData/Temp/vp-ai-00-0cyVxA. Synthetic order
timestamps and quote links, three attributed orders, two paid before cutoff,
one shipped and one subsequently cancelled. Excluded mismatched request
and next-day order. No revenue inference. Owner typecheck and 5 Vitest
cases passed. Chromium + mock web RPC at 390/820/1440 opened order IDs,
LocalAppData/Temp/vp-owner-ZBEwRS. No live delivery, full build, real F&B
catalog, physical-device or production acceptance.

### VP-AI-05 / food HTTP recovery and joint preview
Base 6362daf43. LocalAppData/Temp/vp-ai-00-qLtFPx --food-http on PG17,
PostgREST and cached Deno exercised /menu through /food with two dropped
HTTP responses after commit, one order, fresh process and closed session.
Telegram intercepted and downstream F&B writer synthetic. localFood.ts
typechecked. Default run-local.mjs LocalAppData/Temp/vp-ai-00-PDfiby
verified migration 34 with an initial Cashier registration plus room and
ride. After the ride sold out, the room and pending registration survived,
replay kept one of each, revocation prevented access. Bundle status means
request creation only. Still need customer bundle controls, reentry and
food bundle tests, support resolution, real F&B catalog and UAT.

### VP-AI-05 / private combined confirmation
Base b8632e01d + migration 35. Enable bundleEnabled and journeyEnabled
plus each component's gate in a private test runtime. Obtain unconfirmed
/book and registration or menu quotes, then /bundle register, reentry,
food, register+food or reentry+food. /bundle UUID reads saved status.
PG17 LocalAppData/Temp/vp-ai-00-xtXX8a verified scoped selection and
partial replay. --food-http vp-ai-00-h0uDEF ran PostgREST combined
room (seeded quote) + cash meal confirmation, recovery, one reserved unit
and separate order from preceding standalone test. Deno 11 cases including
simulated reentry + food, altered preview, flag change and response loss.
Intercepted Telegram, synthetic guest writer. No live provider, combined
Cashier reentry runtime proof, production activation or device UAT.

### VP-AI-05 / reentry and destination regression
Base 5b1b00ce7, migrations 36-37. LocalAppData/Temp PG17 --reentry
vp-ai-00-nxWl4a reproduced stale meal preview after bust. vp-ai-00-5i6Jy7
exposed uniq_test_active_reg in disposableDb.fixture.sql (confirmed prior
registration). The constraint remains intact. vp-ai-00-Ig6XNk passed both
the isolated reentry + room success case without an active registration
and the conflict case with the previous confirmed row. Conflict is review,
no extra registration or stale meal, one room. Cashier 115 function body,
synthetic closure only. No claim of production catalog compatibility.
--food-http vp-ai-00-SYNre1 passed corrected meal + room, lost response,
closed session and receipt redaction on local PostgREST, synthetic F&B
writer and intercepted Telegram. No live channels or production changes.

### VP-AI-05 / explicit journey help
Base 6456674e3 + migration 38. /triphelp UUID shows a private consent
prompt. Only the original bot button shares the journey ID and review
items. PG17 --journey-help LocalAppData/Temp/vp-ai-00-6GZNSm passed
scope, expiry, repeated presses, staff assignment, append, unlink and
preserved reservations on synthetic partial results. 43 cached Deno
tests passed across journeyHelp, journey, booking, bundle, support and
serverWebhook. Telegram intercepted, no live channels or production.
Integrated PostgREST intake and staff UAT still pending.

### VP-AI-05 / journey handoff over HTTP
Run `node tests/assistant/run-local.mjs --journey-help-http` with the local HTTP prerequisites.
PostgreSQL 17 and PostgREST, synthetic JWT and intercepted grammY only.
A full ride leaves the room reserved. Concurrent confirmation of the support prompt
creates one ticket and one acknowledgement. A fresh bot process and authenticated
staff inbox check the failed ride ID, exclude the confirmed room ID, and deliver
one staff reply. The local auth.uid fixture reads PostgREST JWT claims.
Evidence on this machine: %LOCALAPPDATA%/Temp/vp-ai-00-WtebnT (passed).
Earlier wDOTaM stopped at inbox 403 with the SQL-only identity fixture.
No live Telegram delivery, browser UAT, or production changes.

VP-AI-05 follow-up from 95101e9f7, migration 20270129000039.
D:/wt/vp-ai-deno-cache/vp-ai-00-AVQbt3 reproduced a stale staff reply claim
after unlink and reassignment of the Telegram address to a different player.
M1R223 in the same directory passed --journey-help-http with suppression,
no retry, and the active private journey delivery path. replyWorker_test.ts
passed 6/6 after two missing protect_content checks failed before the fix.
Claim-time validation cannot withdraw an already dispatched message. A ticket
with a revoked journey requires closure and fresh intake for new private work.
Local evidence only. No production migration or Telegram traffic.

VP-AI-05 migration 20270129000040 from cd53b7623. Local PG17/PostgREST,
intercepted Telegram, --journey-help-http. Evidence under D:/wt/vp-ai-deno-cache:
vp-ai-00-CEuoqE reproduced mixed journey transcripts. vp-ai-00-2c8Y2l
passed same-binding append, invalid replay without closure, distinct transcripts
after relink, suppression of stale staff claim and successful new claim.
Fresh consent on a different binding now closes the previous journey ticket
with closed_for_relink, without inventing a staff action. The existing digest
counts closures, including these, so do not use that count as resolved cases.
In-flight staff sends require retrying consent after delivery settles. No live UAT.

VP-AI-05 / Owner reporting, migration 20270129000041 from a15c71b00.
--booking-owner-http now creates synthetic revision 3. PG17/PostgREST and
intercepted grammY evidence D:/wt/vp-ai-deno-cache/vp-ai-00-4L2Oc6.
Authenticated web RPC and Telegram claim agree on one relink closure.
Prior revision 2 unchanged, newly generated empty day returns [], feedback
unchanged. Earlier DSpGoz stopped on obsolete revision 2 receipt expectation.
OwnerSupportDay.test.tsx 6 passed, ownerRuntime_test.ts 1 passed,
tsconfig.assistant-owner.json --noEmit passed. No device or live delivery UAT.

VP-AI-05 standalone /book quote cancellation from 68ed3d297, migration 20270129000042.
Local PG17 --journey under D:/wt/vp-ai-deno-cache/vp-ai-00-q4IFRx:
observed blocking in both cancel/confirm orders, immutable winning receipts,
capacity reconciliation, wrong chat and bundle guard. Real bundle table with
minimal synthetic FK parents. --journey-http vp-ai-00-mOdNxS used local PostgREST,
intercepted Telegram callbacks, stale confirm after cancel, /journey recovery,
new independent quote and inventory reconciliation. Deno booking_test.ts and
journey_test.ts passed, localJourney.ts type checked. No live Telegram UAT.
Cancellation applies to pending standalone quotes only. Does not reverse
confirmed services, release paid inventory, refund money or cancel a bundle.

VP-AI-05 bundle confirmation scope, migration 20270129000043 from 48040b789.
Local PG17 evidence D:/wt/vp-ai-deno-cache/vp-ai-00-*:
YZps3r reproduced stale standalone confirmation after grouping. --reentry
cAJyw6 checked role grants, register/reentry/journey guards, partial and
completed replay, and observed a second backend blocked on concurrent
assembly. After commit it returned BUNDLED without creating a registration.
--food-http 5ouYLD intercepted the old Telegram food callback via PostgREST
and verified the bundle link and one combined confirmation. --journey
yLjpfE rechecked the shared concurrency helper with the isolated journey
fixture through migration 42. Deno booking, bundle, menu and registration
tests 8/8. Synthetic guest writer and function-only reentry fixture remain.
No production catalog verification, real Telegram or live transaction.

VP-AI-05 / pending bundle cancellation from c88b5a399. Migration 20270129000044.
Local PG17 --reentry vp-ai-00-qnHdqT observed cancel holding the journey
lock while confirm waited. Stale registration and room actions could not
write. A partially confirmed bundle returned its original receipt.
--food-http vp-ai-00-MwtqrQ checked /bundle recovery buttons, cancellation,
old confirmations, /food and /journey status, zero reserved and immediate
replacement quote/confirmation. OUL6n7 lacked migration 26 in this fixture.
Evidence under D:/wt/vp-ai-deno-cache. Intercepted Telegram, synthetic guest
writer and isolated Cashier reentry function. Deno bundle/menu tests 4/4.
No refund, post-confirmation cancellation, real messaging or production DDL.

VP-AI-05 player-reported flight ETA from 634e3b012, migration 20270129000045.
Use /arrival <ride-order-uuid> VN123 2027-01-18T15:45+07:00 in private
chat on a future confirmed ride. Confirm sharing within five minutes.
A new prompt supersedes older buttons. The latest confirmed arrival stays
visible to the owner under the ride inventory until another is confirmed.
The route is the booked ride label. No automatic pickup change or partner feed.
D:/wt/vp-ai-deno-cache/vp-ai-00-giiQOC --journey-http PG17 and PostgREST,
synthetic owner JWT, intercepted Telegram: invalid date and missing offset,
wrong actor/club, stale confirmation, updated ETA, two callbacks, owner
readback, revocation and unchanged inventory. yU7lUn --journey covered
inventory races. Earlier 5UGqN0 fixture tried to restore multiple links,
fixed by moving unlink assertions after the ETA checks. Deno journey, booking,
bundle 3/3 and localJourney type check. OwnerSupportDayInventory 4/4,
tsconfig.assistant-owner --noEmit. Pending staff delegation, retention
and removal for flight data, real device UAT and release review.

VP-AI-05 flight sharing withdrawal from 86afc52a8, migration 20270129000046.
Private /arrival <ride-order-uuid> clear prompts for confirmation. The active
binding can remove arrival drafts and confirmed flight details for that ride.
A withdrawal marker retains journey/ride/request IDs and time to prevent
replays. Does not delete Telegram messages, backups or reservation records.
Local D:/wt/vp-ai-deno-cache/vp-ai-00-wMhNv3 --journey tested both lock
orders for concurrent confirm/withdraw, expiry, role scope and reshare.
--journey-http mIoPcX used synthetic PostgREST owner JWT, restarted bot and
intercepted Telegram to verify changed prompt rejection, double-click and
owner list refresh. K4dZe2 initially failed a menu-only fixture prerequisite
on restart. No live dispatch or production migration. Automatic expiry of
stored drafts and data handling after unlink still require separate work.

VP-AI-05 / unlink privacy from 3aafe0454. Migration 20270129000047 removes
arrival payloads on revocation and filters already revoked bindings from
refreshed lists. Does not erase historical backups, Telegram messages, old
unlinked rows from before migration or reservations. Ship before enabling
the new unlink notice. The database worker removes at most 500 unconfirmed
drafts aged five minutes per call. Confirmed data has no timer here.
Local PG17 --journey evidence under D:/wt/vp-ai-deno-cache: vp-ai-00-c7w8Sn
reproduced old arrival visibility. Q6E4LR used a single expression for cleanup
and readback; separate statements in FT5CIn verified cleanup, re-run, live
draft, permissions, foreign unlink denial and reservation conservation in
both concurrent unlink/confirm orders. TelegramLink.test.tsx passed and
tsconfig.assistant-link --noEmit passed. No browser or physical device UAT.
20270129000048 is separately gated pg_cron activation, not applied or runtime
tested. Local PG17 has no pg_cron. Verify job catalog, role, command and three
successful ticks after approval. No release or real notifications.

VP-AI-05 / individual confirmed service cancellation, from b0cb887e5.
Migrations 20270129000049 and 50 belong together. Private /cancelservice
<order UUID> previews one confirmed room (all nights) or ride. The player
confirms a request only. The owner checks policy and absence of financial
obligations manually, records a clearance reference and approves or declines.
The server checks role, club, binding, future slots and stock. It does not
independently verify the external reference. No auto-approval or refunds.
One terminal decision per service; disputed decisions require staff review.
Original receipts and booking snapshots are retained. Active amounts in
Telegram concern rooms/rides only. Owner cancellation KPI still pending.
Local D:/wt/vp-ai-deno-cache evidence: vp-ai-00-4F9YGF --journey PG17
concurrent double request/approval, inventory drift rollback, declined order,
two nights restored once, unchanged ride. Tns1SJ had a test SQL delimiter error.
--food-http uZcbdW synthetic owner JWT and guest writer, intercepted Telegram:
tampered prompt rejected, duplicate click, owner queue/decision via PostgREST,
room released, food retained after restart. 903lKS identified missing F&B
amount on combined receipt. Deno booking/bundle/journey 4/4 including six
locales. OwnerSupportDayInventory.test.tsx 5/5 and assistant-owner typecheck.
No live Telegram, production catalog, device UAT or financial reconciliation.

### VP-AI-05 | Owner cancellation reporting (base a62d2559f, migration 51)
- Local PostgreSQL 17 + PostgREST, synthetic JWT and intercepted grammY, run-local.mjs --booking-owner-http. Runs D:/wt/vp-ai-deno-cache/vp-ai-00-ywReRL and vp-ai-00-mi5dny. Final run passed including second club exclusion and missing receipt suppression.
- Revision 4 retains prior snapshots and booking attribution. Checked opening queue, requests, approvals, declines, closing queue at 06:00, released room nights and rides. Private Telegram reports aggregates only.
- OwnerSupportDay Vitest 7 passed, assistant-owner typecheck passed, Deno ownerRuntime 1 passed and localOwnerHttp checked. No production, real delivery, device UAT or independent financial clearance verification.

### VP-AI-05 | Keep partial bookings (base 2e4489b03, migration 52)
- /tripkeep records an explicit choice against the original partial receipt without retrying, cancelling or opening a case. /triphelp remains separately available. Five-minute confirmation window.
- run-local.mjs --journey-help-http passed at D:/wt/vp-ai-deno-cache/vp-ai-00-LMrHok after including arrivals migration 45 required by 49. PG17, local PostgREST, synthetic credentials, intercepted grammY. Checked wrong club/chat, expiry, pending cancellation, grants, concurrent clicks producing one decision, subsequent help and staff reply after restart.
- Deno journeyHelp_test.ts passed and localJourneyHelp.ts typechecked. No live delivery, production DB, device or six-language UAT. Bundle-specific keep path still needs runtime coverage.

### VP-AI-05 | Combined keep recovery (base a77d7629c, migration 53)
- run-local.mjs --keep-bundle-http, local PG17 and PostgREST, intercepted grammY. D:/wt/vp-ai-deno-cache/vp-ai-00-jd39wM verified the initial choice. Final run vp-ai-00-EubNzy verified the saved choice via /bundle and /journey in a new bot process, keeping /triphelp available.
- Seat at event A, pending registration at event B and a 40000 VND meal, ride capacity lost after preview. Verified premature choice rejected, partial bundle vs service needing review, replay, unchanged receipt, one registration at B, one F&B order, one choice, zero reserved inventory.
- Five Deno tests passed across booking, bundle, journey and journeyHelp. localFood typechecked. Synthetic F&B guest writer, no live delivery, no production or device UAT. Pending cancellation suppression in the new display still needs a dedicated integration case.

### VP-AI-05 | Keep prompt eligibility (base 7b6feb1a0, migration 54)
- PG17 + PostgREST and intercepted grammY. --journey-help-http (D:/wt/vp-ai-deno-cache/vp-ai-00-RLUtiT) checked service-only preview, wrong bot/chat/club, expired command, post-decline access and concurrent keep.
- --keep-bundle-http (vp-ai-00-FqXnlM) checked duplicate command after restart and a separate live room plus unavailable ride. Opened keep before requesting cancellation. Verified pending receipt, no new keep keyboard, old callback rejected, one room still reserved, REQUESTED persisted and no keep decision for that journey.
- Deno localFood and localJourneyHelp typechecked, journeyHelp_test passed. Local synthetic data only. No production migration, live Telegram, device UAT or financial release.

### VP-AI-05 | Owner pickup manifest (base 80fca1215, migration 55)
- run-local.mjs --journey, PG17 D:/wt/vp-ai-deno-cache/vp-ai-00-HJvwgU. Confirmed scoped owner read, denied other owner and club, hidden drafts, latest ETA, pending retains slot, approval removes ride, unlink keeps reserved order without flight. Existing journey races passed.
- Inventory Vitest 5 passed including two orders with one ETA, pending label, wrong-club rejection and stale data clearing. tsconfig.assistant-owner passed. Manual refresh only, owner access only. No device UAT, production migration, partner flight API or live notifications.

### VP-AI-05 | Paid kitchen ticket relocation alerts (base d82503df1, migration 56)
- Local PG17 run-local.mjs default D:/wt/vp-ai-deno-cache/vp-ai-00-MJeY4R. Verified current paid order, wrong actor, absent order, stale seat after move, pending and shipped exclusions, one original order. Synthetic downstream guest writer and role helpers. Positive access tested as owner, not a live F&B employee.
- Kitchen checks up to 100 paid bot orders in one scoped request on load and every 30s while visible. Returns status only. Manual verification remains required. Payment, creation and shipping paths unchanged.
- Vitest 11 passed (ServiceLocation, FnbKitchenDisplay.login, FnbQueueReadError). Rechecked 8 queue tests after adding manual fallback for failed reads, including forced refetch current to review to offline with an ordinary ticket alongside. tsconfig.assistant-food passed. No physical kiosk UAT, real timers/load benchmark or production changes.

### VP-AI-06 | Approval Center, automated channel posts (base 229462dfe, migration 57)
- No live VP-AI-06 references in lookup-live, no matching top-level storage entry. Local PG17 run-local.mjs --campaign, D:/wt/vp-ai-deno-cache/vp-ai-00-4SFHA0 and final vp-ai-00-kHN27R. Disposable marketing schema/scheduler based on generated types and source contracts. Archived migrations never executed. No production catalog verification.
- Non-manual draft preview limited to current club owner, different from creator. 15 minute decision window capped at requested schedule. Validated expired, changed and restored audience revision, changed text, changed time, unauthorized actor, refusal, compliance rollback, repeated approval, exact payload/claim/target and owner transfer. Manual fixture scheduling unaffected.
- CampaignReview Vitest 4 passed including foreign club and lost response. tsconfig.assistant-marketing passed. Deno helper test passed and dispatch index typechecked. No external sends or live adapter integration. No device UAT.
- CRITICAL rollout requires coordinated Web, DB and dispatch update. Before rollout verify production scheduler, grants, target timestamps, origin tagging, automated drafts already scheduled and in-flight sends. Drain old workers first. No permission for production operations. Scope is channel posts, not individual outreach. Remaining work includes independent manager delegation, review history UI, channel delivery/retry reconciliation and concurrent runtime coverage.

### VP-AI-06 | Owner campaign decisions (base 3e43212cf, migration 58)
- Local PG17 --campaign D:/wt/vp-ai-deno-cache/vp-ai-00-VvHfz7 with synthetic marketing dependencies. Checked rejection and approval after installing the trigger, blocked overwrite/deletion, later edits preserving original body, prior owner denied, current owner read, empty other club, 12 decisions across two pages, cross-club cursor denied. Preview-only rows excluded.
- CampaignReview Vitest 6 passed including paging, foreign response and late club switch. tsconfig.assistant-marketing passed. Shows historical decisions independently of channel delivery. Owner only. No production migration, real sends, physical device UAT or manager delegation in this change.

### VP-AI-06 | Explicit reviewer delegation (base ba7da64a8, migration 59)
- Local PG17 --campaign D:/wt/vp-ai-deno-cache/vp-ai-00-VXVXFs. Disposable membership and marketing dependencies, actual approval functions. Verified owner paths, explicit delegation required, no self-grant or own-post review, tenant isolation, stale revoke and preview rejection, new approval allowed, member removal, regrant does not revive dispatch, owner change ends grants. History remains owner-only.
- MarketingStaffManager and CampaignReview Vitest 8 passed, tsconfig.assistant-marketing passed. Confirm grants/revokes per club and clear open prompts on switch. No live marketing sends, production DB changes or device UAT. Outstanding real scheduler integration, simultaneous revocation/decision and in-flight provider handling.

### VP-AI-06 | Concurrent review and automated channel attempts (base 161e877b9, migration 60)
- Local PG17 --campaign, D:/wt/vp-ai-deno-cache/vp-ai-00-h0vNhi and final vp-ai-00-HNf66I. Intermediate Node start failed from memory pressure. Final run used --max-old-space-size=64 --max-semi-space-size=1 with isolated 16 MB shared buffers and 12 connections. Observed blocking in both reviewer/revoke orders, double approval, opposite decisions and competing initial and overflow attempts. Verified new claim cannot repeat a send after missing receipt. Disposable marketing dependencies only.
- Deno approval_test.ts 2 passed with intercepted fetch (text/photo/album/Facebook under lost connection, 503, missing receipt, successful text/page IDs); deno check --no-lock index.ts passed. No live adapter calls. Manual adapter retry defaults retained.
- Atomic reservation means at most one automated external attempt per post/channel plus one separately gated Telegram overflow message. A reservation does not prove delivery. Unknown outcomes require reconciliation. In-flight requests cannot be recalled. No automatic release after timeout. Still need owner reconciliation UI and end-to-end worker tests. Coordinate Edge and migration before enabling.

### VP-AI-06 | Owner delivery reconciliation (base 01b07317a, migration 61)
- PG17 --campaign D:/wt/vp-ai-deno-cache/vp-ai-00-TdIYYk with synthetic marketing dependencies. Confirmed grace period, follow-up cutoff, real overlapping conflicting decisions, same decision replay, late receipt alongside finding, denied staff access and unchanged reservation.
- Owner UI separates queue from reviewed history and reports a late sent receipt that disagrees with the owner's observation. CampaignReviewDelivery Vitest 3 passed and tsconfig.assistant-marketing passed. No send or status rewrite from review.
- Five minutes after the latest attempt is a chosen review delay, not evidence of provider failure. Evidence is an owner-entered reference, not verified against an external service. No live sends, real device UAT or production migration.

### VP-AI-06 | Internal dealer /shifts (base 917fbb72f, migration 62)
- Dedicated private internal bot only, VP_STAFF_SHIFTS_ENABLED defaults off and also needs VP_OWNER_ENABLED. Exact customer bot binding, current linked actor, approved club and one active non-deleted dealer. Latest published run per club work date, seven dates in club timezone and prior-day unclosed shifts whose scheduled end is still ahead. Status comes from the assignment. No check-in, payroll, dealer rotation or schedule writes. Audit records assignment IDs and suppresses duplicate commands. A read audit is not delivery proof.
- --staff-http local PG17/PostgREST, synthetic schedule tables and intercepted grammY, D:/wt/vp-ai-deno-cache/vp-ai-00-AegAmV. Verified scope, draft/older run exclusion, inactive and relink handling, concurrent webhook replay, group suppression, club-local times, owner subscription and tick regression. Fixed fixture variable collision and time basis (inherited schedule fixture changes club timezone). Deno ownerRuntime_test passed and ownerMain/localOwnerHttp typechecked.
- Vietnamese replies only. If Telegram drops a reply the dealer may issue a fresh command. No real bot registration, production migration, live schedules or UAT.

### VP-AI-06 / L2 shift proposals (base 6032f95f3, migration 20270129000063)
- Isolated PostgreSQL 17, run-local.mjs --shift-proposals, D:/wt/vp-ai-deno-cache/vp-ai-00-m42Ie5. Synthetic roles and schedule tables. Verified overnight template, owner read, two revisions, denied dealer and wrong club, invalid time, duplicate assignment, request replay/conflict, stale revision, published schedule refusal and unchanged operational schedules.
- Vitest ShiftProposal.test.tsx 2 passed with mocked transport including double submit and lost response. TypeScript tsconfig.assistant-shifts.json --noEmit exit 0 (D:/wt/vp-ai-deno-cache/shift63-check.txt).
- Planner draft plus manual adjustments only. No L4 approval/publication, outbound delivery, real browser UAT or production verification.

### VP-AI-06 / manager review (base 76962122d, migration 20270129000064)
- run-local.mjs --shift-proposals passed in isolated PG17 D:/wt/vp-ai-deno-cache/vp-ai-00-tWfuGT with synthetic schedule and role dependencies. Approval replay, conflicting decision, stale proposal, self and planner denial, rejection, preserved schedule checked.
- ShiftProposal.test.tsx 3 passed (mock RPC, double review click), tsconfig.assistant-shifts.json --noEmit exit 0. Decision only. Publication, concurrent manager sessions, browser UAT and live delivery unverified.

### VP-AI-06 / competing reviewers (base 822377e83)
- PostgreSQL 17 run-local.mjs --shift-proposals exit 0, D:/wt/vp-ai-deno-cache/vp-ai-00-17Qr0G. Two actual psql connections using fixture identities and role functions. Admin eligible before owner approval, concurrent rejection hit lock timeout, retry after commit refused and only approval persisted for revision 4.
- No operational publication tested. Archived save_shift_run supersedes same-day drafts. Protect unrelated drafts before integrating and verify deployed RPC contract separately.

### VP-AI-06 / L4 publication RPC (base 47599dc90, migration 20270129000065)
- Isolated PG17 run-local.mjs --shift-proposals exit 0, D:/wt/vp-ai-deno-cache/vp-ai-00-moIfMg. Synthetic manual save/publish implementations and role tables. Preserved draft, stale revision refusal, inactive template, rollback of one-minute divergence and replay of one receipt passed.
- Requires same authenticated reviewing manager, current revision and downstream manual RPC authorization. NOWAIT table locks protect legacy writers during publication and can contend across clubs. Measure impact and verify live RPC catalog/permissions before release. No UI binding, outbound notifications, production apply or browser UAT in this step.

### VP-AI-06 / publication UI and recovery (base 5661cccca, migration 20270129000066)
- Isolated PostgreSQL 17 --shift-proposals initially failed receipt equality. UTC reader fix passed D:/wt/vp-ai-deno-cache/vp-ai-00-4M541l including publication eligibility and receipt recovery. Synthetic manual RPCs and roles.
- ShiftProposal.test.tsx 5 passed with mocked transport including cancel, double click, receipt after lost response and planner refresh. tsconfig.assistant-shifts.json --noEmit exit 0. Real browser, multi-club lock impact, production contracts and delivery remain unverified.

### VP-AI-06 / concurrent schedules by club (base 5d5c429f1, migration 20270129000067)
- Pre-fix PG17 vp-ai-00-XSBZ2s reproduced lock_not_available on dealer_schedule_runs with a different club writing. Interrupted observation sk5UTK excluded. Expanded two-way run-local.mjs --shift-proposals exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-ieTz0i.
- Separate psql transactions: manual draft held versus publication and publication held versus manual insert. Other club succeeds both ways. Same club fails fast even across dates by design to protect overnight shifts. Existing same-day draft, receipt recovery, reviewer race and rollback assertions passed.
- Synthetic schedule RPCs and roles. New triggers on both operational tables require CRITICAL review, catalog and load checks. Publication requires READ COMMITTED. No production or real notification test.

### VP-AI-07 / language quality in Owner support snapshots (base e5ad6be50)
- Migration 20270129000068, isolated PG17 --owner exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-mNA5UI. Confirmed event IDs, answer/offer split, resolution, 2500ms median, exclusion of other club and cutoff. Trigger follows activity capture. Prior snapshots unchanged.
- OwnerSupportDay.test.tsx 8 passed including unrated answer. tsconfig.assistant-owner.json --noEmit exit 0. Mocked UI transport, no live browser or Telegram. Median measures queue to accepted send only. This measures customer feedback by reply locale, not answer accuracy, model cost or inference latency.

### VP-AI-07 / FAQ review candidates (base 90dda1e72)
- Migration 20270129000069, isolated PG17 --schedule exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-3qDvlH. Confirmed late feedback attributed to original cited revision, duplicate citation deduplication, cutoff, and daily schedule regression. New snapshots only.
- OwnerSupportDay.test.tsx 10 passed including overlapping citations and invalid source denial. tsconfig.assistant-owner.json --noEmit exit 0. Mock UI and synthetic DB. Negative feedback is a review suggestion only. No automatic changes, human verdict, live delivery or browser UAT.

### VP-AI-07 / human source verdict (base 11fd006cd)
- Migration 20270129000070, isolated PG17 --owner exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-OSPBHi. Owner reads original revision, decision retry, conflicting decision refused, offer and staff denied, unchanged daily report.
- OwnerSupportDay.test.tsx 11 passed after scoping source-list assertion to exclude new dropdown. Lost response recovered via read. tsconfig.assistant-owner.json --noEmit exit 0. Synthetic DB and mock transport only. Verdict covers content of cited sources per answer. No original customer question stored or relevance score inferred. No production apply.

### VP-AI-07 / model cost controls (base 6a212ad89)
- Migrations 20270129000071/72. PG17 isolated --cost exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-3zGqJk. Synthetic integer USD millionths. Tested missing and stale caps, department and club ceilings, scope, duplicate reservation, unknown spend vs zero, immutable settlement, excess cost capture and request IDs.
- Monthly caps recur, changes effective immediately. Business day starts 06:00 club time. Actual fees may exceed estimates and then block further spend. Unknown fees retain reservation for the original month. Live report through selected date uses current settlement state. No provider connection, UI, live billing, parallel load or provider reconciliation verified.

### VP-AI-07 / owner cost and cap UI (base 221cf2701)
- Scoped Vitest OwnerSupportDay and OwnerSupportDayCosts 14 passed, tsconfig.assistant-owner.json --noEmit exit 0. Fixed duplicate React key exposed by old club-switch regression. Includes held vs unknown, large integer totals, repeated request IDs, departmental revision and read after uncertain save.
- Mock RPCs only, USD millionths. Current recurring cap distinct from historical monthly figures. Browser UAT, model adapter, live billing and real cap changes outstanding.

### VP-AI-07 / metered local FAQ selection (base 96d618c31)
- Deno cached frozen tests: budgetSelector, localSelector and publicKnowledge 17 passed. Two grammY suites initially lacked env permission, then serverWebhook and webhook 7 passed with --allow-env. customerRuntime.ts checked via deno test --no-run --cached-only --frozen.
- Optional server localTariff only, no default rates, no activation. Deterministic club/update ID, hold before loopback inference, verify model and token totals, round configured USD nanos per token up once to millionths. Uncertain outcomes retain hold. This is internal cost allocation, not provider invoice reconciliation. Mock transports, no live model/Telegram or combined PostgREST verification.

### VP-AI-07 / cost transport and contention (base c41992f7d)
- Deno localCost.ts checked with test --no-run --cached-only --frozen. run-local.mjs --cost-http exit 0, PG17 + PostgREST on loopback, D:/wt/vp-ai-deno-cache/vp-ai-00-Kl06ax.
- Synthetic authenticated owner set both caps to 100 micro-USD. Two concurrent selector requests each seeking 100 produced one inference. Replay and 91 denied after 10 settled. A missing usage receipt kept 90 held. Owner HTTP report matched SQL totals and two distinct IDs. Real transport, synthetic identities and stub inference. No external traffic, live billing or production coverage.

### VP-AI-07 / staff effort measurement (base 74345beef)
- Migration 20270129000073, isolated PostgreSQL 17 --work exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-GFFZhS. Owner-only manual measurements. Tested scope, dates, wrong kind/locale/complexity, missing reference, replay and conflicting correction. Median 75.5 less handling 60 and rework 40 preserves -24.5 seconds.
- Separate live estimate scoped to closed handoff case IDs in an explicit snapshot revision, excluding relinks. Owner must attest prior no-AI samples and all active work. No inferred wait time. No AI-only case coverage, UI, production apply or real baseline yet.

### VP-AI-07 / owner effort controls (base 0c936c083)
- OwnerSupportDay and OwnerSupportDayWork Vitest 14 passed. tsconfig.assistant-owner.json --noEmit exit 0. Checked negative result, reference changes, rejecting totals that omit rework, missing baseline and same-source retry after lost save.
- Mock transport only. Default period 30 preceding days, editable. Manual samples require an original UUID. Covers closed staff handoffs only, not AI-only cases. No production changes, browser UAT or real measurements.

### VP-AI-07 / customer-confirmed FAQ effort (base 9d8344f44)
- Migration 20270129000074. PG17 isolated --work exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-Pw6hFP. Four positive confirmations, excluded two overlapping votes and one later handoff. One verified case required explicit handling and rework. Median 75.5 minus 0 and 5 yielded 70.5 seconds. Old snapshot unchanged.
- Vitest OwnerSupportDay and OwnerSupportDayWork 15 passed, tsconfig.assistant-owner.json --noEmit exit 0. Synthetic DB and mock UI. New snapshots only, single-source confirmed replies grouped by distinct non-overlapping resolution windows per peer. Conservative estimate subset, not a complete intent or reopened-case classifier. No live data or production deployment.

### VP-AI-07 / survey invitation receipts (base 549f40aa2)
- Deploy migration 75 before updated worker, then 76 for new snapshots. --http PG17/PostgREST vp-ai-00-ntNqI7 verified two-club worker invitation attribution with synthetic Telegram. --owner vp-ai-00-kPCTPp verified prior queue day, late votes, independent resolution/rating, legacy exclusion. Both exit 0 under D:/wt/vp-ai-deno-cache.
- Deno replyWorker 6 passed. OwnerSupportDay Vitest 13 passed, tsconfig.assistant-owner.json --noEmit exit 0 after explicit props. Per accepted invitation through cutoff, not distinct customers or cases. No production deployment or browser UAT.

### VP-AI-07 / elapsed handoff times (base 21302de4d)
- Migration 20270129000077. PG17 isolated --owner D:/wt/vp-ai-deno-cache/vp-ai-00-uHhGIc exit 0. First take despite subsequent return, prior-day case closed after 26 hours, accepted receipt at 61s, cutoff exclusion. Relinks use the snapshot exclusion list; fixture lacks the separate relink trigger.
- OwnerSupportDay Vitest 14 passed and tsconfig.assistant-owner.json --noEmit exit 0. Shows elapsed medians with source IDs and measured coverage. Opened cohort for pickup/first staff receipt, closed cohort for closure. No service-hours SLA, real customer delivery or browser UAT proven.

### VP-AI-07 / first staff response SLA (base b369fea36)
- Migration 20270129000078. --sla isolated PostgreSQL 17 D:/wt/vp-ai-deno-cache/vp-ai-00-9CKALq exit 0. Tested Friday overnight to Monday, exact closing boundary, policy version at intake, missing policy, single route, wrong club and accepted reply exclusion.
- OwnerSupportDay Vitest 15 passed and tsconfig.assistant-owner.json --noEmit exit 0. On-demand queue reports current pending/late by department and unknown separately. Mock UI. Policy and routing RPCs only, no configuration UI yet. Single weekly time window per department, equal endpoints mean 24 hours, minimum one hour, no holiday exceptions. No live alert delivery or production verification.

### VP-AI-07 / owner calendar and SLA routing (base c32670796)
- Migration 20270129000079. PostgreSQL 17 isolated --sla exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-zO2hcT. Original policy still eligible after disable, accepted response prevents new route, successful route removes alternatives. No real notifications.
- OwnerSupportDay + OwnerSupportDayQueue Vitest 17 passed after scoping the existing review selector by accessible label. tsconfig.assistant-owner.json --noEmit exit 0. Tested mocked overnight policy conflict and route race refresh. SLA routing changes department accounting only, not assigned staff. Single weekly window, no holiday calendar, browser UAT or production deployment.

### VP-AI-07 / tournament and payment matrix (base 1c7b238a3)
- PostgreSQL 17 run-local.mjs --reentry exit 0 D:/wt/vp-ai-deno-cache/vp-ai-00-vq8hzs. Earlier default run vp-ai-00-TDnFnz before adding ticket negatives. Two synthetic clubs, restart, disposable Cashier baseline, Floor reader and function-only re-entry setup. No production catalog guards, Telegram delivery, device UAT or live money tested.
- Case IDs below identify assertions within shared scenarios. Added ten isolated proof mutations and five ticket negatives. Other IDs map existing assertions. Each mutation rolls back and verifies that the original seat becomes current again. This does not certify the full 500-case release gate.
- current-seat.pg17.sql T181 missing payment evidence, T182 partial 400000/1000000, T183 refund suppresses remainder, T184 fully paid pending waiting seat, T185 confirmed current seat.
- Same file T186 closed session, T187 inactive seat, T188 cancelled receipt, T189 entry seat drift, T190 tournament table number drift, T191 missing destination session, T192 stale receipt code, T193 stack as string, T194 oversized stack, T195 missing logical destination. Both web and Telegram SQL readers must preserve confirmation but omit table and seat.
- registration.pg17.sql T196 browser grant denial, T197 wrong club, T198 quote amount and retry, T199 wrong peer, T200 no early write, T201 changed fee, T202 expired quote, T203 confirmation replay, T204 pending count and rake conservation, T205 revoked retry.
- reentry.pg17.sql T206 active entry denied, T207 re-entry quote distinct from initial entry, T208 registration closed, T209 changed source entry, T210 ambiguous bundle, T211 preview, T212 standalone after grouping, T213 bundle replay, T214 full-price receipt, T215 inventory and rake conservation.
- current-seat.pg17.sql T216 cancelled entry reference, T217 private ticket binding, T218 missing proof, T219 Floor tuple, T220 other club operator, T221 player denied Floor authority, T222 moved seat, T223 owner cannot read player registration, T224 closed session suppression, T225 revoked link, T226 future ticket timestamp, T227 malformed reference, T228 absent reference, T229 missing timestamp, T230 wrong binding ID.

### T231–T270 room and ride coverage
Local PG17 synthetic fixtures, --journey and --reentry. These IDs map assertions including existing coverage, not 40 independent end-to-end sessions. No supplier, live payment or Telegram delivery.
- journey.pg17.sql T231 foreign slot, T232 menu scope, T233 quote, T234 preview read, T235 wrong chat, T236 ride, T237 recovery, T238 partial result, T239 sold out, T240 capacity, T241 repriced room, T242 read stability, T243 expiry.
- Added T244 duplicate night, T245 null slot, T246 empty selection, T247 future timestamp, T248 before link, T249 departed ride, T250 inconsistent start time, T251 missing middle night, T252 renamed room with missing night. T252 failed before migration 80. Mixed labels require inventory correction even on adjacent nights. bundle.pg17.sql also checks migration 81 on an old split quote, zero confirmed amount, no reservation and stable replay.
- arrival.pg17.sql T253 scope, T254 draft, T255 draft hidden, T256 cross-club manifest, T257 confirm, T258 stale, T259 prior retained, T260 update, T261 latest, T262 manifest ETA, T263 pending pickup, T264 cancelled pickup.
- journey-race.mjs T265 withdrawal vs approval, T266 inventory drift and decline, T267 competing cancellations retain ride and release nights once, T268 unlink vs arrival, T269 cancel vs confirm and bundle guard, T270 last ride and two nights sold once with replay. Race fixture uses standalone confirmation. The upgraded internal confirmation is exercised separately in --reentry.

### T271–T300 F&B
PG17 local --reentry, current-seat.pg17.sql with synthetic guest writer and owner acting as authorized staff. Evidence directory vp-ai-00-NyMhbP. These cases share a scenario. The HTTP-only fixture exits before the SQL order checks. Live kitchen, actual F&B role and physical delivery remain unverified here.
- Existing assertions T271 missing Floor proof, T272 menu scope, T273 quote scope, T274 price change, T275 expiry, T276 receipt, T277 duplicate, T278 player status, T279 staff location without total, T280 wrong staff, T281 pending excluded from kitchen, T282 paid kitchen location, T283 unauthorized kitchen.
- T284 guest ordering disabled, T285 confirmation after move, T286 menu after move, T287 staff stale seat, T288 player stale seat, T289 kitchen review, T290 shipped excluded from kitchen, T291 shipped status without location, T292 unlink.
- Added T293–T300 independently roll back mutations to one pending order. Both staff and customer must receive review without table or seat. T293 changed seat, T294 changed table, T295 changed QR reference, T296 revoked QR, T297 inactive QR, T298 missing seat, T299 missing table, T300 missing QR reference.

### T301–T350 support access
Local PostgreSQL 17 --owner, vp-ai-00-w3lV4D, tenant-access.pg17.sql. Synthetic identities, rolled back. No production role or live JWT verification.
- T301–340 in groups of four per table in SQL array order. First check RLS enabled, then denied table and column grants for anon, authenticated and service_role respectively. These are catalog checks.
- T341–346 owner B denied A report, inbox, agent revocation, case assignment, messages and claiming A ticket under B. T347–348 cashier with inbox access denied self-grant and owner report. T349–350 owner A denied B inbox and report.
- Additional ownership transition after staff take. Former owner loses report, previous delegation loses messages, new owner can read report. Owning both clubs must not mix their inboxes.

### T351–T390 journey recovery
Run node tests/assistant/run-local.mjs --recovery with local PG17. Evidence vp-ai-00-Y8NaBk, all 40 cases passed. Uses the journey portion of 43 plus 80 and 81 in the isolated inventory fixture. No external supplier, network proxy, payment or Telegram.
- T351–358 ride, T359–366 one night, T367–374 two nights, T375–382 one night and ride, T383–390 two nights and ride. Each case creates fresh inventory and a fresh quote.
- In each group, first four confirm first and last four cancel first. In order, client exits before commit, committed response discarded, concurrent duplicate, concurrent opposite action. Concurrent cases check pg_blocking_pids before releasing the first transaction. Disconnect checks pending status and zero reservations before retry.
- Every case verifies final status, identical replay, journey ID and each stock count. Confirmations also match order IDs, contents and total against the quote and fixture prices.

### T391–T430 owner reconciliation evidence (partial acceptance)
PG17 --owner vp-ai-00-3e4pqd. owner-boundaries.pg17.sql checks five synthetic windows with eight assertions each. T391–398 Vietnam, T399–406 Nepal, T407–414 Kiritimati, T415–422 New York spring, T423–430 New York fall. Per window check UTC endpoints, unique private peers, answer cutoff, language latency and resolution, invitations by sent time, CSAT by vote time, next day attribution and immutable report after late data.
- --cost vp-ai-00-EpTmj8 checks caps, overrun, per-request sources, settled sum, released holds, prior day and next month.
- --registration-digest vp-ai-00-4GJu3f verifies one player with two registrations, bot reentry, exact movement ID, excluded late payment, booking source IDs and prior snapshot preservation.
- Open acceptance items include group post versus private recipient reporting, V1/V2 interoperability and explicit correction revisions. Boundary assertion count alone does not close this group.

### Owner CS support correction revisions
Migration 82 and OwnerSupportDay. PG17 --registration-digest vp-ai-00-jziUhz passes owner-only correction and history, original interval despite timezone change, late event attribution, old snapshot preservation, optimistic conflict and request replay. The daily delivery unique index blocks a second automatic claim even after an unknown delivery. Check for multiple existing delivery revisions per club/day before apply. Stop on conflicts and preserve delivery evidence. No production catalog inspected.
- Vitest OwnerSupportDay 16 passed, tsconfig.assistant-owner --noEmit passed. Local esbuild component bundle and mocked Chromium owner-ui.local.cjs passed 390/820/1440, evidence vp-owner-KcfwAr. Full Vite build deferred for low memory. No live Telegram or UAT.
- Support revisions are separate from financial Digest V1/V2. Full trigger stack, simultaneous correction race, group vs private attribution and financial interoperability still require verification.

### Owner Telegram evidence
Migration 83, OwnerSupportDay. PG17 --registration-digest vp-ai-00-UwhwdJ passed including correction and schedule dependencies. Synthetic marketing contract. One representative accepted reply per peer, private bot replies by accepted time and distinct sent Telegram marketing posts with provider reference. Group-only day has zero private peers. Unknown delivery, blank references, another club and Facebook excluded. Historical snapshots lacking this field remain unavailable. No inference about views, readership or outbound private campaign recipients.
- OwnerSupportDay 17 Vitest cases and scoped TypeScript passed. Isolated esbuild and mocked Chromium 390/820/1440 passed vp-owner-uQGAEa. No full app build, live schema verification, real dispatch or UAT. Verify marketing table contracts before deployment.

### Owner financial digest V2 read compatibility
Local synthetic V2 contract and existing V1 fixtures, 22 Vitest checks across OwnerDailyDigest.date, OwnerDailyDigestView.notices and ownerDailyDigestReadAdapter. Scoped tsconfig.assistant-owner passed. Uses stored amounts, separate fees, missing payroll, signed net F&B, revision and original timezone. Tests include wrong tenant/day, mismatched calculation version, incompatible timezone and invalid money states. No change to RPC or server generator. Hash fields checked for shape only. No historical migration replay. Production availability, live RPC artifact, full build and browser layout verification pending.

### T431–436 marketing preference contract
PG17 --crm vp-ai-00-XTmQkp. Independent default off, opt-in, withdrawal, stale decision, reconsent excludes the previous revision, unlink. TelegramLink mocked Vitest 2 passed and tsconfig.assistant-link passed. Migration 84 includes a private eligibility check for the future recipient claim transaction. No queue or sender connected yet. Actual concurrent withdrawal, browser verification, full build and live delivery remain open.

### Private Telegram campaign recipient ledger
Migration 85, PG17 --campaign vp-ai-00-85sGaC. Synthetic marketing tables, real review functions, separate owner preview and approval for a text-only post, exact-version consent recheck, suppressed withdrawal, repeated preview, one claim, failed/unknown and accepted replay, scoped history. No outbound transport. A sending attempt without a receipt stays pending reconciliation. Concurrent private claims vs withdrawal, sender integration, owner UI and reply attribution remain open. No live calls.

### Private Telegram sender
Customer runtime dispatchPrivateOne(batch) uses migration 85 claim and finish RPCs. Requires both global enabled and explicit privateCampaignsEnabled. Internal invocation only. Deno cached frozen privateSender_test.ts 9 passed, replyWorker_test.ts 6 passed, customerRuntime.ts checked via test --no-run. Mocked grammY and storage only. No scheduler, live Telegram, approval UI or reply attribution verified. A withdrawal after claim may still race an in-flight send.

### Private campaign approval UI
Campaign history exposes a separate preview for approved text-only Telegram posts when VITE_ASSISTANT_PRIVATE_BOT_IDS maps the club UUID to a numeric customer bot ID. Owner access is enforced by RPC. Displays body, proposed schedule and frozen audience count, requires explicit approval and reads recipient history in pages of 50. CampaignReview 8 Vitest passes and tsconfig.assistant-marketing passed. Local component bundle and mocked Chromium 390/820/1440 evidence vp-private-CrjMC5. No full build, integrated browser session, active scheduler, real dispatch or reply attribution verified.

### Private schedule polling
Migration 86. PG17 --campaign vp-ai-00-cT0uWT validates the half-open 24h send window, club bot, separate approval, withdrawal and queue exhaustion. Deno privateSender_test.ts 12 passed, customerRuntime.ts type checked. Dedicated worker calls runtime.runPrivateSchedule(signal) once after both flags are enabled. Abort stops polling. Storage failures propagate to the supervisor and must never trigger replay of a previous attempt. No live worker started. End-to-end provider delivery, multi-worker pacing and inbound response attribution remain unverified.

### Private campaign response attribution
Migration 87. PG17 --campaign vp-ai-00-qbWN2h verifies unique replies against accepted receipts, parent, chat, bot, club and owner scope. Webhook and serverWebhook Deno suites 8 passed. Marketing Vitest 8 passed, scoped TypeScript passed. Mock Chromium vp-private-lveWQX passed at 390, 820 and 1440 including expanded evidence and 50 recipient rows.
Direct text replies reaching the webhook attribution step only. Rates use all accepted recipients in the batch, not page size or audience size. No read tracking. Analytics failures do not stop support. Replies before receipt persistence, during outages or after unlink may be missed. No live provider, production or full app build verified.

### Private campaign daily cohort
Migration 88. PG17 --campaign vp-ai-00-RnQFd0 loads support migrations 13 and 14 with synthetic marketing records. Two accepted attempts for the same account across two batches produce one denominator. Direct responses join by attempt before the end-exclusive cutoff. Source references exclude customer identifiers. Scope is private campaign receipts, distinct from FAQ replies and channel posts.
OwnerSupportDay 18 Vitest cases, scoped TypeScript and mocked Chromium 390/820/1440 vp-owner-fpOX23 passed. Web support snapshot only. No live data, scheduled Telegram summary, full build or production verification.

### Owner Telegram morning reach
Migration 89 wraps the existing service-only owner claim. Counts come from the exact day and revision claimed. No recipient references forwarded. Deno ownerRuntime_test.ts 2 passed. Local PG17/PostgREST --booking-owner-http vp-ai-00-gCgqq1 passed revision 4 with synthetic campaign arrays, 3 sends, 2 unique accounts, 1 response and 50 percent, concurrent dispatch, restart and stored receipt. Telegram simulated. Campaign generation migration 88 tested separately, no live delivery.

### T437–445 explicit case continuation
Migrations 90–91. PG17 --crm vp-ai-00-3uJawf with reduced buffer settings after initdb memory failure. T437 wrong actor, T438 foreign club, T439 wrong predecessor, T440 no implicit link, T441 replay, T442 separate sharing, T443 preserved closure, T444 unlink, T445 synthetic 06:00 attribution checked by assertion. TelegramLink 3 and OwnerSupportDay 19 Vitest checks, scoped TypeScript passed. Only existing new tickets can be marked as continuing the most recently closed issue during a single active binding. Counted on confirmation day. No automatic classifier or transcript sharing. Browser layouts and live flow pending.

### T446–460 SLA and scoped transcript erasure
PG17 --sla vp-ai-00-MWwM7q adds T446 exact opening, T447 weekend close, T448 one second before close, T449 disabled rule, T450 route preserves assignee. PG17 --crm vp-ai-00-Oo8CEC followup.pg17.sql adds T451 active case, T452 queued, T453 sending, T454 foreign actor, T455 club, T456 binding, T457 closed case removal, T458 replay, T459 other case retained, T460 receipt and audit preserved. Assertions inside rolled-back scenarios.
Migration 92 deletes only selected closed ticket customer/staff message bodies on an active matching link. No Telegram deletion, account deletion or backup purge. Latest 20 eligible tickets listed. TelegramLink 4 Vitest tests and scoped TypeScript passed. Browser verification, full build and production approval remain pending.

### T461–500 public answer quality
Deno cached frozen quality_test.ts. T461–474 missing, stale, conflicting or invalid knowledge. T475–488 invalid model output, attempted extra actions, mutation isolation and outage. T489–500 privileged requests across six locales. Before fixes 13 failed. Blank questions now excluded, selected high-risk phrases route to staff instead of fuzzy model selection. Exact approved policy answers remain available. This language heuristic supplements server permissions and cannot recognize every paraphrase.
After fixes 143 tests passed across quality, publicKnowledge, conversation, localSelector, budgetSelector, webhook, serverWebhook and replyWorker. Calendar, services and support added 108 passes. Synthetic selectors and mocked delivery only. No live model quality evaluation or full product acceptance implied.

### VP-AI-07 disable during dispatch (revision containing this note, parent 1a72b5d60)
Local Deno frozen cached replyWorker_test.ts + ownerRuntime_test.ts and customerRuntime.ts typecheck. Reproduced customer dispatch failure before guard, then 10 passed. Mocked owner, FAQ and staff claims disable before Telegram transport. Null message receipt remains unknown without replay. Cannot recall sends already started.
Local Vitest FnbQueueReadError.test.tsx 9 passed including ordinary kitchen ticket visible without assistant RPC. Mocked hooks and transport only. Native Cashier, Dealer Swing, Tournament and complete F&B outage journeys still require isolated runtime evidence.

### VP-AI-07 daily return cohorts (revision containing this note, parent 80c478d7e)
Migration 93 captures one cohort per horizon. For report day D and H = 7, 30, 90, denominator = distinct actors whose earliest observed service was on D-H. Numerator = those with another observed service on D-H+1 through D inclusive. Each pair stores source entry/order references. Local wall clock cutoff 06:00. Empty cohort is undefined, missing snapshot field means unavailable.
Coverage limited to tournament_entries.checked_in_at and linked paid shipped assistant food orders without cancellation before cutoff. Other services, unlinked visits, historic coverage, population of check-in timestamps by each live path and production query cost remain unverified. No retroactive mutation.
PostgreSQL 17 --returns vp-ai-00-X5d4I4 passed, synthetic source tables with owner RPC, two clubs, same-day repeat, cutoff, immature customer, cross-service return and empty cohorts. OwnerSupportDay.test.tsx 20 passed with mocked RPC. Scoped tsc tsconfig.assistant-owner.json passed. No device UAT or deployment.

### VP-AI-07 owner Telegram return cohorts (parent 9def169ef)
Migration 94 aggregates the exact claimed revision into eligible/returned counts only. Same scope as migration 93. Deno ownerRuntime_test.ts 4 passed including unavailable, invalid, empty, zero and rounding. PostgreSQL 17 + PostgREST --booking-owner-http vp-ai-00-ZRppwl passed after correcting a test matching the label re-entry as a source reference. Revision 4 contains a check-in seven days earlier and a shipped meal on report day. Verified 1/1 and empty 90-day denominator, message length and no receipt UUIDs. Local synthetic data, mocked Telegram only.

### VP-AI-07 measured effort in the morning digest (parent 364995cfa)
Migration 95 shares the matched-median calculation with the owner report. Only reports with verified case coverage qualify. Snapshot at claim uses measured handling plus rework and distinct matched reference samples in the preceding 30 days, the existing web default. This is an estimate on eligible cases, not payroll or elapsed queue time. Late measurements may change later interactive calculations. The private delivery evidence preserves the original inputs. No historical sends are rewritten.
Deno ownerRuntime_test.ts 5 passed. Local PG17/PostgREST --booking-owner-http vp-ai-00-4RADqx passed. Confirmed one measured case, 60 and 91 seconds reference, excluded 900 seconds outside period, 60 handling + 40 rework, -24.5 seconds on owner RPC and mocked Telegram, receipt source IDs, denied private grants and non-owner report. No live Telegram or production changes.

### VP-AI-07 compare accepted effort against later samples (parent a689a6d4a)
Migration 96 reads the stored calculation for the current approved club owner and matching day/revision only when Telegram accepted the message. This is not proof of a read. PG17/PostgREST --booking-owner-http vp-ai-00-9CQ0wA verified a late sample changes the interactive value to -9s while the accepted calculation remains -24.5s. Wrong date/revision, unknown delivery and non-owner checked. Synthetic fixtures, mocked Telegram.
OwnerSupportDay and OwnerSupportDayWork 25 Vitest passes, scoped tsc passed. Local Chromium owner-ui.local.cjs with mock RPC at 390/820/1440 passed including receipt expansion and overflow. Screenshots D:/wt/vp-ai-deno-cache/vp-owner-yttq0E/effort-*.png. No physical device UAT or production deployment.

### VP-AI-07 bot-created F&B collections and reversals (parent 76a5c2ea7)
Migration 97 follows fnb_get_report in 20270128000304 for paid and cancellation recognition with a half-open business day. Uses cash VND quote, club, registration, linked actor, order and individual event IDs. Excludes comps. Both totals withheld for unresolved sources. Owner web only. Reversal is an accounting entry, not evidence of cash returned or incremental revenue. No coverage for assisted-only orders, rooms or rides yet.
Local PG17/PostgREST --booking-owner-http vp-ai-00-XNg3qc passed after aligning the fixture cutoff with club timezone. Synthetic order/event contract, not native cashier E2E. Tests include cross-day reversal, empty day, comp, other club receipt, duplicate receipt and price mismatch. OwnerSupportDay 25 Vitest passes, scoped owner tsc passed, Chromium mock RPC owner-ui.local.cjs 390/820/1440 passed including expanded receipts (vp-owner-he20dN). No real financial operations, device UAT or production deployment.

### VP-AI-07 native F&B collection and quote integrity (parent 0b8a2b9fb)
PG17 --food-native. Baseline vp-ai-00-WcnM7h reproduced native mark_paid repricing a 40000 VND quote to 42000. Migration 98 rejects changed totals or lines at the pending-to-paid transition of assistant-prefixed orders. vp-ai-00-QU4YQf and final vp-ai-00-QhV6U0 verified rejection rolls back stock, events, paid snapshots and line pricing. Equal total with changed quantity also rejected. Ordinary walk-in repriced normally. Matched 40000 sale and 40000 reversal against native report, tested unauthorized payment, payment/cancellation retries and inventory 10 to 6 to 10.
Loaded migration 304 unchanged on synthetic schema/roles and seeded orders, isolated transaction. Not full cashier deployment, live cash, concurrency or guest creation E2E. 10 F&B Vitest checks and scoped tsc passed. Staff must reconcile physical cash separately. CRITICAL Draft only.

### VP-AI-07 F&B lock ordering and isolated counter operations (parent 92e3b68ed)
PG17 --food-native vp-ai-00-UKYggH, then vp-ai-00-HlLx1s with isolation added. Two local psql sessions, observed blockers before commit in five cases. Owner and cashier payment attempts produced one paid receipt, one debit and original actor. Price edit first kept order pending. Payment first preserved 40000 after edit. Cancellation before payment produced no debit, payment before cancellation restored stock. Retried each and checked order, event counts, actor, line snapshot and stock.
A separate session held AccessExclusiveLock on links, quotes and owner support days throughout ordinary 35000 counter payment, report, cancellation and zero net report. Checked all three locks before and after. Migration 304 functions and migration 98 trigger, synthetic roles/orders. Does not cover the full application, physical collection, other AI tables, Dealer Swing or tournament downtime.

### VP-AI-07 Cashier and tournament registration during AI unavailability (parent 3ebf44567)
PG17 --food-native vp-ai-00-7hgKZk. Held AccessExclusiveLock on all 21 public assistant tables installed in this fixture, verified counts before, between and after native F&B and Cashier transactions. The first fixture user in vp-ai-00-YTclos was already staff in handoff.pg17.sql. Replaced with a fresh synthetic player and asserted role separation before proceeding.
Cashier migration 20270115000003 created a registration once, consumed one free rake slot, rejected player collection, applied 400000 + 600000 once each, rejected reused key with different amount and excess collection. Verified fully paid pending without seat, followed by a single matching receipt after table availability and two retry calls. Synthetic seating helper from cashier_tour_disposable_baseline.sql, not native seat selection. F&B counter still passed. Other migrations, Dealer Swing, full tournament operations and deployed UAT not covered.

### VP-AI-07 Dealer Swing isolation (parent 1fddde1a0)
PG17 --swing-isolation vp-ai-00-wzN4gY. Loaded the original operator/worker containment migration 20270128000001 and assistant 11, 62–67. Locked five assistant tables across the authorization integration suite. Three replacements, four active bindings to the original sessions. Tested operator replay, worker and preassigned paths and schedule table writes. Synthetic assignment core from dealerSwingAuthorization, not full runtime rotation, break policy, payroll or current production migration stack.
Exclusive DDL lock on assistant_shift_publications blocks the native FK check when deleting dealer_schedule_runs (observed vp-ai-00-xtRvLG). Verified transaction rollback preserves the draft and assignment, then retried the exact same draft after releasing locks without an AI worker. Retain FK. This contention case differs from stopping AI processes. Shared lock helper regression --food-native vp-ai-00-HwaXGF passed including 21-table Cashier and F&B isolation.

### VP-AI-07 owner-attested room check-in and ride pickup (parent 9823a03ab)
Migration 99. Owner enters UTC usage time and a non-personal internal receipt code, confirms once per order on its first slot. Requires a confirmed matching booking and no pending/approved cancellation. No automatic provider validation or payment entry. The receipt is not editable. Usage enters newly generated return cohorts by service time. Older snapshots retain their prior scope. Late attestations require explicit correction for already frozen days.
Local PG17/PostgREST --booking-owner-http vp-ai-00-cZKbOo. Synthetic room to ride at day 7, actor, tenant, denied bot grant, future and early times, cancellation, receipt uniqueness and two concurrent owner sessions with conflicting and identical codes. New usage RPCs exercised through SQL. 32 Vitest tests, scoped owner tsc and 5 Deno owner tests passed. Mock RPC Chromium owner-ui.local.cjs vp-owner-Ycmewo 390/820/1440 with confirmed check-in. No provider, device UAT or production operations.

### VP-AI-07 owner usage via local HTTP (parent 161c99ba5)
--usage-http vp-ai-00-3hJBoe reproduced a stale editable receipt after the API committed and its response was lost. Inventory now clears uncertain rows and offers an explicit reload. vp-ai-00-uHZLe0 and final vp-ai-00-wVubUC ran the Inventory component in Chromium, Supabase JS via a loopback test proxy, PostgREST and PostgreSQL 17. Synthetic role tokens and bookings. Non-owner denied, pending/cancelled hidden. Inserted a cancellation request after listing, verified rejection and zero receipts. Declined it via RPC, dropped the successful usage response, recovered the single receipt on reload at 390 and after page restart at 820/1440. Six inventory Vitest tests and scoped owner tsc passed. No full app login, live provider, device or production UAT.

### VP-AI-07 | Daily verified service usage | parent 76db1d2f9
Migration 20270129000100 freezes check-ins, boardings and distinct linked accounts by usage time in [start,endExclusive). The web report traces orders and journeys. Telegram receives totals only. Earlier revisions without this field remain unavailable. These counts do not establish revenue.
Local synthetic PG17 --booking-owner-http passed (revision 4, two services for one account, cutoff, replay and concurrent receipts, simulated Telegram). --usage-http passed via PostgREST including response loss (D:/wt/vp-ai-deno-cache/vp-ai-00-TtmUsP). Deno ownerRuntime 6/6, Vitest OwnerSupportDay 32/32, scoped tsc and fixture browser 390/820/1440 passed (D:/wt/vp-ai-deno-cache/vp-owner-iavazM). No live provider, production apply, full app build or owner UAT for this change. CRITICAL release pending.

### VP-AI-07 | Tournament fee reconciliation | parent ffbd4021d
Migration 20270129000101 maps the frozen bot registration set to same-club tournaments. No amounts in the mapping. Owner web uses the existing finance-authorized get_tour_revenue_buy_close_v1 on demand, separately from the support revision. Whole-event fees can span dates and channels. Never add these across daily reports or attribute them to AI. Per-entry retained contribution after costs remains unresolved.
Local PG17 --booking-owner-http passed including the exact re-entry map and exclusion of the other registration. OwnerSupportDay 37/37 and scoped tsc passed. Browser with simulated RPC opened the final statement for seven registrations grouped into one event at 390/820/1440 (D:/wt/vp-ai-deno-cache/vp-owner-7LD1XV). Finance RPC permissions and actual statements still need native integration verification. No production changes, full build or UAT. CRITICAL.

### VP-AI-07 | Closing statement SQL integration | parent d6934559b
Run node tests/assistant/run-local.mjs --tour-owner on the disposable PG17 harness. Passed with synthetic clubs, native assistant_owner_support → botTours → get_tour_revenue_buy_close_v1, private classifier prepared by scripts/ops/prepare-tour-revenue-runtime-dependencies.mjs and actual close trigger. Exact migration source checks retained using LF. See tour-owner.pg17.sql and tour-owner-check.pg17.sql.
A paid waiting receipt from another channel contributed 12 rake and 5 service fee to 117 collected for the whole event. No AI attribution inferred. Missing fee produced unavailable with null amounts and export disabled. Verified immutable snapshot, cashier and other-owner denials, terminal without snapshot, open, changed and reopened states. Synthetic closure field updates test the read path, not real buy closure commands. No browser-to-DB E2E, full finance migration, production access or UAT in this run.

### VP-AI-07 | Live bot-channel fee evidence | parent 856301411
New CRITICAL migration 20270129000102. Current approved club owner may read one tournament from one frozen daily bot cohort. Reports current applied and verified rake/service only, separately from the immutable event close. Pending refunds, mismatches and missing evidence require review. Fully refunded registrations require matching refund request and outflows. No estimate of causal uplift or contribution after costs.
PG17 --tour-owner passed with synthetic mixed channels (whole event 52/15 vs bot 12/5, platform and overpayment excluded), wrong owner/tour/revision, pending then completed refund and unchanged original snapshots. OwnerSupportDay 44/44, scoped tsc, simulated RPC browser at 390/820/1440 passed (D:/wt/vp-ai-deno-cache/vp-owner-42Dj6F). Changes since b749d0b45 on origin/main b1219bbb5 are SeatReceipt UI/test only. No full build, connected browser E2E, owner UAT, DB apply or production release.

### VP-AI-07 | Connected fee panel | parent 767c69d23
node tests/assistant/run-local.mjs --tour-browser passed with Chromium 390px, actual OwnerSupportDay bundled in isolation, Supabase JS, PostgREST and disposable PG17. Playwright routes only the local gateway prefix and synthetic identities. RPC responses come directly from PostgREST. Verified 200 support, 200 bot fees (12/5), 200 event statement (52 rake), 200 refresh after SQL fixture refund (two movement IDs, previous amount gone), 403 with another owner (snapshot and prior event fees removed). SQL fixtures split before refund to verify across committed transactions. The original --tour-owner uses both parts.
OwnerSupportDay and tourRevenueRead 59/59, scoped tsc passed. Permission denial on either fee lookup removes the open support snapshot on response. This does not monitor idle sessions. No real login, full app build, real payment, production deployment or UAT.

### VP-AI-07 | Player ticket across committed seat changes | parent 7f249727e
PG17 node tests/assistant/run-local.mjs --ticket-http passed (D:/wt/vp-ai-deno-cache/vp-ai-00-SK0skm). Deno check --frozen localFood.ts passed. Related evidence T181–195 and T217–230 expanded through the customer webhook and PostgREST. Synthetic Telegram updates, real assistant_ticket and linked registration reader, intercepted protected replies. Eight exact Vietnamese outputs after restarting the Deno process between updates. Same actor with two entries: partial then fully paid waiting without another payment prompt, original 7/4, missing move proof, two active seats, current 7/6, closed session, unrelated chat. Old receipt retained with cancellation timestamp. Synthetic seat and payment writes, not the native seating writer, live Telegram delivery, full system UAT or production.

### VP-AI-04 | Separate applied collection evidence from registration and seat | parent d78b36aa2
CRITICAL migration 20270129000103 keeps the private Floor projection and adds collection to both player reads. Confirmed registrations with missing or partial collection now return paid_review. Excess applied amounts require review. A zero price with no collection is no_charge. This compares scoped Cashier applied totals to total_pay, not external bank settlement. No changes to financial history, native seat allocation or get-buyin-receipt.
PG17 --ticket-http vp-ai-00-vXN4Ew verified missing/partial/zero via authenticated reader, private webhook through PostgREST including current 7/6 with excess and closed session with excess. Deno ticket_test.ts 3/3 including six locales, localFood.ts typecheck. PG17 --food-http vp-ai-00-dE6y28 verified shared reader regression (confirmation, closed session, cancellation, recovery). Synthetic seats/receipts and Telegram transport. No production, live delivery or owner UAT. Deploy renderer with new projection after approval.

### VP-AI-04 | Web payment holds | parent c0f6ee941
CRITICAL web and get-buyin-receipt changes. Reopened existing orders wait for a matching read. Suppress transfer instructions for terminal/refund/review states, unavailable refresh after a prior read, and missing or mismatched partial amounts. Static whole-order QR is excluded for partial payments. Fresh registrations still use the initial server response. Registration and QR evidence remain available alongside the payment review warning. This is a separate Edge projection from the Telegram RPC, not a unified production rollout.
Scoped tsconfig.app TypeScript API check passed. Vitest modal 41, seat dialog 9, badge 17, receipt parser 31, handler 22, architecture 3 passed across affected runs. node tests/assistant/payment-hold.local.cjs used bundled modal, real receipt parser and simulated function responses with Chromium 390/820/1440 (pending, partial, offline, recovered, review). Existing duplicate feed key warning in vi.json. No connected payment channel, full app build, production deployment or UAT.

### VP-AI-04 | Shared Cashier evidence | parent 20f3ae7cf
CRITICAL 20270129000104 adds service-only cashier_registration_evidence_v1 for the authorized receipt Edge and internal Telegram projection. No dependency from the Cashier function to bot tables or worker state. Registration, scope, total, movements and refund read in one database statement. The QR and printed seat remain historical evidence. Telegram retains the separate current Floor proof. Edge maps paid_review to unverified with payment_review=true, rejects a changed status or total and unknown payment states. Release order after approval: migration before get-buyin-receipt. Roll back Edge first. Never deploy the dependent Edge alone.
Local PG17 with VINPOKER_NATIVE_BROWSER=1 node tests/assistant/run-local.mjs --ticket-http (vp-ai-00-kZb291) ran the actual receipt handler in a VM with simulated Auth, SQL-backed admin adapter and Telegram webhook through PostgREST. Same registration records tested across both readers for partial, paid waiting, confirmed, excess, refund requested and paid. Checked denied direct grants and foreign player/club/tournament. --food-http vp-ai-00-LxBNvY regression passed. Vitest receipt handler and architecture 27/27. Deno check localFood.ts and get-buyin-receipt/index.ts passed. No live money, hosted Auth, full client build, production deployment or owner UAT.

### VP-AI-07 | Paid registrations and current seat proof | parent 0ed9741b2
CRITICAL migration 20270129000105 captures current registration evidence at report creation for the frozen set of registrations fully collected before 06:00 (gross before refunds). This is not historical seat occupancy at 06:00. Verified current, waiting, review, refunded and closed/cancelled partition the paid set. Bot-paid is a subset. Owner web lists source IDs and check time, Telegram totals only. Old versions without this check are unavailable.
Local PG17 --booking-owner-http with synthetic seats and intercepted Telegram passed. Six new registrations, three via bot, five paid before cutoff, two paid via bot and one payment at the excluded boundary. Closing the session changed only a new revision. Deno ownerRuntime 7/7, Vitest OwnerSupportDay 52/52, scoped tsc and mocked RPC Chromium at 390/820/1440 (D:/wt/vp-ai-deno-cache/vp-owner-eVKIIP) passed. No hosted delivery, native seat allocation, production-scale timings, full build, UAT or release.

### VP-AI-00/07 | Targeted migration chain | parent f045d62f5
**Release finding**. PostgreSQL 17 rejects 20270129000017 and 20270129000048 at the jobid comparison because the PL/pgSQL variable job is ambiguous with the whole-row reference. Both original files are preserved. A blanket sequential replay remains invalid. For controlled review the proposed targeted set is 01–16, 18–47, 49–105 and separately gated activations 106 (daily report) and 107 (arrival expiry). Both replacements retain the owner, grants, configuration, collision and postcondition checks. Do not mark omitted files as applied. Check the target catalog, job names, commands and migration history before requesting approval. Never activate a replacement on top of a prior schedule.
Local node tests/assistant/run-local.mjs --migration-chain, evidence D:/wt/vp-ai-deno-cache/vp-ai-00-UNaeDi. Fresh loopback PG17 cluster. Reproduced both old failures and rollback. 105 targeted files loaded. Duplicate activations rejected. Manually executed both recorded commands three times for two distinct TEST owners. One opted-in club produced one snapshot for its previous local day and one service claim. Other owner denied. The cron schema records commands only. Cashier baseline, Floor, F&B, marketing and shifts include synthetic dependencies. No scheduler timing, automatic Supabase replay, external delivery, production schema equivalence, production activation or UAT claimed. For each approved activation verify three actual ticks separately. Rollback per activation header, preserve all evidence.

### VP-AI-07 | Daily worker isolation | parent e6a94ba1a
CRITICAL migration 20270129000108 follows 105 before the separate activation gates 106/107 in the targeted set. The unmodified worker aborted on the first synthetic AFTER INSERT failure in vp-ai-00-NVCXSx. Per-club subtransactions now roll back that club, retain only SQLSTATE, club, day and time in a private table, and prioritize untried clubs before retrying the oldest failure. A held manual day lock is skipped using the builder's advisory key. No change to the opted-in owner check or previous-local-day window.
PG17 node tests/assistant/run-local.mjs --migration-chain, D:/wt/vp-ai-deno-cache/vp-ai-00-GxMrqe, 106 targeted files passed. Twelve synthetic clubs included eleven failures, a successful mixed retry, opt-out before recovery, redaction, denied table access and no duplicates. Separate psql sessions held a real owner read open while the worker finished a different club. The worker recovered the rolled-back manual day exactly once. Failure history is retained after recovery. Global statement cancellation and transaction rollback still abort a batch. No multi-day backfill, production throughput or external alerting proven. Simulated cron storage, no production operations or UAT.

### VP-AI-07 | Missed report recovery | parent 4ac72100d
CRITICAL 20270129000109 follows 108 before separate activations 106/107. PG17 node tests/assistant/run-local.mjs --migration-chain in D:/wt/vp-ai-deno-cache failed at missing most recent gap (vp-ai-00-Nj89Yl), then passed 107 targeted files (vp-ai-00-vH3Oow). One simulated morning with four eligible dates built yesterday first, recovered two gaps across separate invocations around an unchanged manual snapshot, excluded an older morning and produced exactly one current delivery claim. Mixed failures and concurrent owner reads still passed.
Recovery uses the current club timezone and current opt-in. Untried days precede retries, newest untried first. Same-day activation after 07:00 retains yesterday's report. One day per club per call, ten clubs maximum. Check long opt-in scans and timezone changes before release. Synthetic data, simulated cron, no external send, UAT or production change.

### VP-AI-07 | Per-registration fee evidence | parent 5f08c7e36
CRITICAL 20270129000110 replaces assistant_bot_fees after 102. Fee values come from the same verified price rows as the aggregate. Pending and refunded orders have null fees. The old aggregate-only response remains readable. Club calendar costs cannot establish per-registration cost allocation. No net contribution or AI uplift inferred.
D:/wt/vp-ai-deno-cache PG17 run-local.mjs --tour-owner failed on absent detail (vp-ai-00-eAgYLU), then passed (vp-ai-00-6OxQCa). --tour-browser (vp-ai-00-XnkYTk) Chromium 390px and real local PostgREST verified 12 rake and 5 service per entry, detail removed on refund, two movement references retained, foreign owner denied. --migration-chain (vp-ai-00-VTLuIV) 108 targeted files passed. tsconfig.assistant-owner.json noEmit passed. Synthetic fixtures only. Full build, tablet/desktop detail, UAT and deployment pending.

### VP-AI-07 | Owner fee consistency | parent 5e217f143
OwnerSupportDay Vitest failed both mismatches before validation and passed 55/55 after it. Scoped tsc --noEmit passed. Detailed responses must reconcile rake and service fees independently, including zero. Legacy totals without detail remain readable. No client substitution or financial writes.
Lost terminal result for 5Ht50a. With the process handle gone, repeated --tour-browser on isolated PG17 and PostgREST (D:/wt/vp-ai-deno-cache/vp-ai-00-In3F2d, fee-viewport-5e217f143.log). Chromium checked horizontal bounds of totals, per-entry detail and refresh at 390/820/1440 and passed refund and foreign owner checks. Isolated component without app CSS, no whole-app build, UAT or production.

### VP-AI-04 | T191 additional seat proof cases | parent 7f7f73941
PG17 node tests/assistant/run-local.mjs --ticket-http passed (D:/wt/vp-ai-deno-cache/vp-ai-00-aqDau5). Web and linked Telegram SQL readers withheld both coordinates and returned review on duplicate assignment proof, missing code with history offset by one microsecond, and missing code with seat creation offset by one microsecond. Mutations roll back independently. No extra numbered cases claimed. Existing protected webhook sequence passed. Native paidTourRoster fixture on WSL 127.0.0.1:55441 returned no response to pg_isready. Synthetic writes only, native move_player_seat_v4 still unverified here.

### VP-AI-04/06 | Archived schema compatibility | parent b7ba1d2ea
On PG17 set SCHEMA_ARTIFACT_DIR to the local cashier-live-catalog-44958496021 schema-only directory and run node tests/assistant/run-local.mjs --archived-schema. The existing restore script verifies the pinned SHA256 into an empty disposable cluster. No data dump, external sends or scheduler activation. Native paid fixture still requires a separately qualified data directory and port. No native move claimed.
D:/wt/vp-ai-deno-cache/vp-ai-00-HpoxgB rejected 85 because marketing_post_status has sent, not published. CRITICAL 111 replaces unapplied 85 before 86. Never apply both. Stop for catalog review if 85 already exists. Rollback by disabling senders and revoking access while retaining attempts. vp-ai-00-ZbBnpj passed 106 targeted migrations excluding activations. Separate --migration-chain passed 108 with simulated cron. Neither test proves production parity, automatic replay, runtime of all function bodies, UAT or release.

### VP-AI-04 | Native Floor move | parent 1d65c95ce
D:/wt/vp-ai-deno-cache/vp-ai-00-97Zndj, node --max-old-space-size=64 --max-semi-space-size=1 tests/assistant/run-local.mjs --archived-schema using the pinned archive above, exit 0. Initial web path 7uaeYv passed, expanded 9XHT4g ran out of memory and bJDmWA lacked conclusive output. Reduced PG buffers and Node heap. PG17 restored 106 targeted migrations then rolled back a synthetic tournament, server-priced registration, drawer, two Floor tables, cash payment and move_player_seat_v4. Verified one movement, one active seat, cancelled prior receipt, one remaining receipt and correct destination seat 3 for authenticated web and linked Telegram SQL reads. Unlinked chat returned null. Local notification stub and synthetic identity binding. No live Telegram, hosted Auth, production, concurrency or Dealer Swing coverage in this test.

### VP-AI-07 | Native initial dealer assignment | parent e267f5a47
PG17 --archived-schema as above, D:/wt/vp-ai-deno-cache/vp-ai-00-DU8XrO, exit 0. No AI worker, scheduling or account link during assignment. After a paid player's Floor move, replayed dealer check-in, rejected automatic acquisition (AUTO_SWING_OFF), assigned manually with simulated authorized operator headers, replayed the identical receipt and rejected a different session with the same key. One assigned dealer on the occupied session, one private receipt, unchanged player ticket. OahA3F incorrectly expected Edge audit in the SQL-only path. assign-dealer/index.ts owns that write. Edge audit, concurrent execution, timed rotation and live operation remain unverified by this case.

### VP-AI-07 | Native rotation after Floor move | parent cb28704b7
PG17 --archived-schema as above, D:/wt/vp-ai-deno-cache/vp-ai-00-hf8JgK exit 0. wQYTda exposed missing Vault dependency on relief check-in. Empty local Vault view and stub HTTP only. With AI workers absent, enabled Auto Swing in the rolled-back TEST club, checked in relief, simulated elapsed assignment time and called worker_perform_swing for the exact assignment version and destination session. One active replacement with future due time, outgoing release and on_break marker, one open break with expected duration at least 15 minutes. Personal ticket and linked SQL reader still matched the moved seat. No proof of actual elapsed rest, scheduler timing, hosted notification, concurrent workers, Edge audit or UAT.

### VP-AI-04 | Bot confirmation through native seating | parent a07d7f295
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-LKzom7 exit 0. Two independent rolled-back runs select direct Cashier registration then assistant quote/confirmation against the pinned archive. Repeated quote, wrong peer rejected, no registration before confirmation, identical confirmation replay, one pending registration matching club/player/reference and no early movement. Both paths then completed native test payment, seat, move, dealer assignment and swing, with identical web and linked ticket evidence within each journey. Synthetic bindings, fixed 100000 price and sequential replay. No external transport, concurrent confirmation, re-entry or production claim in this case.

### VP-AI-04 | Native re-entry after dealer rotation | parent 4feecef3a
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-ng10yO exit 0. Bot path denied re-entry while seated. After floor_bust_player_v3, confirmed the linked quote through the re-entry RPC only. Repeated confirmation before and after Cashier payment and repeated the same payment intent. Two distinct registrations and two movements across initial and second entry, first busted with zero stack, one active seat. Old ticket had no coordinates. Second linked ticket matched the actual active seat for entry 2. Direct Cashier baseline also passed. Synthetic bindings and funds, local SQL, sequential retries only. No live Telegram, external payment, UAT or release.

### VP-AI-07 | Closed entry after re-entry | parent 1c7d67cbb
CRITICAL migration 112 replaces the paid-seat trigger function for new snapshots only. PG17 --archived-schema p1fMrM exposed review on a legitimate busted entry. wiL4he passed 107 targeted migrations and both native journeys. Injected report window over rolled-back Cashier and Floor records yielded one player, two paid bot registrations, one re-entry, one closed and one seated. Closed requires matched confirmed collection, explicit single busted entry matching player and tournament and no active seat on that entry. Existing cancellation and refund rules preserved.
D:/wt/vp-ai-deno-cache PG17 --migration-chain GSpX6V passed 109 targeted files. --booking-owner-http 0gnNvY passed with intercepted delivery. OwnerSupportDay Vitest 56/56 and scoped tsc passed. No historical rewrite, live Telegram, full app build, UAT or production change.

### VP-AI-04/07 | Native waiver and fee reconciliation | parent 5ed76e1bf
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-u3f9wk exit 0. Direct baseline and three bot scenarios passed. For 100000 buy-in, 12000 rake and 5000 service, two full-price entries collected 234000, with owner rake 24000 and service 10000. One initial waiver reduced collection to 222000 and rake to 12000. Verified per-order breakdown and aggregate against fixed expected prices, including explicit zero fees. Separate rolled-back branch consumed the final waiver via another Cashier registration between preview and confirmation. Old confirmation returned null without registering the guest or charging anyone. New request produced a distinct 117000 quote. Sequential interleaving, synthetic data, SQL only. No evidence of simultaneous clients, live messaging, contribution after costs or production.

### VP-AI-04 | Last waiver concurrency | parent 9c97aae94
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-IDmgT7 exit 0. Two linked TEST players held distinct 105000 quotes for a single waiver. Two independent psql sessions confirmed concurrently with pg_blocking_pids proving actual overlap. After first rollback the second received 105000 and rolled back for a clean retry. After first commit the second stale confirmation returned null. One waiver consumed, one registration, one linked quote confirmed, zero money movements. Contest data committed only inside disposable archive cluster. No external transport or production change.

### VP-AI-04 | Account replacement during registration | parent a29bd4707
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-IXO20F exit 0. Separate psql sessions with observed blocking. First transaction called unlink, link start, pair and link confirm to bind the same chat to a different synthetic VinPoker user. When rolled back, the original confirmation returned 105000 then rolled back. When committed, the waiting confirmation and subsequent replay both returned null. A fresh quote belonged to the new actor. Neither account gained a registration, confirmed quote, cash movement or used waiver from stale confirmation. Existing last-waiver races passed. Synthetic claims and one atomic account replacement, no hosted Auth, Telegram or production.

### VP-AI-05/07 | Native registration bundle and last ride | parent 95fca108c
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-2f8Fos exit 0. Owner inventory RPC created two nights and a single airport slot. Two psql sessions with observed blocking confirmed ride-only and registration plus room plus ride. One 80000 ride, one 1000000 two-night room and one ride for review, distinct IDs mapped to correct journeys in an injected snapshot window. Losing bundle kept its pending 117000 registration. Repeated confirm and status matched, foreign chat denied. Two bot players including prior waiver winner, no paid registration or Cashier movements. Synthetic users and local inventory only, no external hotel or transport confirmation, UAT or release.

### VP-AI-05 | Partial booking handoff | parent 5d4f6882d
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-mbmZFK passed. After last-ride contention the linked customer kept the successful services, then requested help. Two overlapping callbacks created one case and one inbound record for the failed ride only. Foreign peer denied. Owner took the case, repeated the same send, claimed one reply for the correct peer, simulated acceptance and closed. Replay did not open another case. Initial assertion conflated projected receipt and stored result. Verified keep_state recorded on both reads and unchanged original bundle, inventory and zero collections. Owner snapshot reconciliation passed. Synthetic messages, direct SQL and simulated delivery only. Closing support does not fulfill the unavailable ride.

### VP-AI-07 | Booking review and journey support at cutoff | parent c752665e9
CRITICAL migration 113 adds reviewEvidence to new owner snapshots. Separate service outcome from the journey-level support case. Match club, journey, peer, bot and inbound event. UI leaves legacy evidence absent. PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-AhwLbq passed 108 targeted migrations. Injected windows over real TEST events verified no ticket at exact inbound time, open at exact closure time and closed later, with the ride still under review. OwnerSupportDay Vitest 3 new failures before change then 60/60 passed, scoped TypeScript passed after deriving props from schema. Local only, full app build, device checks, UAT and release pending.

### VP-AI-07 | Distinct journey support summary | parent a7dfcd0d1
Owner web groups reviewed orders by journey at cutoff. Any open ticket takes priority over closed tickets within a journey. Missing or inconsistent classifications display separately from a known empty ticket list. No inference for older reports without reviewEvidence. New unit case failed before the change. OwnerSupportDay 61/61 and scoped tsc passed. Chromium owner-ui.local.cjs with synthetic RPC data and application Tailwind styles passed at 390/820/1440. Three orders across two journeys, mixed service types, long ticket IDs, scrolling and horizontal bounds. Screenshots D:/wt/vp-ai-deno-cache/vp-owner-R3bTIZ/review-*.png. No whole-app build, physical device check, UAT or release.

### VP-AI-07 | Telegram journey support counts | parent fb8fbf36f
CRITICAL 114 aggregates only the claimed revision. Owner Telegram shows journey counts when review orders exist. Absent or inconsistent partitions display unavailable. Deno ownerRuntime_test.ts 8/8. PG17 --booking-owner-http D:/wt/vp-ai-deno-cache/vp-ai-00-D6IsWQ passed with intercepted Telegram including no-ticket text and private helper denial. Adjusted legacy comparison to check new evidence separately while preserving prior booking fields. --archived-schema vp-ai-00-9FmGLK passed 109 selected files and closed-ticket receipt plus mixed five-order/four-journey grouping matching the web fixture. No external delivery, Edge deployment or production.

### VP-AI-05/07 | Acceptance journeys | parent a52967dc9
[Acceptance plan](https://chatgpt.com/space/page_4a49e1a48f2081918a715bd4ece07272). Cross-cutting checks below add no new T numbers. Group descriptions in this file and aggregate suite results alone do not establish 500 individual end-to-end passes.

1. Registration, two nights, ride. D:/wt/vp-ai-deno-cache/vp-ai-00-Se63pm PG17 --archived-schema, archived-booking-race.mjs. Linked TEST user with repriced registration and three available inventory slots. Confirm twice, same receipt, one pending registration, two distinct service orders totalling 1080000, no charge. Rolled back this branch. On competing ride confirmation, retained the room and pending registration. Explicit new ride-only quote 95000 reserved nothing until confirmed. Discarded response, recovered the same order ID via new connection and replay. Checked exact original bundle, all registration rows, inventory, zero movements, denied foreign chat and unchanged report. Separate replacement journey, no automatic association to the older review. Still need one continuous customer-facing conversation including schedule selection and replacement. No real network interruption or supplier.
2. Cashier and service. Same run covers native paid seating, move, dealer and re-entry. See VP-AI-04 ticket and VP-AI-05 food evidence separately. This test does not combine partial collection, paid waiting, kitchen delivery after a move and mid-send revocation in one continuous session.
3. Management. Same run proves scoped booking support and synthetic reporting windows. Approval, revocation, correction, cost and delivery evidence remains separate. This is not a continuous scheduled 07:00 manager UAT. No production change.

### VP-AI-05 | Full customer webhook trip | parent 27104bd51
PG17 node tests/assistant/run-local.mjs --trip-http D:/wt/vp-ai-deno-cache/vp-ai-00-9OmKu0 and Deno check --frozen localFood.ts passed. The first fixture lacked options migration 27, now loaded. Synthetic private Telegram updates through the real customer runtime and local PostgREST. /register list and tournament selection, /book selection of two nights and ride, /bundle register preview including all names and 1101080 VND, concurrent confirmation callbacks, restarted Deno /bundle lookup with all three reference IDs. Verified one pending registration, two service orders, reserved units and unchanged receipt. No external Telegram or supplier, natural-language schedule question, actual connection loss or partial replacement in this webhook case.

### VP-AI-05 — Telegram ride sellout (base 4e07a772b)
Isolated PostgreSQL 17, PostgREST, Deno, synthetic Cashier and intercepted Telegram. Frozen localFood.ts check passed.
- --trip-loss-http PASS D:/wt/vp-ai-deno-cache/vp-ai-00-Io4vWP. Remove ride capacity after preview. Confirm room booked, ride needs review without arrival action. Book a later ride separately. Recover both receipts after restart, preserve one registration and two nights, consume one replacement seat.
- --trip-http PASS D:/wt/vp-ai-deno-cache/vp-ai-00-BueEPb. Available ride, double confirmation and restart.
Replacement is a separate journey. No automatic resolution of the original review, natural-language schedule step, live Telegram, production or UAT coverage in these runs.

### VP-AI-05 / 01 — calendar to booking (base 9fd5179f7)
The archived tournaments_ops_status_check excludes scheduled. Migration 115 and both Telegram schedule checks now accept upcoming and registering with approved matching future start. This does not open registration for upcoming. Rollback by restoring publish from 001 and read from 007 with their original grants and reverting the matching reader changes.
- Deno frozen check localFood.ts and schedule_test.ts + calendar_test.ts, 40 passed including rejected live/active and six languages.
- PostgreSQL 17 / PostgREST / Deno, synthetic data and intercepted Telegram. Both trips ask for tomorrow in Vietnamese, require an approved Main TEST at 16:30 Asia/Ho_Chi_Minh in registering state and an accepted reply before /register. --trip-http PASS vp-ai-00-koDqw3 and --trip-loss-http PASS vp-ai-00-a7VBqE under D:/wt/vp-ai-deno-cache.
- --archived-schema exit 0 (vp-ai-00-EHGjEC). Separate from HTTP fixture which supplies column SELECT for service_role. Verify deployed privileges before rollout. No live messaging, UAT or production changes.

### VP-AI-05 / 04 — acceptance journey 2 (base 227daecd5)
Deno frozen check localFood.ts and --service-http PASS. Isolated evidence D:/wt/vp-ai-deno-cache/vp-ai-00-0NvtrL. PostgreSQL 17, PostgREST, Telegram webhook with intercepted outgoing requests.
- Same linked registration VINREGWAIT0001 throughout. 400000 then 600000 VND, pending paid answer explicitly says no additional payment. Table 8 seat 4, two concurrent confirmations with lost responses, one 40000 VND order for two teas. Kitchen review as authenticated club owner changes from current to review after moving to seat 6 in the same session. Telegram ticket reflects seat 6 and the old food order withholds coordinates.
- Quote again at seat 6, unlink as the linked actor, verify protected ticket and food lookups return only fallback text. Replay actual pending button before expiry. Quote remains uncommitted, original order count and kitchen review preserved.
- Synthetic payment, floor transitions, F&B writer and payment status. No actual kitchen transport, staff-only account, external Telegram, device UAT or production writes. This checks persisted kitchen work, not downstream delivery count.

### VP-AI-07 — management journey, campaign to corrected daily report (base 54bee4c4d)
--campaign PASS, isolated PostgreSQL 17 D:/wt/vp-ai-deno-cache/vp-ai-00-ZknWv3. Synthetic marketing tables and timestamps, actual approval, send reservation, opt-in, daily worker, private campaign trigger and correction RPCs.
- Changed group body rejected at reservation. Approved payload reserved and synthetic group channel receipt recorded inside the reporting period. Only the accepted private attempt appears in revision 1, with one distinct account and one respondent.
- Two fixture time zones exercise the 06 and 07 local hours, no early or duplicate build. Verified 06–06 boundaries. Reconciled another receipt for the same actor, checked both attempt IDs in revision 2, one account and respondent, unchanged revision 1 and idempotent correction.
- No actual scheduler clock wait, Telegram send or production access. Shift publication, assignments, orders, time and cost still need reconciliation together in this journey.

### VP-AI-07 — versioned Owner model costs (base ec7f3919e)
Migration 116 captures per-request reserved and actual USD millionths by club and assigned business day on support report insert. Historical reports without evidence stay unknown. Existing live monthly view remains separate. Roll back capture by dropping only the new trigger and reverting the UI, retaining all versions.
- --campaign PASS vp-ai-00-etCKCJ. Late settlement of 225 against 350 held appears on correction only, adjacent day and other club excluded. --archived-schema PASS vp-ai-00-OhUVju (111 selected migrations, scheduler activations excluded).
- Owner TypeScript project passed. 65 Vitest tests passed. Owner UI esbuild + intercepted Chromium at 390/820/1440 passed including historical navigation and overflow, vp-owner-RcW2UW. Evidence roots D:/wt/vp-ai-deno-cache.
- Synthetic costs and browser RPCs. No per-case attribution from model request IDs alone, live billing, full app build, physical devices or production deployment asserted.

### VP-AI-07 — initiating model charges by measured case (base ce91ce2b4)
Migration 117 links an exact same-day Concierge request to the verified resolution event or the original offer of a closed support case in the snapshot. Ambiguous, unrelated, other-day and unsupported calls remain unallocated. No assumption that this single invocation is the total cost of handling a ticket. Drop only assistant_link_case_costs for rollback, preserving prior reports.
- Deno frozen budgetSelector 3 passed including shared request ID vector. Isolated PostgreSQL 17 --work PASS vp-ai-00-N4sI10 (staff case, -24.5 s net and exact initiating event), --booking-owner-http PASS vp-ai-00-jU76G8 (verified case, unrelated hold, effort, orders and receipts), --archived-schema PASS vp-ai-00-Ok4O0k (112 selected migrations, no schedule activation).
- Owner typecheck and 66 Vitest tests passed. Esbuild and mocked Chromium 390/820/1440 PASS vp-owner-Qq4LQV including staff attribution. Directories under D:/wt/vp-ai-deno-cache. No live billing, real Telegram, full application build, device UAT or production actions.

### VP-AI-07 — owner assignment evidence (base 66bf37f87)
Migration 118 stores ordered take, return and close events for this club and revision, plus prior custody separately. Web shows actor and ticket IDs and club-local timestamps. Drop assistant_capture_assignments to stop capture without rewriting historical reports.
- PostgreSQL 17 --registration-digest PASS vp-ai-00-H4FQBV. Synthetic prior take, closure, tied take/return, take at exclusive cutoff excluded, different actor at cutoff minus one microsecond moves waiting to assigned, backlog unchanged and prior revisions frozen. --archived-schema PASS vp-ai-00-x24icl (113 selected migrations without schedule activations).
- Owner typecheck and 71 Vitest tests passed. Owner esbuild and mocked Chromium 390/820/1440 PASS vp-owner-bM3bTg including club time and overflow. Evidence under D:/wt/vp-ai-deno-cache. No full app build, physical device UAT or production actions.

### VP-AI-07 — shift decisions and publication in Owner reports (base f166fd564)
Migration 119 stores shift review actions and publication receipts by action time in each club's reporting window. It distinguishes the scheduled work date from publication date and excludes roster and solver payloads. Drop assistant_capture_shift_activity for rollback without modifying reports.
- PostgreSQL 17 --shift-proposals PASS vp-ai-00-kDVAts with real proposal/review/publication RPCs, synthetic downstream schedule writer and adjusted fixture timestamps. Approval and publication in adjacent 06–06 windows, historical receipt preserved. --archived-schema PASS vp-ai-00-nGXp3h with 114 selected migrations without scheduler activation.
- Owner TypeScript check and 77 Vitest tests passed. Owner esbuild with intercepted Chromium 390/820/1440 PASS vp-owner-4fF9BR. Evidence root D:/wt/vp-ai-deno-cache. No production, physical-device UAT or full application build. Campaign and schedule fixtures remain separate.

### VP-AI-07 — shared management journey (base 9a24426d7)
PostgreSQL 17 --campaign PASS vp-ai-00-dpnJSC. Shared setup regression --shift-proposals PASS vp-ai-00-0T0EDL. Evidence under D:/wt/vp-ai-deno-cache.
- Same club, scheduled support revision and business window. Planner proposes, owner approves and publishes once. Edited marketing payload refused, group receipt excluded, only a private accepted recipient counted. Journey confirmation replay preserves one two-night room and one ride in review. Take and close trace to the measured case and the same initiating model request.
- Worker before and after 07 local hour, internal owner subscription, claim and synthetic receipt. Checked one measured case with 120 reference seconds minus 50 handling and 10 rework. Correction adds a second private send for the same account and settles 225 of 350 reserved USD millionths. Both versions, original effort receipt and suppression of another delivery verified.
- Real local SQL functions, synthetic schedule writer, group and private delivery evidence, tariff and adjusted fixture timestamps. No live transport, actual clock wait, production or physical device UAT. This fixture covers room and ride orders. Registration and F&B receipts are covered separately.

### VP-AI-07 — shared management journey including registration and F&B (base 298bd28cc)
Isolated PostgreSQL 17 --campaign PASS vp-ai-00-L0CXzH. Shared seat setup --booking-owner-http PASS vp-ai-00-xTc4Qr. Evidence root D:/wt/vp-ai-deno-cache.
- One linked guest, two entries in separate tournaments. Prior-window confirmed entry has current seat proof (table 7 seat 4) for the meal. Only this window's pending registration is counted. Initial applied 40 of 100 is not paid. Correction reconciles both movement IDs (40 + 60), one paid bot registration and waiting seat.
- Initial report and owner delivery distinguish a paid/shipped order from verified sales. Absent payment event leaves sales unknown and order in review. Correction records 40000 VND against the exact payment and order IDs without recounting fulfillment. Existing assignment, shift, campaign, effort, booking, cost, immutable original and no-redelivery checks run in the same transaction.
- Synthetic Cashier movements, floor and F&B rows, with actual SQL readers, worker and correction RPCs. No live money, kitchen, Telegram or production activity. This does not establish physical device UAT.

### VP-AI-07 — T391–T430 supplemental reconciliation evidence (base 775abf487)
These checks address outstanding scenarios within the existing group and do not increase the 500-case total.
- PostgreSQL 17 --correction-race PASS vp-ai-00-XVHDiG. Two local sessions with observed blocking. Same request returns the identical revision, competing request against the superseded revision returns 40001, changed reason with the same request returns 22023. PostgreSQL restart, replay and full comparison of four stored versions preserve the original window and the three winning request IDs.
- Owner scoped TypeScript and 22 Vitest checks passed. Isolated esbuild with Chromium 390/820/1440 PASS vp-owner-EuGX6w. Financial adapter and view switched V1 to V2 to V1, verifying scoped reconciliation links, separate fees, signed F&B, missing payroll, zeros, absence of stale V2 values and page width. Screenshots digest-v{1,2}-{390,820,1440}.png. Root D:/wt/vp-ai-deno-cache.
- Synthetic artifacts only. These do not verify the deployed financial generator, production RPC, physical devices or full 500-case acceptance. No historical migration replay.

### VP-AI-07 — Owner week and month to selected day (base 8796b9c6e)
Migration 120 adds an owner-only read for Monday or month start through selected business day. Uses latest revision per day, traces distinct private Telegram accounts through representative events and counts backlog only at period end. Missing or incompatible windows suppress the rollup. Legacy metrics remain unknown. Sources list each day and revision. Revoke authenticated execution and revert the view to roll back.
- PostgreSQL 17 --owner-period PASS vp-ai-00-bKfzpX (scope, invalid period, gap, repeated account, cross-month week, correction, legacy unknown and timezone change). --archived-schema PASS vp-ai-00-qTb9Ox with 115 selected migrations excluding scheduler activations.
- Scoped Owner typecheck, 83 Vitest tests, esbuild and mocked Chromium 390/820/1440 PASS vp-owner-wNBMfe. Screenshots period-{width}.png. Root D:/wt/vp-ai-deno-cache.
- Accounts are not deduplicated across multiple Telegram identities. Weekend and month-end selection gives the full period. No production, physical-device UAT or full application build.

### Customer shutdown during Telegram acknowledgement (base cf6bd5fc6)
Three intercepted Telegram callbacks previously reached the food confirmation RPC after disabling orders, menu or the whole bot during acknowledgement. All three now issue zero such requests and a fresh click after recovery works. Two simulated model tests check zero settlement before inference and rounded usage when stopped during inference. 46 Deno tests passed across customerRuntime, budgetSelector, menu, booking, bundle, registration, serverWebhook, replyWorker, ownerRuntime and privateSender.
Isolated run-local.mjs --service-http passed (vp-ai-00-ndpKns, PostgreSQL 17 and PostgREST, simulated Telegram): partial payment through waiting and seating, duplicate food confirmation, move, kitchen review and unlink. No live webhook, provider retry, UAT or production verification. Already submitted operations are not cancelled by these guards.

### Customer service entry (base 897570573)
customerMain.ts is a dedicated long-running Deno process per customer bot. Only /telegram/customer on 127.0.0.1:8090 belongs behind the HTTPS proxy. Keep ownerMain.ts separate. No webhook registration or deployment is performed. Configure VP_CUSTOMER_ENABLED=true only in an approved environment with SUPABASE_URL (HTTPS), SUPABASE_SERVICE_ROLE_KEY, VP_CUSTOMER_CLUB, VP_CUSTOMER_WEBHOOK_SECRET, VP_CUSTOMER_BOT_ID, VP_CUSTOMER_BOT_TOKEN and VP_OWNER_BOT_ID. Check DB binding before enabling. Never share bot tokens. Optional VP_CUSTOMER_<NAME>_ENABLED flags default off for PAIR, TICKET, REGISTRATION, REENTRY, MENU, FOOD_ORDERS, JOURNEY, BUNDLE and PRIVATE_CAMPAIGNS. Restart to apply environment changes. Local inference is off by default. See tariff settings below. Run one supervised instance per binding. Reconcile uncertain sends before restart on worker errors.
From supabase/functions/telegram-player-assistant run deno test --allow-env --allow-net=127.0.0.1 --frozen --cached-only customerMain_test.ts customerRuntime_test.ts. Six passed including loopback HTTP 404/403/204 on an ephemeral port. Bot identity and queue responses simulated. Loopback case is skipped without network permission. Live provider retries and proxy configuration remain unverified.

### Local FAQ classifier (base 511c722f2)
For isolated evaluation only, set VP_CUSTOMER_MODEL_ENABLED=true plus VP_CUSTOMER_MODEL_NAME, VP_CUSTOMER_MODEL_MAX_MICROS (positive USD millionths reserved per request), VP_CUSTOMER_MODEL_PROMPT_NANO and VP_CUSTOMER_MODEL_COMPLETION_NANO (integer USD billionths per token, at least one positive). Set the reservation to cover worst-case usage. This is a hold, not a token limit. Require both club and department budgets. The fixed loopback endpoint receives eligible question text for FAQ selection. Do not forward it externally.
Deno test --allow-env --allow-net=127.0.0.1 --frozen --cached-only customerMain_test.ts budgetSelector_test.ts serverWebhook_test.ts passed 15 cases. Three initially failed before wiring. Intercepted requests demonstrated staff handoff on no match with classifier off or budget denied, and approved FAQ selection with reservation and settlement using the same request ID when allowed. Model, Telegram and database responses simulated here. No inference quality or live billing claim.

### T001–180 and T461–500 FAQ and handoff checks (base 9752cd71b)
Deno cached frozen with --allow-env --allow-net=127.0.0.1 on quality_test.ts conversation_test.ts calendar_test.ts services_test.ts support_test.ts publicKnowledge_test.ts customerMain_test.ts passed 247 tests. Compared passing test names against 1..180 and 461..500, 220 matching IDs with no differences. Remaining tests do not expand the 500-case total.
Supplemental T489–500 variants in quality_test.ts use an unrelated approved hours article and a selector that always picks the first article. Each of six language groups failed before the change. All 25 operator requests now produce staff handoff without article selection or selector call. An exact approved refund policy still renders, with staff required when a separate refund action follows. Pattern matching is a routing aid only. Authorization remains server-side. This checks synthetic behavior, not live multilingual model quality, completed staff delivery or UAT.

### T182 private partial receipt (base 9ed0bb906)
Deno cached frozen ticket_test.ts failed on missing amounts before the change and passed 4/4 after. Six locales format two positive VND integer strings directly from the server only on pending partial collection with unverified seating. No local balance calculation. Legacy partial without collection metadata stays generic. Fourteen overrides per language check no amount leakage for missing, malformed, contradictory, refunded or superseded evidence.
PG17/PostgREST node tests/assistant/run-local.mjs --ticket-http passed at D:/wt/vp-ai-deno-cache/vp-ai-00-xvB1ul. Synthetic protected Telegram /ticket VINREGWAIT0001 returned exact Vietnamese text with 400,000 VND received and 600,000 VND outstanding. After applying the remaining 600,000 to the same registration, only paid waiting and no further payment appeared. Also checked missing Floor proof, relocation, excess collection, unrelated chat and refunds. No new waiver consumption, live payments, external Telegram or production.

### Registration and re-entry quote expiry at presentation (base f7f3d0738)
Deno cached frozen registration_test.ts serverWebhook_test.ts failed both entry modes at expiry before the fix. 6/6 passed including a zero club fee preview, refused old confirmation without a receipt, expiry at the exact boundary and one second later, and expiry while acknowledging a tournament selection. The bot checks its clock before rendering. Cashier still validates final terms and expiry at confirmation. Previously delivered Telegram buttons may remain visible.
PG17/PostgREST node tests/assistant/run-local.mjs --register-http passed at D:/wt/vp-ai-deno-cache/vp-ai-00-ojwJPr. Covered price drift, expiry, revocation, concurrent private confirmation, receipt and one additional free-rake slot. Simulated Telegram, no production. Previous archived waiver interleaving evidence remains separate from these timing tests.

### Combined quote deadlines (base bf011e601)
PG17/PostgREST run-local.mjs --keep-bundle-http passed (D:/wt/vp-ai-deno-cache/vp-ai-00-tCAvyj). Four rolled-back SQL branches use the same ride, registration and meal. Each source takes the earliest deadline in turn, then all tie. Checked stored and returned deadline, forced bundle expiry at statement time, redacted food seat, two expired confirmations, no registration, linked food order, journey outcome or reserved ride. Original partial confirmation and keep scenario then passed. Synthetic times, not real-time waiting.
Deno cached frozen bundle_test.ts booking_test.ts menu_test.ts passed 5/5 after an initially failing expiry recovery check. Vietnamese expired callback and status lookup show /book guidance, no new confirmation or old seating. Copy added in all six languages. No live Telegram, production or UAT.

### Fresh selection after bundle expiry (base b4e739315)
CRITICAL migration 20270129000121 replaces two existing functions with unchanged signatures and privileges. Discard terminal or expired parent associations from candidate selection, preserve active preview replay, and report an unfulfilled meal from an expired parent as expired. Rollback instructions in migration. No historical writes.
Isolated PG17 --keep-bundle-http failed before the change when the ride expired first. Afterward vp-ai-00-oVIKBp passed ride, registration, meal and tied expiry branches. Fresh requests 601–603 produced three distinct replacement IDs, selected together twice. Old confirmation remained expired. Checked old vs new meal status, foreign chat and club denial and rejection of a second live journey. Expiry is simulated by timestamp changes in rolled-back branches. Also passed --migration-chain targeted sequence 118, with the existing exclusions and cron gates. No production apply or Telegram delivery.

### Individual status after bundle expiry (base edad9eacd)
CRITICAL migration 20270129000122 keeps service receipts and existing role boundaries. Pending journey status uses the earlier of journey and bundle deadlines. A recorded EXPIRED bundle no longer returns an unfulfilled meal to quoted status. No writes to order history. Rollback noted in migration.
PG17 --keep-bundle-http failed before the fix on meal status after cancel at expiry (ride first). Passed at D:/wt/vp-ai-deno-cache/vp-ai-00-S2ruGV for ride, registration, food and tied deadlines, including standalone journey deadline, foreign chat and club denial, expired lookup and persisted expiry. Existing partial outcome and keep checks passed. --migration-chain passed targeted sequence 119 with prior activation exclusions. Synthetic timestamp changes and simulated Telegram. No production access.

### Owner combined outcomes (base 8b9b67d5e)
CRITICAL migration 20270129000123. Freeze one outcome per combined journey ID, separate from individual registration, food, room and ride counts. Use the original deadline for implicit or recorded expiry, the cancellation timestamp for cancellation and the service decision timestamp for combined confirmations. Preserve IDs and times in snapshot only. Undated outcomes across the club have a separate warning and source list. Existing revisions stay unchanged. Telegram claim returns counts only for this section.
PG17 --booking-owner-http previously failed on absent cohort. Final run vp-ai-00-0LyBcO passed with synthetic outcomes, actual PostgREST and simulated private Telegram. Checked inclusive start, excluded exact end and foreign club, expiry recorded later, five dated source IDs and one undated ID, protected digest text and prior revision. --migration-chain targeted sequence 120 passed with existing scheduler exclusions. No Web rendering of the new section, live messaging, scale benchmark or production apply.

### Owner web combined journey evidence (base f646887a6)
OwnerSupportDay.test.tsx initially 6 failed, then 78/78 passed. Scoped tsc --noEmit -p tsconfig.assistant-owner.json exit 0. New optional section checks per-status counts, source timestamps within the snapshot window, non-overlap with undated club IDs and disjoint source totals. Invalid data leaves other support KPIs available. Older reports omit the section.
node tests/assistant/owner-ui.local.cjs built the isolated component and passed Chromium 390, 820, 1440 with mocked RPC data. Evidence D:/wt/vp-ai-deno-cache/vp-owner-R9Ei1J/bundles-{390,820,1440}.png. Browser assertion corrected to count only expanded detail items. No full application build, live database UI, physical-device UAT or production release.

### Combined Owner browser integration (base 43238d614)
VINPOKER_NATIVE_BROWSER=1 node tests/assistant/run-local.mjs --booking-owner-http passed with synthetic PostgreSQL 17 data, actual local PostgREST and Supabase JS. The initial fixture returned 403 for the owner because auth.uid only read the SQL session setting. The isolated browser fixture now also reads PostgREST claims. No application authorization changes.
Chromium checked revision 4 against the stored report for five dated journey IDs and times and one undated ID, all six group sizes and width at 390/820/1440. Revision 3 omits the new section. Returning to latest restores it. Changing to the cashier and reading the prior revision yields 403 and clears the section. Evidence D:/wt/vp-ai-deno-cache/vp-owner-native-L0dGUi/bundles-{390,820,1440}.png. Local browser harness injects test identities at loopback and builds the component only. No production, physical device, live Telegram or full app build.

### Full local application build at a154a22d0efa586da00207414bd928918ccff3a5
VITE_ASSISTANT_OWNER=true VITE_ASSISTANT_DAILY=true GOMAXPROCS=2 node --max-old-space-size=2048 --max-semi-space-size=4 node_modules/vite/bin/vite.js build --outDir D:/wt/vp-ai-deno-cache/vp-build-a154a22d0-7fc8f2 exited 0 in 87s. 5948 modules transformed. index.html, ops.html and version.json emitted. Verified the reconciliation label in OwnerDailyDigest-D1Y8Irta.js for /club/admin/daily-digest. The separate /ops/daily-digest route does not mount OwnerSupportDay. Do not import the primary Supabase client across the Ops application boundary. No browser login, release or production configuration change. Vite warned about old browser data, mixed static and dynamic imports and chunks over 500 kB.
Adjacent .log and .sha256 index (1470 files, index SHA256 6BAEF1F8F0CFFBA8E8F16AC91027DB734A140D0D0260D9697B50DF0F5E6386CD). Restored only the generated version marker after matching its build copy. Stopped test cluster WAL files retained at original paths with transparent NTFS compression. Before/after SHA256 verified for 170 segments in D:/wt/vp-ai-deno-cache/vp-ai-wal-verified-43238d614.csv.

### Ops support read at 0d55d4352
/ops/daily-digest with VITE_ASSISTANT_OWNER=true now provides an explicit selected-day read for can_owner on the selected club using the Ops client. The primary administration route retains the adjustment and management tools. Counts and sources cover support cases, Telegram contacts, answers and combined outcomes. The Ops read clears on reload or scope change and rejects wrong day, duplicate IDs and inconsistent queue totals.
OwnerDailyDigest.date.test.tsx 15/15 after initial missing panel failure. TypeScript noEmit with assistant-owner plus the route suite had zero diagnostics. Ops app boundary passed 275 files. VINPOKER_NATIVE_BROWSER=1 VINPOKER_OPS_BROWSER=1 node tests/assistant/run-local.mjs --booking-owner-http passed. Real local PostgREST and disposable PG17, isolated OpsSupportDay in Chromium with injected fixture identity and loopback Supabase JS, synthetic snapshots. Checked 390/820/1440, evidence IDs and times, then cashier 403 and cleared report. D:/wt/vp-ai-deno-cache/vp-owner-native-3NQvtt. Full Vite build with both owner flags passed in 66s, D:/wt/vp-ai-deno-cache/vp-build-0d55d4352-b37d1c with adjacent SHA256 index of 1470 files. OpsOwnerDailyDigest-C0sdlhj6.js contains button and RPC. Existing large chunk warnings. No live session, full route browser UAT, or deployment.

### Ops support outcomes and order evidence (4bb934880)
The primary and Ops pages now share validation and rendering for registration sources, paid seats, accommodation, transport, food and feedback validation. Ops includes separate resolved and unresolved event lists. OwnerDailyDigest.date and OwnerSupportDay Vitest suites passed 93/93 after initial missing outcomes failure. Rejected contradictory feedback, missing journey, unrelated registration and unrelated food payment. Scoped TypeScript noEmit and Ops boundary (276 files) passed.
VINPOKER_NATIVE_BROWSER=1 VINPOKER_OPS_BROWSER=1 node tests/assistant/run-local.mjs --booking-owner-http passed with real local PostgREST and disposable PG17, simulated identities and receipts. Chromium checked six groups of displayed counts and IDs against stored revision 4 and checked widths 390/820/1440, then cashier denial. Bundle screenshots only at D:/wt/vp-ai-deno-cache/vp-owner-native-qD91OR. Full local Vite build with both owner flags passed in 83s, D:/wt/vp-ai-deno-cache/vp-build-4bb934880-eff842 with adjacent SHA256 index (1470 files). Large chunk warnings remain. No live deployment or UAT.

### Ops time evidence (632f8fb48)
Shared work validation checks selected revision, club, date, baseline window, exact eligible cases, sample IDs, per-case arithmetic and total. Ops uses a fresh 30-day comparison on demand. Negative values show extra work on both pages. Missing observations remain unavailable. No new write path.
Scoped TS and Ops boundary passed. 98 Vitest cases passed in the route, Owner and effort suites. VINPOKER_OPS_BROWSER=1 VINPOKER_NATIVE_BROWSER=1 --booking-owner-http with disposable PG17 and PostgREST verified median 75.5 less 60 handling and 40 rework, 24.5 extra seconds, matching verified case, two samples and owner-to-cashier 403 clearing at 390/820/1440 (vp-owner-native-hPEkbw). This ran before extracting the identical label helper. Primary mock browser after extraction passed all widths (vp-owner-jUyoXU). Full local build with both Owner flags passed in 63s at D:/wt/vp-ai-deno-cache/vp-build-632f8fb48-8e545f with adjacent SHA256 index and existing chunk warnings. Synthetic observations only. No UAT or deployment.

### Owner reach in Ops (fc81b7cf3)
Shared validation and source disclosure for both owner views. Two sends to one account with response on second attempt count as one contacted account and one respondent. Channel posts are separate from private account and reply counts. Duplicate recipients, orphan responses and missing private evidence rejected. 93 Vitest cases, scoped TS and Ops boundary passed.
VINPOKER_OPS_BROWSER=1 VINPOKER_NATIVE_BROWSER=1 --booking-owner-http passed with synthetic snapshot via local PG17/PostgREST and isolated Chromium. Matched all six source lists, 3 private attempts to 2 accounts, 1 direct response (50%), 1 private peer, cashier denial cleared the section. Evidence D:/wt/vp-ai-deno-cache/vp-reach-w9KAKg/reach-{390,820,1440}.png. Full local Owner-enabled build passed in 82s, D:/wt/vp-ai-deno-cache/vp-build-fc81b7cf3-bc0d1e with adjacent SHA256 index and existing large chunk warnings. No live sends, read receipts, production or UAT.

### Daily AI cost evidence (f2fd10816)
Both Owner screens show settled USD and outstanding reservations separately. The mean covers only the opening concierge calls linked to verified resolved AI cases. Require full, unique case coverage with matching event IDs and settled charges. Round the mean half up to one micro USD. Exclude unrelated calls, staff work and follow-up costs. No inference about total cost per conversation.
Two new assertions failed before wiring. 99 Vitest cases passed including zero settled cost, rounding, duplicate attribution, missing settlement and scope checks. Scoped TypeScript and Ops boundary passed. VINPOKER_OPS_BROWSER=1 VINPOKER_NATIVE_BROWSER=1 --booking-owner-http checked synthetic data via isolated PostgreSQL and PostgREST, one 125 micro USD charge, one 300 micro USD hold, both request IDs and exact case, cashier denial. Chromium evidence D:/wt/vp-ai-deno-cache/vp-reach-ZVP5Q2/costs-{390,820,1440}.png. Full local build with both Owner flags passed in 64s D:/wt/vp-ai-deno-cache/vp-build-f2fd10816-84ef60 with adjacent SHA256 index. Existing chunk size warnings. No provider billing verification, production release or UAT.

### Owner private digest · migration 20270129000124
Local PG17/PostgREST with simulated Telegram, base b0b0ab2a4 plus this change.
Deno ownerRuntime_test.ts 9/9, --booking-owner-http and --migration-chain (121 targeted migrations) passed.
Frozen revision only. Two calls, one reconciled at 125 USD micros and one holding 300 micros.
No request identifiers in the message. Negative savings display extra work. Missing data,
empty calls and settled zero remain distinct. No provider invoice check, live delivery or UAT.

### Owner CSAT coverage · migration 20270129000125
Base 2b7f8dea2 plus this change. Count ratings in the same frozen revision and
check their rounded mean before displaying the score. No rating keys in delivery.
PG17/PostgREST --booking-owner-http failed the new assertion before wiring, passed
afterwards (revision 4, one rating of 4, simulated Telegram). Deno ownerRuntime_test.ts
10/10 and --migration-chain 122 targeted migrations passed. No live sends or UAT.

### Multi-service response loss after commit · base 87f45958a
Deno check --frozen localFood.ts and --trip-loss-http passed, PG17/PostgREST
D:/wt/vp-ai-deno-cache/vp-ai-00-NBLmmr. The fixture explicitly drops a successful
local confirm response after reading it. Assert recovery command without a registration
claim, replay the original Telegram button with a fresh callback ID and require exactly
one confirm RPC. Verify partial receipt, later replacement and both restarted lookups,
one Main TEST registration, two room nights and one replacement seat.
Synthetic Telegram and transport exception. No provider outage, UAT or production.

### Registration across account changes · base 7ea4e088d
Deno check --frozen localFood.ts and node tests/assistant/run-local.mjs --trip-switch-http
passed at D:/wt/vp-ai-deno-cache/vp-ai-00-EqLgZC. Same simulated private Telegram
peer, local PG17 and PostgREST. Capture the original registration button, use
authenticated unlink/start/confirm and service_role pair to change VinPoker actor,
then return to the first actor with a new binding. Both old button attempts denied
while unexpired with zero Main TEST registrations. New preview and confirmation
succeed. Old button still denied. Exactly one pending row matches fresh binding,
original actor, club and tournament. Sequential switches, no concurrent race claim.
No external Telegram, production or UAT.

### Registration vs unlink under row lock · base b535841c1
node tests/assistant/run-local.mjs --registration-link-race passed in local PG17,
D:/wt/vp-ai-deno-cache/vp-ai-00-f4nMdB. Two independent psql sessions use authenticated
unlink and service_role registration confirmation. A third observes the actual blocker
via pg_blocking_pids before releasing each transaction. Unlink first denies confirmation.
Rollback of the first confirmation leaves no registration or quote receipt. Committed
confirmation first preserves one pending registration matching reference, tournament,
club and player. All three deny replay while quotes remain unexpired after unlink.
Synthetic bindings, direct database RPC calls. No Telegram delivery timing or UAT.

### Registration callback ordering · base 7e7d3c22e
Before the change both register and reentry tests reproduced stale receipt delivery
when the simulated binding was revoked during answerCallbackQuery. Acknowledge
before server confirmation, check tool availability before RPC and on return.
Deno registration_test.ts passed 3/3 including shutdown during acknowledgement
and during confirmation. PG17/PostgREST --trip-switch-http passed after the change
at D:/wt/vp-ai-deno-cache/vp-ai-00-DdaPAT. Real database, synthetic Telegram.
No atomicity between database commit and external delivery. Revocation after
the last server check cannot retract a message in transit. No live sends or UAT.

### Service shutdown during callbacks · base 4f619929f
Three new checks failed before the fix. Deno booking, bundle, menu and journey
tests passed 7/7 after the fix. Simulated tool stops during room/ride and F&B
confirmation and after a partial bundle write. Suppress late replies and prevent
bundle lookup exposing a disabled component. Re-enable and recover the receipt.
Standalone read-only menu and food status remain under the menu control.
Local PG17/PostgREST with intercepted Telegram passed --trip-loss-http
(D:/flutter_cache/tmp/vp-ai-00-RP8Xl2) and --service-http
(C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-F3w1V9). These verify recovery,
replacement, duplicate confirmation and seat changes, not a live flag rollout.
No cancellation of committed orders, external delivery or production UAT.

### Separate private lookup and pairing switches · base 3fb3e18f3
VP_CUSTOMER_PAIR_ENABLED and VP_CUSTOMER_TICKET_ENABLED each require true.
Previously implicitly enabled. Include both explicitly in approved configurations
that require linking and ticket lookup. Restart for environment changes.
Check each before RPC and again before delivery. Disabled commands and bare
ticket references stay out of the FAQ pipeline. Already committed actions are retained.
Deno customerMain, customerRuntime, pairing, ticket, webhook and serverWebhook
24/24 passed after the initial missing-switch failure. Mutable test environment
and intercepted Telegram. PG17/PostgREST --http and --ticket-http passed locally
under %LOCALAPPDATA%/Temp/vp-ai-00-F579H3 and vp-ai-00-1IAOFr respectively.
No live environment change, Telegram send, deployment or UAT.

### Registration guidance under independent controls · base 77eaac91e
Three failures before wiring. Registration, re-entry and combined receipts keep
the registration reference and offer cashier guidance when TICKET is off.
Six locale strings, Vietnamese callback regression checks. Bundle help offers
only currently enabled combinations. Deno registration, bundle and ticket tests
8/8 passed. Isolated PG17/PostgREST --register-http passed with synthetic Telegram
under %LOCALAPPDATA%/Temp/vp-ai-00-CX7cUZ including concurrent receipt replay.
No live messages, language UAT or production change.

### Private campaign last consent check · base eba67dab7
Migration 20270129000126. Stop all private campaign workers before rollout. Apply
the migration before starting the matching sender. Reconcile old sending attempts
without replay. The new sender requires one authorization per attempt after claim,
bound to club, bot, peer, approved text, delivery window and consent revision.
Suppression is persisted. Unknown authorization never sends or auto-retries.
Deno privateSender_test.ts 14/14 after two initial failures. Local PG17 --campaign
(vp-ai-00-8f3jTF) checked withdrawal between claim and authorization, body drift,
wrong scope, replay, receipt and approval races. --migration-chain passed 123
targeted migrations (vp-ai-00-t4Zljt). Evidence under D:/wt/vp-ai-deno-cache.
Telegram simulated separately. Revocation after authorization cannot recall an
in-flight send. No live provider, DB apply or UAT.

### Private sender integration · base 7fd775075
Deno check --frozen localPrivateCampaign.ts and node tests/assistant/run-local.mjs
--private-http passed (D:/wt/vp-ai-deno-cache/vp-ai-00-bMKWh2). Two synthetic
recipients under one reviewed and approved batch. After the first claim, before
returning the response to the sender, withdraw via authenticated PostgREST.
The private sender receives suppressed, makes zero Telegram calls, then obtains
one protected accepted receipt for the other peer. Verify timestamps, attempt
and receipt states from PG17 before and after a new Deno process sees empty.
--campaign regression passed after adding the fixture branch. Intercepted Telegram,
local auth and synthetic marketing tables. No live provider or production UAT.

### Campaign delivery through Owner day · base ba5fa5fcf
Deno check --frozen localPrivateCampaign.ts and --private-http passed at
D:/wt/vp-ai-deno-cache/vp-ai-00-CiOhCD. With two targeted accounts and one
suppressed, replayed direct responses to the same message number in two chats.
Authenticated Owner summary stayed at zero responses for the suppressed peer,
then counted one after the accepted peer replied twice with the same update.
After restart the daily snapshot matched the accepted attempt ID in all three
source lists. Previous day was empty. Simulated a 06:00 receipt and 06:01
response inside a rolled-back local transaction. First run lacked migration 14
for the post-trigger snapshot reader. Restored that dependency in the fixture.
Real PG17/PostgREST, synthetic Telegram, no production or UAT.

### Campaign outage isolation · base 9e0354c13
When the private campaign worker fails, keep the customer and staff reply loop
running. Monitor stderr for "Private campaign worker stopped". Reconcile pending
attempts before restarting the supervised process. No automatic private retry.
Deno customerMain, customerRuntime and privateSender 26/26 after reproducing
the failure. Two simulated support polling cycles, one claim and one failed
authorization, no finish or retry and a single redacted warning.
Deno check --frozen localPrivateCampaign.ts and --private-http passed in
%LOCALAPPDATA%/Temp/vp-ai-00-IENERR. Real PG17/PostgREST, simulated Telegram.
Five peers: opt-out, accepted, unknown provider outcome, rejected and lost
authorization response. The last remains sending for review. Verified distinct
attempts, authenticated history, no replay on restart, only accepted receipt and
its direct reply counted in summary and Owner day. No live provider or UAT.

### Isolate customer and staff delivery failures · base c490c65ed
The dedicated service keeps serial dispatch. A thrown claim or receipt error
stops only the affected reply worker until process restart. Monitor stderr for
"Customer reply worker stopped" and "Staff reply worker stopped". Reconcile the
affected outbox before restart. If both workers stop, fail the service as before.
Do not assume that the failed queue is draining while the other is healthy.
Deno customerMain, customerRuntime, privateSender and replyWorker tests passed
36/36 after the three new cases failed before the change. Simulated Telegram and
storage errors after send for customer only, staff only and both. One send per
peer, healthy queue polled again, no failed queue replay, redacted diagnostics.
No database changes, external messages, supervisor rollout or UAT.

### Owner reply delivery at cutoff · base 1afaababa
Migration 20270129000127 partitions the existing unconfirmed bot reply cohort
queued during the operating day. Preserve exact event keys in the frozen report,
release only counts to private Telegram. Not an all-time backlog or live status.
OwnerRuntime 11/11 and PG17/PostgREST --booking-owner-http passed in
D:/wt/vp-ai-deno-cache/vp-ai-00-HbaBKU. Revision 4 matched two queued, one
awaiting acknowledgement, one unknown and one suppressed. Claims and receipts
at 06:00 excluded from prior day state. Historical revisions remain unchanged.
--migration-chain passed 124 targeted migrations. Simulated Telegram, no UAT
or production. Web continues to show the original combined unconfirmed list.

### Reply status on both Owner screens · base 2764790d0
Each group must match the complete frozen unconfirmed event list and its own
count. Missing, duplicate and foreign evidence must not appear as zero.
119 Vitest tests, scoped tsc and Ops boundary passed. First browser run found
a fixture reading yesterday before 07:00. Move its two-day timing case to
completed local days. No changes to live cutoff rules.
PG17/PostgREST --booking-owner-http with VINPOKER_NATIVE_BROWSER=1 and
VINPOKER_OPS_BROWSER unset then 1. Chromium 390/820/1440 exact event matches
and cashier denial passed. Evidence under D:/wt/vp-ai-deno-cache in
vp-delivery-FBe8Fw (Owner) and vp-delivery-UPaQ60 (Ops).
Full Vite build with both report flags passed in 66s, existing chunk warnings.
vp-build-2764790d0-d5f189 with adjacent SHA256 index. Synthetic data only.
No production release, physical device tests or UAT.

### Pending migration placement · base c5a9f8430
The 127 new 20270129 AI SQL files belong to supabase/pending-migrations.
All 127 blobs moved unchanged (R100). No active Floor catalog or CI edits.
Do not apply this directory in filename order. In the isolated runner only,
17 and 48 are negative rollback cases, 111 replaces 85 before 86, and
106/107 are separate activation checks after the other definitions. The
archived-schema run excludes scheduler activation. Promotion requires separate
review of exact targets, current ledger, dependencies, rollback and owner approval.
Local check-migration-control, its 10 contract tests, check-migration-catalog
and promotion --static passed. No live ledger input or production validation.
260 explicit SQL references resolved. PG17 --migration-chain passed 124
targeted migrations in vp-ai-00-ffHJuK. --archived-schema passed in
vp-ai-00-07urUB including native Cashier, Floor, re-entry, Dealer, concurrent
waiver and partial bundle recovery. Evidence under D:/wt/vp-ai-deno-cache.

### Native operations with AI data unavailable · base 40180bc4f
PG17 --archived-schema D:/wt/vp-ai-deno-cache/vp-ai-00-IJanDM loaded 122
selected pending migrations without scheduler activation. A second connection
held AccessExclusiveLock on all 54 public assistant tables before and after the
native transaction. No link or ticket calls in isolated mode. Checked native
tournament creation, registration, cash, Floor move, Dealer Swing and break.
One applied movement for the exact club, tournament, player and registration.
One active seat in the destination session, one active and a cancelled draw receipt.
After release the original archived modes and race suites passed.
Shared locker regressions passed. --food-native %LOCALAPPDATA%/Temp/vp-ai-00-3m3eIQ
tested walk-in payment, cancellation, reporting and Cashier with 21 locked tables
on the separate F&B fixture. --swing-isolation D:/wt/vp-ai-deno-cache/vp-ai-00-XUbGWm
confirmed prior schedule delete lock timeout and post-release recovery.
Synthetic records, isolated archive and native routines. No production outage,
live kill-switch exercise or device UAT.

### VP-AI-04 / 05 — Follow a bundle registration through Cashier and a table move

Revision is the commit introducing this section (parent 04f640293). Local PG17 + PostgREST
+ Deno, simulated Telegram, synthetic clubs, cash and seat history. Frozen localFood.ts check passed.
- PASS `--trip-http` (D:/wt/vp-ai-deno-cache/vp-ai-00-Xp4ip4). Follow the bot-created Main TEST
  reference from unverified through two Cashier RPC installments with same-key retries.
  Ticket shows 400,000 received and 700,000 remaining, then paid and waiting, then table 8
  seat 4 and seat 6. Other chat denied. Exactly two movements totaling 1,100,000 VND
  received and applied. Original bundle receipt unchanged and three inventory units reserved.
- PASS `--service-http` (D:/wt/vp-ai-deno-cache/vp-ai-00-yqlxxn). Regression for shared
  seat fixture including duplicate food confirmation, move, kitchen review and unlink.

No real payment, native Floor seat assignment, external delivery, UAT or production claim.

### VP-AI-03 / 04 / 05 — Owner sources for the settled Telegram trip

PASS `--trip-http` at the commit adding this entry (parent 610a6c980), isolated PG17,
PostgREST and Deno, simulated Telegram. Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-sSUU6N.
The actual snapshot triggers attach the same bot registration and tournament, both
Cashier movement IDs, paid status, one two-night room and one ride to their sources.
A window ending at registration excludes this trip. The second club has neither
movement, registration nor booking attribution. Fixture loads the support table DDL
from migration 13 and inserts controlled windows directly. No scheduler, delivery,
production or owner UI acceptance inferred.

### VP-AI-07 / 03 — Paid seating revisions and internal Owner claim

PASS `--trip-http` at the commit adding this entry (parent b6864d4d8), isolated PG17
+ PostgREST + Deno, simulated Telegram. Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-hQNtqc.
Fixture setup attempts QDmCHy and keE6OP found existing club_settings and timezone.
Final fixture uses the existing schema. Capture migrations 105 and 112, a synthetic
due date and a fixed cohort window exercise two directly inserted revisions. The
paid bot registration remains waiting in revision 1 and is seated after the move
in revision 2. The service role cannot claim via the customer bot. Internal claim
returns revision 2 to the linked owner with matching waiting and seated totals,
one bot order, one room, two nights and one ride, without the registration UUID.
Second claim returns null. This exercises the selected claim wrappers in the
fixture, not the full cron chain, live Telegram transport, UAT or production.

### VP-AI-07 — Internal delivery after an ambiguous trip digest

Revision introducing this entry, parent fb88fcf0c. Frozen Deno check localOwnerHttp.ts passed.
- PASS --trip-http (D:/wt/vp-ai-deno-cache/vp-ai-00-xhdk2C). Load Owner RPCs before
  PostgREST starts. The worker calls claim and finish against PG17 for both controlled
  snapshots. Simulated Telegram loses the first response after protected dispatch to
  owner chat 82. Revision 1 stays unknown without a message ID. Revision 2 includes
  the updated seated cohort, bot registration, room nights, ride and digest link
  without the ticket reference. It finishes accepted with message 42. Separate fresh
  Deno processes after each attempt found no replay. Direct SQL probe rolled back.
- PASS --owner-http regression (vp-ai-00-4yPAFi) for the shared adapter including
  opt-in, concurrent ticks, restart and persisted receipt.

Manual worker ticks and synthetic due dates. No live cron, Telegram or production test.

### VP-AI-07 — Wall-clock Owner dispatch

At the revision introducing this entry (parent 6b1379ef2), set VP_TEST_OWNER_CRON=1
only for the isolated run-local.mjs --booking-owner-http process to exercise the
same scheduleOwnerDispatch function as ownerMain. Allow up to five minutes for
the next UTC minute 01, 06, …, 56. Only this local mode extends the disposable
PostgREST token and child process time limits. It stops after one firing.

- PASS Deno.cron fired 2026-12-28T17:36:00.084Z in vp-ai-00-4nkr7y under
  D:/wt/vp-ai-deno-cache. Two concurrent dispatches returned accepted and empty.
  Checked revision 4 digest text and a single PG17 receipt (117, accepted, 42).
- PASS --owner-http without the option in vp-ai-00-INI26R and frozen typechecks
  with and without --unstable-cron.

This exercises actual Deno scheduling with prebuilt synthetic snapshots and
intercepted Telegram. No pg_cron activation, live Telegram or production UAT.

### VP-AI-07 / 05 — Native pg_cron through Deno dispatch

Fixture revision introducing this entry, parent 95410b0d8. Disposable PostgreSQL
17.11, private WSL copy with pg_cron 1.6.8-1.pgdg24.04+2 extracted locally
(extension SQL version 1.6). The newer package required PG 17.12 and failed to
load before cluster startup. No system-wide install. PG background workers,
loopback PostgREST, actual Deno.cron, intercepted Telegram only.

- Applied the targeted 124-script pending sequence in the isolated DB, excluding
  17, 48 and 85, substituting 111 for 85 and activating 106/107 last. Seeded
  two TEST clubs, one subscription, one expired draft and one confirmed pickup.
- At 00:40, 00:45 and 00:50 on 2026-12-29 UTC+07 each job succeeded. The proof
  rejected a single run before the third tick. One revision for the opted-in
  club only, business day 2026-12-27 in Etc/GMT0, 06:00 to next 06:00, captured
  within the first scheduled SQL execution. The other owner was denied.
  Only the confirmed pickup survived. No failure rows.
- Deno fired at 2026-12-28T17:46:00.028Z. Two workers competed, one accepted
  receipt (bot 222, message 42, revision 1), no duplicate after restart.
  Unscheduling both jobs left zero jobs and one snapshot. Cluster stopped.
  D:/wt/vp-ai-deno-cache/cron-proof-VBhr8j.log SHA-256
  616f492d03e2f0ba44ae27c26df10ca358e568427fd5431b6052c229e7c9f324.
- PASS default --migration-chain regression in vp-ai-00-68FCFO with simulated
  scheduling, rollback, isolation, retry, recovery and concurrent reads.

For a single host with PG17 + compatible pg_cron, Node, PostgREST and cached
Deno dependencies, run node tests/assistant/run-local.mjs --pg-cron as a
non-root user with ports 56483/56484 free. Allow 17 minutes. The option uses
its own fresh cluster and skips obsolete activation scripts. This run exercised
the stages separately across WSL and Windows, including cron-proof.pg17.sql,
not the single-host command end to end. No production activation, live
Telegram receipt, 07:00 exact-boundary wall-clock observation or UAT.

### VP-AI-07 — Verified AI work and invitation response in the private digest

Revision introducing this entry, parent 4dd8bc451. Pending CRITICAL migration 128
wraps the service-only claim for the same club/day/revision. Verified cases
are unique event references in resolved feedback received that day. Invitation
response counts instead use replies sent during the day with a resolution
decision before close. Ratings alone are not resolution decisions. No case IDs
or source events are added to the Telegram job. Legacy missing data is distinct
from zero and a zero denominator has no percentage.

- PASS isolated PG17/PostgREST --booking-owner-http vp-ai-00-H57fyn with
  one measured AI case, two invitations, one response (50%), one silent,
  protected aggregate delivery, grant checks and no duplicate claim.
- PASS --migration-chain vp-ai-00-6y6QEP targeted 125 scripts, inert schedules.
- Frozen Deno localOwnerHttp.ts typecheck passed. Owner runtime tests initially
  stopped on grammY environment access. With --allow-env all 13 passed.

No live Telegram, pg_cron rerun on 128, migration promotion or production changes.

### VP-AI-07 — Closing queue and carry-over in the private digest

Revision introducing this section, parent e1f4715bc. Pending CRITICAL migration
129 uses the claimed revision's source sets. Each case is either waiting,
assigned or closed at cutoff. Opening excludes new cases and carried excludes
new cases from the two pending states. Repeated assignments do not create new
cases. Longest wait uses the stored waiting duration, not the time since opening.
Absent or inconsistent source sets omit the queue aggregate. No case IDs sent.

- PASS --booking-owner-http vp-ai-00-uqc587 (local PG17/PostgREST, simulated
  Telegram). Includes returned case waiting 3600 seconds, prior case closed,
  synthetic carry-over, missing and overlapping sources, bad totals, grants,
  revision 4 digest and receipt.
- PASS --migration-chain vp-ai-00-ZSzqgA, 126 selected scripts, inert cron.
- Frozen Deno localOwnerHttp.ts typecheck and 15 ownerRuntime tests passed.

No live delivery, native scheduler rerun for 129, production apply or UAT.

### VP-AI-07 — Bounded morning digest

Revision introducing this entry, parent 561a2ddf4. Stress fixture reproduced a
split surrogate in an 80-unit club label (3607-unit synthetic report). Clip at
grapheme boundaries. Prioritize support outcomes, backlog, time, registrations
and bookings. Keep a single protected receipt and the intact day link when
details exceed the message budget. Normal reports retain the full KPI sections.
PASS 17 cached frozen ownerRuntime tests including 4096/4097 boundary and
large counts. Frozen ownerMain and localOwnerHttp typechecks passed. PASS
--booking-owner-http vp-ai-00-BtssSw with isolated PG17, PostgREST and intercepted
Telegram. No external delivery, physical device UAT or production change.

### VP-AI-07 — Keep the Telegram report scope through primary login

Revision introducing this section, parent da1f48670. Three failing sign-in
navigation cases reproduced before the fix. The digest carries only club/date
through login. A canonical digest target survives password sign-in and an
already-restored session. Ops document routing remains separate. The destination
still resolves authorized clubs and validates dates before reading a report.
PASS 36 tests in OwnerDigestLogin, Auth.opsReturn, OwnerDailyDigest.date,
opsSharedSessionNavigation and ownerDailyDigestClubSelection (Vitest/jsdom,
mocked auth). TypeScript via tsconfig.app options with the affected pages,
test and dependencies returned zero diagnostics. Vite build with Owner and
Daily enabled locally passed in 128s with large chunk warning. Build evidence
C:/Users/Lenovo/AppData/Local/Temp/vp-build-da1f48670-e1aaab/assets/digestNavigation-DlIUlHM1.js.
No real login, physical devices, deployment, or change to server grants.

### VP-AI-07 — Account-scoped daily report state

Revision introducing this section, parent a84ad5c7b. Before correction, React
Profiler observed the previous finance link in the first render after an owner
switch on both routes. Ops also retained an in-flight read on the same club/day.
Remount report state on identity changes, primary role/loading changes and Ops
verification revision changes. The original requested club remains explicit.
No server permission changes.

PASS 40 Vitest cases across five navigation/digest files, then 21/21 in the
expanded date suite including two further cases for denied club and verification
renewal. Mocked accounts and jsdom. tsconfig.owner-digest.json --noEmit passed.
Vite with local Owner/Daily flags succeeded in 66 seconds, large chunk warning.
C:/Users/Lenovo/AppData/Local/Temp/vp-build-a84ad5c7b-31d49e/assets contains
OpsOwnerDailyDigest-BzDBXr5E.js and OwnerDailyDigest-CzGEBwma.js.
No live account switch, physical-device UAT or production deployment.

### VP-AI-04 — Private ticket questions with a single reference

Revision introducing this entry, parent d066df01a. Previously a question
containing a ticket reference returned usage instructions. A bounded list of
read-only seat, payment and registration phrases in six languages now uses the
same assistant_ticket read as a bare code. Ambiguous references and requests to
cancel or refund never initiate a ticket read or mutation. No prose forwarded
to the ticket RPC. Response locale still follows Telegram language settings.

PASS 22 frozen Deno tests (ticket, webhook, customerMain, loopback enabled)
and typechecks for localFood and customerMain. Initial private question test
failed before the parser change. Isolated PG17/PostgREST --trip-http ohUm8Z
verified a natural partial-payment question, moved seat and other chat denial.
--service-http AUGZNA verified the question after move and after unlink with
the same F&B journey. Synthetic fixtures and simulated Telegram only.

### VP-AI-04 — Answer a direct reply to a protected ticket receipt

Revision introducing this entry, parent 2eb7bcf19. A supported seat or payment
question with no typed reference uses only a prior protected message from the
same bot in the same private chat. It must have an explicit /ticket line and a
single distinct code. The customer never inherits permission from the parent.
The normal assistant_ticket read checks the current binding and registration.
Missing or ambiguous context returns instructions without guessing a ticket.

The new question failed before implementation. PASS 22 frozen Deno tests with
loopback, including six languages, unrelated chat, forwarded or unprotected
parent, missing command, wrong bot, future message and conflicting codes.
Frozen localFood and customerMain typechecks passed. Isolated PG17/PostgREST
--trip-http k3ryNG used the recovered bundle message after restart to retrieve
the current table 8 seat 6. --service-http Y77A57 denied the old receipt after
unlink. Telegram metadata and transport simulated. No production changes.

### VP-AI-02 / 04 — Keep unscoped ticket questions with the assigned agent

Revision introducing this entry, parent b3390f62f. Before the change both
Vietnamese seat and English payment questions with no reference skipped the
active assignment. The staff router now handles these questions before usage
guidance. Explicit ticket commands, references and trusted protected receipt
lookups still use the private path. Only the customer's own text goes to the
inbox. No parent receipt is copied there. On routing failure, retry instead of
letting the bot answer over the agent.

PASS 27 frozen Deno tests with loopback including two previously failing
assignment cases, reference-free guidance and protected lookups. Frozen
localHttp and customerMain typechecks passed. Isolated PG17/PostgREST --http
vp-ai-00-idAPEX delivered both schedule and seat questions once despite duplicate
updates. No automated reply while assigned. One accepted staff reply with
concurrent dispatch and replay. Synthetic Telegram only, no production change.

### VP-AI-04 / 02 — Private ticket routing
Revision introducing this entry, parent 204d90d16. Regression reproduced for incomplete references, ambiguous receipts and public reentry questions. Tested examples of malformed codes return guidance without lookup or forwarding. Assigned staff still receive ordinary schedule and seat questions once.
Deno 2.8.0 frozen check localHttp.ts + customerMain.ts and 28 tests (ticket, webhook, customerMain, serverWebhook) passed. Isolated run-local.mjs --http passed with PostgreSQL 17, PostgREST and simulated Telegram, evidence D:/wt/vp-ai-deno-cache/vp-ai-00-iLAiPF. No live channel, production or UAT claim.

### VP-AI-04 / T184 — Waiting for seat with settled payment
Revision introducing this entry, parent 9c170c64a. Reproduced a false full-payment response with a nonzero remaining amount. Require matched collection, positive received amount, zero balance and waiting seat. Missing or inconsistent evidence now prompts Cashier review without asking for payment.
29 Deno tests passed (ticket, webhook, customerMain, serverWebhook), including six locales. Isolated run-local.mjs --ticket-http passed with PostgreSQL 17 and PostgREST, simulated Telegram, evidence D:/wt/vp-ai-deno-cache/vp-ai-00-jaHERe. Covered partial to settled, seat movement, missing proof, refund and unrelated chat. No live payment, production, browser or UAT claim.

### VP-AI-03 / 07 — Owner cancellation queue
Revision introducing this entry, parent 63760a52d. Telegram summary retains room and ride cancellation counts when details are omitted. Check opening + received = approved + declined + pending and reconcile released units with the snapshot rule (one ride or 1–32 room nights per approval). Inconsistent inputs show a reconciliation warning, absent data remains unavailable.
18 Deno ownerRuntime tests passed, including simulated sends with invalid counts and long reports. Isolated PostgreSQL 17 + PostgREST run-local.mjs --booking-owner-http passed (06:00 rollover, original order attribution, inventory, scheduled receipt and concurrent usage). Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-HiPVDF. Telegram simulated, no production or UAT.

### VP-AI-03 / 07 — Open F&B orders at cutoff
Revision introducing this entry, parent c3a0de9a9. Pending migration 20270129000130 after 129. For the claimed club, day and revision, use report.food.created from the frozen bot cohort minus the union of shipped and cancelled IDs. Intersect the remainder with paid IDs. This excludes prior-day orders and is not net revenue or a live queue. Missing or invalid membership does not imply zero. No order IDs sent to Telegram.
19 Deno ownerRuntime tests passed. Isolated run-local.mjs --booking-owner-http passed (PostgreSQL 17, PostgREST, simulated Telegram), evidence D:/wt/vp-ai-deno-cache/vp-ai-00-1YzuxC. SQL checked overlapping milestones, duplicate and foreign IDs, missing and empty lists and grants. HTTP asserted 3 created, 1 open, 0 paid open at cutoff. No production apply, live channel or UAT.

### VP-AI-03 / 07 — Web drill-down for open food orders
Revision introducing this entry, parent 89bc44e3c. OwnerSupportDay uses validated frozen food ID arrays for both lists. Created minus shipped or cancelled, then intersect with paid. No new fetch or write. Same cutoff and created-day cohort as Telegram.
Regression reproduced before implementation. OwnerSupportDay.test.tsx passed 79/79 including overlapping shipped/cancelled and separate paid and unpaid open orders. Scoped tsc tsconfig.assistant-owner.json passed. Isolated Chromium component build with synthetic RPC data passed 390, 820 and 1440 px, one open ID and zero paid open, no horizontal overflow. Evidence D:/wt/vp-ai-deno-cache/vp-owner-ODQFfv/food-*.png. No full app build, physical device test, live RPC, production or UAT.

### VP-AI-01 — Multiple questions in a reply to an event
Revision introducing this entry, parent c586f04e8. Reproduced context loss in all six locales. Scope ambiguous schedule matches to the still-eligible parent version only when the entire turn is compatible. Cover price plus airport arrival, both orders of an event switch, ambiguous flight and stale parent. Distinct from the numbered FAQ probes.
188 Deno tests passed across conversation, publicKnowledge, calendar, quality, schedule, webhook and serverWebhook. Isolated PostgreSQL 17 + PostgREST run-local.mjs --http passed, evidence D:/wt/vp-ai-deno-cache/vp-ai-00-j96KnL. A reply to receipt 21 returns both price and start time, then a standalone price question requires clarification. Simulated Telegram, no production, UAT or full matrix claim.

### VP-AI-01 / 04 — Personal table questions in public and mixed turns
Revision introducing this entry, parent 774c9ad50. Seven failing checks reproduced. Recognize the six modelEval table questions on protected receipts. Exclude recognized private segments from FAQ answers and selector calls even when a public article uses the same question. Mixed questions delimited by question marks or newlines retain applicable public answers and request staff help.
273 Deno tests passed across conversation, calendar, support, services, ticket, publicKnowledge, quality, schedule, webhook and serverWebhook. PostgreSQL 17/PostgREST run-local.mjs --http passed including receipt context, two clubs, replay and assignment, evidence D:/wt/vp-ai-deno-cache/vp-ai-00-AzrKSB. Simulated Telegram and selector. No live model run, whole-matrix acceptance, UAT or production.

### VP-AI-05 — Verify the displayed standalone booking before confirming
Revision introducing this entry, parent f9846b11d. Reproduced a confirm call despite a changed price. Read the scoped journey before confirmation, compare the rendered offer, and return existing results on replay. Unavailable link or mismatch gives a protected lookup command. The server remains responsible for final validation under lock. Cancellation unchanged.
Deno check localJourney.ts customerMain.ts and 4 booking, journey and bundle tests passed, including loss, missing binding and replay without another confirm. Isolated PostgreSQL 17/PostgREST evidence under D:/wt/vp-ai-deno-cache/ with simulated Telegram:
- vp-ai-00-n5JLgp --journey-http changed displayed total, double confirmation, inventory and receipt.
- vp-ai-00-Ahxigq --trip-http registration, two nights, pickup, retries, Owner sources.
- vp-ai-00-ENcLfA --trip-loss-http lost ride, replacement only and both receipts after restart.
No live Telegram, production, UAT or full matrix claim.

### VP-AI-05 — F&B displayed offer integrity
Revision introducing this entry, parent ed1507832. Reproduced changed text reaching confirmation. Bind the 63-byte button to the quote ID, Telegram message ID and displayed text. The checksum detects mismatches only. Server quote, current destination, payment and authorization checks remain authoritative. Old buttons without a tag fall back to /food lookup and never issue confirm. Use a new quote only after checking order status.
7 Deno tests passed including changed seat, total, quantity, missing text, stop controls and retries. Deno check localFood.ts customerMain.ts passed. Isolated PostgreSQL 17/PostgREST with simulated Telegram under D:/wt/vp-ai-deno-cache/:
- vp-ai-00-s25LnY --food-http concurrent confirmation, response loss, restart, closed session and bundle recovery.
- vp-ai-00-t9E2hV --service-http partial payment to paid waiting, seat, duplicate confirmation, move, kitchen review and unlink.
No production, live channel or UAT.

### VP-AI-04 — Registration and re-entry confirmation display
Revision introducing this entry, parent 76cc10422. Reproduced altered display and late preview after stop in both modes. Check the mode, quote ID and displayed text before confirming. Old untagged buttons require a fresh quote. This consistency tag does not authorize writes. Cashier retains enforcement. Recheck enablement and expiry before sending.
11 Deno tests passed including lost response, changed name/total, absent text, expiry and shutdown. Isolated PG17/PostgREST with simulated Telegram under D:/wt/vp-ai-deno-cache/: vp-ai-00-FGNAns --register-http and vp-ai-00-HM3Y2U --trip-switch-http (old preview rejected after switch and return, fresh binding succeeds). After adding stop and expiry rechecks, vp-ai-00-XybznU --register-http passed including concurrent confirmation, free rake and receipt. No production or live channel.

### VP-AI-06 — Owner stop for approved private batches
Revision introducing this entry, parent 231ee0e5e. Pending migration 131 depends on replacement 111, 87 and 126. Owner-only permanent stop for one approved private audience, not the channel post. Record actor, count and timestamp once. Suppress queued and claimed but not authorized recipients. Previously authorized work may still deliver. A worker holding an already suppressed claim may receive null authorization and stop without sending.
Isolated PostgreSQL 17/PostgREST --private-http D:/wt/vp-ai-deno-cache/vp-ai-00-Qv5fAN. Transactional fixture with five recipients checked owner, tenant, replay, four suppressed and one authorized retained, then rolled back fixture changes before simulated transport tests. Concurrent stop versus final authorization not exercised in parallel.
CampaignReview 9/9 and scoped marketing tsc passed. Chromium private-ui.local.cjs synthetic RPC component build at 390, 820, 1440 checked back, confirm, refresh, two accepted and 49 stopped. D:/wt/vp-ai-deno-cache/vp-private-aWg4pJ/stop-*.png. No full app build, physical device, live Telegram, production or UAT.

### VP-AI-06 — Concurrent stop vs final private authorization
Parent f92c4a149, migration 131. Two separate disposable PG17 fixtures with five synthetic recipients and one claimed attempt. The shared overlap harness observed pg_blocking_pids before releasing the first transaction. Both tests replayed stop and authorization, checked no remaining claims, attempted receipt completion and matched all five recipient states to the owner summary.
- run-local.mjs --private-stop-first passed at D:/wt/vp-ai-deno-cache/vp-ai-00-hB4vae. Stop suppressed five, authorization returned null and the simulated acceptance was rejected.
- run-local.mjs --private-authorize-first passed at D:/wt/vp-ai-deno-cache/vp-ai-00-h50Kl0. One prior authorization retained its simulated receipt and four were suppressed.
This closes the parallel SQL check left open in the previous entry. No Telegram delivery, production or UAT.

### VP-AI-06 — Continue scheduled polling after a verified owner stop
Parent 2261adb86. Pending migration 132 after 126 and 131. Previous stop-first evidence showed null, which the sender treats as an authorization outage. The wrapper returns false only for a matching suppressed claim with the batch stop timestamp. No extra authorization path. Wrong club, bot, chat, attempt and ambiguous replays remain null.
27 Deno tests passed (privateSender and customerMain), including mocked suppression followed by a scheduled acceptance and independent outage isolation. PG17 disposable evidence under D:/wt/vp-ai-deno-cache/:
- vp-ai-00-GYIeMV --private-stop-first observed blocking, false on stop and replay, zero accepted.
- vp-ai-00-F3kJ5l --private-authorize-first observed blocking, one authorized, null on replay.
- vp-ai-00-gOEB7E --private-http PostgREST opt-out, timeout, lost authorization response, restart and Owner counts.
Simulated providers. No live Telegram, production or UAT.

### VP-AI-00 / 07 — Full pending sequence through 132
Parent 14ec047ca. The two isolated runners require at least 132 contiguous candidate versions. Omit obsolete 17 and 48, replace unapplied 85 with 111 before 86. No change to older migrations. PostgreSQL 17 disposable evidence under D:/wt/vp-ai-deno-cache/:
- vp-ai-00-prcWbB --migration-chain passed 129 selected scripts including 106 and 107 with inert cron. Checked eight final signatures across anon, authenticated and service_role, stop table RLS, empty foodWork vs missing, duplicate jobs rejected, daily ownership and concurrent recovery.
- vp-ai-00-j2eaw6 --archived-schema passed 127 scripts without activation on the pinned schema-only baseline. Native Tournament, Cashier, Floor and Dealer Swing ran with 55 assistant tables locked. Checked off/on/priced/waiver paths, replacement binding, concurrent confirmations, partial trip, retained services and Owner reconciliation.
This is not a production catalog comparison, F&B shutdown retest, native scheduler run, UAT or release approval.

### VP-AI-05 / 07 — Native F&B delivery while assistant tables are locked
Parent 6dcb06644. PG17 --archived-schema using the pinned schema-only archive and 127 pending scripts, no schedules. Initial fixture wfe2dZ retained the guest sub and was denied. Explicitly assert guest denial and set both test identity fields for the owner. D:/wt/vp-ai-deno-cache/vp-ai-00-3FoBwu passed with 55 assistant tables under ACCESS EXCLUSIVE in another session.
Native counter creation and retry, refused unpaid delivery, payment and retry, partial then complete shipment with retries, two delivered lines, one event per transition and 65000 VND synthetic revenue. No inventory-tracked items in this case. Native Tournament, Cashier, Floor, Dealer Swing, concurrent registration, waiver and partial trip regressions also passed. This exercises database independence, not full runtime shutdown, live payments or UAT.

### VP-AI-07 — Customer service shutdown and outstanding receipts
Parent ddcdb9517. Four failing shutdown probes reproduced on customer and staff lanes. The service now stops webhook admission and delivery together, drains worker settlement and requires a fresh instance after shutdown. Customer entry point handles SIGINT and, outside Windows, SIGTERM.
42 Deno tests passed (customerMain, customerRuntime, replyWorker, privateSender, cached frozen with loopback). Aborting during claim sends nothing and finishes the matching attempt with null message. Aborting during simulated send preserves provider message 99. Both reject subsequent webhook admission with 503. A pre-aborted instance does not poll or restart. No OS signal injection, live Telegram, Owner process shutdown, production or UAT claim.

### VP-AI-07 — Internal bot shutdown and receipt drain
Parent b677c6439. Reproduced late subscription writes during body parsing and late notices after subscription. Internal service stop disables admission, cancels scheduled polling through its entry point and awaits outstanding commands and delivery settlement. Owner main handles SIGINT and SIGTERM outside Windows, SIGINT on Windows.
Deno frozen check ownerMain.ts localOwnerHttp.ts with unstable cron passed. 24 Owner tests passed, including five paused stages (body, subscription, shifts, claim, send) with mocked transport. Confirmed immediate local Deno cron abort without dispatch. PG17/PostgREST run-local.mjs --owner-http passed at D:/wt/vp-ai-deno-cache/vp-ai-00-arwuQh including opt-in, concurrent ticks and stored receipt after restart. No OS signal injection, real Telegram, UAT or production.

### VP-AI-07 — Windows process-level shutdown
Parent 1e0c05b0e. Both entry points now handle SIGBREAK on Windows. Before the change a console break during claim was followed by an attempted Telegram send and further polling. Run Python 3.11 tests/assistant/stop-process.py with the path to Deno 2.8.0 as the only argument and DENO_DIR pointing to the populated cache. Uses hidden console, dedicated child process groups and loopback ports 8090 and 8091. Only the worker under test receives CTRL_BREAK_EVENT.
Deno frozen check of both main modules passed. Both real entry processes observed break and exited 0. Customer completed the paused claim with null receipt and no outgoing send. Owner returned HTTP 204 for the in-flight subscription without a late notification. Telegram and DB transports simulated, no production or UAT. SIGINT and Unix SIGTERM not exercised here.

### VP-AI-07 — Invalidate period totals during daily snapshot changes
Parent 3a768f5bf. Reproduced stale monthly sources after correction. Unmount period view while loading the daily snapshot, including conflict and retry paths. Reopen the period to query current revisions. OwnerSupportDay.test.tsx 79/79, assistant-owner typecheck and local Chromium 390/820/1440 passed (mock RPC, D:/wt/vp-ai-deno-cache/vp-owner-VkVCJ7). No live UAT or deployment.

### VP-AI-07 — Model deadline during cost reservation
Parent 38806766e. A synthetic 5.1s reserve response exceeded the real selector timeout. Regression failed before fix, then cached frozen Deno budgetSelector_test.ts and localSelector_test.ts passed 8/8. Expired requests settle zero once before dispatch. Missing usage after dispatch still retains the hold. Mock RPC and inference only. No listener on local port 8000 for live model evaluation.

### VP-AI-01/04 — Private seating questions across six locales
Parent 1b331524c. Six additional phrasings failed the public selector isolation check before the change. Cached frozen Deno quality, ticket, webhook and conversation suites passed 150 checks after routing fix. Extended receipt assertions then passed all 8 ticket tests including protected same-chat replies, explicit references, conflicting codes and trailing cancellation. Mock Telegram transport and ticket source. No live model or production.

### VP-AI-04 — Ticket outage and recovery
Parent 5d327167f. Reproduced missing guidance on protected receipt reply during lookup outage. Deno cached frozen ticket and webhook tests passed 13/13. Expanded ticket suite passed 8/8 with actual five-second abort signal, six locale responses, transport failure, HTTP 503, malformed JSON and fresh lookup after recovery. Mock ticket RPC and Telegram. No live Floor writes, Telegram or UAT.

### VP-AI-07 — Owner Telegram journey coverage and actionable summary
Parent 63158fb57. Absent bundle counts previously omitted the section (red regression). All six counts must be safe nonnegative integers to display totals. Booking reviews, partial journeys and uncertain staff replies now stay in the summary. Deno cached frozen ownerRuntime_test.ts and ownerService_test.ts passed 25/25, including missing vs zero, large message and 4096 boundary. Synthetic claims and intercepted Telegram only.

### VP-AI-07 — Filter bot registration receipts by reconciliation state
Parent f93fa70be. Mixed verified/review/refunded test failed before UI change. 80 OwnerSupportDay tests and scoped tsc passed. Chromium owner-ui.local.cjs D:/wt/vp-ai-deno-cache/vp-owner-KNTd2l passed 390/820/1440 including selection of six reviews and verified receipt while preserving the server fee total. Simulated RPC. Counts reflect current reconciliation of a frozen cohort. No allocation of costs or inference of net contribution. No production or UAT.

### VP-AI-07 — Close the owner support panel on denied report reads
Parent 81850574b. Three red regressions for monthly totals, SLA queue and AI costs. Daily, period, fee, cost, budget and queue reads now discard mounted panel state on 401/403/42501. Retry starts empty. Other clubs mount separately. 89 day/period checks passed including retry and club switch, scoped tsc and Chromium 390/820/1440 D:/wt/vp-ai-deno-cache/vp-owner-TuHIOT passed. Mock RPC, no idle revocation monitor or live authorization UAT.

### VP-AI-07 — Revalidate primary digest scope before refresh and persisted restore
Parent 96210e9d6. Both refresh and simulated persisted pageshow regressions failed before the change. OwnerDailyDigest.date.test.tsx passed 23 tests then one additional targeted case for successful same-day access, ordinary pageshow and offline scope failure. Scoped owner tsc passed. jsdom fixtures only, not a physical browser cache restore, idle role monitor or production UAT.

### VP-AI-07 — Primary digest before Chromium history freeze
Parent 26a1071ae. Run node tests/assistant/owner-restore.local.cjs with full Playwright Chromium. Headless shell did not restore from cache and was excluded. With Chromium persisted pageshow, the pre-React listener initially found both old club and support content. Synchronous unmount on persisted pagehide cleared both. At 390, 820 and 1440 px, real history back restored the same document twice, first with access and then denied. Both times the pre-handler saw neither marker, then the expected report or denial appeared. Local fixture access and data only. OwnerDailyDigest.date 24/24 and scoped tsc passed. No live role changes, other browser engines, physical devices or production UAT.

### VP-AI-07 — Ops and primary history restoration
Parent be1a7d3fc. The Ops route retained both markers at persisted pageshow before the change. Shared history hook unmounts before freeze. Ops reloads on persisted restore to restart parent providers. Chromium owner-restore.local.cjs passed 390/820/1440 on both routes, with allowed and denied returns. Browser history is real, access is synthetic (Ops mock gate evaluated at document startup, primary mock club list). OwnerDailyDigest.date.test.tsx 24/24 and tsconfig.owner-digest.json passed. No live identity, physical device or production UAT.

### VP-AI-07 — Trace customer satisfaction by star rating
Parent fc14589ee. Ops lacked the CSAT label before the change. Shared rating groups display the server score, rating count and response IDs. Same-day resolution is independent of rating. OwnerDailyDigest.date and OwnerSupportDay 107/107 plus scoped digest tsc passed. Primary Chromium owner-ui.local.cjs vp-owner-Bz1SDm and owner-restore.local.cjs 390/820/1440 passed. The latter opened an Ops one-star unresolved response and checked history restore without the old reference. Mock RPC and identity, no production UAT.

### VP-AI-07 — Invitation response coverage for both Owner routes
Parent d55a2508f. Ops omitted the invitation cohort before the change. Shared validated sources now split confirmed, unresolved and unanswered responses over sent invitations, excluding unknown deliveries. Stars remain independent. OwnerDailyDigest.date and OwnerSupportDay 107/107 plus tsconfig.owner-digest passed. Chromium owner-ui.local.cjs vp-owner-RxaW6m and owner-restore.local.cjs at 390/820/1440 passed including Ops rating without decision and unverified delivery. Mock RPC and identity only, no production or UAT.

### VP-AI-07 — Trace staff handoff latency on both digest routes
Parent de98c4849. Red regressions for absent Ops timing and duplicate take/request evidence. Shared source membership check excludes relink closures. Unique event and receipt checks follow migrations 09/10 and timing 77. OwnerSupportDay and OwnerDailyDigest.date 109 passed. After tightening missing source guard, scoped tsc and four affected cases passed. Chromium owner-restore.local.cjs passed on both routes at 390/820/1440 including opening the Ops 65-second reply receipt. Synthetic roles and RPC, no production UAT.

### VP-AI-07 — Owner Telegram invitation outcome rates
Parent 0f4189364. Two red Deno regressions before adding sent-cohort percentages for confirmed, unresolved and unanswered invitations. No percentages for an empty denominator. Frozen owner runtime and service 25/25. Disposable PG17 node tests/assistant/run-local.mjs --booking-owner-http passed (vp-ai-00-rSm4xx), including exact Telegram text 1/2 confirmed, 0/2 unresolved and 1/2 unanswered, receipt and replay checks through PostgREST. Synthetic data and intercepted Telegram, no live delivery or UAT.

### VP-AI-07 — T391–T430 server output through the Owner dashboard
Parent ad9ebd2ed. Run node tests/assistant/run-local.mjs --owner then node tests/assistant/owner-windows.local.cjs <owner-windows.json>. The PG17 fixture preserves three returned snapshots per window after each synthetic scenario rolls back. Chromium at 390px in UTC renders those exact objects through a local RPC stub. No production data, live transport, UAT or full application build.

Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-qrpwHq. SHA-256 owner-windows.json 783518A678C829656AEA00837A37E688787047D09C767A0F2611D3983197C2F6 and owner-windows-ui.log 8743DF75E99746C7705614F9E884E37C4146AE4D85675C1AF853594F247AA0DC. All 40 listed assertions passed, no new case IDs. These do not cover every supplemental requirement for this group.

| Vietnam | Nepal | Kiritimati | NYC 23h | NYC 25h | Synthetic operation and expected server/UI evidence |
|---|---|---|---|---|---|
|T391|T399|T407|T415|T423|Open owner report, check literal UTC boundaries in SQL and club day, zone and revision on screen.|
|T392|T400|T408|T416|T424|Repeat peer and add foreign club activity. Expand contacts for only 991:1 and 991:3.|
|T393|T401|T409|T417|T425|Finish the third send exactly at cutoff. Expand two answers and one unconfirmed reply.|
|T394|T402|T410|T418|T426|Send after 1s and 4s. Open language detail for 2500ms median and one resolution.|
|T395|T403|T411|T419|T427|Include an invitation sent at opening. Confirmed 1/3 and rated 2/3.|
|T396|T404|T412|T420|T428|Rate 5 and 2 in window. CSAT 3.5/5 from two ratings.|
|T397|T405|T413|T421|T429|Open next day. Only contact 991:4 and one 1-star rating at cutoff.|
|T398|T406|T414|T422|T430|Insert late resolution. Reread the first day and compare full JSON and rendered text.|

### VP-AI-07 — Ops T391–T430 parity and language quality
Parent 1652a3ece. Reused the SHA-256 verified PG17 owner-windows.json from vp-ai-00-qrpwHq. Ops initially failed the zone check. Added timezone, unconfirmed event IDs and language evidence shared with primary. Chromium owner-windows.local.cjs <file> --ops passed 40 existing cases at 390, 820 and 1440 (VP_OWNER_WIDTH, ops-820.log and ops-1440.log in the evidence directory). Primary 390 passed after extraction. Vitest 109 and scoped digest tsc passed. Includes rejected overlapping, unrelated and duplicate language sources. Local RPC stub, no live Ops auth or UAT. No increase to the case count.

### VP-AI-04 — Multilingual receipt replies against PG17
Parent b73fbbf81. Deno check --frozen localFood.ts and node tests/assistant/run-local.mjs --ticket-http passed, isolated vp-ai-00-zwOi3a. Each row adds six protected receipt replies (vi, en, zh-CN, ja, ko, th) to the existing cases. Exact response, single protected silent send and recipient asserted. Synthetic Telegram updates and intercepted API, actual customer webhook and PostgREST against PG17 fixtures. No native Floor writer, provider delivery, production or UAT. No additional acceptance IDs.

| Related case | Action on protected receipt | Expected player result |
|---|---|---|
| T182 | Ask for seat after partial payment on VINREGWAIT0001 | 400,000 VND received and 600,000 VND outstanding |
| T184 | Ask again after second movement on that registration | Paid in full, waiting, no further payment |
| T222 | Reply to the other confirmed registration showing table 7 seat 4 after verified move | Only table 7 seat 6 |
| T183 | Ask after the refund request is marked paid on VINREGWAIT0001 | Refunded without remaining amount or seat |

### VP-AI-05 — Bind quote cancellation to displayed terms
Parent 3866fbe41. Red booking test showed a changed quote still called cancel. Both buttons now read scoped status and validate the displayed pending quote before mutation. A stale cancel after partial success reads the stored result without a cancel RPC. Three frozen Deno booking/journey tests passed. Disposable PG17 --journey-http vp-ai-00-7QlD50 passed changed cancellation, valid cancellation, stale confirm, concurrent retries, inventory and receipt through PostgREST. Synthetic records and Telegram transport. Partial stale cancel exercised with mock RPC. No live UAT.

### VP-AI-05 — Old buttons after a competing final ride reservation
Parent e25de3fdb. Deno check --frozen localJourney.ts and PG17 --journey-http vp-ai-00-8Bp3vM passed. A private quote for Twin and Airport (1081 VND synthetic) is followed by a distinct linked actor reserving the last ride via SQL RPC. The original confirmation via PostgREST yields PARTIALLY_CONFIRMED with both order IDs, room booked for 1001 VND, Airport needing staff review and no arrival link. Each old cancel and confirm callback is sent through a fresh Deno process. Compared exact Telegram receipt, full stored journey, all inventory rows and journey count after each replay. Sequential interleaving with a real local database, intercepted Telegram and synthetic accounts. No provider delivery or production UAT.

### VP-AI-05 — Stop outbound messages during journey handoff
Parent 3bc179b98. Deno journeyHelp_test.ts reproduced a callback answer and edit after disable. Added checks after keep preview, keep/help RPC and callback acknowledgement. Frozen Deno suite and localJourneyHelp.ts check passed. PG17 --journey-help-http vp-ai-00-oDApqc passed with feature disabled after acknowledgement and re-enabled before two concurrent retries. Single support case, one acknowledgement in outbox, only the unresolved ride shared with staff, one reply after worker restart. Synthetic Telegram and local PostgREST. Does not recall requests already sent or prove live delivery.

### VP-AI-05 — Stop flight and cancellation messaging mid-request
Parent a3dea35b3. Nine of twelve serviceStop tests failed before the change.
After the fix all 16 Deno cases across serviceStop, journey, booking and
journeyHelp passed with simulated dependencies. Check the switch again after
server calls and callback acknowledgement. Preserve completed writes.
PG17 + PostgREST --journey-http passed in D:/wt/vp-ai-deno-cache/vp-ai-00-K8YruP.
Simulated Telegram stopped after withdrawal acknowledgement with zero late
edits. Two concurrent retries after reactivation returned the withdrawal result.
Cancellation interruption tested with mock RPC. No production or live Telegram UAT.

### VP-AI-03 — Feedback during customer bot shutdown
Parent 0435efe29. New runtime regression failed before the guard. With
the guard, customerRuntime_test.ts, serverWebhook_test.ts and webhook_test.ts
passed 14/14 (Deno, cached-only, frozen, mocked RPC and Telegram). Two
successful vote receipts, only the first acknowledged when the runtime
stops during the second call. No database persistence or live UAT asserted.

### VP-AI-07 — Morning digest staff time (parent 8ff7e8662)
New duration regression failed at 60 seconds before formatting. Deno cached
frozen ownerRuntime_test.ts and ownerService_test.ts passed 26/26 after
the change, including 59.5 seconds, exact minutes and hours, negative
3660.5 seconds, 25 hours plus 2 seconds and message size guards. Rendering
only, unchanged server estimate. Mock Telegram, no live delivery or UAT.

### VP-AI-07 — Owner report navigation (parent 5bf5fec8e)
Checked App route, OwnerDailyDigest club/date selection and OwnerSupportDayQueue
control. Missing button failed initially. Deno cached frozen ownerRuntime and
ownerService passed 27/27 with mocked Telegram, including size guard. Extended
matching report case passed separately for empty, waiting and assigned-only
queues. Button and plain link carry identical club/day. Current deadlines
require owner access, VITE_ASSISTANT_OWNER and an explicit click on the page.
No web flag change, live Telegram or authenticated browser UAT.

### VP-AI-01 — Six-language selector evidence (parent dac8e07f7)
modelEval.ts now requires one inference request, response model alias vp-test
and the intended approved source ID/version per public paraphrase. Table
lookups require zero inference attempts and staff routing. Alias is a server
claim, not proof of deployed weights. Two Deno fixture tests passed with
matching and mismatched aliases. Negative control deno run --cached-only
--frozen --no-prompt modelEval.ts without network permission exited nonzero
as required. Twelve public probes failed with one attempt and no verified
response each. Six private probes passed without any transport call.
No listener on loopback port 8000. Live model quality remains unverified.

### VP-AI-01 / 07 — Stop model selection without losing incurred costs
Parent 4fcd3987d. Three red cases before the change (disabled before reserve,
during inference and during settlement). No hold if already disabled.
A shutdown after reserve but before dispatch settles zero. Shutdown during
inference or settlement still records verified usage once and discards the
selection. Wrong model, missing or inconsistent token counts keep the hold.
Deno cached frozen budgetSelector, localSelector, serverWebhook and
customerRuntime suites passed 22/22 with simulated dependencies. No live
inference, database or billing claim.

### VP-AI-07 — Reconcile shutdown stages through the owner RPC
Parent 0ef30896f. Isolated PostgreSQL 17 + PostgREST, run-local.mjs
--cost-http passed in D:/wt/vp-ai-deno-cache/vp-ai-00-E9n3YP. Deno check
--frozen localCost.ts passed. After the concurrent winner and denied retries,
read the owner cost report after each shutdown. Before reserve no new row,
after reserve one zero settlement, during inference and during settlement
one 10 micro-USD charge each. No stopped selection returned. Missing usage
retained the last 70 of 100. Five distinct requests, four settled, total
30 actual and 70 held matched independent SQL counts and sums. Synthetic
tariff, local test identities and simulated inference. No provider billing,
live model or production UAT.

### VP-AI-01 — T461–500 supplemental knowledge governance
Parent db51568ec. All six locales initially failed. After segment routing
and Thai NFKC correction, 202/202 Deno cached frozen tests passed across
quality, publicKnowledge, conversation, calendar, webhook and serverWebhook.
18 synthetic chat-learning, rules-change and FAQ-write commands, each alone
or beside a public question, with and without a matching FAQ. Assert staff
referral, no selector dispatch, and only the separate public answer retained.
Phrase recognition is partial. No new matrix IDs, live model, staff delivery
or policy publication evidence claimed. Server approvals remain required.

### VP-AI-02 — Mixed policy request through support inbox
Parent 3130ea694. Isolated PostgreSQL 17 and PostgREST --http passed at
D:/wt/vp-ai-deno-cache/vp-ai-00-OAfmKx. Supersedes 883VgM after separating
two synthetic update IDs and checking every FAQ version before and after.
Club B schedule plus policy change returned 16:00 UTC and a support offer.
Duplicate acceptance created one waiting inbox case with start v1. The
initial inbox contains source metadata only. After assignment the repeated
policy request, seat and schedule messages each appeared once. One staff
reply accepted despite overlapping workers. FAQ versions unchanged.
Simulated Telegram and local roles, no live delivery or browser UAT.

### VP-AI-02 — Explain when to restate the request
Parent c1f57efd4. The inbox exposes FAQ references and assistant_route_inbound
routes text only after assignment. Waiting acknowledgements now explain
that previous messages are not attached and ask guests to wait for staff
before describing the issue again. Six locale tests failed before the change.
Deno cached frozen replyWorker, support, webhook and serverWebhook 59/59
passed. Checked protected delivery without feedback buttons across waiting,
declined and unbound replies. Simulated Telegram only. No new transcript
storage or change to consent. Staff still need to initiate the exchange.

### VP-AI-02 — Staff first contact in the ticket language
Parent f3f2114a9. Six failing tests before implementation. SupportInbox
Vitest 9/9 and tsc --noEmit -p tsconfig.assistant-inbox.json passed. Only
an empty assigned thread and empty composer offer an editable greeting in
one of six supported locales. No automatic send. Local esbuild Chromium
harness tests/assistant/inbox-ui.local.cjs passed at 390 (draft), 820 and
1440 (existing message). Evidence D:/wt/vp-ai-deno-cache/vp-inbox-CGdZ0P.
Mock RPC and browser viewports only. No full app build, physical devices,
real messages or production activation.

### VP-AI-02 / 07 — Full frontend build at 1c2ae9150
Vite production-mode local build passed in 94 seconds with VITE_ASSISTANT_
INBOX, OWNER, DAILY and INVENTORY true in the build process only. Initial
9d5e51 esbuild heap exhaustion resolved with GOMAXPROCS=2, GOMEMLIMIT=384MiB,
Node old space 3100 MiB and semi space 8 MiB. Large chunk and mixed import
warnings remain. D:/wt/vp-ai-deno-cache/vp-build-1c2ae9150-1328d0 with adjacent
.log and .sha256 (1472 files, index SHA-256 935738D0C8F86A9D974429F022E81FC581923F57CEEE7BD15E60BA2D2E83939F).
Confirmed embedded Git SHA, greeting and inbox labels in CashierDashboard-DMVsmwdc.js
and schedule, inventory and SLA calls in OwnerDailyDigest-Cw01Guhy.js.
No authenticated full-route UAT or deployment.

### VP-AI-07 — Signed-out digest entry on the full frontend
Earlier vp-build-1c2ae9150-1328d0 failed to boot in Chromium despite compiling.
9f7346c90 built in 50.77s with the same four UI flags, VITE_SUPABASE_URL
http://127.0.0.1:56484 and synthetic VITE_SUPABASE_PUBLISHABLE_KEY.
D:/wt/vp-ai-deno-cache/vp-build-9f7346c90-4a626a, adjacent SHA256 index
1472 files. Set VP_BUILD to that folder and run node tests/assistant/digest-entry.local.cjs.
Fresh signed-out Chromium contexts at 390/820/1440 with intercepted static files
and external HTTP blocked reached /auth with the exact TEST club and date in
next and a visible input. Screenshots D:/wt/vp-ai-deno-cache/vp-entry-QBcisN.
No sign-in, live Telegram, authenticated dashboard or production verification.

### VP-AI-07 — Return from forgot password at 140b9ef8a
Old build 9f7346c90 lost the digest target on return. Router state now
carries the validated report path to both login controls in the same tab.
No data added to recovery email destinations. Vitest ForgotPassword and
Auth.opsReturn 6/6, scoped tsc noEmit and full Vite build passed. Synthetic
configuration as above. D:/wt/vp-ai-deno-cache/vp-build-140b9ef8a-b4e15d
with adjacent SHA256 index (1472 files). Chromium digest-entry.local.cjs
390/820/1440 passed, vp-entry-Ye4ayv. No actual email, cross-device
recovery, signup confirmation, signed-in UAT or production activation.

### VP-AI-07 — Digest to login and back, club B selected explicitly
Parent 93b149933. OwnerDigestLogin.test.tsx Vitest 2/2 and scoped tsc noEmit
passed. MemoryRouter with real Auth and OwnerDailyDigest components, simulated
sign-in and fixture sources. Before login no club or report read. With A and B
available the B link reads B exactly once for 2026-12-01 and links to the
same finance day. With A only the page reports denied access and reads no
report. Test waits for the existing 1.5 second redirect delay. No live user,
database authorization, email, session restoration or production claim.

### VP-AI-07 — Morning registration funnel, parent afddb7a85
Registration digest migration 024 defines created and reentries on one
committed-at cohort. Display first entries as created minus reentries,
gross fully paid share over created and seated/waiting shares over fully
paid only after validating the seat partition. No inferred seat counts.
New regression failed before the change. Deno frozen cached ownerRuntime
and ownerService passed 28/28 including the large message guard and 82
orders from 50 players, 16 reentries, 61 paid, 54 seated, 7 waiting.
Separate missing-snapshot test passed. Simulated delivery and synthetic
counts only, no change to financial computation or live UAT.

### VP-AI-07 — Registration rates through PostgREST, parent 10c397f7a
Isolated PG17 run-local.mjs --booking-owner-http passed, evidence
D:/wt/vp-ai-deno-cache/vp-ai-00-bLZtOB. Deno check --frozen localOwnerHttp.ts
passed. SQL asserted one player, six registrations, zero reentries and exact
paid references SEAT-TEST-1 through 5. Payment 6 at the exclusive 06:00 end
did not enter the prior day. Revision 4 intercepted owner message displayed
six first entries, three bot entries, 5/6 gross paid (83.3%), one seated and
one waiting (20% each). Remaining paid records were review, refunded and
closed. Synthetic transactions, simulated Telegram, no production or UAT.

### VP-AI-07 — Distinguish payment time from order cohort
Parent 3cdc80f1d. PG17 --registration-digest vp-ai-00-XTy1JV and
--booking-owner-http vp-ai-00-i0D2zI under D:/wt/vp-ai-deno-cache passed.
Two consecutive snapshots and a cashier movement at their shared boundary.
The movement falls in the second time interval. It does not count towards
either registration funnel because the order was created on the first day
and paid after its exclusive cutoff. Original snapshot unchanged. This
does not verify any separate financial statement. Updated the owner label
and intercepted Telegram assertion. Deno ownerRuntime/ownerService 29/29.
Isolated data only, no production activity.

### VP-AI-07 — Distinct private reach across two campaigns
Parent 5615808c7. Isolated PG17 --private-http passed at
D:/wt/vp-ai-deno-cache/vp-ai-00-pAJjZu. Additional rolled-back SQL fixture
uses 320 synthetic accounts and 400 accepted attempts. First 80 replied
to both sends, first responding to their second send. Another 48 replied
once and account 129 replied exactly at cutoff. Compared the snapshot
account and first-response arrays to expected attempt IDs, 128/320 = 40%.
Separate Deno ownerRuntime_test.ts private campaign reach check passed
with 4 channel posts and 15 support replies excluded from the denominator.
Synthetic receipt rows, not 400 actual sends or a live engagement claim.

### VP-AI-07 — Separate staff backlog from invitation responses
Parent 0fb26ab78. Migrations 013 and 074 track staff cases and eligible
confirmed AI cases separately. Owner summary now groups new and closed
staff cases with their queue, and distinguishes positive feedback excluded
from verified AI work. No denominator inferred from invitations. The
all-request total and pending AI count remain unavailable pending a unified
case lifecycle including reopening and silence. New regression failed before
the change, then Deno cached frozen ownerRuntime and ownerService 31/31
passed. Synthetic counts only. No change to server snapshots or live UAT.

### VP-AI-07 — Staff ticket lineage at report cutoff
Parent 8f8020a13. Pending 133 requires 013 and 090. Adds staffRequestRoots
to newly inserted snapshots only. Each opened staff ticket maps to the
earliest explicit continuation ancestor visible before cutoff. No transcript
or chat identifiers added. Disable assistant_capture_staff_request_roots
on public.assistant_owner_support_days for rollback. Preserve prior reports.
PG17 --crm failed before implementation then passed vp-ai-00-FhWhLB.
Two same-chat tickets mapped to one root after confirmation, two at exact
cutoff. Reread unchanged after timestamp change. --migration-chain passed
vp-ai-00-OrRbJV with existing exclusions and simulated cron. Both under
D:/wt/vp-ai-deno-cache. Not an all-channel AI case count. UI consumption,
longer chains, production catalog and CRITICAL approval remain outstanding.

### VP-AI-07 — Owner view of staff request roots
Parent d3a949eb8. Optional migration 133 evidence shown as distinct roots
of tickets opened that day with expandable ticket-to-root IDs. Separate
from backlog. Missing snapshot field remains unavailable. Incomplete maps
fail validation. Two regressions failed before implementation. Vitest
OwnerSupportDay 87/87 and scoped tsc assistant-owner passed. Chromium mock
owner-ui.local.cjs 390/820/1440 passed after disambiguating the opened
ticket selector. 18 tickets, 17 roots and 8 outstanding tickets.
C:/Users/Lenovo/AppData/Local/Temp/vp-owner-bPokRf. Component build only,
no live migration, authenticated UAT or combined AI/staff denominator.

### VP-AI-07 — Distinct staff requests in the Telegram digest
Parent ce74bdf13. Pending migration 134 extends 129 with aggregate counts
from the same revision of 133 used on web. Legacy, incomplete or cyclic
maps omit the count. No ticket IDs sent. Roll back by dropping the wrapper
and renaming assistant_queue_before_roots(jsonb) to assistant_queue_counts.
Isolated PG17 --booking-owner-http initially failed on missing count. After
fixing UUID validation and distinguishing the older one-ticket fixture from
the scheduled day, vp-ai-00-z9ao7x passed. SQL pairs produced 1 or 2 roots,
revision 4 empty opened list produced 0 in SQL and intercepted Telegram.
--migration-chain vp-ai-00-nDAzXb passed targeted 131 with existing exclusions
and simulated cron. Both under C:/Users/Lenovo/AppData/Local/Temp.
Deno frozen cached ownerRuntime and ownerService 32/32. No combined AI
denominator, live delivery, production catalog validation or release.

### VP-AI-07 | Handoff source pairs | parent 251b9874b
Pending 135 stores private ticket/root + offer and consent keys per snapshot
revision. No text, direct client access, historical backfill or new owner
payload. Null pair means unresolved evidence. This does not establish an
all-request denominator. Isolated PG17 under D:/wt/vp-ai-deno-cache:
--crm vp-ai-00-k7ufy1 passed two tickets sharing a root, mismatched chat
withheld on later day, prior pair preserved and authenticated SELECT denied.
--migration-chain vp-ai-00-gulmJ8 passed targeted 132 (existing exclusions,
simulated cron), concurrent owner reads and recovery. No production changes.

### VP-AI-07 | Standalone Telegram request outcomes | parent 6f8c44b45
Apply pending 136 before the webhook, then 137 after 074/133. Restore the old
webhook before revoking the overload. Disable assistant_capture_webhook_intake
to stop adding the optional cohort. Preserve intake and all report revisions.
The server allocates a UUID only on fresh standalone FAQ/offer insert. The
webhook excludes parent replies, pending options, clarification prompts,
invalid message IDs and handoff decisions. Explicit followup tickets are
excluded from new intake at cutoff. Owner web shows each outcome over this
cohort with source IDs. No assumption of silence closure, no backfill or
claim about total demand across channels. No independent silence-close
policy, full conversation grouping, service order closure or real Telegram
delivery proven here. Unthreaded customer followups without explicit
context can still be separate requests. Empty cohort is omitted.
Local PG17 evidence under D:/wt/vp-ai-deno-cache:
--http vp-ai-00-vWXqiz (PostgREST, concurrent Telegram simulations)
--booking-owner-http vp-ai-00-COpefK (verified, open, suppressed, 06:00)
--crm vp-ai-00-YaYfMo (staff and explicit reopening)
--migration-chain C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-yITnIJ
targeted 134, existing exclusions and simulated cron, concurrent owner reads.
Cached Deno webhook/serverWebhook/services/replyWorker 60 passed. Scoped
tsconfig.assistant-owner and OwnerSupportDay 90 tests passed. Chromium
initially rejected a mock effort receipt missing the additional AI case.
Added matching zero delta case. owner-ui.local.cjs vp-owner-jtYLJA passed
390/820/1440 including source expansion and unchanged -245 s. Mock RPC only.
No production, live channel, full UAT or release.

### VP-AI-07 | Telegram morning intake outcomes | parent 76f08eadb
Pending 138 reads the claimed revision through queue_counts. No new grants.
Unique sources, eligible activities, confirmed votes and staff bounds must
reconcile. Only counts go to the worker. Incomplete evidence omits this
cohort and preserves the staff queue. No all-channel denominator inferred.
Rollback by restoring the previous worker and queue_counts name as in 138.
A missing 156-request summary failed first. Cached frozen Deno ownerRuntime
and ownerService passed 33/33 including 119/29/8, invalid counts and a large
single protected message. First PG17 fixture incorrectly called the internal
helper as authenticated and was denied. Moved internal assertions before
the role switch, keeping privileges unchanged. Isolated --booking-owner-http
D:/wt/vp-ai-deno-cache/vp-ai-00-SDVX7B passed, including revision 4 counts
1 verified, 0 staff, 1 open, 1 unknown in the intercepted Telegram message,
missing sources, repeated events and no source keys sent. --migration-chain
C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-StVRvx passed targeted 135
(existing exclusions, simulated cron), parallel reads and rollback recovery.
No live Telegram, production, model run or owner UAT.

### VP-AI-07 | Week and month request mix | parent 9ca25937d
Pending 139 pins the read to the exact daily revisions returned by 120.
Counts reflect each opening day's cutoff, not a current backlog or all
channels. Duplicate IDs or events across days and incomplete evidence
suppress the mix without losing otherwise valid period metrics. A fully
empty activity snapshot with verified and staff evidence contributes zero.
Rollback restores 120 and its authenticated grant. No production or UAT.
PG17 --owner-period failed on missing intake then passed including late
feedback on Tuesday, month rollover, measured empty month, missing evidence,
cross-day duplicate via rollback-only simulated correction and owner access.
Final evidence D:/wt/vp-ai-deno-cache/vp-ai-00-V4TIDv. --migration-chain
vp-ai-00-kCq8GD passed targeted 136 with existing exclusions and simulated
cron, concurrent reads and recovery. OwnerSupportDayPeriod initially failed
8 new cases then passed 14/14. Scoped tsconfig.assistant-owner passed.
Mock Chromium owner-ui.local.cjs vp-owner-phwWxg passed 390/820/1440.
Space maintenance: NTFS compression of nine stopped test data directories
under D:/wt/vp-ai-deno-cache verified identical SHA-256 manifests before
and after, retained at vp-ntfs-255eb7b4207243ceaf21139df87d8028 there.

### VP-AI-07 | Seven-day staff reopening rate | parent 9cf0ca5d8
Pending 140 and 141. Group staff root closures by the operating day in
which 168 hours expire. Confirmation must precede that deadline. Only
include uninterrupted same-club/bot/chat links from opening through the
window. Exclude relink closures and successor tickets. Show unobserved
roots separately. Owner web discloses IDs, Telegram only counts. This is
not an AI-only or all-channel reopening measure. No historical rewrite.
Rollback in reverse order as documented in the migrations.
D:/wt/vp-ai-deno-cache evidence: --crm initially failed on missing cohort,
then vp-ai-00-GVUwLw passed seven rollback scenarios including the exact
boundary, closure on the next day, changed chat, revocation, successor
closure and unchanged prior read. CRM fixture uses the relink marker only.
--booking-owner-http vp-ai-00-RARXoh passed with migration 040, malformed
pair rejection, scoped grants, empty denominator in intercepted message.
--migration-chain vp-ai-00-fbaHKR passed targeted 138 with existing
exclusions, simulated cron, independent reads and rollback recovery.
OwnerSupportDay 8 new failures then 98/98 passed. Scoped tsc and mock
owner-ui.local.cjs vp-owner-3xlzBq 390/820/1440 passed. Deno frozen cached
ownerRuntime and ownerService 34/34 after missing rate regression.
No real Telegram send, production validation or owner UAT.

### VP-AI-04 | T183 and T216 | parent 2816939f9
A linked player querying a cancelled re-entry used to see only a generic
cashier warning. Six locales now distinguish cancelled entry, cancelled
re-entry, refund requested and Floor clearance. Only aligned payment,
collection and paid refund evidence yields a completed refund. Suppress
stale seat and amount on all these paths. The assistant only reads status.
Deno ticket_test.ts initially failed on the new regression, then passed
9/9. Frozen localFood.ts check passed. First HTTP run found a Japanese
expected-string mismatch. Corrected the expected reception desk wording.
VINPOKER_NATIVE_BROWSER=1 node tests/assistant/run-local.mjs --ticket-http
passed on PG17/PostgREST at D:/wt/vp-ai-deno-cache/vp-ai-00-ZMNTFv.
Seven protected receipt scenarios in vi/en/zh-CN/ja/ko/th, including
REENTRY-12345678 cancelled while the original entry still had a seat.
VINREGWAIT0001 web handler and bot each showed no completed refund until
the separate test Cashier and Floor actors completed the actual migration
20270115000003 RPC sequence. Rejected player request, cashier self-clear,
premature payout, other club and wrong sum. Request, clearance and payment
replays preserved one 1,000,000 VND refund, 400,000 cash plus 600,000 bank,
and a cancelled registration. Synthetic funds and permissions, intercepted
Telegram, no real payment rails, production or UAT. No new numbered cases.
Five stopped local clusters compressed with NTFS. Identical before/after
SHA-256 evidence at D:/wt/vp-ai-deno-cache/vp-ntfs-5c61e16c537b4b7999cfa7969e8457c1.

### VP-AI-04 | Cancelled confirmation replay | parent c2f91019b
A confirmed quote retried after cancellation previously suggested a new
quote. Both standalone modes now show cancellation and retain the validated
reference, leaving the actual refund decision to the private ticket reader.
Cached Deno registration_test and serverWebhook_test failed both modes
before the fix and passed 8/8 after. Six locales, ticket enabled and disabled,
removal of confirmation buttons, no inferred payout. Frozen localRegistration
typecheck and node --check of http-fixture passed.
PG17/PostgREST --register-http D:/wt/vp-ai-deno-cache/vp-ai-00-crdWd9
confirmed the same initial quote concurrently, then collected and refunded
its full price via disposable Cashier RPCs using the synthetic club owner
with Floor permission. A new webhook process replayed the saved callback,
read the refund via a protected reply and withheld the reference after
unlink. Registration, quote, movement, refund and rake snapshots unchanged
across both retries. Synthetic Telegram and local permissions only. Re-entry
replay covered by mocked RPC here. No new acceptance IDs, production or UAT.
### VP-AI-04 | Re-entry receipt replay through PostgREST (parent 39d1ea00c)

Deno frozen check of localRegistration.ts passed. PG17 isolated runs under
D:/wt/vp-ai-deno-cache/ with the Cashier catalog fixture:
- --reentry-http vp-ai-00-08Ehhc. The local server function extracted from
  migration 115 returned one receipt on concurrent confirmations. Verified
  the busted source entry, 100,000 VND club fee, 1,100,000 VND total and
  matching price snapshot. Free rake remained available and unchanged,
  including after Cashier collection and refund.
- --register-http vp-ai-00-KRNWXg. Initial registration regression passed.

Both replayed the saved confirmation after restart and after unlink. Entry,
registration, quote, movement, refund and rake snapshots stayed unchanged.
Telegram transport and identity are simulated. No production migration,
external messages, UAT or additional numbered cases.

### VP-AI-07 | Weekly and monthly reopening cohorts | parent ffd0a5bbf
Pending 142 reads only the owner-authorized revisions returned by 139.
Sum distinct measured roots and first follow-ups for windows ending in
the period. Missing evidence or a repeated ID suppresses this metric.
No division by total closures, averaging daily rates or exposing ticket IDs.
Rollback restores the preceding reader name and authenticated grant.

PG17 --owner-period initially lacked the 040 marker, then failed for
missing observations. D:/wt/vp-ai-deno-cache/vp-ai-00-5SO5ql passed with
synthetic daily cohorts, month rollover, corrections, cross-day duplicate,
legacy day and restricted owner access. Daily collection tested separately.
--migration-chain %LOCALAPPDATA%/Temp/vp-ai-00-IrHBjb passed the targeted
139 scripts through 142 with existing exclusions and simulated cron.
OwnerSupportDayPeriod five red tests then 19/19 passed. Scoped
tsconfig.assistant-owner and mocked Chromium 390/820/1440 passed.
D:/wt/vp-ai-deno-cache/vp-owner-gvbDQN/period-{width}.png.
No physical device, production, UAT or new numbered case.

### VP-AI-07 | Explain incomplete effort measurements | parent c8898a46e
Pending 143 counts missing work logs separately from logged cases without
matching manual samples. Uses only the attempt's frozen evidence and checks
the exact verified and closed case set, excluding relinks. The owner bot
receives counts only. No partial savings extrapolation or new delivery.
Rollback restores the previous claim name and service_role grant.

Initial failures on missing coverage in SQL, Deno and React. PG17 isolated
--booking-owner-http %LOCALAPPDATA%/Temp/vp-ai-00-0LSQ4Y passed two rolled
back service claims before work entry and before sample entry. The complete
negative estimate used PostgREST and simulated Telegram. The partial
message itself used a mock claim. Deno ownerRuntime 31/31, Vitest
OwnerSupportDayWork 6/6, scoped assistant-owner tsc and mock Chromium
390/820/1440 passed (D:/wt/vp-ai-deno-cache/vp-owner-5uS2wd).
--migration-chain %LOCALAPPDATA%/Temp/vp-ai-00-SsHTYl passed targeted 140
scripts through 143 with existing exclusions and simulated cron.
No new numbered case, device UAT, live delivery or production migration.

### VP-AI-01 / 04 | Private refund progress | parent 110720895
Six languages, explicit reference or reply to a protected receipt. Only
read through assistant_ticket. A request or Floor clearance is distinct
from completed repayment. Without refund evidence do not present payment
amounts, a seat, or cancellation as proof. No refund authority added.
Explicit status phrases are supported, not unrestricted paraphrases.

Three initial failures then 178/178 cached frozen Deno checks across
ticket, quality, webhook, serverWebhook, publicKnowledge and conversation.
Frozen localFood typecheck passed. PG17/PostgREST --ticket-http evidence
D:/wt/vp-ai-deno-cache/vp-ai-00-3s4Vc8. 42 extra receipt questions across
six locales and seven states (partial, waiting, moved, cancelled, requested,
Floor cleared, refunded) with exact protected replies. Telegram simulated,
local Cashier and Floor fixture only. No additional numbered cases, live
messages, production migration, real refund or device UAT.

Storage: NTFS compression on 20 shut down test clusters, all SHA-256 indexes
identical before and after. Evidence retained in D:/wt/vp-ai-deno-cache/
vp-ntfs-48ec4268232d4842927021cbcc3b84bd. No fixtures deleted.

### VP-AI-07 | Process shutdown with persisted receipts | parent 22c5675b5
Run node tests/assistant/run-local.mjs --shutdown-http on Windows with
VP_TEST_PYTHON and VP_TEST_DENO set to the absolute Python 3.11 and Deno
2.8.0 executable paths. Use populated DENO_DIR, local PostgREST and PG17.
Requires free loopback ports 8090, 8091, 56483 and 56484. Only the isolated
child process group receives CTRL_BREAK_EVENT. Telegram is simulated.

Evidence in D:/wt/vp-ai-deno-cache:
- vp-ai-00-GwiuNd negative control. Simulated database responses let both
  processes exit 0 but failed the persisted receipt assertion.
- vp-ai-00-UnEGAk passed. Pause after local PostgREST committed the customer
  claim or owner unsubscribe, then release the response after the break.
  Both real entry processes exited 0 with no late Telegram sends.
  Confirmed unknown reply, null message, no feedback invitation, no second
  claim and stale opt-in rejected before and after PG restart. Between
  checks the native F&B and Cashier transactions completed with all 22
  assistant tables exclusively locked. Original transport-only harness
  passed separately.
- vp-ai-00-rczQ5l separate --archived-schema regression on the pinned
  schema-only archive. Applied 138 selected scripts through 143 without
  scheduler activations. Native Tournament, Cashier, Floor, Dealer Swing
  and counter F&B through reporting passed with 57 locked assistant
  tables. Registration modes, waiver race, lost ride and partial booking
  replay passed after unlock.

Local synthetic data and rolls back operational probes. No real delivery,
production outage, physical device UAT or additional numbered cases.

### VP-AI-02 | Optional per-ticket customer activity | parent a14b45611
Pending 144 retains the basic share and read audit from 012. Extended
consent requires a new choice by the linked account, for the open ticket
and displayed consent revision. Only the current assignee can read it.
Withdrawing or granting basic access again does not revive that scope.
Marketing choice remains independent. Rollback instructions in 144.

Activity includes the ticket language, first evidenced service day, distinct
tournament check-in days (06:00 local), booked bot nights on verified
check-ins, paid delivered bot meals and current link marketing choice.
These are recorded activity counts, not proof of all offline visits or nights
actually slept. Open support cases do not establish complaint status.
Complaint classification is still outstanding. Existing ten-second display
timeout applies. Withdrawal blocks new reads, not a live push to open screens.

D:/wt/vp-ai-deno-cache evidence:
- PG17 --customer-activity initially failed on absent scope. vp-ai-00-NJ9VP8
  passed basic and extended grants, wrong club and actor, cross-club visit,
  same-day repeat, permission checks, stale retry, read audit, new basic grant.
- --migration-chain vp-ai-00-f4Ki4y passed 141 selected scripts through 144
  with existing activation exclusions and simulated scheduler.
- TelegramLink and SupportInbox two red tests then 14/14 passed. Scoped
  assistant-link and assistant-inbox tsc passed. inbox-ui.local.cjs with
  mock RPC vp-inbox-jifhOb passed 390/820/1440 for ticket consent, withdrawal
  and inbox display after narrowing the button locator. No physical UAT,
  production deployment or new numbered cases.

### VP-AI-02 | Open complaint on an assigned ticket | parent 2752617da
Pending 145. Only the assignee can classify an open ticket. Staff choose
ordinary support or complaint. Unclassified is unknown. The existing
active-ticket uniqueness rule permits at most one open ticket on this
club, bot and Telegram chat. The consent-gated profile shows that ticket
only, without combining accounts, channels or previous links. Classification
is part of inbox handling and does not grant profile or marketing access.
Reclassification appends an event linked to the exact take. No AI label.
Rollback restores the prior inbox function and retains the private audit.

Evidence under D:/wt/vp-ai-deno-cache:
- PG17 --customer-activity vp-ai-00-TyFUVa. Wrong club, unassigned owner,
  invalid label, concurrent conflicting writes, same-label retry, return
  then re-take by the same agent, stale change, correction, close race,
  event order and private grants. Two connections observed blocking.
- --migration-chain vp-ai-00-7bpCW8 passed 142 selected migrations through
  145 with existing exclusions and simulated cron.
- SupportInbox initially failed on absent unknown state, then passed
  11/11 tests including lost response and losing assignment during save.
  Scoped inbox and link tsc passed. Chromium inbox-ui.local.cjs mock RPC
  vp-inbox-WJ23Ul passed 390/820/1440 including draft preservation.
  No real user, production, device UAT or new acceptance ID.
- Eight stopped PG fixtures compressed in place. Identical before and
  after SHA-256 indexes in vp-ntfs-263061c3547945ab82df0db62cf9609a.

### VP-AI-07 | Open complaints at cutoff | parent 435f1ab63
Revision is the commit introducing 20270129000146. Local evidence under
D:/wt/vp-ai-deno-cache. Lookup VP-AI-07 returned no reusable live result.
- PG17 --customer-activity vp-ai-00-QKczfv used the assignment race and
  synthetic timestamps. Verified exclusion at exactly 06:00, one waiting
  complaint, unknown vs missing, no IDs in queue counts, changed classification
  on revision and preservation of version one. No historical backfill.
- --migration-chain vp-ai-00-BX1w7l passed through 146 on the isolated
  fixture with simulated cron and existing exclusions. No production apply.
- Four new UI tests and one Telegram test initially failed. OwnerSupportDay
  102/102, ownerRuntime 32/32 passed after implementation. Fixed optional
  props from schema inference and passed scoped owner tsc. Chromium mock RPC
  owner-ui.local.cjs vp-owner-MUMUgb verified drilldown at 390/820/1440.
  No real delivery, device UAT, production or additional acceptance ID.

### VP-AI-02 | Reply tied to assignment | parent c8c309774
Revision introducing 147. Lookup VP-AI-02 returned zero live references.
Regressions scoped to changed inbox, RPC, archived booking and its dependencies.
Evidence under D:/wt/vp-ai-deno-cache.
- Migration 147 replaces the four-argument staff send RPC. Deploy with 145
  and matching UI. Old callers cannot queue replies. Roll back together per
  SQL header. A stale request may have a prior receipt, so review history
  before retrying. No automatic retry under the next assignment.
- PG17 --customer-activity vp-ai-00-VIdh4a. Same staff returns then takes
  again. Old assignment rejected with no outbox entry, concurrent retries
  on the new assignment yielded one queued row. Closing suppressed it.
  Checked authenticated cannot call the private enqueue helper.
- --archived-schema vp-ai-00-etdBkS. 142 selected scripts through 147 on
  pinned schema-only fixture, existing exclusions, schedule activation off.
  Synthetic ride handoff, duplicate staff send with current take ID and
  worker claim/finish passed. Native Tournament, Cashier, Floor, Dealer Swing
  and counter F&B operated under locks on 59 assistant tables.
- Three inbox failures before the change, final Vitest 14/14, scoped inbox
  tsc passed. Chromium mocked RPC vp-inbox-hFi2OF passed 390/820/1440 with
  simulated blur/focus, hidden log and composer, retained draft for same
  assignment and checked send parameter. No device UAT, live delivery,
  production changes or additional acceptance IDs.
- Four stopped local PostgreSQL data directories compressed in place.
  SHA-256 indexes match in vp-ntfs-d76b2358f86e4652b98af62e10a20b15.

### VP-AI-02 | Revision-bound handoff | parent 75f01509d
Revision introducing 148. Lookup VP-AI-02 had zero live references. Changed
the action signature again after identifying stale close/return after a
new assignment. Ship 145, 147 and 148 with the matching inbox. Legacy
three-argument callers must refresh. Rollback per migration header.
Evidence below in D:/wt/vp-ai-deno-cache.
- Three inbox tests initially failed. Final SupportInbox 16/16 and scoped
  tsc passed. Chromium mock vp-inbox-NpSyFe passed at 390/820/1440, including
  revision checks on take and close. Vitest also covered a supervisor
  returning another agent's ticket while the assignment changes.
- PG17/PostgREST --http vp-ai-00-AsHKDb. Synthetic authenticated owner,
  read inbox and take, return, stale take and missing revision rejected,
  same actor re-take, stale return/close/send rejected, three events and
  empty outbox. Three inbound questions, no bot interference. Discard first
  response, replay same request, concurrent dispatch, one accepted receipt
  and post-send replay. Intercepted Telegram, no actual network failure.
- --archived-schema vp-ai-00-pgHa81 passed 143 selected scripts through
  148 with existing exclusions. Updated archived booking handoff and close,
  preserved native operations while locking 59 assistant tables. No real
  messages, production, device UAT or new acceptance IDs.
- Stopped PG fixtures etdBkS, AsHKDb and pgHa81 compressed in place,
  SHA-256 indexes identical before/after respectively under
  vp-ntfs-8e352ad65be24f399c7c8489a3a50b02,
  vp-ntfs-c36c68606b284e4db98999c9d1f5f317 and
  vp-ntfs-b2545f5cbcb648f7b0fffe7e172fb019.

### VP-AI-07 | T001–T500 acceptance index and handoff revalidation | parent 4582e3bb3

[Acceptance matrix in Vietnamese](acceptance.csv) maps 500 IDs to the
fixture, action, required processing, expected user outcome, test source,
runner, test layer, evidence reference and UAT status. IDs are assertions,
often in a shared test. Expected UI behavior is a verification target.
Neither an index entry nor the presence of a source file proves execution.
Source paths are relative to tests/assistant for PG17 or
supabase/functions/telegram-player-assistant for Deno. Use the -- option
with node tests/assistant/run-local.mjs. Deno refers to deno test --frozen
in the bot directory with the permissions in the corresponding evidence
entry. Reuse earlier tests only after checking dependency changes.

- Import-Csv checked sequential unique IDs, group boundaries and existence
  of 17 test files. All 500 UAT cells remain unverified. Historical entries
  are pointers, not fresh passes. T231–270 points to scenario documentation
  pending a per-ID artifact. No attempt to count supplemental variants twice.
- VP-AI-02, VP-AI-07, T431, T344 and T346 lookups had no live references.
  T344 and T346 previously used the old handoff API. --owner now installs
  145, 147 and 148 before the tenant cases. Nested historical fixtures retain
  their original API and do not generate the new tenant evidence.
- First isolated run vp-ai-00-dSPgnA failed on the temporary evidence SELECT
  under the test identity. Reset role after the assertions to export the
  result as the fixture owner. No changes to production roles or grants.
- PG17 --owner passed under D:/wt/vp-ai-deno-cache/vp-ai-00-5tbN60.
  tenant-checks.json contains T301–340 (10 RLS flags and 30 direct grants
  checks) and T341–350 (10 actual denials with SQLSTATE 42501).
  SHA-256 C86F6BF99E065B968BFA1E6580A9F948B48EA82814CD021E517D192B738ABD9F.
  Additional assertions verify stale supervisor return, restricted metadata,
  rejected close/send after ownership transfer, suppression of the previously
  queued reply and a valid return by the new owner.
- T391–430 came from the shared --owner fixture. Compared owner-windows.json
  with the matrix for five windows including 23h and 25h days, distinct
  accounts, answers, quality, surveys, next-day and immutable snapshots.
  SHA-256 3084CCA09BAA6898B537D1B2A8973445402A6385884BAF6D63895BB58857E900.
  Local synthetic role changes and data only. No new full-system, Telegram,
  production or device UAT claims. The ten catalog tables alone do not
  verify all L0–L5, marketing approval or privacy requirements.
- In-place compression of both stopped PG clusters preserved SHA-256 indexes
  vp-ntfs-602f4af2a58f4755a9303a12633a8384 and
  vp-ntfs-b6e8f960bd9847918d8fbde7827dc8e2.

### VP-AI-05 | T231–270 and T351–390 | parent 732d1b255

Revision introducing per-case journey and recovery records. Lookups VP-AI-05,
T231, T270, T351 and T390 had no live entries. Revalidation was required
because the standalone fixture skipped the 043 bundle guard and 081 writer.
Recovery had installed the 043 wrapper after the 050 cancellation projection.
All three runners now execute the journey section of 043 before 050, with
081 replacing the inner writer. Standalone inventory uses minimal FK parents
for Cashier and F&B. Use run-local.mjs to supply 043 at the fixture boundary.
This change only affects test setup, assertions and evidence.

Local PG17 evidence under
D:/wt/vp-ai-deno-cache/vp-journey-f5af1bb69ca74698900d9f5ec6736278/
- --journey vp-ai-00-43hhLu before the setup fix returned CONFIRMED for
  standalone confirmation of a grouped quote. The new probe expected BUNDLED.
- --journey vp-ai-00-MAi5ro/journey-checks.json, T231–270.
  SHA-256 5807FE9B8CD7CEDECBCE1207B37E289EB79E52CE8F07A60F0A5854A950E7EC17.
  Confirming or cancelling a grouped item now returns BUNDLED. Matched the
  two quoted order IDs and details on partial confirmation. 1080 VND quote,
  1000 confirmed for the two nights, ride needs review. One reservation per
  slot including the separate winning ride, zero in the other club. Matched
  the winning order to the pickup manifest. Two overlapping cancellations
  released both room nights exactly once, leaving the 80 VND ride active.
  Some negative checks record the asserted outcome, not raw payloads.
- --recovery vp-ai-00-4sPUwO/recovery-checks.json, T351–390.
  SHA-256 4DDED556B0A723EED0371BD03F5B874BED732F3E20E049B8C5B4E1BC80DFED43.
  Verified 40 distinct journey IDs, 20 confirmations and 20 cancellations.
  Five inventory configurations per action and failure mode. Compared each
  stock vector, order count and confirmed total with the fixture. Disconnect
  closes psql before commit. Lost-response discards a committed reply.
- --journey-http vp-ai-00-Iv94z4 passed PG17/PostgREST and the customer
  webhook with intercepted Telegram, including concurrent retries, delayed
  arrival, withdrawal and final ride loss with retained room after restart.
  No public delivery, real supplier, production access or device UAT.
- Prior stopped PG test fixtures compressed in place under disk pressure.
  18 paired SHA-256 indexes matched in D:/wt/vp-ai-deno-cache/
  vp-ntfs-f4a905541bf7437694dd50da1498446e. New fixture root uses NTFS
  compression from creation.

### VP-AI-05 | Food availability | parent d7422f149

Pending 149 after 030/031. Check native menu, recipe and ingredient columns
against the target before release. Check one serving per menu item, then the
whole cart when quoting and confirming. Pending orders do not reserve or
consume stock. Two pending orders can compete for the same last ingredient.
Native F&B rechecks and debits at payment. Rollback order in 149. CRITICAL,
no apply or activation authorized here.

Local PG17 synthetic data under D:/wt/vp-ai-deno-cache/vp-food-check-149/
with tests/assistant/run-local.mjs and the cashier-live-catalog-44958496021
schema archive under D:/Quy-trinh-hud-scale-evidence/.
- --reentry vp-ai-00-LPsrfR reproduced T274 sold out written before 149.
  vp-ai-00-8ytQGQ passed T271–T300 fixture including shared demand, missing
  recipe, inactive and wrong-club stock, exact quantity and no early debit.
- --food-stock vp-ai-00-PaOQI4 verified blocking in both directions with
  pg_blocking_pids. Depletion first left zero orders. Confirm first and retry
  after depletion returned the same receipt with one order.
- --service-http vp-ai-00-FddKGh passed local PostgREST with Telegram stub,
  payment status, seat, duplicate confirmation, move, kitchen review and unlink.
- --archived-schema vp-ai-00-HvOsw7 loaded 144 scripts with existing exclusions
  and substitution. Native untracked items, counter delivery and reporting,
  isolation with 59 locked tables, reentry and partial bundles passed locally.
  No production, external kitchen, real messages, device UAT or live inventory.
- Prior stopped fixture compression preserved SHA-256 pairs in sibling
  vp-ntfs-0f367d718ce2453a9bdab8159227bc9b. Check disk space before another cluster.

### VP-AI-07 | Private replies over seven days | parent 789c97e4c

Pending 150 after 088 appends privateFollowup to new Owner snapshots only.
Each prior send day has its own deduplicated account and direct reply attempt
references. Observe each accepted message in [sent, sent + 168h), clipped at
06:00 exclusive. Complete only when the last send had 168h. Keep eight prior
business days to allow for a short DST day. No summing distinct accounts
across days. The original privateCampaigns field and Telegram daily headline
remain same-day. No read receipts, button attribution or change to old snapshots.
Rollback by disabling assistant_capture_private_followup, preserving snapshots.

Evidence under D:/wt/vp-ai-deno-cache/ with synthetic records only.
- node tests/assistant/run-local.mjs --private-http, local PG17, PostgREST
  and stub Telegram. vp-followup-150/vp-ai-00-igtxYN failed on missing history,
  vp-followup-150/vp-ai-00-9Wzo4Q passed after 150. private-day.pg17.sql
  compares exact attempt sets for 400 sends to 320 accounts. 128 same-day,
  129 at next close and 131 after maturity. Includes 168h minus 1 microsecond,
  excludes exactly 168h. Rechecked original snapshot and empty day nine.
- OwnerSupportDay.test.tsx initially failed to render the followup. Final
  Vitest with OwnerDailyDigest.date.test.tsx passed 127/127 including reused
  attempt rejection. tsconfig.assistant-owner.json noEmit passed.
- node tests/assistant/owner-ui.local.cjs --followup built the component
  with esbuild and Tailwind. Chromium checked expansion, IDs, maturity and
  width at 390, 820 and 1440. vp-owner-OzP0JY/followup-*.png. Mock RPC.
- Stopped cluster compression checks recorded 16 matching SHA-256 index
  pairs in vp-ntfs-193052bb8ec34adb8a6060a9929fc310. Check free space before
  heavy runs. No full production build, device UAT, DB apply or real sends.

### VP-AI-07 | Owner Telegram followup | parent ccff4d025

Pending 151 after 143 and 150. The private owner claim joins the delivery
attempt to its exact club, bot, business day and revision. It passes only
send day, maturity and two account counts per cohort. No attempt arrays.
The runtime keeps overlapping send days separate, reports invalid history
as unverified, and drops optional history first at Telegram's 4096 limit.
The full history stays on the linked web report. Earlier snapshots without
the new field remain readable. Rollback sequence in 151. CRITICAL, no apply.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ using
node tests/assistant/run-local.mjs, synthetic PG17 and intercepted sends.
- --campaign vp-ai-00-gIsa4j failed before 151. vp-ai-00-71PAV6 passed
  after 151. Changed a synthetic response after sealing and verified the
  original count, no attempt disclosure, grants and no correction resend.
- ownerRuntime_test.ts initially missed the prior send day. Deno test
  --allow-env --cached-only --frozen passed 33/33, including 129/320 and
  131/320 as separate days, malformed inputs and 4096 character fallback.
- --booking-owner-http vp-ai-00-Os91SO passed local PostgREST to Deno
  with synthetic revision 4, same-day rate, incomplete and mature groups,
  restart, one stored owner receipt and no real Telegram traffic.
- --migration-chain vp-ai-00-CmT89e passed 148 selected scripts using
  the existing substitutions and inert cron catalog. Empty cohort arrays
  matched in both the snapshot and claim. No production or native cron UAT.
- Stopped fixture compression preserved six SHA-256 index pairs under
  D:/wt/vp-ai-deno-cache/vp-ntfs-d74df99b55e8485887427d817afd7133.

### VP-AI-06/07 | Approved private Telegram reactions | parent 378013bba

Pending 152 is CRITICAL. Existing plain approvals stay plain. Only the owner
can select the fixed 👍 control at private batch approval. No action URL,
order, consent change, CSAT vote or AI resolution results from this button.
The worker still rechecks the approved body and recipient. A protected
private callback is scoped by bot, chat, attempt and provider message ID.
The current consent revision must match. Button attribution expires at
168 hours. The existing first-response key arbitrates text vs click.
First text stores reply_id, first click stores click_update. Each attempt
has one source. Owner day and followup use the same existing attempt refs.
Rollout requires DB first, compatible workers before UI approval and the
private campaign flag. Pause private workers before rollback and preserve
approved batches and response evidence. No production changes.

Evidence under D:/wt/vp-ai-deno-cache/ on local synthetic data.
- Deno privateSender_test.ts reaction failed before implementation. Corrected
  the fixture receipt expectation for the new mode. Frozen cached Deno tests
  with --allow-env for privateSender, webhook, serverWebhook, customerRuntime
  passed 31/31. Frozen check localPrivateCampaign.ts passed.
- run-local.mjs --private-http vp-followup-150/vp-ai-00-McVgV0 PG17 and
  PostgREST with intercepted Telegram. Checked immutable plain approval,
  non-owner denial, linked click, replay, text, different actors, expiry,
  unlink and Owner source. Concurrent attempts in both orders retained one
  source. A waiting click after opt-out was rejected.
- --migration-chain vp-followup-150/vp-ai-00-WId5u7 passed 149 scripts
  with existing substitutions, inert scheduler and explicit grant checks.
- Vitest CampaignReview and OwnerSupportDay passed 113/113. Both assistant
  marketing and owner noEmit checks passed. Chromium component builds using
  mock RPCs at 390/820/1440 in vp-private-HDli8m/approval-*.png and
  vp-owner-edvThJ/followup-*.png. No full app build, live Telegram, device
  UAT or release.

### VP-AI-06/07 | Consent at response time | parent 6bfb262df

Pending 153 after 152. Both marketing response RPCs require an authorized
accepted receipt, active binding, exact opt-in revision and a server timestamp
in [finished_at, finished_at + 168 hours). Recheck under the link lock.
First response wins. Retain existing acknowledgement semantics on retry.
The customer runtime checks the private campaign flag for both forms of
attribution. Direct text requires a protected original private bot message.
Ordinary support still receives the incoming text when tracking is disabled.
Older snapshots and previously recorded evidence are untouched. CRITICAL.
Rollback by disabling tracking and revoking both recorder grants as in 153.

Local synthetic evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/.
- webhook_test.ts campaign analytics reproduced incorrect attribution before
  the guard. After the change deno check --frozen localPrivateCampaign.ts
  and 31/31 frozen cached Deno tests with --allow-env for privateSender,
  webhook, serverWebhook and customerRuntime passed.
- node tests/assistant/run-local.mjs --private-http vp-ai-00-6jRlr1 passed
  PG17/PostgREST with intercepted Telegram. Verified continued support routing
  when disabled, actual text RPC outcomes, future and expired receipts,
  link withdrawal, simultaneous opt-out in both response paths and refusal
  of old messages after re-consent. The first interaction survived both
  orders of overlapping click and text.
- --campaign vp-ai-00-cWW999 checked plain approved text, wrong recipients,
  duplicate replies, correction and immutable report delivery.
- --migration-chain vp-ai-00-A7oK59 passed 150 selected scripts with existing
  substitutions and inert cron, checking both grants and internal helper.
- Ten stopped PG17 fixture SHA-256 index pairs matched after compression in
  D:/wt/vp-ai-deno-cache/vp-ntfs-101b023fab5b45b6b7e1ecbc76d1b5ea.
  No production access, live campaign, real Telegram or device UAT.

### VP-AI-07 | Custom Owner support periods | parent a5207fad6

Pending 154 extends the private reader from 120 renamed by 139, under
the existing intake and reopen checks. assistant_owner_period accepts
p_period = from:YYYY-MM-DD and p_day as inclusive end. The design limit
is 366 days. Earlier week/month callers keep their existing shape.
The primary Owner web view links to the exact support day and revision.
Follow the link and choose the numbered support report to inspect it.
Only the support snapshot is pinned, not the separate financial reader.
Missing days and incompatible timezones suppress aggregate metrics.

Synthetic evidence under D:/wt/vp-ai-deno-cache/.
- node tests/assistant/run-local.mjs --owner-period on local PG17 rejected
  the new request before 154 in vp-followup-150/vp-ai-00-bvo3oH and passed
  in vp-followup-150/vp-ai-00-Z2gKyq. Tested 366/367 days, invalid dates,
  owner scope, missing days, repeat peers, cross-month totals, corrections,
  staff reopening cohort and timezone discontinuity. No annual load test.
- After the initial Vitest process exited 134, used one threads worker and
  a 384 MB heap. New interval test failed before the UI and passed after.
  OwnerSupportDayPeriod, OwnerSupportDay and OwnerDailyDigest.date passed
  153/153. tsconfig.assistant-owner.json noEmit passed. React Router future
  flag warnings remain. No full app build or physical device UAT.
- node tests/assistant/owner-ui.local.cjs --range built the component and
  checked week/month, invalid bounds, custom cross-month dates, totals,
  source revisions and overflow with mock RPCs. Chromium evidence in
  vp-owner-OvPXGz/range-{390,820,1440}.png.
- CRITICAL DB approval required. No deployment or production access.
  Rollback instructions in 154.

### VP-AI-07 | Telegram digest links through login | 9c84803ce

New internal messages require a real calendar day and positive int32
revision. The protected message and button use the same scoped URL.
Only the CSKH revision is pinned. Earlier links without a revision keep
their existing behavior. The owner must still sign in and open the
numbered CSKH report. Invalid or ambiguous revisions never silently load
a newer snapshot. No routing data added to the recovery email destination.

Evidence under D:/wt/vp-ai-deno-cache/ on the code revision above.
- Initial tests reproduced the stale message link and lost revision on
  login and forgot-password return. Frozen cached Deno ownerRuntime and
  ownerService 39/39, localOwnerHttp typecheck and scoped owner tsc passed.
- Vitest OwnerDigestLogin, OwnerDailyDigest.date and ForgotPassword 39/39
  with one thread, synthetic sign-in and two clubs, including denied access.
- Full local Vite build vp-build-9c84803ce-c86bee with four synthetic UI
  flags and loopback settings as at 9f7346c90. 1472 files, adjacent log and
  SHA-256 index E2405358FA295233E30E5C6D287B77AE3544B9D53A1A90984073E3DEFFD7BE1D.
  Large chunk, mixed import, browser data and React Router warnings remain.
  Matched generated version.json to the retained build before restoring
  the checkout copy. Signed-out digest-entry.local.cjs Chromium passed
  at 390/820/1440 in vp-entry-ZTRExo with external requests blocked.
- run-local.mjs --booking-owner-http vp-followup-150/vp-ai-00-CA4sL0
  passed local PG17/PostgREST and Deno checking the message and button
  against revision 4, with Telegram intercepted. No live auth, email,
  Telegram, device UAT or deployment. Keep the CRITICAL release gate.

### Private bundle selection — 3b359ffb8, phase 05

- Deno 2.8.0 cached frozen bundle_test.ts and booking_test.ts passed
  (2 tests). Intercepted Telegram verifies six localized menus, feature
  flags, original timestamp on stale callbacks, wrong sender, forwarded
  and edited messages, explicit confirm/cancel and typed-command parity.
- PG17 + PostgREST 14 + grammY, synthetic data, run-local.mjs --trip-http
  passed in D:/wt/vp-ai-deno-cache/vp-followup-150/vp-ai-00-TLetGp.
  Selected registration from /bundle with two nights and airport ride.
  Double confirm, restart lookup, Cashier, seat move and Owner isolation
  passed. Ambiguous quotes still require a fresh unique selection.
- No live Telegram, production data, UAT, release or schema changes.
  Keep the CRITICAL gate. This is incremental evidence, not 500-case signoff.

### Phase 05 bundle receipt consistency — 0592bfcd2

- Cached frozen Deno 2.8 bundle_test.ts and booking_test.ts passed. Nine
  conflicting responses exercised by the webhook fixture include refund,
  incorrect terminal state, wrong journey/order, changed slot time, invalid
  meal method/status and mismatched overall status. No extra confirmation.
- Synthetic PG17/PostgREST 14 runs below use intercepted Telegram under
  D:/wt/vp-ai-deno-cache/vp-followup-150/. No DB changes to deploy.
- --trip-http vp-ai-00-nHcUE1 passed registration, two nights, ride,
  double confirm and restart before the keep-only fixture flag correction.
- --keep-bundle-http vp-ai-00-nLpYXL initially missed actions because
  registration was off. Updated only the local harness to assert silence
  first, then enable registration. vp-ai-00-blZSu5 passed lost ride,
  preserving registration and meal once, pending cancellation and stock.
- --food-http vp-ai-00-tJegHg passed concurrent confirmation, restart,
  closed session, cancellation request, Owner decision and recovery.
- No live Telegram or device UAT. Production and CRITICAL gates unchanged.

### VP-AI-07 · invitation ratings in Owner delivery · 4c5f8d424

- Migration 155 reads the selected club, day and revision. Counts of ratings
  for invitations sent that day are independent of CSAT by day of vote.
  Missing historical rating evidence stays unavailable. No changes to old
  snapshots, schedules, authorization or delivery retries.
- Deno 2.8 cached frozen ownerRuntime_test.ts passed 35 tests including zero,
  missing and inadmissible shares and Telegram message size.
- Isolated PG17 under D:/wt/vp-ai-deno-cache/vp-followup-150/ with synthetic data.
  --booking-owner-http vp-ai-00-WWLxpA passed PostgREST and intercepted
  Telegram revision 4 with 1/2 rated (50%), 4/5 from one vote, count-only
  invitation data, malformed/duplicate/overlapping sources rejected in SQL.
  T391–430 SQL window checks included. No additional UAT IDs claimed.
- --migration-chain vp-ai-00-3b3sfP passed 152 selected scripts through 155.
  The fixture replaces 85 with 111 and checks rollback of 17 and 48. Inert
  cron catalog only. No live Telegram, production apply, activation or UAT.
  Retain CRITICAL approval for the exact revision and deployment scope.

### VP-AI-07 · compact Owner report and receipt bounds · 81552e842

- Deno 2.8 frozen cached ownerRuntime_test.ts. Reproduced two omissions
  on overflow and two inconsistent registration subsets before fixes.
  All 38 tests passed after changes. Details fit by whole group after
  reserving the summary and revision link. The oversized fixture checks
  CSAT, campaign delivery and direct response together in one private send.
- For ten registrations with eight via bot and seven fully collected,
  four bot collections are inconsistent, five are possible. Invalid
  intersections hide the dependent seat breakdown. The independent
  collection rate still displays. Missing totals cannot imply zero subsets.
- PG17 + PostgREST with intercepted Telegram, --booking-owner-http,
  D:/wt/vp-ai-deno-cache/vp-followup-150/vp-ai-00-V3xHCs passed. Includes
  T301–350 and T391–430 SQL assertions, scheduled delivery, overlap,
  restart, booking and verified usage. No migration changes, real sends,
  production or device UAT. CRITICAL release approval still required.

### VP-AI-01 / VP-AI-07 · six-language FAQ and escalation · 2683881b3

- Reproduced privileged requests matching exact FAQ aliases, including
  line-wrapped commands. They now offer staff help. Separate policy questions
  can retain their own approved source. This is rule-based routing and does
  not establish recognition of arbitrary paraphrases. Server permissions
  and customer consent for opening a support case remain separate.
- Second article read checks the latest approved effective public revision.
  The stale room price test failed before the change. A newer draft alone
  does not suppress an approved price.
- Deno 2.8 cached frozen --allow-env from telegram-player-assistant, suites
  conversation, calendar, services, support, publicKnowledge, schedule,
  quality and webhook (_test.ts). 294 passed. Exactly one successful line
  for each of T001–180 and T461–500. Prior reference 9752cd71b retained here.
  Additional variants do not increase coverage beyond the 220 indexed IDs.
- D:/wt/vp-ai-deno-cache/vp-qa-d0f89fdc53d24e848750bbaa3a5f3ef2/deno.txt
  SHA-256 381C42C3927EF2AB128F040D25C75BC18BF3DD493CDF965491CABB7A963CB9A0.
  Synthetic inputs and mocked webhook transport only. No external model,
  live Telegram, production, or UAT. Keep the CRITICAL release gate.

### VP-AI-02 / 07 · T431–460 · 06f699fbb

The previous CRM and SLA runs had grouped assertions without per-ID
artifacts. The isolated PG17 runner now records only the compared values
and rejects missing, duplicate, null or unexpected observations. The
temporary SQL helper runs as caller. Use node tests/assistant/run-local.mjs
with the flags below. Paths are relative to D:/wt/vp-ai-deno-cache/vp-followup-150/.

- --crm vp-ai-00-ulQVqu/crm-checks.json covers T431–445 and T451–460.
  SHA-256 EF8F80C0CA879BCDE4069D9221FCF072F38DDD8A94A7B68AEF6083FA8461F7B1.
  Consent revisions 1 and 3 separated, stale choice returned 40001,
  one followup after replay, 06:00 assigned to the new day. Sending-state
  erasure now runs as authenticated. After denials, checked both bodies
  and absence of an audit. An authorized repeat retained one audit, the
  accepted receipt, inbound key and other ticket text. No bodies exported.
- --sla vp-ai-00-sNsXxY/sla-checks.json covers T446–450.
  SHA-256 19E7C1DDD41F12103EB4DBA29257694E1CCA64AF912706968127258B2F4296E8.
  Local deadlines 23:30 Friday, 23:30 Monday and 23:29:59 Monday.
  Disabled rule produced no due time. Cashier routing retained the original
  responder. Dependency unchanged after the followup-only test refinement.
- Synthetic, transaction-local cases. No production change, transcript
  operation on real data, Telegram delivery, browser verification or UAT.
  T181–230 and T271–300 still reference historical grouped test notes.

### VP-AI-04 / 05 · T181–230 and T271–300 · fd4f95bea

- Isolated PostgreSQL 17, node tests/assistant/run-local.mjs --reentry.
  D:/wt/vp-ai-deno-cache/vp-followup-150/vp-ai-00-2wzNLq/transactions-checks.json
  SHA-256 5ADB46402E022A18C39A1ADFD105661BC567B0A4FE78BE36217E4E77B6B37ECF.
  Replaces grouped pointers vp-ai-00-vq8hzs and vp-ai-00-8ytQGQ for these
  80 IDs. The runner writes the file after concurrent confirmation checks.
  The first instrumentation trial used an out-of-scope loop variable. After
  correction, vp-ai-00-pAJAnl passed. The final run added direct source-entry,
  wrong registration path, wrong food peer and moved-order observations.
- A partial 400000 leaves 600000. Fully collected pending shows zero due
  and waiting. Web and Telegram SQL readers retain confirmation and omit
  coordinates for T186–195. T214 joined the quote and receipt to entry 2
  at 1100000 without waiver. T215 recorded one reservation, one re-entry
  and one used rake slot overall. A move rejected confirmation with one
  existing order. Staff and player destinations both required review for
  the eight location and QR variants. Additional assertions within each
  fixture still apply even when the JSON keeps only selected fields.
- Verified eight local evidence hashes and joined the 500 unique matrix
  IDs against the 220 named Deno results, 240 individual SQL/runner
  observations and 40 checks across five Owner windows. Rechecked offsets,
  duration, activity, responses, next day and immutable reread on those
  windows. Historical evidence spans revisions and isolated test layers.
  This does not certify release parity or all supplemental scenarios.
  Function-only re-entry setup, synthetic funds and kitchen, no production
  catalog activation, live channels, or device UAT. UAT remains unverified
  for every row. Keep the CRITICAL gate.

### VP-AI-06/07 · Management journey to morning message · 4a921fa51

Local PostgreSQL 17, Deno 2.8.0 with cached grammY, synthetic clubs.
Run `node tests/assistant/run-local.mjs --campaign` with the same local schema fixture.
The 14 PASS lines include campaign decision races and revision reconciliation.
The transaction now includes 034, 123 and 124. It checks that only the cost summary
is exported (350 USD micros held, no verified spend), then reconciles 225 micros,
a second private receipt, the remaining buy-in and the F&B receipt on revision 2.
Revision 1 stays unchanged and cannot be sent again after correction.

Evidence: D:/wt/vp-ai-deno-cache/vp-followup-150/vp-ai-00-uu87ZN/campaign-owner.json
lists 13 message assertions for revision 1 on fixture day 2026-12-28. The exact
claim is piped in memory to localCampaignOwner.ts. The real Owner runtime and
grammY run without network permission. The RPC responses are replayed and the
protected Telegram send intercepted. SQL and Deno check the same synthetic receipt
independently. This does not exercise a live scheduler, Telegram delivery, opening
the report on a device, UAT or production. No additional T-series IDs counted.

### VP-AI-07 · Historical seat proof · 4e8325ddf

Pending 156, after 155. No same-version sibling found locally or on origin/main 2c73155af.
For the paid registration cohort, count registrations with a matched receipt and
seat assignment by the snapshot check time. This measures positive evidence, not
attendance. Missing history never implies that a player is still waiting. Session
closure does not cancel an earlier assignment. Owner web receives evidence IDs.
Only the count is added to Telegram. Historical versions without this field stay
unavailable. Rollback steps are in 156. No production apply or backfill.

Evidence under D:/wt/vp-ai-deno-cache/ (local synthetic data).

- vp-followup-150/vp-ai-00-Co1WYX · PG17 --booking-owner-http passed with PostgREST,
  Deno and intercepted Telegram. One of five paid registrations has verified history.
  Fixture checks closed session, missing session metadata on correction, original
  revision preservation and redaction. The temporary DB contains synthetic data.
- vp-followup-150/vp-ai-00-WBD8O9 · --migration-chain passed on disposable PG17 with
  simulated cron catalog. Runner reports 153 selected scripts after exclusions
  and replacement. Includes 156. No production scheduler or live catalog test.
- ownerRuntime_test.ts 38/38, OwnerSupportDay.test.tsx 109/109 and
  tsconfig.assistant-owner.json passed. vp-owner-VM8VCj · Chromium mock RPC
  at 390, 820, 1440 passed history expansion, evidence text and width checks.
- vp-build-seat-7b450365 · Vite build with local Owner and Daily flags passed,
  5958 modules, history label in OwnerDailyDigestView-CD2Nzomx.js. Chunk size warning.
  No authenticated device UAT, delivery to real Telegram, or release validation.

### VP-AI-07 · Main integration · 8dfb5f222

Merged 2c73155af into the draft branch. Kept main's club picker styling
and removed supportRevision on changing clubs. Scoped Owner typecheck
and 39 tests across OwnerDailyDigest.date, OwnerDigestLogin and ForgotPassword
passed. No change to seat history SQL or Telegram implementation in this merge.

Local evidence in D:/wt/vp-ai-deno-cache/. Build vp-build-seat-607514ea
compiled but signed-out entry failed without Supabase configuration, including
a 30 second diagnostic retry. With a synthetic publishable key, loopback
Supabase URL http://127.0.0.1:56484 and local Owner and Daily flags enabled,
vp-build-seat-9f67647e built 5960 modules in 2m51s with a chunk warning.
OwnerDailyDigestView-BUgfqraB.js includes the history label.
digest-entry.local.cjs passed at 390/820/1440, screenshots in vp-entry-Ru9aj1.
External requests blocked. Checked the login and password recovery round trip
with club, date and revision intact. No sign-in, recovery email or production use.

### VP-AI-07 · Entry check-ins by operating day · 99d475a44

Pending 157 after 156. No local or origin/main 2c73155af version collision.
Use tournament_entries.checked_in_at within the snapshot interval, excluding
cancelled entries and mismatched registration links. An unlinked entry can
qualify on its own. Group by player across tournaments, expose only groups
of evidence to the Owner and send counts alone to the internal bot.
No assumption of a visit from a purchase or seat. Absent source, empty set
and positive counts have distinct labels. No change to check-in writers.
The archived catalog has the field. Coverage by live entry paths, especially
Cashier, is unverified. The staking deal check-in is a separate operation.
These counts cannot establish total physical attendance. Rollback in 157.

Local evidence under D:/wt/vp-ai-deno-cache/ with synthetic data.

- vp-followup-150/vp-ai-00-3syK1C · --booking-owner-http on PG17 and
  PostgREST, Deno with intercepted Telegram. Two people, three check-ins,
  including a repeat, exact lower bound and one microsecond before cutoff.
  Excludes upper bound, other club, wrong player and cancelled entry.
  Rebuilt a correction with no qualifying check-ins and checked grants,
  original revision and redaction. Earlier zffLOu failed on test-only JSON
  operator precedence before explicit parentheses.
- vp-followup-150/vp-ai-00-DQkX1K · --migration-chain, 154 scripts selected,
  simulated scheduler, isolated PG17, grant and parallel read checks passed.
- Deno ownerRuntime_test.ts 39/39, scoped Owner tsc and Vitest
  OwnerSupportDay.test.tsx 118/118 passed. Mock RPC Chromium at 390/820/1440
  passed in vp-owner-5735UO/checkins-{width}.png after correcting expected
  zero-based IDs in the browser test. Expanded evidence checked for overflow.
- vp-build-checkin-585a555a · local Vite build with Owner and Daily flags,
  synthetic key and loopback Supabase. 5960 modules in 72 seconds with chunk
  size warning, label in OwnerDailyDigestView-JRtyf2Hw.js. Signed-out recovery
  round trip passed at all three widths in vp-entry-JX8DfW. No real Telegram
  delivery, authenticated device UAT, production migration or deployment.

### VP-AI-02/07 · Consistent entry evidence · b4ba77398

New pending 158 after 099, 144, 157. No same-version sibling locally or
on origin/main 2c73155af. Preserves the prior RPC permissions, activity
grant and read audit. The private SQL source filters invalid check-in
timestamps, cancellations, wrong clubs, wrong tournaments and wrong players.
Entries without a registration can still count. The daily window, verified
return cohorts and consented profile each keep their own time scope.

PG17 synthetic evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/.

- vp-ai-00-kW7QV7 before 158 reproduced a profile with four days instead
  of two and a false first day from an old cancelled entry. The 157 fixture
  adds a second valid operating day, with two entries for the same player.
- vp-ai-00-9XcAXk after 158 passed --customer-activity. Same profile shows
  two distinct days, verified first day and scoped consent. Revision 5
  preserves the original daily counts and seven-day cohort. At 30 days
  no valid repeat qualifies, at 90 days the exact verified repeat qualifies.
  Includes the exclusive upper bound, a non-finite timestamp, wrong registration,
  unchanged revision 4, direct helper grants, staff races and complaint checks.
- vp-ai-00-SaC67o passed --migration-chain with 155 selected scripts and
  simulated cron catalog. Includes grants, isolated club failures and races.

Rollback instructions in 158. No production apply, historical rewrite,
validation of live writer coverage, or authenticated device UAT.

### VP-AI-05/07 · Distinct service accounts · dc2c56739

Pending 159 after 100 and 105. No same version locally or in origin/main
2c73155af. Restore the two function bodies as described in 159 to roll back.
Count a linked account once per type of verified usage and once overall.
The first usage of the second kind proves overlap. A second boarding
counts as another order only. Historical reports keep their previous totals.
These counts do not cover unlinked passengers, companions or actual room
nights stayed. A room check-in alone cannot prove length of stay.

Synthetic evidence under D:/wt/vp-ai-deno-cache/.

- vp-followup-150/vp-ai-00-WJpi9Q · PG17 --booking-owner-http with PostgREST,
  Deno and intercepted Telegram passed. One room and two rides for the same
  person, another ride at the exclusive upper bound, empty day, aggregate-only
  delivery, receipt replay, cancellation, cross-club checks and concurrent usage.
- vp-followup-150/vp-ai-00-StyxPv · --migration-chain passed with 156 selected
  scripts, simulated cron, grant checks, retry and isolation.
- Scoped Owner tsc passed. OwnerSupportDay.test.tsx 125/125, Deno
  ownerRuntime_test.ts 40/40. Mock RPC Chromium 390/820/1440 passed in
  vp-owner-nSjGRl/service-accounts-{width}.png. Scoped the browser check to
  boarding because the same receipt can also prove overlap.
- Local Vite with Owner and Daily enabled, synthetic key and loopback Supabase
  built 5960 modules in 75s, chunk warning. vp-build-usage-86f1b3f1 includes
  OwnerDailyDigest-Dd15Tt6X.js. Signed-out login and recovery redirect checks
  passed in vp-entry-ZhbKPG at the three widths. No authenticated device UAT,
  real channel, migration apply to production or release.

### VP-AI-05/07 · Owner verification of individual room nights · 1551e72cf

Pending 160 after 099 and 157. No matching version locally or on origin/main
2c73155af. Keep the previous booking and check-in counts. The Owner opens
the specific night in inventory and confirms a separate internal reference
after the next local 06:00. Each order and night pair has one proof. Require
a distinct reference per night in the club. No payment, stock, customer
notification or automatic hotel integration. A late proof requires a new
report revision for the day containing the booked start. Old snapshots stay
unchanged. Rollback instructions in 160 preserve receipts. This is an Owner
attestation, not a check against a third-party property management system.

Synthetic local evidence in D:/wt/vp-ai-deno-cache/ with PostgreSQL 17.

- vp-followup-150/vp-ai-00-U2l6zZ --booking-owner-http passed. Checked
  wrong role and club, missing check-in, ride, duplicate receipt, correction
  and cutoff, two-night booking with separate confirmation, competing writes
  and simultaneous retries. Deno and local PostgREST, intercepted Telegram.
- vp-followup-150/vp-ai-00-sghqK0 --usage-http passed. Chromium, Supabase JS
  and local PostgREST with test identities. Second-night write committed
  before simulated connection loss. Same proof recovered on reload and
  restart at 390, 820, 1440 with one write. Earlier MzfJFg matched two
  controls, fixed the test to select by the exact server start.
- vp-followup-150/vp-ai-00-tZorgB --migration-chain passed 157 selected
  scripts, restricted grants, early confirmation rejected at DB, empty
  report and one delivery claim. Scheduler catalog simulated.
- Scoped tsc passed. OwnerSupportDay 131 tests passed, Inventory 11 passed
  after isolating mock calls by test, Deno ownerRuntime 41 passed. Mock RPC
  Chromium vp-owner-XNjOJs/night-{width}.png and night-proof-{width}.png.
- Local Vite with Owner and Daily flags, loopback Supabase, synthetic key.
  vp-build-nights-c57e453f built 5960 modules in 70s with a chunk size warning.
  Label present in OwnerDailyDigest-DCr3K_GY.js. Signed-out routing and
  recovery passed in vp-entry-2ImEMR at all three widths. No production
  apply, real channels, signed-in device UAT or release.
### VP-AI-07 / VP-AI-05 • room allotment • f68c297b5

Pending 161 after 160. Operating-day stock is limited to assistant room slots.
Each confirmed order consumes one unit per booked night until approved cancellation.
This measures reserved capacity only. Use separate evidence for stays and revenue.
Frozen web details retain slot and order IDs. Delivery gets only aggregate fields.
A discrepancy suppresses the rate. Earlier revisions have no inferred denominator.

Local evidence under D:/wt/vp-ai-deno-cache, synthetic clubs, no external sends.
- vp-followup-150/vp-ai-00-s7lRKA PG17 booking-owner HTTP, confirmed night
  on two days, synthetic cancellation and inconsistent stock in rolled-back
  revisions, old snapshot unchanged, claim redaction and Telegram mock.
- vp-followup-150/vp-ai-00-jcqTwA PG17 migration chain 158 scripts,
  trigger grants, simulated scheduler and tenant isolation.
- Scoped tsc, 138 OwnerSupportDay tests, 42 Deno ownerRuntime tests passed.
  Mock Chromium vp-owner-aerRjV/allotment-{width}.png at 390, 820 and 1440.
- Local Vite in %LOCALAPPDATA%/Temp/vp-build-allotment-79e0efaa with
  Owner and Daily enabled, synthetic key, loopback Supabase, 5960 modules,
  chunk warning, OwnerDailyDigest-CnUlhBYV.js label verified. Signed-out
  entry vp-entry-P53svM passed at those widths. Real device UAT, production
  deployment and external hotel inventory reconciliation remain unverified.

### VP-AI-07 • staff-assisted F&B • 410c5a421

Pending 162. Separate Owner web group for cash orders explicitly attributed by
the linked player on an assigned handoff. The player sees up to 30 recent
eligible orders with time and ID. Requires exact club, binding, player_ref,
staff creator and an accepted staff response during the assignment before
creation. No automatic inference from timing alone. Unlinked orders and
unconfirmed assistance remain outside this cohort. No changes to cash,
profile consent or Telegram payloads. Attribution can arrive after the
business day, so an existing snapshot requires the normal correction flow.
Cancellation reduces reported sales separately and does not attest a refund.

Evidence in D:/wt/vp-ai-deno-cache with generated data:
- vp-followup-150/staff-food-162-20261229132657.log and vp-ai-00-e8RBPH
  under the same folder. PG17 migration chain 159 scripts, grants, actor
  and tenant, missing event, separate reversal day, conflicting source prefix,
  two overlapping authenticated confirmations and retry, unlink wins against
  pending credit. Synthetic F&B schema and scheduler, no external dispatch.
- Scoped owner/link typechecks and Vitest 141 + 7 passed. Mock RPC Chromium
  vp-inbox-tThwA1/{width}-credit.png and vp-owner-1dYFLJ/staff-food-{width}.png
  at 390/820/1440. Vite vp-build-staff-food-348fb8c9 with synthetic key,
  loopback, Owner and Daily flags, 5960 modules and chunk size warning.
  Both labels found. Signed-out route vp-entry-XpKRfV passed at three widths.
- Open: actual cashier-created order through linked player web confirmation
  and Owner end-to-end, signed-in device UAT, production approval and apply.
  Room and ride revenue still need independent ledger evidence.

### VP-AI-05 / VP-AI-07 • native staff F&B after a Floor move • 0bdff8cd9

Separate CRITICAL candidate 20270130000001 with paired rollback. The archived
move_player_seat_v2 changed seat ID and number but left tournament_entries.table_id
behind. A real move through v4 reproduced a mismatch against the new physical
table, ticket and session. Patch the same UPDATE in the canonical transaction,
preserving the F&B selector, caller checks, multi-day fences, ACL and history.
No legacy backfill. A live tournament and F&B-active physical tables are also
needed for this test. Starting the clock alone did not enable inactive tables.

Run node tests/assistant/run-local.mjs --staff-food-http with the same pinned
SCHEMA_ARTIFACT_DIR as --archived-schema. Evidence on the local host in
D:/wt/vp-ai-deno-cache/vp-followup-150/staff-food-http-20261229134919.log
and vp-ai-00-tGiE81/{cashier,player-credit,owner-sale,owner-cancellation}.png.

- PostgreSQL 17 schema-only restore with synthetic records. 157 selected
  assistant scripts using the archive exclusions and substitution. Simulated
  provider receipts, empty Vault, loopback PostgREST with fixture auth and
  a synthetic report window. No cron activation, external sends or live data.
- Reproduced the discrepancy before apply. Repeated apply rejected. Rollback
  and reapply passed. Native flows with 61 assistant tables exclusively locked
  passed, as did the off/on/priced/waiver fixtures with re-entry where enabled.
- Three separate actors. Chromium counter component at 1440 selected two teas,
  active seat 3 and its table. Native create, replay, payment, delivery and
  cancellation via authenticated RPCs. Linked player confirmation at 390,
  one attribution after replay, staff denied player data. Owner at 820 saw
  30,000 VND collected and 30,000 VND reversal in the second snapshot, bot
  sales zero, original unchanged. Guest and cashier denied report access.
- Second move to seat 4 with overlapping same-key requests, wrong actor and
  changed payload checks. One active seat and ticket, 20,000 chips conserved,
  matching entry and F&B lookup. No claim of a customer cash refund.
- Remaining release gates include independent critical review, current target
  catalog and collision checks, separate move paths (break and queued moves),
  multi-day qualification, device UAT and explicit release approval. This run
  used isolated components and RPCs, not the full hosted cashier shell.


### Paid guest across table breaks and deferred moves (431891c05)

Same archive and pending Floor fix as above. Node 24.15.0 with 192 MiB
old space, PostgreSQL 17, loopback PostgREST and synthetic browser fixtures.
Run tests/assistant/run-local.mjs --staff-food-http. Local output in
D:/wt/vp-ai-deno-cache/vp-followup-150/seat-followup-20261229140024.log
and vp-ai-00-iKZ0Sj under that directory. Earlier invalid blind and pot
fixtures and the interrupted 64 MiB run do not count as passes.

- Three rollback branches from the same paid entry at seat 4 passed.
  Immediate table break, queued transfer and queued break all invalidate
  the old ticket once and add one history row. Player and linked chat RPCs
  agree with the authenticated cashier picker. A different chat is denied.
- In both queued cases the old seat stays current until the destination
  hand ends. Replaying the finish preserves both blind settlements, the
  guest's 20,000 chips and the active total of 60,000. Breaks close source.
- These follow-ups exercise SQL roles and RPCs, without external messaging.
  Multi-day qualification, live catalog checks, independent review, device
  UAT and approval for critical changes remain open.

### Flight end and retained seats (0b0730cc8)

Critical candidate 20270130000002 and paired rollback. Requires registration
reader 104, paid snapshot 112 and native multi_day_flight_ends_v1. Check target
definitions before apply or rollback. Deploy the six-language ticket reader
with the server change. No direct grants, edits to prior snapshots or writes
to Floor. Reverting restores stale lookup behavior, so disable affected AI
workflows before rollback.

Same local archive and --staff-food-http setup as 431891c05. Under
D:/wt/vp-ai-deno-cache/vp-followup-150/ see seat-followup-20261229140536.log
and vp-ai-00-50KNEL. Synthetic bagging and locked markers against the same
paid seat 4 reproduced a stale player and linked Telegram ticket, available
assistant food destination and seated snapshot. Apply, rollback and reapply
verified all three changes and unchanged payment fields. Snapshot trigger
ran on a temporary row. No native flight close, qualification, Final Day seat
assignment, order dispatch or production change is claimed.

Deno cached frozen ticket_test.ts and customerMain_test.ts with stripped
environment passed 27 tests (flight-deno-20261229140703.log). The network
case skipped there passed separately with only 127.0.0.1 allowed
(flight-deno-20261229140728.log). The earlier missing env permission run
did not execute tests. Device and real messaging UAT remain open.

### Final Day lookup and relocation (e04897c80)

Critical candidate 20270130000003 follows 20270130000002 and the native
multi-day package. Check the target catalog, reader and ACLs before release.
The paired rollback restored the prior reader definition in the isolated
archive. Roll back 003 before 002. The old flight remains closed for owner
counts and assistant food destinations. Only the nested finalDay object can
name the new seat. The native package must be enabled for that club.

Evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/ on this host
- final-verified-20261229141403.log and vp-ai-00-TzCtKF, PG17 archive,
  node tests/assistant/run-local.mjs --staff-food-http with the same schema
  and exclusions as above. The final-day transaction rolls back. Earlier
  development runs with temporary retries are excluded.
- Synthetic one-flight event, one paid player, tracker count and rules
  seeded locally (SELECT_LARGEST, 100% for the single participant). Native
  dealer assignment, flight end, bag record/seal, reconciled close, preview,
  qualification lock, Final Day seat 7, replay, move to seat 5. Seed 20,000
  preserved without a second registration or cashier movement. Synthetic
  invalidation of the current receipt hides the seat. Gate off, wrong club,
  wrong player and unrelated chat checked. Customer and Telegram RPCs agreed
  before lock, while waiting, after seat changes and after invalidation.
- final-deno-20261229141509.log, cached frozen ticket_test.ts and
  customerMain_test.ts with stripped environment and 127.0.0.1 only,
  29 passed including localized responses and malformed proof controls.

Still open for this path: multiple flights per player, combined stacks and
corrections, real devices and messaging, target verification, independent
review and critical approval. No live operations or payout execution.

### VP-AI-04 and 07 · two paid flights and protected Final Day (5ea7fabc1)

Critical pending 20270130000004 and rollback restore the initial and re-entry
terms contracts from 021 and 023. The helper requires the native package,
flight-end, event, rules and qualification relations. Verify target definitions,
ACLs, ordering and version collision before apply. Disable affected purchases
before rollback because it restores the old offers. No edits to native Cashier,
existing orders, chip rules, payment calculations or sealed reports.

Run node tests/assistant/run-local.mjs --staff-food-http with the pinned archive
and setup above. PostgreSQL 17 on loopback. Evidence on this host under
D:/wt/vp-ai-deno-cache/vp-followup-150/ in multi-verified-20261229142311.log
and vp-ai-00-eNvfLa. Development runs excluded. The new assertions ran after
the retained HTTP fixture, using local RPCs inside rollback transactions.

- Reproduced the original offers for an enabled flight without rules, an
  ended flight and a protected final. Verified ordinary quotes, valid flight
  after rules, removal of the protected final from options, initial and
  re-entry refusals and stale confirmation rejection, no new orders, private
  helper ACLs. Repeated before and after the paired rollback and reapply.
- Single-flight regression plus one linked player, two paid flights with
  distinct tickets (20,000 and 25,000). Native qualification selected 25,000
  with one nonselected bag or summed 45,000. TEST owner correction +100,
  guest denied, idempotent replay, stale seed rejected. Another +100 after
  seating remained held and left active chips at 25,100 or 45,100. Both
  references followed the same seat 7 then 5 and hid the invalidated receipt.
- New Owner revision in the synthetic window matched the authenticated
  reader. One customer, two paid registrations, one bot order, no re-entry,
  two closed flight states, exact movement IDs, no new purchase for Final Day.
  Confirmed receipt replay survived flight closure. Revision 2 stayed sealed.

Synthetic events, qualification settings and tracker setup. No production
changes or customer messages. Concurrent closure vs confirmation, real
device UAT, independent review and release approval remain unverified.

### VP-AI-04 and 05 · concurrent flight closure and partial receipt (d673c458e)

Run node tests/assistant/run-local.mjs --staff-food-http with the pinned
schema, PostgreSQL 17 and 20270130000001 through 004 as above. Only the
disposable cluster receives the additional committed active-flight fixture.
Local evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/ under
closing-20261229142741.log and vp-ai-00-6ERMNz.

- Three two-connection overlaps verified via pg_blocking_pids. Rollback of
  a native close admitted a pending registration. An earlier registration
  held the tournament lock while a second close waited and rolled back.
  Both receipts survived the final committed close. Neither added a charge.
- A concurrent bundle waited for native close to commit. Only the 80,000 VND
  ride was booked. Registration needed review. Identical replay, one reserved
  slot. Stale single and re-entry confirmations declined after close. Final
  roster and sole 100,000 VND incoming movement matched the original player.
  Two pending registrations remain for staff. No automatic cancellation.
- Separate Telegram webhook simulations. closing-bot-20261229142953.log
  reproduced the unclear receipt. closing-bot-20261229143014.log covered
  journey, handoff and bundle responses. After the long-message change,
  closing-bot-20261229143039.log passed all 18 bundle and customerMain tests
  using cached frozen Deno dependencies, stripped environment and loopback.
  Six locales, no ticket or registration amount on failure, ride details,
  help and keep commands, no writes from status replay, 24-order fallback.

No live Telegram updates, physical device UAT, hosted DB, Edge or flag
activation. A before-close pending registration still requires a staff
decision. The test does not authorize collecting it after the flight ends.

### VP-AI-07 · outstanding registrations at flight closure (ae6623af4)

Critical candidate 20270130000005 after 004, owner snapshot and delivery
chain through 157. Preserve past versions. The paired rollback removes only
the new capture hook and wrapper and restores the previous service reader.
Check target definitions, version collision, ACL and rollback before release.

This is the pending backlog for ended, nondeleted flights of the same club
and event as of capture. It includes older orders and can include activity
after the reporting day. Do not sum it across days, infer missing payments,
issue collection instructions or change native Cashier status. The web panel
shows IDs and recognized references only to the Owner. Internal Telegram
gets aggregate counts. Missing historical fields remain unavailable.

Evidence host D:/wt/vp-ai-deno-cache/ with logs under vp-followup-150/
- flight-review-20261229143339.log and vp-followup-150/vp-ai-00-TmQw8N.
  Pinned archive, node tests/assistant/run-local.mjs --staff-food-http.
  Native close with concurrent confirmations and a mock clock zone for the
  morning schedule. Two pending bot orders, zero creations in the earlier
  business day. Owner read, guest denial, stored reference and registration
  checks, prior versions, aggregate-only claim, replay and rollback/reapply.
- flight-ui-20261229143538.log, OwnerSupportDay 142/142 Vitest.
  tsconfig.assistant-owner.json noEmit exited 0. flight-owner-20261229143532.log,
  frozen cached ownerRuntime_test.ts 43/43 Deno. Earlier focused failures
  demonstrated the absence of the new field in both renderers.
- node tests/assistant/owner-ui.local.cjs --flight-review, Chromium mocked
  RPC, expanded panel and overflow checks at 390, 820 and 1440. Images
  vp-owner-tTnNDa/flight-review-{390,820,1440}.png use two sample orders
  with one attributed to the bot, separate from the database fixture.
- Vite build with VITE_ASSISTANT_OWNER and VITE_ASSISTANT_DAILY true,
  5960 modules, 70 seconds, chunk-size warning. vp-build-ae6623af4-a64d1b
  contains OwnerDailyDigestView-Ct6DWNLp.js with the alert. Adjacent .log
  and .sha256 index of 1478 files. Index SHA256
  4E02C024A143B9913FF62ADD1C61D45A41B661BDEF9828BFBA07FCE724592C4E.

No hosted migration or messaging, live device acceptance, production
backlog sizing, independent review or release approval claimed.

### VP-AI-07 · New Telegram requests still open at cutoff · 6b64cca24

Pending 20270130000006 after the queue wrappers and intake snapshot.
Frozen intake → original ticket → all same-day tickets sharing that root.
Any waiting/assigned ticket keeps the request open. Closed tickets are
not a customer verification. Older backlog and unclassified intakes do
not contribute to the known open total. Snapshots without links stay
unclassified for the handoff split. Telegram receives counts only.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ (20261229):
- PG17 run-local.mjs --crm, handoff-crm-20261229144341.log,
  vp-ai-00-DtX0ld/crm-checks.json (25 observations). Real snapshot,
  reopened ticket and historical revision. Synthetic closed report,
  incomplete evidence and non-root link. Delivery stub unused.
- PG17 --migration-chain, handoff-chain-20261229144412.log.
  Rollback/function restoration, reapply, private grants, simulated
  scheduler, owner claim, isolation and retries. Fixture schema.
- Deno ownerRuntime_test.ts 44 passed with simulated Telegram
  (handoff-owner-20261229144522.log). OwnerSupportDay.test.tsx 150
  passed (handoff-ui-20261229144806.log). Owner tsconfig noEmit passed.
- owner-ui.local.cjs --intake with mocked RPC, Chromium 390/820/1440
  (handoff-browser-20261229144725.log). Screens under
  D:/wt/vp-ai-deno-cache/vp-owner-0qqZ3X/handoff-{width}.png.
- Owner and daily flags on for local Vite build only, output
  D:/wt/vp-ai-deno-cache/vp-build-6b64cca24-b7c2fd,
  OwnerDailyDigest-DrWSJ_Nz.js contains the new headline. Adjacent
  .log and .sha256 index of 1478 files. Index SHA256
  408D7AD5DCDA66216A6A4CCCE8E9C05C3FC59D7FB838249353AC63082D35FEDA.

No hosted migration, live Telegram delivery, real device UAT or release.
The total covers independent Telegram requests only.

### VP-AI-07 · Quiet day versus unavailable intake · cccd9d840

Pending 20270130000007 after 006. Daily Telegram and web report zero
independent intakes only with complete empty activity, verified-case
and staff-root evidence. Existing backlog remains visible. No rate on
an empty cohort. No snapshot rewrites or cross-channel total inferred.
Untracked activity and missing evidence remain unavailable.

Evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/ (20261229):
- PG17 run-local.mjs --migration-chain, empty-chain-20261229145306.log.
  Simulated ticks, persisted daily snapshot, service claim with five zero
  counts, original function restoration, reapply and internal grants.
- PG17 --owner-period, empty-period-20261229145400.log. Daily and monthly
  zero, incomplete and unknown days, correction and source overlap.
- Deno ownerRuntime_test.ts 45 passed with simulated transport
  (empty-owner-20261229145444.log). OwnerSupportDay and Period Vitest
  157 + 24 passed (empty-ui-20261229145515.log). Owner noEmit passed.
- owner-ui.local.cjs --empty-intake, empty-browser-20261229145555.log.
  Mock RPC in Chromium with three old tickets and zero new intakes.
  D:/wt/vp-ai-deno-cache/vp-owner-tpjqZW/empty-{390,820,1440}.png.
- Vite build with local owner and daily flags, D:/wt/vp-ai-deno-cache/
  vp-build-cccd9d840-41be92, OwnerDailyDigest-w-mkdwQH.js. Adjacent log
  and SHA256 index (1478 files) with index digest
  D9E62D7F8E2B94B90EAE69FA63C7A96FE835328D21FB4EFC8E300878834449F3.

Fixture schemas and local views only. No hosted migrations, external
messages, live device UAT or release.

### VP-AI-07 · Drill down from frozen backlog to first-response queue · b8a2dd3a1

Daily owner web. Open the count of known open new requests to inspect AI
sources and open tickets grouped by intake, including continuations.
The 06:00 staff ticket count opens a separate list of carried and newly
opened tickets. Inconsistent status coverage suppresses comparison.
On demand, intersect frozen ticket IDs with assistant_sla_queue for that
club. Exclude later tickets and reject a stale clock or conflicting opening
time. Absence from this live first-response queue does not establish closure.
Only current destinations use existing confirmation and assistant_sla_route.
A successful route reloads the filtered queue. No change to server or grants.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ (20261229):
- Owner tsconfig noEmit. Vitest OwnerSupportDay 163 passed
  (backlog-ui-20261229150428.log), OwnerSupportDayQueue 5 passed
  (backlog-queue-20261229150331.log). Mocks for old/current split, stale
  cutoff, wrong tenant, denial, cancellation, route and refresh.
- Chromium owner-ui.local.cjs --intake and --empty-intake with mocked RPC.
  Logs backlog-browser-20261229150442.log and backlog-quiet-20261229150644.log.
  Screens in D:/wt/vp-ai-deno-cache/vp-owner-5NuiFq/{handoff,cutoff}-{390,820,1440}.png
  and vp-owner-4xEIw4/empty-{390,820,1440}.png.
- Vite build with local owner and daily flags, D:/wt/vp-ai-deno-cache/
  vp-build-b8a2dd3a1-7c1de3, OwnerDailyDigest-KR0dcfid.js. Adjacent log
  and SHA256 index (1478 files) with index digest
  DF38108F2DF931AEBF4648352F5FA72D2EF5919CFC63CCAD13615166D809A5B0.

No hosted writes, real routing, live device UAT or production release.

### VP-AI-01 / 03 / 07 · Pending tournament and independent questions · ef5f246d8

Six locales, two turns each, nine variants per locale. For T012, T042,
T072, T102, T132 and T162 a pending tournament clarification used to
suppress the intake flag on a new unthreaded air travel question. Now
an exact, fully verified non-schedule FAQ or group of FAQs outside the
options can create one intake. A thread, choice, stale source, model
ranking or partial answer cannot establish a switch. A name colliding
with another approved FAQ does not silently select either. Mixed turns
retain unambiguous answers and one explicit valid tournament choice.

Deno cached frozen --allow-env under telegram-player-assistant. Evidence
in D:/wt/vp-ai-deno-cache/vp-followup-150/:
- switch-red-20261229150925.log, 12 failures before the fix (switch and
  name collision in each locale). 18 control cases passed.
- switch-suites-20261229151111.log, 366 passed across conversation,
  calendar, services, support, quality, publicKnowledge, schedule, webhook,
  serverWebhook, replyWorker and topicSwitch (_test.ts). Exactly 220 unique
  indexed cases T001–180 and T461–500, remaining checks are variants.
  SHA256 6AF4173FEDED5E3E7C24A4E1979A0B4A163FC6DFEF786E82A6DC28E03CC2F4D7.
- After adjusting only the mock request reader, lint passed on all 3
  files and topicSwitch passed 54/54, switch-final-20261229151139.log,
  SHA256 8AD30FD39816831BE6D9788CAEC92FA6E437C9DD80A6620F096313E5AE32546E.

Real grammY update handling and reply worker, simulated PostgREST, claims
and protected Telegram sends. Verifies the queue RPC arguments and
receipts, not persistence, external models, UAT or live channel delivery.
No migration. Edge rollout still requires approval.

### VP-AI-01 / 03 / 07 · Two-club topic switches through owner receipt · 17f7a4fc8

Run node tests/assistant/run-local.mjs --topic-http with PostgreSQL 17,
PostgREST and the frozen Deno cache. Uses only synthetic disposable data.
Previous conversation_test.ts references 2683881b3 and ef5f246d8 retained.

| Locale | Select Flight B | Switch to transport |
| --- | --- | --- |
| vi | T007 | T012 |
| en | T037 | T042 |
| zh-CN | T067 | T072 |
| ko | T097 | T102 |
| ja | T127 | T132 |
| th | T157 | T162 |

Both clubs use the same chat IDs and tournament names. The opening alias
is Price? in all languages, with localized follow-up questions. A returns
100 TEST / 15:00 UTC+7, B returns the indexed 200 TEST / 16:00 UTC+7.
The customer runtime handles each update twice, including three positive
votes per club. Only changed topics produce intake IDs. The worker sends
24 protected replies per club. topic-digest.pg17.sql checks accepted rows,
FAQ source revisions and feedback, then shifts only the test bot events
and votes back 24 hours to exercise the preceding operating day. The
daily function is invoked twice. B's snapshot matches six distinct intake
IDs to the original sources, three verified and three open, with 12 peers.
A fresh internal bot process delivers B's summary once across two ticks.

Evidence D:/wt/vp-ai-deno-cache/vp-followup-150/topic-http-20261229151725.log
SHA256 B23FC2D0C6786A33D12841988517955DAA7153175858778B549EB0608F0164CF.
Stopped cluster vp-ai-00-kKWH6e. Earlier attempt stopped before results
under the shared 30-second timeout. Only this mode now allows 210 seconds.
Local PostgreSQL, PostgREST and bot runtime, simulated Telegram updates,
receipts and time. Fixture schema and manual scheduler invocation. No
external model, live channel, production change or UAT claimed.

### VP-AI-05 | Receipt integrity after confirmation and restart | 96d5a1668

Prior journey and trip evidence remains in place. Rechecked only the changed shared booking, bundle and receipt path. Local evidence root `D:/wt/vp-ai-deno-cache/vp-followup-150/`.

- Deno 2.8.0 offline. A changed order ID with the same total was accepted before the fix (terms-red-20261229152225.log). Recovery also accepted inconsistent slot data (terms-recovery-red-20261229152449.log). After validation, 4 tests passed (terms-recovery-green-20261229152509.log). Booking test passed again after renaming an unused fixture parameter. Lint passed on all six touched TS files.
- PostgreSQL 17 and PostgREST 14 isolated, synthetic data and simulated Telegram. `--journey-http` passed (terms-journey-20261229152515.log, vp-ai-00-boUuu1). Another booking took the last ride. Verified saved order IDs and UTC times for both nights and ride, retained room, stable inventory and stale button retries after restart.
- `--trip-http` passed (terms-trip-20261229152540.log, vp-ai-00-lleTwB). Combined registration, two nights, ride, double confirm, lost reply, refreshed lookup, Owner scope and cutoff.
- On a fresh confirmation or cancellation, compare each returned order to the server quote. On standalone recovery only the stored result is available. Validate its structure, slot uniqueness and amounts. This cannot independently establish equivalence to an unavailable earlier quote. No migration, production, live Telegram, hosted Edge or UAT evidence.

### VP-AI-07 | Morning Telegram brief | 0f75355f2

Owner dispatch now leads with distinct Telegram contacts, verified cases, waiting and assigned tickets, net time estimate, registrations including cancellations, bot share by count, room orders, nights and rides. The same brief stays with the scoped revision link if the mandatory sections exceed one message. Existing sources, calculations and one protected send are unchanged.

Evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/. Two new cases failed first in brief-red-20261229152830.log. Deno 2.8.0 frozen offline ownerRuntime and ownerService tests passed 52/52 in brief-green-20261229152846.log. Three touched files passed lint.
PostgreSQL 17 and PostgREST 14 `--booking-owner-http` passed in vp-ai-00-E6TZUk, brief-booking-owner-20261229152909.log. Checked revision 4, one verified case, 24.5 seconds extra work, three bot registrations among six registrations for one player, booking summary before survey without repetition, overlapping sends and restart. Synthetic records and intercepted Telegram. No production, live delivery, hosted scheduler or UAT claim.

### VP-AI-07 | Metered concierge usage | f08237448

CRITICAL pending 20270130000008 after 071/072. Keep model selection off until DB and PostgREST catalog checks confirm both overloads, then deploy the matching customer runtime only within approved scope. Missing RPC support fails closed before inference. Check version collisions at target. No real provider, production catalog, activation, hosted Edge, UI rendering or UAT verified.

Owner cost_report now returns a usage map keyed by request within the existing day, department and model group. USD rate identity is usd-nano-v1/input/output for that model. Sum token products before rounding up once to micros. Unsettled usage stays null with a hold. A pre-inference stop has explicit zero tokens. Older rows have no usage entry. The web detail view still needs to consume this evidence. This is internal model costing, excluding infrastructure and external invoices.

Local logs in D:/wt/vp-ai-deno-cache/vp-followup-150/. Deno 2.8.0 frozen budgetSelector_test failed the new rate and token contract (meter-red-20261229153314.log) then passed 11/11 (meter-green-20261229153411.log). Lint passed on three touched TS files.
PostgreSQL 17 and PostgREST 14, node tests/assistant/run-local.mjs --cost-http, synthetic provider. meter-cost-20261229153446.log vp-ai-00-OmAmCS passed role and tenant controls, concurrent caps, mismatched totals, same-price different-token retry, cancellation and unknown usage. Extended runner for rollback, meter-rollback-20261229153556.log vp-ai-00-wLzjY0. Owner saw three 6/2 token calls, one stopped, one unresolved. Total 30 micros settled, 70 held. Rollback preserved five rows exactly, restored old report signature and grant, disabled both metered overloads. Before operational rollback stop dispatch and reconcile outstanding reservations. Retained columns, constraint and disabled routines require a forward recovery migration rather than replaying 008.

### VP-AI-07 | Owner token receipts on web | f197b5046

Day and month-to-date cost reader, per model/day/department. Open AI costs, expand model and request details. The new usage map from 20270130000008 is optional for older reports. Validate exact request attribution, tariff identity, token arithmetic with one ceiling in USD micros, and compatibility with settled, held and overrun totals before rendering. Count only known token pairs, including confirmed zero usage. Missing receipts and pending usage remain distinct. No new write paths or flag changes.

Evidence under D:/wt/vp-ai-deno-cache/.
- vp-followup-150/meter-ui-red-20261229153922.log (8 red), meter-summary-red-20261229154110.log (2 red), meter-final-20261229154128.log (15 costs and 163 OwnerSupportDay passed). tsconfig.assistant-owner.json noEmit exit 0.
- Chromium owner-ui.local.cjs --meter passed 390/820/1440, mocked RPC, external requests blocked. vp-followup-150/meter-browser-20261229154159.log and vp-owner-xxUG9V/meter-{390,820,1440}.png. Synthetic 2/3 coverage, 6 input and 2 output tokens, 10 micros settled, 70 held.
- Vite local build with VITE_ASSISTANT_OWNER and VITE_ASSISTANT_DAILY enabled. vp-build-f197b5046-255fd7, tariff identity present in OwnerDailyDigest-CfUcTmU2.js. Adjacent .log and .sha256 index of 1478 files, index SHA256 1B170A6C762E21E132605024A0379BEDCEB99CE66BD83CE1074A06F12FD8B8AF.
- PostgreSQL to HTTP evidence for the underlying RPC is separate above. No connected browser UAT, production DB, provider billing or production deployment.

### VP-AI-07 | Connected Owner cost reader | 0113a8de5

Run node tests/assistant/run-local.mjs --cost-browser for the previously missing connected component check. Reuses the metered Deno and PG17 cost fixture, adds Chromium with Supabase JS talking to PostgREST 14 on loopback. Test transport replaces gateway prefix and local actor only. Read-only browser RPCs, synthetic inference, identities and rates. The late settlement and new tariff are applied in the disposable database through the metered functions.

Evidence D:/wt/vp-ai-deno-cache/vp-followup-150/, meter-native-20261229154617.log, vp-ai-00-A2Tfgq and vp-meter-native-9u20H5/meter-{390,820,1440}.png. Day and month initially matched 30 USD micros settled, 70 held, 4/5 known token pairs. After a late 7 micros settlement and a new tariff charging 2 micros, refresh showed 39 settled, 0 held and 26 input/9 output tokens. All six request IDs, amounts and price versions matched database rows. Non-owner reload returned 403, previous receipts and cap disappeared. Rollback preserved all six rows. This covers OwnerSupportDay with app styles, not full login, real billing, hosted deployment or human UAT.

### VP-AI-07 | Telegram opening model cost by independent case | bf0555895

CRITICAL pending 20270130000009 after intake, queue 007 and metering 008. Before activation confirm the target catalog and that every concierge inference uses the event-bound budget selector. The new observation default only affects new case inserts. A missing reservation or a confirmed pre-inference stop counts as no recorded model call at snapshot time. Pending reservations remain unknown and suppress affected means. No historical backfill. The receipt ID uses the same event and club convention as 117 across business-day boundaries. Each frozen case maps to a request ID, event, charge day, state and amount. Telegram receives aggregates only.

The mean divides attributed opening micros by independent cases, including no-hold cases, rounded half up once to micros. The confirmed subset uses its own numerator and denominator. These are opening questions only. Full conversation, contextual follow-ups and staff effort are outside this metric. No inference about satisfaction from silence. Roll back 009 before 008 and 007. The rollback retains observations and snapshots, stops new tagging and restores prior queue interpretation.

Local D:/wt/vp-ai-deno-cache/vp-followup-150/. Deno ownerRuntime_test missing metric reproduced in intake-rate-red-20261229154928.log, then 48 passed in intake-rate-green-20261229154955.log. Lint passed on all three touched TS files.
PostgreSQL 17 and PostgREST 14 via node tests/assistant/run-local.mjs --topic-http, intake-usage-20261229155053.log, vp-ai-00-WblVPj. Real local webhooks, intercepted Telegram and synthetic model charges assigned by event ID. 48 accepted replies across two clubs in six locales. Club B had 6 independent cases, 3 confirmed. 4/6 without a recorded call. 13 micros across 6 and 10 across 3 yielded 2 and 3 micros respectively. Club A charge excluded. Pending, incomplete and mismatched evidence, grants, immutable late arrival, one delivery and rollback checked. Browser detail for this cohort, external billing, hosted execution and UAT remain unverified.

### VP-AI-07 | Trace intake costs from the Owner revision panel | 570d54969

OwnerSupportDay now shows frozen opening costs and each request source. Unknown evidence, incorrect attribution and missing cases suppress cost results independently of the rest of the report. The mean covers only opening requests. A pending charge in the open subset does not invalidate a complete verified subset. Historical versions with no intakeUsage remain readable.

D:/wt/vp-ai-deno-cache/vp-followup-150/ evidence. case-cost-red-20261229155453.log 7 new failures before implementation. case-cost-20261229155533.log all 171 OwnerSupportDay tests passed. After correcting a type-only prop declaration to match inferred Zod types, tsconfig.assistant-owner.json --noEmit exit 0.
VINPOKER_NATIVE_BROWSER=1 node tests/assistant/run-local.mjs --topic-http, intake-web-20261229155630.log, vp-ai-00-fiAVGd. PostgreSQL 17, PostgREST 14, Supabase JS and Chromium, two synthetic clubs, six languages. Opened revision 1 for Club B after a late hold and revision 2. Checked all six case sources and available receipt IDs, 4/6 without a recorded call and 2/3 micros respectively for overall/verified means. Latest revision reports one pending, suppresses overall mean, preserves verified mean. Foreign actor 403 removed the panel. Screens vp-intake-native-wTBZA9/intake-{390,820,1440}.png. Rollback preserved both revisions. Synthetic actor, model charges and intercepted Telegram. Component receives revision props directly. No production login, live Telegram, full link navigation or UAT claimed.
Local Vite owner and daily flags enabled, D:/wt/vp-ai-deno-cache/vp-build-570d54969-26114a. OwnerDailyDigest-BOQXY1x8.js contains intakeUsage. Adjacent log and SHA256 index of 1478 files, index digest 2E5C6D8C9358E72DEF5ABEB59529697A98B3AC4603291C22FD3BE2FCBBD85A7F.

### VP-AI-01 / 07 | Direct Telegram turn attribution | abbd48818

CRITICAL pending 20270130000010 after 009. Check target catalog, RLS, overload and PostgREST schema before matching customer webhook activation. Owner rendering is optional when no directTurns aggregate exists. Roll back webhook before 010, then 009. Keep turn rows and issued revisions. Disabled overload and retained objects need a forward migration to re-enable.

Only fresh outbox inserts with an explicit protected reply to one accepted parent qualify. Match club, bot, chat, locale, exact FAQ reference and 30 minute window. Descendants inherit the original intake ID. Only turns before the same operating cutoff contribute. Telegram preserves the opening mean and adds a separately labeled combined mean when linked turns exist. Pending charges suppress that mean. This is not all conversation spend. Unthreaded text, changed source, later days and staff costs are outside this measure. Dashboard still shows opening charges only.

Local evidence D:/wt/vp-ai-deno-cache/vp-followup-150/. Deno thread-red-20261229160143.log missing linkage, thread-link-20261229160238.log passed 68. thread-final-20261229160610.log 156 passed including partial coverage, pending and round once. thread-hook-20261229160625.log 7 passed after fixture lint fix. Six touched TS files lint clean.
PG17 and PostgREST 14, node tests/assistant/run-local.mjs --topic-http. Two syntax failures in thread-http-20261229160318.log and thread-http-20261229160354.log fixed before commit. thread-http-20261229160428.log vp-ai-00-wEakgy passed 52 accepted replies, 12 unique intakes across two clubs, two nested turns each, retries, stale parent, wrong chat, changed FAQ, grants, one owner delivery and rollback. Synthetic model charges, intercepted Telegram. B used 13 opening plus 11 direct micros across six cases for 4 micros per case, no raw event keys sent. No browser, hosted Edge, UAT or production evidence for this change.

### VP-AI-07 | Linked turn detail in Owner revisions | 51502495d

The web report groups eligible direct turns by opening case and traces each to its parent. The mean includes all independent requests once, rounds once, and stays pending if any included receipt is unresolved. Cycles, missing parents, duplicate receipt IDs and mismatched roots or bots hide the linked result without discarding opening evidence. Only explicit same-source replies captured by 010 before cutoff are covered.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. thread-ui-red-20261229160900.log reproduced 8 missing behaviors. thread-ui-20261229160924.log 180 tests passed. tsconfig.assistant-owner.json --noEmit exit 0.
VINPOKER_NATIVE_BROWSER=1 node tests/assistant/run-local.mjs --topic-http. First browser assertion (thread-web-20261229161005.log) matched a valid 4 micro receipt and the old mean indiscriminately. Changed it to require the exact receipt and exclude only the old mean. thread-web-20261229161205.log vp-ai-00-QP0rah passed PG17, PostgREST, Supabase JS and Chromium at 390/820/1440. Screens vp-intake-native-YBPXH4/intake-{390,820,1440}.png. Both Telegram and web show 4 micros across six requests on average. One request totals 14 micros (3+7+4). Late adjustment with pending hold suppresses the combined mean, retaining the verified turn. Foreign actor denied and rollback preserved evidence. Synthetic model charges and intercepted Telegram, component with revision props. No external billing, full app sign-in, production or UAT.
Vite local owner and daily flags, D:/wt/vp-ai-deno-cache/vp-build-51502495d-a7bd4e, OwnerDailyDigest-DCiwYKTe.js. Adjacent log and SHA256 index of 1478 files, index digest 44269D36C788B01657D1080800A0D81ABF958A12B08150C2F86BE7D538F04888.

### VP-AI-07 · Metered conversation chain · 98c15a339

Local PostgreSQL 17, node tests/assistant/run-local.mjs --migration-chain, exit 0.
D:/wt/vp-ai-deno-cache/vp-followup-150/usage-chain-20261229162027.log and vp-ai-00-yOlC99.
159 selected Jan 29 scripts plus Jan 30 006–010. The Floor/Flight 001–005 baseline is separate.
After existing retry and concurrency checks, a synthetic club booked 10 and 7 USD micros through the metered routines. The daily snapshot traced both messages to one intake and one direct turn. Verified grants and turn RLS. Reverse rollback 010 → 009 → 008 restored prior queue and cost definitions, disabled the added writers and preserved all rows in model calls, direct turns, intake and support days. Rollback retains schema objects, so redeployment requires a forward migration.
Inert scheduler catalog and synthetic accepted messages only. No external sends, native scheduling, production or UAT.

### VP-AI-07 · Matched effort evidence · c9a8f35ad

Web effort verification follows assistant_compute_work in migration 095. For the same report and date range each kind, language and complexity has one set of sample IDs and one median, including absence of samples. A single sample cannot belong to different groups. Odd-sized groups have an integer median, even groups may have a half second. This checks consistency of the receipt. Individual sample durations are not part of this RPC so the UI cannot independently reconstruct the median.

Local D:/wt/vp-ai-deno-cache/vp-followup-150/effort-group-20261229162311.log reproduced eight failures. Isolated the two fractional median fixtures in a different language before the green run. effort-group-20261229162340.log passed 45 tests in OwnerSupportDayWork and OwnerDailyDigest.date. Scoped tsc --noEmit tsconfig.assistant-owner.json passed. effort-browser-20261229162426.log passed owner-ui.local.cjs at 390/820/1440 with simulated RPCs. Screens under D:/wt/vp-ai-deno-cache/vp-owner-4RYQMo/effort-*.png.
Vite local build with both assistant Owner and daily flags enabled took 87 s. D:/wt/vp-ai-deno-cache/vp-build-c9a8f35ad-5b9886, OwnerDailyDigest-BivIU5kM.js, adjacent log and 1478-file index SHA256 E58481D82ADD15AAEED0DEA776E8AF45499671FFD06B414050FC279CDE94DC48. No UAT or production change.

### VP-AI-07 · Verifiable effort samples · f85893f28

Pending CRITICAL migration 20270130000011 after Jan 29 095. Owner report and new Telegram delivery evidence include the dates, seconds and matching categories of the exact sample IDs. The primary and Ops views verify the median from these durations. Earlier receipts retain ID-only behavior. No new public RPC. Rollback restores the prior helper and preserves issued evidence.

Local logs in D:/wt/vp-ai-deno-cache/vp-followup-150/. effort-group-20261229162931.log reproduced seven failures, effort-group-20261229163005.log passed 52 tests and scoped assistant-owner TypeScript passed. First browser attempt effort-samples-20261229163100.log had an overescaped date matcher. After correcting it, VINPOKER_OPS_BROWSER=1 VINPOKER_NATIVE_BROWSER=1 VP_TEST_OWNER_CRON=0 node tests/assistant/run-local.mjs --booking-owner-http passed in effort-samples-20261229163312.log, vp-ai-00-ZhhQb5. PG17, PostgREST, Chromium Ops screenshots vp-reach-mxk5nd/samples-{390,820,1440}.png. Median 75.5 seconds from 60 and 91, minus 60 handling and 40 rework. Adding 120 seconds changes live net to -9 while accepted receipt stays at -24.5. Checked non-owner denial, private grants and reverse migration. Synthetic data and intercepted messaging. No native scheduling, full login, UAT or production activation.

Vite local Owner and daily flags enabled, 99 s with existing chunk warnings. D:/wt/vp-ai-deno-cache/vp-build-f85893f28-e30803, OwnerDailyDigest-BSACAqPk.js and adjacent log. 1478-file SHA256 index digest EB28A3EFBFAB94DA3F495C6E7348221B8ED610D3E838EA3920603BBDFC1EAC8F.

### VP-AI-07 · T489–T500 · d2ee52e79

Earlier FAQ-only reference 2683881b3. Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/.
- quality-unit-20261229164047.log. Deno test --frozen --cached-only quality_test.ts passed 72 tests, including the selector call counter for these twelve prompts. Deno check --frozen localTopicSwitch.ts passed.
- quality-http-20261229163926.log and vp-ai-00-SOcnMN. node tests/assistant/run-local.mjs --quality-http passed with isolated PostgreSQL 17 and PostgREST 14. The same twelve synthetic private chats used both clubs, with six languages. Each received a localized offer without an FAQ source. No case existed before consent. A fresh Deno process received the explicit replies to the prior messages. All twelve acceptances reached the first inbox exactly once, with the matching source, decision and language. Prior text was absent. All twelve refusals in the second club left no case. All 48 updates replayed without another delivery. Telegram sends intercepted. No external model, staff action, hosted Edge or UAT. These checks verify customer routing and consent. They do not exercise actual privileged transactions.

### VP-AI-07 · T489–T500 · 0596fbe51

Extends d2ee52e79 with a separate granted cashier, staff worker, customer replies, daily report and Owner worker. The selector counter evidence remains quality-unit-20261229164047.log. Deno check --frozen localTopicSwitch.ts and both Node syntax checks passed.

D:/wt/vp-ai-deno-cache/vp-followup-150/quality-staff-20261229164310.log (vp-ai-00-L9CLdG) covered an isolated day without carryover. Final node tests/assistant/run-local.mjs --quality-http run quality-carry-20261229164522.log (vp-ai-00-eKYfoT) includes an earlier waiting ticket. All 12 accepted cases received a protected staff response, each send requested twice with the same ID. Each customer detail submitted twice reached the assigned staff timeline once. No automated reply during takeover. Other club received no staff delivery.

The disposable fixture moved only synthetic conversation timestamps back 24 hours. Manual execution of the daily worker matched two Owner reads. All 12 new cases reconcile to take events, staff actors, accepted receipts and timing. 10 closed, one assigned and one returned to waiting. The earlier ticket taken after cutoff remained in the waiting count for yesterday, making 2 waiting and 3 outstanding. Zero customer-confirmed AI resolutions. One protected Owner delivery, no duplicate on second tick, no raw staff text in the summary. Local PostgreSQL 17 and PostgREST with intercepted Telegram, synthetic chats and SQL role switching. No external messages, live scheduler, hosted login or UAT.

### VP-AI-07 · Prioritize unanswered cases · 0bfcc8ffb

The primary Owner web queue uses the existing assistant_sla_queue asOf, due and opening timestamps. The longest elapsed wait includes non-service hours and rows without a policy. The earliest missed deadline uses the server overdue flag checked against the strict PostgreSQL cutoff. Buttons open the relevant department and focus the existing row without another RPC or routing action. The 06:00 intersection is applied before picking either row.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. queue-priority-20261229164809.log reproduced four gaps. queue-priority-20261229164905.log passed 189 tests, queue-priority-20261229165015.log passed the additional microsecond boundary test. Scoped assistant-owner TypeScript passed. queue-browser-20261229164948.log passed owner-ui.local.cjs --intake with mocked RPC at 390/820/1440, including correct focus between cutoff and current views. Screens in D:/wt/vp-ai-deno-cache/vp-owner-RIwgOM/{cutoff,priority}-*.png.
Local Vite build with Owner and daily flags took 77 s, existing chunk warnings. D:/wt/vp-ai-deno-cache/vp-build-0bfcc8ffb-90b03b, OwnerDailyDigest-B7xhxGRt.js and adjacent log. 1478-file SHA256 index digest BD15D35B9A50816A2DD86A93DB6A339BEBB81A9FC7B74D8C47153CD9ADEE1DAC. No server changes, hosted app login, UAT or release.

### VP-AI-07 · Compiled Owner link through sign-in · 739deb851

Build the player app with VITE_ASSISTANT_OWNER=true, VITE_ASSISTANT_DAILY=true, VITE_SUPABASE_URL=http://127.0.0.1:56484 and VITE_SUPABASE_PUBLISHABLE_KEY=fixture-only. Run node tests/assistant/owner-route.local.cjs <build-directory>. Playwright fulfills local documents and assets directly, blocks service workers, external requests and WebSockets, and simulates Auth and RPCs. No credentials or hosted sessions. The full router, sign-in form, Supabase JS, owner scope selection and support panel run from compiled assets.

Evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/. First run queue-route-20261229165803.log correctly redirected an incomplete user fixture to verify-email. queue-route-20261229165840.log passed the verified path. queue-route-20261229165937.log reproduced ambiguous frozen wait labeling on 8853aaea8. queue-cutoff-20261229170012.log passed 180 component tests. Scoped assistant-owner TypeScript passed. Final queue-route-20261229170234.log passed unverified email and foreign club without support reads, then owner link → login → same club/day/revision → queue → 403 and cleared support data at 390/820/1440. Screens D:/wt/vp-ai-deno-cache/vp-owner-route-gxIiME/queue-*.png. Frozen 06:00 wait for assignment 1 hour, current first response wait 3 hours, overdue 30 minutes.
Build D:/wt/vp-ai-deno-cache/vp-build-739deb851-12d824, 86 s, OwnerDailyDigest-DLC7EZYZ.js, existing chunk warnings, 1478-file SHA256 index digest 368C96F4E6254D4BFBEF07C75ED8DECB130D0030D5EAE3F8490D1077AD9CC4D7.
The automated target-source Preview for 8853aaea8 returned 404 on the daily digest route. It is a different project from the vinpoker checkout link. No Vercel setting, release, production flag, real Telegram or UAT change.

### VP-AI-07 · Telegram receipt to compiled Owner route · e7b0551e8

Set VINPOKER_OWNER_BUILD to the absolute loopback player build directory described in 739deb851 and run node tests/assistant/run-local.mjs --quality-http. Reused vp-build-739deb851-12d824 after confirming its SHA256 index digest. Deno check --frozen localTopicSwitch.ts and Node syntax checks passed. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/.

- quality-route-20261229170626.log, disposable PG17 vp-ai-00-xHmTtM. Two clubs, T489–T500 through explicit consent and staff replies. Extracted the path and fragment from the one intercepted Owner message and matched the stored delivery date and revision. Replaced only the origin for local navigation. After the simulated login, Chromium rendered the server's 2026-12-28 revision 1 with 12 opened, 10 closed, two waiting and one assigned. The 06:00 backlog contained three cases, one still awaiting its first response. Verified the focused case against the earlier 422:2 source and confirmed an unauthorized actor received 403 / 42501 with support data cleared. Screens vp-owner-route-lpgzoI/queue-{390,820,1440}.png.
- Browser requests for assistant_support_version and assistant_sla_queue were forwarded by the test harness to the loopback PostgREST instance as synthetic authenticated actors. Auth, role discovery, club list, financial artifact and Telegram transport remain simulated. No production requests, hosted login, physical device or UAT.
- queue-route-20261229170741.log passed the standalone mocked regression at all three widths and both negative paths after extracting the shared runner.

### VP-AI-07 · Owner V1 isolation and staff receipts · 819384513

Local PG 17.11, PostgREST 14, Deno 2.8.0, cached dependencies and the loopback Chromium build vp-build-739deb851-12d824. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. Set VINPOKER_OWNER_BUILD to that build and SCHEMA_ARTIFACT_DIR to the pinned cashier-live-catalog-44958496021 schema directory for the archive run.

- node tests/assistant/run-local.mjs --archived-owner-http exited 0. archived-owner-20261229175152.log, vp-ai-00-IGDugl, vp-owner-route-B2LQPf/queue-{390,820,1440}.png. Restored schema only, 157 selected Jan 29 scripts without activations and 11 Jan 30 scripts. Earlier empty-artifact run 171619 was interrupted after browser assertions, excluded from completed runs.
- Two synthetic V1 reports on 2026-12-28. SQL under authenticated roles returned only 137 registrations for A and only 283 for B. Cashier read neither. Browser A routed scope, artifact, support and SLA reads to local PostgREST. Verified rendered 137 and absent 283 at all three widths, no report requests on a foreign club link at 390, support cleared after denied refresh. Financial totals are fixtures. No V2 generation or accounting validation here.
- T489–T500 consent and refusal paths, stale assignment rejection, duplicate enqueue, 12 staff receipts, 10 closed, two waiting including carryover and one assigned, zero AI resolutions. Run the scheduled tick in a separate statement after opt-in so the statement timestamp includes the committed schedule.
- Smaller --quality-http regression exited 0 with the new assignment migrations and simulated V1 before adding archive-only positive artifact checks. quality-route-20261229174913.log, vp-ai-00-HdNrcU, vp-owner-route-J4oPeT. Login, role discovery, Telegram transport remain simulated in both runs. No physical devices, production traffic, UAT or release approval.

### VP-AI-07 · Clear both reports after an access denial · 412c4bb0f

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. The primary daily digest now unmounts both reports and the club selector on a financial permission error or Owner support denial. Retry reloads scope before any new report read. This reacts to a denied request, not an idle-session revocation notification.

- access-20261229175550.log reproduced the missing full-page denial. access-20261229175626.log passed 217 tests across OwnerDailyDigest.date, OwnerSupportDay and ownerDailyDigestSupabaseSource. Scoped tsc -p tsconfig.assistant-owner.json --noEmit exited 0. Tested HTTP 401/403 without SQL codes and financial denial with no remaining clubs on retry.
- Local player build with loopback inputs as in 739deb851. Initial build interrupted, then esbuild and V8 memory failures in build154/155. build156.log completed in 109s with GOMAXPROCS=2, GOMEMLIMIT=256MiB, RAYON_NUM_THREADS=2, Node old space 2800 MiB and semi space 4 MiB. Existing chunk warnings. D:/wt/vp-ai-deno-cache/vp-build-access156, OwnerDailyDigest-Dsni0nt4.js, adjacent 1478-file SHA256 index digest 47D487C5B6FF14BDB05B3287965B9A689AE0CA93222B0A0AB2AFF83395272658. Build made from the working tree on a02a1158a before committing the source.
- --archived-owner-http exited 0, archived-owner-20261229180710.log, stopped PG17 vp-ai-00-AxrwIi. Browser on 390/820/1440 showed 137 registrations for A. Under B's synthetic SQL identity the SLA refresh returned 403/42501. Verified no old report, selector or ticket. Retry fetched only B in scope, denied the original A link, issued no extra artifact or support reads. Screens vp-owner-route-FOeMB6/{queue,denied,retry}-{390,820,1440}.png.
- Same pinned archive and simulated login, role discovery and transport as 819384513. No live role changes, physical devices, hosted Auth, production or UAT.

### VP-AI-07 · Reproducible offline evidence index · parent 274b91752

Run with Node 24 from VinPoker using a new output path. The ten pinned input files are local synthetic evidence. No database or messaging credentials are needed.

    node tests/assistant/acceptance-evidence.mjs D:/wt/vp-ai-deno-cache D:/wt/vp-ai-deno-cache/vp-followup-150/acceptance-new.csv

- Deno 2.8.0 from supabase/functions/telegram-player-assistant, NO_COLOR=1, test --cached-only --frozen --allow-env conversation_test.ts calendar_test.ts services_test.ts support_test.ts publicKnowledge_test.ts schedule_test.ts quality_test.ts webhook_test.ts. Public knowledge and webhook dependencies changed since 2683881b3. faq-current-20261229181103.log contains 295 passed tests, 220 unique numbered cases. The 12 topic changes and 12 staff handoffs also reference shared thread-web-20261229161205 and archived-owner-20261229180710 runs. No extra IDs for these group logs.
- Reused the seven previously recorded JSON digests. 240 archived observations are indexed by exact key or array position. The other 40 assertions recompute expected UTC boundaries, source IDs, language timing, invitation and feedback cohorts, next-day attribution and unchanged reread across five Owner days. Historical evidence spans revisions. No current application pass inferred from a matching hash.
- Under D:/wt/vp-ai-deno-cache/vp-followup-150/ the file acceptance-274b91752.csv has 500 unique rows and SHA256 E627C4C5C025B08828E95AD1030CF64A75B91B11FB9CC8E97C5F19DB07BAFB8E. Pointers use one-based log lines or zero-based JSON array positions. Source matrix and all 500 unverified UAT statuses preserved.
- Negative controls in check-evidence-f115bf5cdc474b44aa2a77fb778d0908/ rejected overwriting an existing export, detected a changed input digest, and identified T394 when the copied median changed from 2500 to 2501 with the copy's hash updated. No original inputs changed. No live Telegram, hosted environments, UAT or production changes.

### VP-AI-07 · Morning effort cohort · 0735865b3

The protected Owner message compares case counts against customer-confirmed eligible AI cases and closed staff tickets excluding closures for relinking. The split is a count of eligible cases. Estimated time remains the server total across both groups. It does not establish time saved by AI alone or financial contribution. Older payloads without either split field retain the server estimate with an explicit unavailable split. Partial or contradictory counts suppress the estimate.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. No new migrations or writes outside disposable fixtures.

- Deno 2.8.0 test --cached-only --frozen --allow-env ownerRuntime_test.ts. effort-cohort-20261229181537.log reproduced two failures. effort-cohort-20261229181617.log passed all 51 including mixed eligibility, extra work, unknowns and oversized reports. Frozen checks of localOwnerHttp.ts and localTopicSwitch.ts passed.
- --booking-owner-http exited 0. booking-cohort-20261229181632.log, vp-ai-00-TEdY4A. One AI case, zero staff. Samples 60 and 91 seconds, 60 handling plus 40 rework, displayed 24.5 seconds extra. Verified sample preservation, rollback and one protected send.
- --archived-owner-http exited 0. effort-archive-20261229181756.log, vp-ai-00-n9m3Vh. Ten closed staff tickets, zero AI. One measured, eight without active times, one without matching sample. No extrapolated total. T489–T500 and the link through scope retry at 390/820/1440 passed. Reused vp-build-access156 since web sources were unchanged. Screens vp-owner-route-GvHvbw.
- Local PG17, PostgREST, simulated roles, login and Telegram transport. No production, real billing or UAT. Keep the worker release gate.

### VP-AI-07 · Paid bot registrations and seat outcomes · 8bc571f81

Pending CRITICAL migration 20270130000012_assistant_bot_seat_counts.sql after 011, SHA256 9AC9E75D07154D89737286774A243E44FF429A38F3A0AEB07D97D807B9BFB440. Reverse 012 first with ROLLBACK_20270130000012_assistant_bot_seat_counts.sql, SHA256 722EB2BBB193FD9C7E8D3ED32D3A63EAFDCCB157920083F7D43EBC43E0BA5A85. Owner worker and migration await approval. No web source changes.

The protected morning report counts paid registrations created by the bot over all bot registrations created that day, including cancellations and before subtracting refunds. Payment cutoff is 06:00. The five seat outcomes use the report generation snapshot, independent of historical seat assignments. The server reconciles created, bot, paid, intersection and seat state IDs for the same club/day/revision. Only counts enter the new payload. Legacy messages lacking counts report the unavailable breakdown when there are paid bot registrations.

Local logs in D:/wt/vp-ai-deno-cache/vp-followup-150/.

- bot-seat-unit-20261229182059.log reproduced both missing cases. bot-seat-unit-20261229182120.log passed all 53 Deno ownerRuntime tests, including missing versus zero, subset bounds, fractions and Telegram length. Frozen localOwnerHttp.ts check and run-local.mjs syntax passed.
- --booking-owner-http, booking-seats-20261229182216.log, vp-ai-00-X0Wv8i. Of six registrations for one player, five collected by cutoff. Two of three bot registrations paid (66.7%), one seated and one waiting. The three remaining paid registrations were review, refunded and closed. Tested duplicate and missing IDs, wrong equal-sized intersection, unknown states, grants, concurrent ticks, single delivery and rollback.
- --archived-owner-http, botseat-archive-20261229182406.log, vp-ai-00-oxDsMs. Pinned archive plus 157 selected Jan 29 and all 12 Jan 30 scripts. Two clubs, protected delivery, incomplete time measurements, scope retry at 390/820/1440 using unchanged vp-build-access156. Rollback restored the prior claim definition and preserved snapshots, delivery and work evidence. Screens vp-owner-route-PtCVby.
- Isolated PostgreSQL 17, PostgREST 14 and intercepted Telegram. No hosted catalog check, real sends, UAT, or production changes.

### VP-AI-07 · Owner and Ops bot seat groups · 590005f00a172b443d01fd4bc868c2b36c3089b5

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. Report snapshot only. The numerator counts registrations created via bot and fully paid before the cutoff, regardless of payment channel. Cancellations included and refunds shown separately. No new RPC.
- Red seats-ui-20261229182735.log. Green seats-ui-20261229182849.log (214 tests), seats-ui-tsc.log (tsconfig.assistant-owner.json).
- Chromium with isolated PG17 and PostgREST14, synthetic identities and simulated Telegram. Owner native-seats-20261229183039.log (vp-ai-00-ZdrC4V, vp-bot-seats-Z5IM7z), Ops ops-seats-20261229183134.log (vp-ai-00-aDcRfy, vp-bot-seats-afM36u). Each seats-{390,820,1440}.png. Confirmed 2/3 bot vs 5 fully paid club-wide, SEAT-TEST-2 waiting and SEAT-TEST-1 seated. IDs removed on denial.
- Vite build157.log. Index D:/wt/vp-ai-deno-cache/vp-build-seats157.sha256 (1478 files, index SHA256 CD490C5BAA7000345F4C7315D95F94BA96205E163EE5C19F95AE9B6E716EECD1). Compiled route with intercepted auth/RPC compiled-seats-20261229183622.log, vp-owner-route-zL38VO/bot-{390,820,1440}.png. 5/6 bot, one ID per group, manual payment record excluded from bot cohort, last row reachable after scroll and 403 clears details.
- Browser viewports only. Physical devices, live channels, production migrations and UAT remain unverified. No change to release gates.

### VP-AI-01 · Calendar changes between FAQ reads · b26e81edb1e689b0614791139b54eb9b124dfe18

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. Added coverage for tomorrow queries in all six calendar groups. The approved revision and tournament start stay fixed while local midnight passes. A changed or missing day reference or lost calendar binding now yields localized consent guidance before enqueue. After enqueue the existing database suppression still applies.
- calendar-test-20261229183945.log reproduced six stale replies and a separate grammY environment permission error. calendar-test-20261229184106.log with --allow-env, Deno 2.8.0, frozen cached calendar, schedule, webhook, publicKnowledge and quality tests, 139 passed. Lint, offline localHttp.ts type check and node --check http-fixture.mjs passed.
- Isolated node tests/assistant/run-local.mjs --http with PG17, PostgREST14, grammY and intercepted Telegram. First FAQ day offset simulated, second projection from local SQL. calendar-http-20261229184021.log reproduced the missing offer. calendar-http-20261229184115.log exposed an incorrect fixture expectation for nullable feedback_invited. The final fixture checks NULL and independently checks the outbound markup.
- calendar-http-20261229184155.log, vp-ai-00-DNTucy. One staff offer after duplicate delivery, one intake, no stale source or feedback prompt, no staff case opened before consent. Prior assignment, cross-club and late suppression checks retained. No real recipient, UAT, migration or production change.

### VP-AI-05 · Pending journey recovery · 8cda3b577eff71e6098cb17efee05653a7accacf

Private /journey now reconstructs the server quote and original confirm/cancel controls for a standalone pending reservation. A bundle component leads back to /bundle if enabled. Missing scope never reissues buttons. Reads do not reserve stock or extend the deadline. New CRITICAL pending 20270130000013_assistant_quote_scope.sql requires the 122 private reader and checks its definition and grants. Its matching rollback restores the old projection. No live migration or Telegram traffic.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. Deno 2.8.0, PG17, PostgREST14, grammY with synthetic private chats and intercepted delivery.
- resume-test-20261229184531.log reproduced the missing bundle path. resume-test-20261229185039.log passed five tests across booking, bundle, journey and consent, including six locales, stale buttons, missing ID and unknown scope. TS lint, cached type checks and Node syntax check passed.
- --journey-http resume-journey-20261229185049.log (vp-ai-00-2tLnAF) added missing-ID recovery and raced the original and restored Telegram messages. One confirmed 1081 VND fixture journey, expected inventory, matching stored receipt. Restart and lost last ride retained the room and 1001 VND total. Repeat migration rejected, definition restored exactly on rollback and reapply passed.
- --keep-bundle-http resume-keep-bundle-20261229184803.log (vp-ai-00-yU3ZTC) checked pending scopes, wrong chat and club, all four deadline cases, pending cancellation and keep after partial loss. Registration and meal preserved once.
- --archived-owner-http resume-archived-owner-20261229184919.log (vp-ai-00-syQB1p) applied through 013 on pinned local cashier-live-catalog-44958496021 schema with existing exclusions. Reused unchanged vp-build-seats157. T489–T500, archived Owner receipts and compiled route at 390/820/1440 passed. Rolled back 013 then 012 with snapshot, delivery and effort intact. No production state, physical device or owner UAT assertion.

### VP-AI-04 · Recover a ticket from the original quote · 7e631bdfb3c01a42683695119da3d08ad3e67710

A private initial or re-entry quote offers a lookup alongside confirmation when ticket lookup is enabled. The lookup retains the original keyboard, checks the original text, active binding, club, bot, chat, player, tournament and entry type. It uses the existing registration status reader and localized ticket renderer. It does not execute the confirmation RPC. No receipt yet is distinct from failed authorization. This requires the original quote message. Existing messages without the new button keep the old behavior.

CRITICAL pending migration 20270130000014_assistant_quote_ticket.sql with matching rollback. Apply the service-only RPC before enabling the new Edge code. Revert the consumer before removing the RPC. No production changes.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/. Deno 2.8.0, PG17 and PostgREST14, synthetic chats, intercepted Telegram transport.
- check-reg-20261229185325.log two missing buttons. check-reg-20261229185402.log 19 passed across registration, ticket and customer runtime. Six languages, changed or forwarded message, missing service, disabled lookup and shutdown during a read. Deno lint and localRegistration.ts type check, Node syntax checks passed.
- --register-http resume-register-20261229185651.log vp-ai-00-b1LDEN and --reentry-http resume-reentry-20261229185618.log vp-ai-00-obdWVH. Both checked before confirmation and after process restart with unverified payment, full payment waiting for a seat, completed refund, revocation and a different player linked to the same peer. Wrong tenant, bot, chat and entry type denied. Repeated lookup left quote, registration, entry, movement, refund and free-rake evidence unchanged. Both confirmed removal of the RPC on rollback.
- --archived-owner-http regcheck-archived-owner-20261229185727.log vp-ai-00-xM18H3 with pinned cashier-live-catalog-44958496021 schema and existing exclusions. Applied through 014. T489–T500 and Owner route at 390/820/1440 passed with unchanged local build vp-build-seats157. Rolled back 014 to 012 inclusive, preserving Owner report, delivery and effort evidence. No live Telegram, production or owner UAT assertion.

### VP-AI-05 · Verify the current meal receipt on confirmation and bundle recovery · 193ab090a721409e41cce07c30f336366c56be41

Uses the existing assistant_fnb_status reader. When a confirmation response is lost the handler reads the same quote once without retrying the write. A returned order must match the amount shown and any confirmation receipt. A bundle also checks its F&B order ID and amount. Only a current verified destination can show the table and seat. A changed destination prompts staff verification. Previously sent Telegram messages do not refresh themselves. If a read fails, guests are directed to check before reordering. No migration.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ with Deno 2.8.0, PG17, PostgREST14, isolated fixtures and intercepted Telegram.
- food-receipt-20261229190139.log and food-receipt-20261229190408.log reproduced missing recovery and stale bundled status. food-receipt-20261229190433.log passed 8 tests, including six-language terminal receipts, conflicting order evidence and disable during reads. Six touched TS files linted, localFood.ts checked offline, Node syntax passed.
- --service-http resume-service-20261229190529.log vp-ai-00-q2US4d. Two lost confirmation responses recovered via status. Replayed the original callback after synthetic payment and after moving from seat 4 to 6. Order, quote and lines identical. Kitchen changed from current to review and no old seat appeared on refreshed receipt. Unlink blocked lookup and stale quote.
- --food-http resume-food-20261229190505.log vp-ai-00-gPQOJB. Quote cancellation, restart, room cancellation and closed table. Bundled and standalone lookups matched on the same paid meal with no stale destination.
- --keep-bundle-http resume-keep-bundle-20261229190601.log vp-ai-00-mc2EMm. Partial trip retained registration and meal once after ride loss. No live payment, real Telegram delivery, production activation or owner UAT.

### VP-AI-04 / 05 · current registration on bundle lookup · 617da6cde7047a8889a5d5e8f1876c8764f54d27

Bundle confirmation and private replay use assistant_quote_ticket from pending 20270130000014 when ticket lookup is enabled. Verify quote, exact reference and first entry versus re-entry before showing ticketText. A missing or inconsistent receipt asks for verification. Disabled ticket lookup retains the cashier referral. Refresh by opening /bundle again. Existing messages remain static. No new migration.

Local evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ with Deno 2.8, PG17, PostgREST14, synthetic Cashier, Telegram intercepted.
- food-receipt-20261229191018.log reproduced stale registration status. food-receipt-20261229191333.log passed 8 tests including wrong reference, wrong entry mode, unrecorded quote and lookup shutdown. Deno lint, offline localFood check and both Node syntax checks passed.
- --trip-http resume-trip-20261229191102.log exposed a fixture delivery count conflict. Moved the additional lookup after the existing multilingual assertions. resume-trip-20261229191153.log vp-ai-00-6y18F5 passed five exact ticket comparisons. Unverified, 400000 received with 700000 remaining, paid waiting, table 8 seat 4, then seat 6. Six-language waiting probes, owner correction and restart checks passed.
- --trip-loss-http resume-trip-loss-20261229191223.log vp-ai-00-n35Law recovered partial trip and replacement ride. --keep-bundle-http resume-keep-bundle-20261229191245.log vp-ai-00-LXFleg retained meal and registration once. --trip-switch-http resume-trip-switch-20261229191307.log vp-ai-00-ADcgF2 denied the obsolete preview after account change and return.
- No production changes, real Telegram, real settlement or owner UAT.

### VP-AI-05 · replies to a combined receipt · 3a877aadfdf3f51d0c76055459d2193ce07893f6

New bundle receipts include /journey. Explicit food and room or ride questions in reply to a protected private bot message use its unique matching command for a fresh server read. The journey reply lists the current room and ride orders together. Questions never confirm a pending quote. Mixed payment and refund questions prompt for the service and command with ID. Staff still verify room and ride payments. Previously delivered receipts without /journey require reopening /bundle. No new migration or additional endpoint.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ with Deno 2.8, PG17, PostgREST14, synthetic fixtures and intercepted Telegram.
- service-reply-20261229191546.log reproduced ambiguous payment. service-reply-20261229191752.log passed 28 tests. Six language pairs made exactly twelve service reads. Mixed payment questions, duplicated references, forwarded, wrong sender, chat, sequence or unprotected messages added no private status read. Seven files linted and localFood checked offline.
- --trip-http resume-trip-20261229191656.log vp-ai-00-XfoZtC. After restart, replied to the same private receipt with seat, payment and pickup questions. Verified table 8 seat 6, clarification and airport order IDs. Owner and Cashier reconciliation passed.
- --food-http resume-food-20261229191722.log vp-ai-00-uqlBsH. After room cancellation and table closure, the delivery reply matched /food with no stale seat and the room answer showed cancellation.
- Local only. No live Telegram delivery, production changes, real payments or owner UAT.

### VP-AI-04 / 05 · private payment selection · 9f3b187d26c4751728202aedcb0fc7ea28abdf6f

A protected mixed receipt can offer a ticket or food lookup when the corresponding reference exists and its reader is enabled. Tap or reply with the exact localized button label. Each selection reads current server evidence. Ticket callbacks use the prompt date under the existing two-minute ticket policy. A fresh direct /ticket command remains available. Typed choices require Telegram to include the original keyboard. No order cache or new migration. Refund questions do not offer payment buttons. Room and ride payments still require staff verification.

Evidence in D:/wt/vp-ai-deno-cache/vp-followup-150/ with synthetic data, Deno 2.8, PG17, PostgREST14 and intercepted Telegram.
- payment-choice-20261229192028.log reproduced missing buttons. payment-choice-20261229192335.log exposed the null received amount for waived entries. payment-choice-20261229192355.log passed 30 tests including 24 localized button and typed reads, mismatched evidence, no-charge and refusal of unrelated callbacks. Seven TS files linted, localFood checked offline and Node fixture syntax checked.
- --trip-http resume-trip-20261229192209.log vp-ai-00-OP5rof. Both ways returned the matched 1100000 VND and updated table 8 seat 6. Two Cashier movements and three inventory units remained unchanged.
- --food-http resume-food-20261229192259.log vp-ai-00-i5GkCW. Both ways matched /food after room cancellation and table closure. These two runs preceded the separate null waiver fix and final guard cleanup.
- --service-http resume-service-20261229192443.log vp-ai-00-Z6qrnA. Preserved the synthetic prompt across processes, revoked the linked account with assistant_unlink, then verified refusal of both buttons and both typed selections. No stale confirmation or lost kitchen review.
- No live payment, real Telegram client, production changes or owner UAT. Verify keyboard delivery on a real Telegram client before rollout.

### VP-AI-03 / 07 · private lookup receipts · c82ec18966f55ef955519584b0ff08248a32fe86

Pending 20270130000015 after 014. VP_CUSTOMER_LOOKUP_METRICS_ENABLED is opt-in and remains off. With the flag on, record server-backed ticket, food order and booked journey replies only after Telegram returns a valid message in the correct private chat. The dedicated customer bot and update number identify a single event. Count linked VinPoker accounts once across bindings. The cohort is separate from queued support messages, AI resolutions, bookings and revenue. Never sum the two contact counts. No chat text, ticket reference, order amount or seat is stored in this ledger. No event means no panel, since capture could be disabled. Missing acknowledgments, stale or revoked links and telemetry failures can undercount. These are recorded replies, not proof the guest read the answer. Bundle rendering and internal lookups are excluded. Disable collection before the matching rollback, which retains history and removes the writer. Do not replay in place.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/ with Deno, PG17, PostgREST14 and intercepted Telegram.
- resume-trip-20261229192813.log reproduced missing metrics. resume-trip-20261229192920.log exposed missing private chat type in the fake sendMessage response. --trip-http resume-trip-20261229193013.log vp-ai-00-J10Uxh passed. One linked account, 15 ticket replies in both revisions despite later reads. Duplicate update and wrong club rejected. Verified half-open cutoff, rollback and 22 retained receipts including one synthetic food boundary event.
- lookup-owner-20261229193438.log passed 106 tests. The network-gated loopbackCustomerHTTP passed separately with only 127.0.0.1 allowed in lookup-owner-20261229193532.log. Tests include missing and wrong recipient, feature off, malformed metrics and no resend after receipt failure. Deno lint on 13 files and frozen entrypoint checks passed.
- lookup-type158.log and build158.log. Owner typecheck and fixture Vite build passed with existing bundle size and Browserslist warnings. --archived-owner-http lookup-archive-20261229193256.log on pinned cashier-live-catalog-44958496021 schema with existing exclusions, 157 selected Jan 29 migrations and Jan 30 through 015. T489–T500, two clubs, three synthetic historical receipts across two actors, one relink, protected digest and browser source IDs at 390/820/1440. Rollback through 012 restored claim and retained report evidence.
- Verified backup in lookup-archive-158 with SHA-256 manifests for vp-ai-00-MvmLIl, vp-build-lookups158 and vp-owner-route-lOcSX0. Browser dimensions simulated. No physical device, actual Telegram delivery, owner UAT or production claim.

### VP-AI-03 / 07 · distinct Telegram accounts with acknowledged replies · a4f42ac1966ddaf252be6dde67491f42dda9790b

Pending migration 20270130000016 follows 015. Support replies must be queued within the operating day and accepted before its exclusive cutoff. Lookup evidence uses the existing recording window. Match the two sets by private Telegram account inside the club. Keep separate counts for support only, lookup only and both. Preserve the queued contact count and the distinct linked VinPoker account count. These populations may overlap. Only representative event keys and receipt UUIDs appear in the web breakdown. Telegram receives aggregate counts. These are observed accounts, not proof of reading, resolution, or unique natural persons. Older snapshots and days without observed lookup data omit this combined breakdown. Revert 016 before reverting 015, retaining existing report versions.

Local Deno, PG17, PostgREST14 and intercepted Telegram. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150/.
- served-owner-20261229193909.log reproduced missing union. served-owner-20261229194235.log passed 55 tests including incompatible totals. Deno lint and offline checks, Node syntax, served-type159.log and build159.log passed. Bundle size and Browserslist warnings remain.
- --archived-owner-http served-archive-20261229194117.log vp-ai-00-IXWOzp. Matched one overlapping Telegram account. The two historical links to one VinPoker account still counted as distinct Telegram accounts.
- Extended the fixture for cutoff and isolation. served-archive-20261229194310.log vp-ai-00-QGLr8q on pinned cashier-live-catalog-44958496021 with existing exclusions. 15 queued contacts, 12 accepted, 3 lookup accounts, 1 shared. Both channels showed 14 with 11 support only, 2 lookup only and 1 shared. Excluded queued, unknown, exactly 06:00 and other-club replies. T489–T500 and permission clearing passed. Rollbacks through 012 restored the claim and retained reports, deliveries, effort and lookup receipts. Compiled web sources checked at 390, 820 and 1440. Screens copied with matching SHA-256 in served-nUkUgK. No real devices, Telegram delivery, owner UAT or production changes.

### VP-AI-07 · Kiểm tra thứ tự phát hành và hai lịch tự động · 3aeb89318aee60d65957b4b0035e422d6c67829b

Từ thư mục VinPoker, Node 24 xuất danh sách chỉ đọc bằng `node tests/assistant/release-order.mjs`. Chạy `node --test tests/assistant/release-order.test.mjs` để kiểm tra các trường hợp thiếu tệp, đổi tên, đổi nội dung, trùng phiên bản, đã chuyển vào migrations hoặc thêm tệp ngoài danh sách. Mã SHA-256 trong release-sql.json tính trên nội dung UTF-8 với xuống dòng LF. Khi bổ sung migration, đối chiếu lại thứ tự, mã băm và kiểm thử liên quan trước khi cập nhật danh sách.

- 157 tệp nền ngày 29/01 và 16 tệp tiếp theo ngày 30/01. Trong nhóm ngày 29/01, 111 thay cho 85 trước 86. Không áp dụng 17, 48 hoặc 85. Nếu đã có một trong ba phiên bản trên đích thì cần đối chiếu lịch sử thực tế trước khi chọn trình tự.
- 106 và 107 là hai kích hoạt riêng cho báo cáo ngày và hết hạn bản nháp xe. Không áp dụng tự động. 16 tệp rollback riêng thuộc nhóm 30/01. Các tệp này không hoàn tác toàn bộ 173 migration. Từng thay đổi phải giữ sổ giao dịch và bằng chứng.
- Hai Edge liên quan là get-buyin-receipt và marketing-dispatch. customerMain.ts và ownerMain.ts là hai tiến trình Deno riêng, dùng hai bot khác nhau. Chưa cấu hình webhook thật. VP_CUSTOMER_LOOKUP_METRICS_ENABLED cần dữ liệu của 015 và 016 để hiển thị nhóm đã gộp. Báo cáo web dùng VITE_ASSISTANT_OWNER và phần đăng ký lịch dùng VITE_ASSISTANT_DAILY.
- Phạm vi kiểm tra chỉ có mã nguồn và PostgreSQL 17 cô lập. Chưa kiểm tra catalog, quyền, lịch hoặc cấu hình production. Chưa có phê duyệt CRITICAL. Không dùng danh sách này làm lệnh triển khai.

Bằng chứng trong D:/wt/vp-ai-deno-cache/vp-followup-150/. Các cụm thử nghiệm lưu ở thư mục Temp cục bộ của người dùng.

- schedule-archive-20261229194902.log dừng vì lỗi cú pháp trong điều kiện kiểm tra. Sau khi sửa, schedule-archive-20261229194951.log, vp-ai-00-VhQDEE, chạy --archived-owner-http trên bản schema cashier-live-catalog-44958496021. Nạp 173 tệp trước hai lịch trong catalog mô phỏng. Thực thi từng lệnh đã đăng ký ba lần, mỗi lần trong giao dịch riêng. Một báo cáo bất biến, một lần gửi Owner được chấp nhận qua Telegram giả lập, bản nháp xe quá hạn bị xóa và chuyến đã xác nhận được giữ. Hai lịch thử được gỡ trước khi hoàn tác 016 đến 012. T489–T500 và đối chiếu trên trình duyệt 390/820/1440 đạt với bản web không đổi vp-build-served159, ảnh vp-owner-route-X5AMxQ.
- sequence-chain-20261229195103.log, vp-ai-00-fCE7Zw, --migration-chain. Hai lịch cũ bị từ chối, kích hoạt trùng bị chặn, sự cố từng CLB và chạy bù không làm sai phiên bản. Đã kiểm tra song song với truy vấn Owner, xác nhận món và thu hồi liên kết. Hai lịch chạy mô phỏng, chưa chứng minh pg_cron thật ở revision này.

### VP-AI-07 · Private bundle lookups and refreshed acceptance references · cd9d59a7a

Supersedes the earlier /bundle exclusion for explicit status messages. With the existing opt-in enabled, count one journey lookup after a validated CONFIRMED or PARTIALLY_CONFIRMED result is accepted in the correct private chat. No extra counts for component reads, preview, confirmation callbacks, invalid receipts, cancellations or expired offers. This measures replies, not new orders, unique people or issue resolution. No schema or flag change.

- Deno bundle_test.ts failed on missing parent receipt before the fix and passed after it, including recipient mismatch and metrics off. PG17 and PostgREST --trip-http bundle-lookups-20261229195601.log vp-ai-00-eFnM7T verified protected Owner delivery with 15 ticket and 4 journey receipts for one account. Later ledger 20 and 7, plus one food boundary fixture. Duplicate update, correction, rollback, cross-club checks and restarts passed.
- Same eight Deno suites as faq-current-20261229181103 after webhook changes. faq-current-20261229195642.log passed 301 tests covering 220 matrix IDs. VINPOKER_NATIVE_BROWSER=1 --topic-http thread-web-20261229195658.log, local Temp vp-ai-00-KacsTu and vp-intake-native-1h5bLU. Two clubs, six locales, 52 events, 12 requests, costs and corrections at 390/820/1440. Handoff supplement reused schedule-archive-20261229194951.log on the preceding revision with the expanded SQL sequence.
- D:/wt/vp-ai-deno-cache/vp-followup-150/accepted-cd9d59a7a-20261229195926.csv from acceptance-evidence.mjs. 220 Deno, 240 retained PG17 references, 40 rechecked saved window results and 24 shared supplements within 500 IDs. This is a mixed-revision evidence index. All 500 UAT entries remain unverified. Simulated Telegram, no production actions.

### VP-AI-07 · Native operations with assistant tables unavailable · 70656ca26

Run node tests/assistant/run-local.mjs --archived-off on loopback PG17 with SCHEMA_ARTIFACT_DIR pointing to cashier-live-catalog-44958496021 and the same restore hash and exclusions as --archived-owner-http. The previous lock test stopped at the Jan 29 base and queried assistant_fnb_available. The new comparison uses native operations independently before installation and after the 157 base and 16 extension scripts. Both schedule activations remain excluded. Fixture rows roll back after each comparison.

- Tournament creation, 100000 VND app registration and one matching cash movement. Floor opens two sessions, moves to seat 3 and replays the request. The baseline reproduces the stale entry table. The release requires matching destination, active seat, entry, receipt and 20000 chips.
- Dealer check-in, disabled auto-assignment, manual assignment, duplicate and session conflict, due rotation and break of at least 15 minutes. F&B rejects guest counter access and shipping before payment. One staff order, payment, partial and final delivery with retries, two shipped lines and 65000 VND in the report.
- PASS D:/wt/vp-ai-deno-cache/vp-followup-150/native-off-20261229200203.log SHA256 c843e9efe20b5808da13662d0baea642090916014c069f28d8ca6e41887338ce, local Temp/vp-ai-00-rTjF0G. Separate connection held AccessExclusiveLock on all 63 public assistant tables during the second transaction. No tracked public assistant function calls in either transaction. Function statistics do not capture inlined SQL. The preliminary native-off-20261229200112.log predates move replay and call tracking.
- This proves the exercised database paths on the archived schema with synthetic data. No worker service, real notification, live flag change, UI or production UAT was exercised here.

### VP-AI-07 · Telegram overflow and actionable Owner alerts · 1be05c907

The former fallback discarded the entire queue breakdown and service alerts when the daily summary itself exceeded one message. Keep the morning brief, then fit whole groups from the same report, with the same cohort and cutoff. If a group cannot fit, skip it and try the next. The link retains club, day and revision. No second send or change to the underlying metrics. The complete breakdown still requires the web report.

- D:/wt/vp-ai-deno-cache/vp-followup-150/compact-owner-20261229200516.log reproduced missing seat alert with synthetic high counts. Deno ownerRuntime_test.ts compact-owner-20261229200608.log passed 56 tests including a protected single message within 4096, distinct alert groups, partial bookings, pending cancellations, paid open meals and an oversized group followed by smaller groups. Deno lint passed both files.
- PG17, PostgREST and intercepted Telegram via node tests/assistant/run-local.mjs --owner-http. priority-owner-20261229200616.log in the same evidence directory, local Temp/vp-ai-00-jgOnNq. Private opt-in, overlapping schedules, restart, stored receipt, owner transfer, cutoff and tenant checks passed. This integration ran the normal delivery path. Overflow was tested by the local runtime fixture. No live delivery, UAT or production change.

### VP-AI-07 · Validate private delivery evidence · 5f4c90639

Require a private chat type in addition to the expected recipient and positive message ID for Owner digests, FAQ, support offers and staff replies. Missing or group types close the attempt as unknown with no automatic resend. This checks the acknowledgement after sending. It does not prove readership. No schema or configuration changes.

- D:/wt/vp-ai-deno-cache/vp-followup-150/private-receipt-20261229200832.log reproduced three failures. private-receipt-20261229200912.log passed 145 Deno checks across ownerRuntime, replyWorker, customerMain, ownerService and topicSwitch with cached dependencies and loopback only. Typecheck of all 11 TS files and Node syntax passed. Deno lint retained two prior findings verified at bd0e9daae, no-inner-declarations localJourneyHelp.ts line 118 and require-await customerMain_test.ts line 158.
- PG17, PostgREST, synthetic users, Telegram intercepted. --http private-http-20261229200928.log local Temp/vp-ai-00-d5OfGE. Two untrusted FAQ acknowledgements persisted as unknown with no message ID or survey invitation. Replayed webhooks sent nothing. Normal private staff delivery still accepted.
- --trip-http private-trip-20261229201008.log local Temp/vp-ai-00-3m0C5i. Owner revision 1 lost response remained unknown after restart, revision 2 accepted once with a private receipt. No Telegram service calls, UAT or production change.

### VP-AI-07 · Owner consent and shutdown · 70005e453

Evidence directory D:/wt/vp-ai-deno-cache/vp-followup-150. Pending migration 20270130000017 and rollback pinned in the release sequence. Internal bot must stay stopped during the contract change. No production apply or real messages.

- Deno ownerRuntime and ownerService tests. consent-owner-20261229201259.log reproduced two failures. consent-owner-20261229201332.log passed 62 tests. Lint passed for three changed TypeScript files. Both release-order checks passed.
- PG17 and PostgREST --owner-http consent-owner-http-20261229201527.log vp-ai-00-hoaFiW. Initial test used a floored timestamp minus 120 seconds, which exceeded the actual window by fractional seconds. The corrected test brackets the unchanged server limit at 119 and 121 seconds. Verified re-link, stale schedule, bot and chat scope, delayed unsubscribe, replay, grants, rollback and reapply.
- --shutdown-http consent-shutdown-http-20261229201826.log vp-ai-00-dtBtXN. Windows console break drained both processes. After database restart opt-out remained and ambiguous replies could not replay.
- --archived-owner-http consent-archive-20261229201904.log local Temp/vp-ai-00-2JpMoL. Pinned cashier-live-catalog-44958496021 with existing exclusions, 174 scripts and two additional inert scheduler activations. T489–T500, delivery, rollback through 012, compiled Owner fixture vp-build-served159 and Chromium at 390/820/1440 in local Temp/vp-owner-route-GVkKWI. Synthetic identities and intercepted Telegram. No live scheduler or UAT.

### VP-AI-07 · Final Owner delivery check · c8f082fa4

Stop the internal bot during rollout. After 017, install 20270130000018_assistant_owner_authorize.sql before the matching worker. Confirm the service-only RPC is loaded. Roll back with the bot stopped using the paired rollback before reversing 017. Retain prior receipts and inspect unknown or sending attempts before any recovery.

The worker now checks the claimed attempt, both bot IDs, recipient, current owner binding and subscription, prior local day, schedule and newest revision immediately before sending. A denial, invalid result, transport failure or stop during authorization suppresses the send. The worker attempts to finish with a null receipt under the existing unknown-state contract. No automatic replay. The database read and Telegram request cannot be atomic. A change after this read cannot retract an in-flight message.

- Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150. Deno ownerRuntime and ownerService authorize-owner-20261229202230.log reproduced missing checks. The initial mock only recognized revision 1 and was corrected for revision 4. authorize-owner-20261229202321.log passed 64 tests. Five changed TS files passed lint. Both release sequence checks passed.
- PG17 and PostgREST --owner-http authorize-owner-http-20261229202352.log local Temp/vp-ai-00-RNa4li. Wrong attempt, bot, club, recipient, day and revision denied. Revocation, newer correction, opt-out then opt-in stopped earlier claims. Null finish did not replay. Normal overlapping dispatch stored one receipt.
- --archived-owner-http authorize-archive-20261229202419.log local Temp/vp-ai-00-ZKuGr7, compiled fixture vp-build-served159 and vp-owner-route-CQYRbk at 390/820/1440. Pinned cashier-live-catalog-44958496021 with existing exclusions, 175 scripts and two inert scheduler activations. Protected delivery, two-club handoffs, source checks and reversal through 012 passed. No real Telegram, UAT or production changes.

### VP-AI-07 · Staff reply authorization after claim · b0c170b6f

Stop customer workers during rollout. Install 20270130000019_assistant_staff_authorize.sql after 018, verify PostgREST schema reload and the service-only grant before starting the matching worker. Stop workers before the paired rollback. Do not restart an old sender without review. Retain case messages and reconcile unknown or sending attempts without automatic replay.

The customer worker checks the assigned case, original staff grant, approved club, chat, bot and exact sending attempt immediately before delivery. Every attached journey must still have its original active link. General support without a journey remains available without account linking. Denial, a failed check or shutdown suppresses the send and attempts to finish with a null receipt. A database check cannot revoke a message already submitted to Telegram.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150. Local PG17, PostgREST, Deno and intercepted Telegram. No live notifications or production changes.

- authorize-staff-20261229202717.log two initial failures. Updated receipt isolation fixture for the new RPC. authorize-staff-20261229202823.log passed 31 tests. Both release-order checks passed. Deno lint retains the pre-existing require-await at customerMain_test.ts line 158.
- --journey-help-http staff-journey-20261229202835.log vp-ai-00-ATrEZn. Original binding revoked after claim, same chat linked again, old attempt denied, unknown receipt and no replay. Valid partial journey handoff after restart passed.
- --http staff-http-20261229202904.log vp-ai-00-50kFAT. Concurrent staff dispatch, one receipt and replay, assignment changes, FAQ isolation and stale calendar checks.
- --archived-owner-http staff-archive-20261229202944.log vp-ai-00-wZ5pJe. Pinned cashier-live-catalog-44958496021 with prior exclusions, 176 scripts and two inert scheduler activations. T489–T500 and rollback through 012. Compiled Owner fixture vp-build-served159, local Temp/vp-owner-route-l8xs9s at 390/820/1440. Follow-up --quality-http staff-quality-20261229203101.log vp-ai-00-fQeot7 also tested removal and regrant of cashier access after claim. Twelve staff receipts and zero AI resolutions. No UAT.

### VP-AI-07 · Period Telegram accounts · 34e8fb63b

Install 20270130000020_assistant_period_served.sql after 019 and reload the PostgREST schema. The paired rollback restores the prior reader. Web accepts missing served evidence. The authenticated wrapper uses the existing owner check and exact source revisions. It deduplicates accepted support and private lookup replies by Telegram chat within a club. Receipt coverage counts only days with positive lookup evidence. Neither unique people nor read receipts are measured. No verified private evidence means the combined KPI is unavailable.

Local synthetic evidence under D:/wt/vp-ai-deno-cache/vp-followup-150 with prior archive exclusions. No live messaging, production changes or owner UAT.

- period-served-20261229203502.log eight failures before UI. period-served-20261229203702.log 32 passed. Both release-order checks passed.
- period-pg-20261229203532.log missing KPI before SQL. period-pg-20261229203624.log PG17 passed week, month, custom, correction, duplicate evidence, gaps, owner scope and rollback.
- period-browser-20261229203720.log Chromium fixture Temp/vp-owner-L5oR8Q. period-build-20261229203751.log owner typecheck and loopback Vite build Temp/vp-build-period177 passed with chunk and browserslist warnings.
- period-archive-20261229203857.log stale request count after added read. period-archive-20261229203956.log passed on cashier-live-catalog-44958496021, 177 scripts with two isolated scheduler definitions, rollback through 012. PG17, PostgREST and compiled Owner route Temp/vp-owner-route-OuuYrd at 390/820/1440 matched the 14 daily accounts (11 support only, 2 lookup only, 1 shared), cleared report after 403 and rejected foreign scope.

### VP-AI-07 · Offline acceptance reconciliation · 0fa2123bb

The acceptance export now checks recorded outcomes for T181–T390 and T431–T460 before indexing the six JSON files. It independently verifies fixture amounts, statuses, seat suppression, cross-club denials, order uniqueness, per-slot reservations, journey and arrival identifiers, consent, erasure and SLA deadlines. The saved fields cover only part of each scenario. For example, a saved refusal label cannot prove all side effects were absent.

    node tests/assistant/acceptance-checks.local.mjs D:/wt/vp-ai-deno-cache
    node tests/assistant/acceptance-evidence.mjs D:/wt/vp-ai-deno-cache <new-output.csv>

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150 on Node 24.15.0. verified-outcomes-20261229204449.log passed 40 tests including altered in-memory copies. verified-500-20261229204456.csv SHA256 32c83079133ba945b75b0c7b6a6431a5c2596261aa183e7602aa531d7a5ebbbc contains 240 checked PG17 results, 40 checked Owner window records and 220 Deno references. The 24 supplemental group references do not add cases. Input hashes and UAT flags unchanged. No runtime replay, current revision certification, UAT or production actions. All 500 owner UAT rows remain unverified.

### VP-AI-07 · Owner seat refresh · d8533273e

Pending 20270130000021_assistant_owner_paid_seats.sql after 020. Verify installed snapshot definition matches 002 and dependencies including 012 before release. Reload PostgREST schema after approved install or rollback. Only an authenticated owner of the approved club can refresh. The server selects paid registrations from the named day and revision. The private classifier is shared by snapshots and the read. The original paid cohort is fixed even when a table closes, an entry busts, a flight ends or a later refund changes the state. No seat assignment or collection action. After rollback the prior report still renders and refresh becomes unavailable.

Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150 with synthetic records and intercepted messaging. No production actions, real device tests or UAT.

- seat-refresh-pg-20261229204811.log, local PG17 --booking-owner-http vp-ai-00-t2v6Uh. Five paid entries and one excluded late payment. Wrong owner, unavailable revision, grants, stale session, cancelled tournament and immutable report. Both release-order tests passed.
- seat-read-20261229204711.log failed before UI. Initial RPC assertion needed an asynchronous wait. seat-ops-20261229205125.log caught the wrong client. seat-ops-20261229205147.log passed 192 tests across the two views including session separation, 403 clearing and offline retry. seat-build-20261229205206.log passed expanded typecheck and loopback Vite build with chunk and browserslist warnings.
- seat-browser-20261229205026.log initially matched a collapsed duplicate. After scoping to visible changes and separating client sessions, seat-browser-20261229205415.log passed 390/820/1440 with mocked RPC. Screenshots D:/wt/vp-ai-deno-cache/vp-owner-TXMglq/seat-refresh-390.png and corresponding 820 and 1440.
- seat-archive-20261229205310.log, --archived-owner-http vp-ai-00-hYedWG on cashier-live-catalog-44958496021 with prior exclusions. 178 scripts and two inert schedule definitions. Direct PG17 refresh after native reentry confirmed the original closed and second seated. Verified exact snapshot function restoration and retained records. Compiled Owner route Temp/vp-build-seats178 with local PostgREST ran existing scope, period and denial checks at three widths, Temp/vp-owner-route-BLJEbx. New button tested separately with simulated RPC.

### VP-AI-07 · Morning receipt to current seat evidence · cc88b8bcc

Set VINPOKER_OWNER_BUILD to the compiled loopback player app and VP_TEST_OWNER_CRON=0 for node tests/assistant/run-local.mjs --booking-owner-http. The intercepted Telegram message supplies the actual booking digest path. Auth, club list and the absent financial artifact are simulated. Supabase JS calls for the revision and seat refresh go through local PostgREST to PG17. The test keeps 021 installed until the browser finishes and uses a disposable fixture with synthetic table sessions and tournaments. No hosted writes, device UAT or external Telegram.

Evidence under D:/wt/vp-ai-deno-cache with logs in vp-followup-150.

- seat-compiled-20261229205658.log first connected run confirmed both transitions, but mobile screenshot framed the lower list behind navigation. Separated totals, status and selectable registration IDs. Test now centers the panel and checks both code elements at their top and bottom edges. This verifies visibility after scrolling.
- seat-ops-20261229205830.log three new presentation expectations failed before the update. seat-ops-20261229205844.log 192 passed. Deno check --frozen localOwnerHttp.ts and owner typecheck passed. seat-build-20261229205902.log vp-build-seatlink178 completed with chunk and browserslist warnings.
- seat-compiled-20261229210005.log vp-ai-00-Oe7MSD, vp-owner-route-ZbsTZu/live-seats-{390,820,1440}.png. Revision 4 and five exact paid registrations. Closed table session moved seated to review. Cancelled tournament moved waiting to closed. Foreign account denied with SQLSTATE 42501, report cleared. Snapshot, delivery and cashier movements unchanged across three runs. Separate simulated UI seat-browser-20261229210053.log vp-owner-WiRyz8 passed all three widths.

### VP-AI-07 · Open support cases by department · bd53f06c2

Pending 20270130000022_assistant_open_departments.sql after 021. Verify the installed queue matches 079 before rollout. The paired rollback restores 079. Keep the original authenticated grants. The existing first-response queue and owner-only openCases are derived in one statement. Each open row provides case ID, current SLA department, assignment state, opening time and earliest valid accepted staff response. No message text or staff identity. A returned ticket can have a reply and still be waiting for an assignee. Snapshot mode intersects current rows with the selected revision's waiting and assigned IDs. The full view covers open staff support cases only, excluding standalone AI requests. Legacy responses without openCases retain first-response display.

Logs under D:/wt/vp-ai-deno-cache/vp-followup-150. Synthetic fixtures, no hosted changes, physical devices or owner UAT.

- open-queue-20261229210320.log reproduced nine failures. open-queue-20261229210722.log passed 210 owner and queue tests including contradictory timestamps and scopes. Both release sequence checks passed. queue-build-20261229210511.log owner typecheck and Vite loopback build vp-build-opendept179 passed with chunk and browserslist warnings.
- open-sla-20261229210407.log --sla vp-ai-00-O6j9ck. T446–T450 dependencies changed. Routed cashier ticket remained open after the first receipt and left pending. Rejected foreign club.
- queue-archive-20261229210615.log --archived-owner-http Temp/vp-ai-00-UXVxWd. PG17 cashier-live-catalog-44958496021 with prior exclusions, 179 scripts and two inert activation definitions. Agent response omitted openCases and foreign owner denied. Local PostgREST, simulated login and Telegram, compiled Owner at 390/820/1440. Three current open tickets matched all three original IDs, two answered and one awaiting receipt. Checked reassignment after cutoff and exact rollback of the SLA reader. Screens Temp/vp-owner-route-bkGaLX/open-cases-{390,820,1440}.png.
### VP-AI-02 / 07 · Owner report to scoped support inbox · b7684b1e2

With VITE_ASSISTANT_INBOX=true, a report link passes club and ticket through router state. Only open rows returned by the authorized inbox are searched locally. The operator selects and claims separately. Invalid targets and unavailable clubs never select a fallback. Full codes disambiguate prefix collisions. Filtering clears pending confirmation and hides the excluded thread. A draft survives clearing the filter or clicking the active support tab while the same ticket and assignment remain selected. Switching tickets or clubs does not persist drafts. No new migration or server write.

Logs in D:/wt/vp-ai-deno-cache/vp-followup-150. Synthetic data only. No physical device, hosted change or owner UAT.

- inbox-target-20261229210930.log reproduced missing filter and inbox-target-20261229211330.log exposed stale confirmation. inbox-target-20261229211350.log passed 55 tests before the tab fix. inbox-target-20261229211850.log passed 14 CashierDashboard tests after it.
- inbox-filter-ui-20261229211545.log reproduced draft loss on active tab. inbox-filter-ui-20261229211557.log passed mocked Chromium at 390/820/1440. Screens in D:/wt/vp-ai-deno-cache/vp-inbox-Ts3Pee.
- inbox-build-20261229211611.log scoped Owner and inbox typechecks and Vite loopback build vp-build-inboxtab with Owner, Daily and Inbox enabled. Chunk size warnings remain.
- inbox-archive-20261229211726.log --archived-owner-http with VINPOKER_INBOX_TARGET=1, same PG17 archived catalog and exclusions as 022. Real local PostgREST inbox and club scope, simulated login, club labels and Telegram. Compiled report to one exact waiting ticket out of three without claim or thread read at 390/820/1440. Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-sf2CWX and D:/wt/vp-ai-deno-cache/vp-owner-route-58RlFY/inbox-target-{390,820,1440}.png.

### VP-AI-02 · Staff reply with lost receipt and offline refresh · 56c25ba0ff803bff74d251cf2714f52a0a34fe02

A Supabase transport error (status 0) during inbox or thread refresh hides rows, clears messages and cancels confirmation. Preserve the in-memory composer and pending request ID while the same user, club, ticket and assignment remain mounted. A successful read of both rows and thread is required to restore the draft. Reassignment remounts the composer. Authorization failures clear the selection. No automatic send. Explicit retry of unchanged content uses the same request ID. Reloading the page or navigating away does not retain drafts. No browser persistence, server, migration or dispatch changes.

Logs in D:/wt/vp-ai-deno-cache/vp-followup-150. VP-AI-02 lookup had no live references. Changed dependency is the inbox refresh and retry UI.

- inbox-target-20261229212045.log reproduced three failures. inbox-target-20261229212117.log passed all 25 component tests including restored assignment, changed assignment and denied read.
- inbox-outage-20261229212143.log passed 390/820/1440 Chromium with synthetic RPC responses simulating an accepted reply, lost response, failed inbox read and operator retry. Asserted byte-identical request payload and one displayed reply. Screens D:/wt/vp-ai-deno-cache/vp-inbox-DaalwF/{390,820,1440}-offline.png.
- inbox-build-20261229212157.log scoped inbox tsc and Vite build with local endpoint passed, browserslist and chunk warnings remain. No new backend replay test, physical device, real Telegram, hosted change or owner UAT.

### VP-AI-02 / 07 · Lost receipt through compiled Cashier and real local outbox · 87ca6b659

New integration dependency for the offline composer at 56c25ba0f. Reused its loopback build vp-build-inboxoutage. VP-AI-02 lookup returned no matching live evidence. Use --archived-owner-http with VINPOKER_OWNER_BUILD, VINPOKER_INBOX_TARGET=1 and VINPOKER_INBOX_RETRY=1 on disposable archived PG17 only. The opt-in test claims the synthetic returned ticket after the three read-only report runs, through the original PostgREST role and revision checks.

D:/wt/vp-ai-deno-cache/vp-followup-150/inbox-archive-20261229212438.log passed with cashier-live-catalog-44958496021 and the prior archive exclusions, 179 scripts and two inert activations. Read-only navigation checked at 390/820/1440. At 390, Playwright reset the response after a successful enqueue and disconnected the next inbox refresh. One queued row in PostgreSQL before reconnect. No private text or ticket ID displayed offline. On explicit refresh the operator saw the queued reply before retrying. The same two calls matched on request, actor scope, assignment, text and result. One visible reply and one queued row with the same club, ticket, actor and request after retry. Rollback checks passed. Auth and Telegram simulated. No dispatch of this queued reply, physical device, hosted write or owner UAT. This supplements the earlier UI tests without certifying all 500 cases.

Evidence under D:/wt/vp-ai-deno-cache/vp-ai-00-za3SLW and vp-owner-route-9TraUl/{lost-receipt,replayed-receipt}.png under the same cache root.

### VP-AI-02 / 07 · Staff transport outcomes after browser retry · 1fe5352fd58fb68cd8e67aa01ae2209b217f8b4a

Extended the previous --archived-owner-http VINPOKER_INBOX_RETRY=1 fixture past enqueue. Reused the compiled inbox at 56c25ba0f with VINPOKER_INBOX_TARGET=1. VP-AI-02 lookup showed no matching live evidence. Node syntax checks and deno check --frozen --no-remote localTopicSwitch.ts passed.

D:/wt/vp-ai-deno-cache/vp-followup-150/inbox-archive-20261229212810.log passed. Archived cashier-live-catalog-44958496021 with prior exclusions, PG17, PostgREST and Deno on loopback. For each of two distinct replies from the same assignment, a foreign worker found no work and two concurrent dispatch calls yielded exactly one protected send to the expected simulated peer. A further poll was empty. The original retried request received message 801. The next simulated send lost its receipt, persisted unknown with no message ID and appeared as requiring review. Explicit replays returned the two stored states. The original first-response timestamp, pending first-response list and entire historical Owner report revision matched their pre-dispatch values. Schedule removal and rollback checks passed.

Evidence under C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-uLIyuP and C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-RB3yK0/staff-receipts.png. Browser navigation 390/820/1440, dispatch at 390. Login and Telegram transport simulated. No external send, owner UAT, subsequent daily close or production change.

### VP-AI-07 · Owner live review of uncertain staff messages · 653f7255c2ef71359a497f06f3f6b0e71cd4eb84

Pending 20270130000023_assistant_unknown_staff.sql after 022. Verify catalog and prior reader before any approved apply. Replaces assistant_sla_queue with the same grants. Paired rollback restores 022. Owner-only unknownStaff contains request ID, ticket ID and finish time for unknown staff sends on currently open cases in the same club. No message body or agent identity. Includes cases with earlier successful replies. Counts are current on refresh, optionally restricted to tickets outstanding in the selected revision. Closed cases leave this view. Queued, sending, accepted and suppressed are excluded. Legacy missing data is distinct from zero. This does not amend the historical snapshot, claim a case or send a reply.

VP-AI-07 lookup had no live reference. Logs under D:/wt/vp-ai-deno-cache/vp-followup-150. Isolated only. Simulated login and Telegram. No hosted changes, physical device or owner UAT.

- unknown-owner-20261229213112.log reproduced six failures. unknown-owner-20261229213144.log passed 25 queue tests and unknown-owner-20261229213502.log passed 191 Owner tests. Both release-order checks passed. unknown-build-20261229213154.log scoped Owner and inbox typechecks and Vite loopback vp-build-unknownstaff passed with chunk and browserslist warnings.
- unknown-sla-20261229213442.log --sla including updated queue dependency T446–T450. Two unknown sends on the same ticket, exclusion of queued, suppressed and accepted, closed ticket removed. Temp/vp-ai-00-J3NCr6.
- inbox-archive-20261229213310.log --archived-owner-http VINPOKER_INBOX_TARGET=1 VINPOKER_INBOX_RETRY=1 with PG17 cashier-live-catalog-44958496021 and prior exclusions. 180 scripts and two inert schedule definitions. Agent omitted owner keys, foreign owner denied. One unknown message on a previously answered ticket, correct live receipt and inbox target, no third dispatch, original snapshot unchanged. Exact queue rollback. Evidence D:/wt/vp-ai-deno-cache/vp-ai-00-iFvJwc and vp-owner-route-nZu7CA/owner-unknown-{390,820,1440}.png under the same cache root.

### VP-AI-07 · Club-wide open requests across operating days · 0692af945db61d064a3667615226ace3e5b6c2ac

Pending 20270130000024_assistant_live_backlog.sql after 023. Verify installed queue definition and dependencies 008, 015, 074, 090 and 136 before approved apply. Paired rollback restores 023. Same authenticated grants and owner-only payload. Live query at statement time includes all available standalone Telegram intake and active staff tickets across dates. Any offer with a staff case leaves the AI cohort, including closed handoffs. Explicit continuation requires a closed parent and one successor. A verified case with acknowledged answer and positive feedback leaves the queue. Unverified positive feedback, suppressed and unknown sends stay in review outside the open count. No closure inferred from silence. Older data without intake IDs cannot be reconstructed. Current counts appear only on the full queue read, distinct from cutoff tickets and frozen daily outcomes. Load at production scale remains unmeasured.

VP-AI-07 lookup returned no live references. Logs in D:/wt/vp-ai-deno-cache/vp-followup-150. Simulated login and Telegram, synthetic data, no physical devices, hosted changes or owner UAT.

- club-backlog-20261229213756.log reproduced seven failures. club-backlog-20261229213907.log passed 32 queue tests, club-backlog-20261229214331.log passed 191 Owner tests. live-intake-20261229214326.log checked legacy Chromium at 390/820/1440. Both release-order checks passed. backlog-live-build-20261229213917.log scoped Owner and inbox tsc and loopback Vite vp-build-clubbacklog passed with chunk and browserslist warnings.
- inbox-archive-20261229214052.log exposed ambiguous text selector. Updated both browser scripts to target the exact button role. inbox-archive-20261229214151.log --archived-owner-http with VINPOKER_INBOX_TARGET and VINPOKER_INBOX_RETRY active, PG17 cashier-live-catalog-44958496021 with prior exclusions, 181 scripts and two inert definitions. Real PostgREST, three active staff tickets plus one carried AI intake, one separate review, verified and transferred requests excluded, owner-only data, 403 clearing and exact queue rollback. Temp/vp-ai-00-1NbGzW and Temp/vp-owner-route-mORuLH/live-backlog-{390,820,1440}.png under the local Windows user profile.

### VP-AI-04 · Explicit one-shot reminders · bcc7f5decbe468343d23ee0d80f5fd7adfd6feeb

Pending 20270130000025_assistant_reminders.sql after 024. Customer worker VP_CUSTOMER_REMINDERS_ENABLED defaults off. No activation is part of this change. Before rollout check the actual catalog, private channel authorization and flags. In a linked private chat use /remind30 VINREGABCD0123 and /unremind VINREGABCD0123 with the actual reference. No automatic enrollment. Six locales. The proposed window is the last 30 minutes before start, with immediate eligibility for late opt-in. The protected reminder shows the UTC start and omits payment, seating, name and registration code. It does not establish check-in. It is independent of marketing consent.

Only the latest explicit message for a registration and binding may enqueue. The server checks club, peer, actor, scheduled time and registration at enrollment and checks again before sending. A changed schedule invalidates the old job at authorization. No transfer of consent to a new binding. Cancellation can suppress queued or claimed work before authorization. It cannot recall an authorized message. Suppress during staff takeover. Stop the worker and reconcile claimed, sending and unknown rows before restart or rollback. Never automatically replay uncertain deliveries. Paired rollback revokes execution while retaining consent and receipt history. A later reactivation requires explicit review of retained work and grants.

VP-AI-04 lookup had no live references. Logs under D:/wt/vp-ai-deno-cache/vp-followup-150. No hosted DB changes, real Telegram, physical device or owner UAT.

- reminder-20261229214736.log missing module. Initial grammY run needed environment access. reminder-20261229215349.log 48 passed with frozen cached Deno tests and network restricted to loopback. Checked customerMain.ts and localTopicSwitch.ts and linted the new modules. Both SQL sequence checks passed.
- reminder-pg-20261229215048.log and 215126 identified native active/registering before the future start. 215154 separated the write and following revocation assertion. 215223 identified missing transport routing. reminder-pg-20261229215300.log --archived-reminder passed, D:/wt/vp-ai-deno-cache/vp-ai-00-d0Rp9F, PG17 cashier-live-catalog-44958496021 with prior exclusions and 182 selected scripts. Native pending registration, consent and delayed replay, withdrawal after claim, other club, peer and bot, reschedule, unlink, Deno/PostgREST, two concurrent workers and one protected simulated delivery. One registration and no buy-in movements. Rollback preserved receipt. Subsequent optional sender guard was covered by final Deno checks.
- Storage evidence D:/wt/vp-ai-deno-cache/vp-ntfs-ddff91abe2e246e9a7726c677b59a11c. Six generated builds and seven stopped disposable clusters compressed in place. All thirteen before and after SHA-256 index pairs matched. No deletion.

### VP-AI-07 · Owner Web reminder receipts · 79633e6faf8a75e296a56a8874f48d711445cb34

Apply pending 20270130000026_assistant_reminder_report.sql only after 025 and before activation. Check catalog, lock and rewrite cost of adding a unique UUID default to existing rows before release. Revert 026 before 025. Shutdown preserves receipt_id and old snapshots. Resume with a new forward migration. No change to Telegram digest, served customers, outreach or message delivery authority.

Final outcomes use [start,endExclusive). Open claims include carryover and exclude queued jobs. A result at the cutoff remains open for that snapshot and completes in the next period. Compare the receipt_id under authorized access. Do not sum pending across days. Old snapshots lack coverage. Acceptance means Telegram accepted the message.

VP-AI-07 lookup returned no live reference. Logs under D:/wt/vp-ai-deno-cache/vp-followup-150.
- reminder-report-20261229215732.log missing component, 215803 green, 220044 final Vitest green. Owner and inbox typechecks and Vite loopback build reminder-report-build-20261229215812.log. Final Owner typecheck and Vite reminder-localtime-20261229220102.log after improving timestamp wrapping. Existing size warnings.
- node --test tests/assistant/release-order.test.mjs passed 2 with 183 staged scripts. reminder-pg-20261229215924.log isolated PG17 archive and loopback reminder HTTP, synthetic cutoff cases and shutdown. Cluster D:/wt/vp-ai-deno-cache/vp-ai-00-2pf9bo. External Telegram mocked.
- owner-ui.local.cjs --reminders Chromium mock RPC at 390, 820, 1440. Final captures C:/Users/Lenovo/AppData/Local/Temp/vp-owner-JehSyw. No deployed owner HTTP, physical devices, hosted database or UAT verification.
- D:/wt/vp-ai-deno-cache/vp-ntfs-fcaa932d0f0947b8994d9deac21001ea contains matching SHA-256 checks for five stopped local clusters compressed in place.

### VP-AI-07 · Interrupted reminder delivery · 073622ecca44412feca1f3bf408283d9d1d1f835

Pending 20270130000027_assistant_reminder_recovery.sql after 026. Check catalog and index creation lock before any rollout. Revert 027 first. Restores the original claim RPC and leaves closed attempts intact. No flag changes.

Each poll for the same club and bot closes up to 100 unlocked stale attempts. A claim older than the existing one-minute authorization window becomes suppressed. A send authorized over five minutes ago without a receipt becomes unknown. Five minutes is a proposed operational threshold. Do not resend. A late finish cannot overwrite unknown. Investigate a late Telegram response separately by receipt and attempt. The report records the reconciliation time. With the worker disabled, no poll runs and outstanding attempts stay pending until operator review or restart. Check pending receipts before restart as the same poll can take other eligible queued work.

VP-AI-07 live lookup had no references. Additional tests outside the 500-case UAT count. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150.
- reminder-recovery-20261229220418.log reproduced the abandoned claim on 026. Isolated cluster C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-ejiwxX.
- reminder-recovery-20261229220525.log passed --archived-reminder on PG17, PostgREST loopback and simulated Telegram. Cluster D:/wt/vp-ai-deno-cache/vp-ai-00-CyGp57. Verified wrong scope, fresh jobs, expired claim, missing send result, duplicate prevention and late finish. A second PG connection held a finish transaction while polling. The poll skipped the lock, then classified the interrupted attempt after writer rollback. Restored RPC definition and preserved unknown and accepted evidence.
- Release-order tests 2 passed with 184 staged scripts. No hosted changes, external sends or owner UAT.

### VP-AI-07 · Owner Telegram reminder outcomes · 0de1f84c7890cb3b562c0179e19dfb75ddbb3eed

Pending 20270130000028_assistant_owner_reminders.sql after 027. Reverse 028 before 027 to restore the previous claim definition. Stop the internal sender for rollout and check the actual catalog and grants. No activation or delivery permission change. The protected digest uses counts from its exact club, operating day and revision. Source receipts stay on the authenticated web report. Missing coverage is distinct from zero. Pending is a cutoff stock, not extra customers served.

VP-AI-07 live lookup returned no evidence. Logs under D:/wt/vp-ai-deno-cache/vp-followup-150.
- owner-notice-20261229220733.log reproduced the omitted group. 220743 and final owner-notice-20261229220939.log passed 59 Deno tests with mocked Telegram including compact messages, missing coverage and source redaction. Frozen ownerService typecheck and runtime/test lint passed.
- owner-notice-pg-20261229220843.log PG17 archive on loopback C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-kJN3V6. Synthetic daily worker and owner subscription, one accepted, two suppressed, three unknown, four completed after cutoff. Verified claim scope, no receipt keys, one claim, rollback restored prior claim function. Release inventory checks 2 passed with 185 staged scripts. No external messages, hosted changes or owner UAT.
- D:/wt/vp-ai-deno-cache/vp-ntfs-e67bc1b7861648508973b1f2bac55c01 matching before and after SHA-256 manifests for two earlier reminder builds compressed in place.

### VP-AI-07 · SLA by department at operating cutoff · c7cbffbfdfaba73dc375251f0c55aa71a0e8c90c

Pending 20270130000029_assistant_sla_cutoff.sql after 028. Check live catalog, grants and existing claim definition before release. Revert 029 before 028 to restore the claim wrapper and remove only the new capture trigger and function. Existing report revisions remain intact. No activation.

Scope is staff tickets still open at cutoff, including carryover. Use the last applicable department rule at ticket opening and route recorded before cutoff. A first accepted reply before cutoff removes the ticket from pending. Due exactly at cutoff is not overdue. Tickets without a calculable deadline remain separate. This is a queue snapshot, not a compliance rate for completed tickets. Use live queue before assigning. Missing snapshots display unavailable. Only department counts enter the internal Telegram alert. Web validates every ticket against the original waiting and assigned cohorts.

VP-AI-07 lookup had no live references. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150.
- sla-close-20261229221340.log missing web component and sla-close-deno-20261229221344.log missing Telegram alert. sla-close-20261229221552.log one web cutoff test and sla-close-20261229221730.log 223 web regressions passed. sla-close-deno-20261229221518.log 60 Deno tests passed with simulated Telegram. Frozen ownerService typecheck and lint passed.
- sla-cutoff-pg-20261229221443.log isolated PG17 archive, PostgREST loopback, cluster vp-ai-00-P1JaEv. Real local daily worker and owner claim on synthetic records. Two late, one due at cutoff, one without a deadline, one with a response just before cutoff. Checked later policy, route and receipt at cutoff, restricted grants, no ticket ids in transport, restored prior claim definition. Release order 2 passed with 186 staged scripts.
- sla-cutoff-build-20261229221611.log scoped Owner TypeScript and loopback Vite build passed with existing size warnings. Chromium owner-ui.local.cjs --sla-cutoff used synthetic RPC responses for 8 tickets, 390/820/1440, captures D:/wt/vp-ai-deno-cache/vp-owner-1JDnCO. No physical devices, production changes, external delivery or owner UAT.
- D:/wt/vp-ai-deno-cache/vp-ntfs-beb5e922c48e4584b035faccc1717748 contains verified matching SHA-256 pairs for four stopped local test clusters compressed in place.

### VP-AI-02 / 04 / 05 · Staff takeover and private customer commands · 99f4bc87692bdbfd026d6efce5d228a7ea9f6c22

Pending 20270130000030_assistant_direct_turn.sql after 029. Check catalog and grants first. Stop customer traffic, drain prior workers, install RPCs before the new customer runtime. No activation. Rollback requires stopping ingress, draining every active reservation, then reversing 030. Keep the customer bot off if its previous version allows direct sends during handoff.

The webhook reserves the club, bot and private chat before slash commands and transactional callbacks. During takeover these commands are silently suppressed. Retry after staff return. Reminder withdrawal and feedback may still be recorded without sending an acknowledgement. Normal support messages keep their existing inbox path. Staff outbox sends use a separate API client. Direct sends start within 90 seconds of requesting a two-minute reservation. Production grammY timeout set to 20 seconds. Lost release can delay take until expiry. This cannot recall a message already accepted by Telegram or guarantee the device display order.

VP-AI-02 lookup returned no live references. Logs under D:/wt/vp-ai-deno-cache/vp-followup-150.
- direct-turn-20261229222124.log reproduced three food confirmations during takeover. Final direct-turn-20261229222449.log 22 Deno cases passed with simulated transport including opt-out, guard outage, return and shutdown. Typechecked customerMain and localHttp. Six files linted clean. Existing require-await at customerMain_test.ts line 158 remains.
- direct-archive-20261229222506.log found collision with the 010 analytics table in the initial draft. Renamed only the pending coordination table to assistant_direct_leases. direct-archive-20261229222619.log archived PG17 loopback vp-ai-00-hZMxdc passed reminder consent, owner, SLA, recovery and rollback. Release-order checks 2 passed for 187 staged scripts.
- direct-http-20261229222652.log --http vp-ai-00-Ze2T5n with PG17, PostgREST and grammY intercepted Telegram. Checked both reservation tokens, wrong peer, busy take, expiry, assigned private ticket silence, three ordinary messages delivered once each, staff reply and release. direct-race-20261229222715.log --handoff Temp/vp-ai-00-4g75mf verified competing database connections, same bot/chat across clubs, active rollback rejection and retained assignment. Narrow single-service fixtures without the inbox use an empty support relation. No real Telegram, hosted DB changes or UAT.
- SHA-256 pairs verified before and after NTFS compression in place for seven stopped local clusters under D:/wt/vp-ai-deno-cache/vp-ntfs-53582829e89f4c6f8ff24369216d4e84 and vp-ntfs-205a57c6470940b2851fdf56972eb018.

### VP-AI-02 / 04 / 06 · Automated sends during staff takeover · 67c9cbbb9d4c71b6ea5cf0b1b0e7ed4feac0c4bc

Pending 20270130000031_assistant_outbound_handoff.sql after 030. Check catalog, grants, prior consent and campaign stop wrappers. Stop and drain the two automatic senders before applying or reverting. Revert 031 before 030 and keep workers off if the older path would overlap staff. No activation. The lease is taken in the same transaction as authorization and released on terminal state. If the worker crashes, the lease expires after two minutes. This does not prove delivery or permit replay. A worker must start the send within 90 seconds from requesting authorization with a 20 second client timeout. Expired campaign decisions record failed, expired reminders record suppressed. Check provider evidence separately when the result is ambiguous.

VP-AI-02 lookup returned no live references. Evidence under D:/wt/vp-ai-deno-cache/vp-followup-150.
- campaign-take-20261229223022.log reproduced authorization during staff ownership. Final campaign-take-20261229223356.log isolated --private-http vp-ai-00-CDiE6K passed staff-first suppression, other peer, authorized-send exclusion, unknown outcome release, campaign withdrawal, attribution, restart and no replay.
- outbound-20261229223304.log reproduced two stale sends. outbound-20261229223335.log 52 Deno tests passed. Customer entry typecheck and production file lint passed. Three existing require-await findings in privateSender_test.ts schedule fixtures remain. Release inventory two checks passed with 188 staged scripts.
- outbound-archive-20261229223411.log --archived-reminder PG17 and PostgREST loopback vp-ai-00-eWBh0m. Both handoff orders, restricted helper grants, recovery release, same-day digest and rollback restoring both previous authorization definitions. Telegram intercepted. No hosted DB, real send or owner UAT.
- SHA-256 pairs matched before and after compressing five stopped test clusters in place. Manifests under D:/wt/vp-ai-deno-cache/vp-ntfs-63a4ea546ba34583927a15022f03173c and vp-ntfs-063ab3cbd5f84a7b897cd5c47e6a2c27.

### VP-AI-01 · Concierge nhiều câu trong cùng tin · 236d109d56a491a2a31907f26a6688aa145b9fbd

- Tách thêm câu tại dấu chấm trước khoảng trắng, dấu chấm CJK, dấu chấm than và chấm phẩy. Giữ tên TP.HCM và số thập phân. Kiểm tra sáu ngôn ngữ, câu chưa biết và yêu cầu hoàn tiền kèm FAQ. Phần chưa giải quyết chỉ mời gặp nhân viên.
- Deno cục bộ, dữ liệu giả, grammY offline. Bằng chứng tại D:/wt/vp-ai-deno-cache/vp-followup-150/. Trước sửa multi-qa-20261229223731.log có 6 lỗi mới. Sau sửa multi-qa-20261229223740.log đạt 252/252 ở 10 bộ liên quan. Sau khi thêm hai ca về số thập phân và webhook lặp, multi-qa-20261229223814.log đạt 28/28 ở hai bộ thay đổi, có ca trùng lần trước. Lint đạt 3 tệp.
- Chưa thử Telegram thật, UAT hoặc production. Không thay đổi kết quả ma trận T001–T500.

### VP-AI-03 · Tài khoản có phản hồi CSKH · d503c06b840e96d260bbf72279305d98ad829974

- Khi thiếu tổng hợp Telegram gồm cả tra cứu riêng, lưu một mã phản hồi đại diện trên từng tài khoản CSKH theo CLB, ngày và phiên bản. Đếm tin xếp hàng trong ngày có biên nhận Telegram trước giờ chốt. Không suy ra người đã đọc, tổng người dùng riêng biệt hay số tra cứu bằng 0. Bản tin chỉ nhận số lượng, web cho mở mã nguồn. Giữ nguyên bản chốt cũ.
- CRITICAL. Pending 20270130000032_assistant_support_accepted.sql sau 031. Kiểm tra catalog, grants và thứ tự trigger sau assistant_capture_telegram_served. Khi hoàn tác dùng ROLLBACK cùng tên trước 031, giữ nguyên snapshot. Không bật cờ, deploy hay áp dụng production.
- D:/wt/vp-ai-deno-cache/vp-followup-150/ chứa các log. owner-support-count-20261229224025.log tái hiện thiếu số, owner-support-count-20261229224233.log đạt 61/61 Deno. Lint hai tệp đạt. node --test tests/assistant/release-order.test.mjs đạt 2/2 với 189 migration được chọn.
- accepted-support-pg-20261229224101.log dừng vì thiếu SCHEMA_ARTIFACT_DIR. Sau khi đặt đường dẫn bản lưu, accepted-support-pg-20261229224145.log đạt --archived-reminder PG17 và PostgREST loopback, Telegram mô phỏng. Kiểm tra 4 tài khoản trong 5 tài khoản xếp hàng, nhiều tin mỗi tài khoản, biên 06:00, quyền, dữ liệu nguồn và khôi phục định nghĩa RPC. Cluster đã dừng vp-ai-00-pHFgeo, đối chiếu SHA-256 trước và sau nén tại vp-ntfs-9ec326b81a0c4838addac984101483f0.
- support-ts-20261229224339.log tsc -p tsconfig.assistant-owner.json exit 0. support-ui-20261229224323.log build esbuild giới hạn trang Owner và Chromium với RPC giả, mở mã nguồn trên 390/820/1440. Ảnh trong D:/wt/vp-ai-deno-cache/vp-owner-r6fb1Y/. Chưa UAT, chưa thử luồng mới từ DB tới trình duyệt thật trên môi trường vận hành. Không thay đổi trạng thái T001–T500.

### VP-AI-03 · Đối soát từ PostgreSQL tới trang Owner · 8b690ab674951e0e3afe4956f45e38ecfb06fc45

- Mã ứng dụng 8d42c7604, schema cashier-live-catalog-44958496021 và 189 migration thử nghiệm. Chạy node tests/assistant/run-local.mjs --archived-owner-http trên PostgreSQL 17, PostgREST nội bộ, Chromium 390/820/1440. Dữ liệu hai CLB giả, Auth và Telegram mô phỏng. Đường dẫn ngày cũ do bài thử dựng, đường dẫn ngày có tra cứu lấy từ bản tin mô phỏng.
- D:/wt/vp-ai-deno-cache/vp-followup-150/support-archive-20261230084357.log phát hiện kỳ vọng thiếu ba sự kiện 731 hoàn tất sau giờ chốt. support-archive-20261230084504.log đạt sau khi kiểm đủ 5 tài khoản, 4 chưa xác nhận trước mốc chốt, 2 phản hồi cùng tài khoản tính một lần. Mở đúng nguồn 422:1, loại 423:72, chủ CLB khác nhận 403. Ngày có tra cứu vẫn khớp 14 tài khoản. Kiểm tra hoàn tác giữ nguyên bằng chứng đã chốt. Ảnh trong C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-06MscZ/support-only-{390,820,1440}.png, cụm vp-ai-00-EyLzJi đã dừng.
- Các lần trước bị gián đoạn do RAM, dung lượng và khởi tạo PG. Vite toàn ứng dụng chưa đạt cục bộ. VINPOKER_OWNER_BUILD dùng D:/wt/vp-ai-deno-cache/vp-support-es-UcBsGB từ src/main.tsx qua esbuild, chỉ đóng gói các trang tải động Auth và OwnerDailyDigest của App.tsx. Log support-es-20261230081417.log. Đã kiểm tra SHA-256 sau nén các bản thử cũ và khôi phục đầy đủ 19 tệp map tạm chuyển. Không thay đổi production, UAT hay trạng thái ma trận 500 ca.
- So sánh trực tiếp origin/main 47d1972db có cảnh báo dòng trống cuối src/index.css ngoài phạm vi. Diff từ điểm tách nhánh và các tệp mới sạch.

### VP-AI-04 · Hỏi thanh toán bằng mã vé và trả lời biên nhận · 3b5d31e8027cddb0643265ff2d759b25315a9ff6

- Dùng chung ticketPayment với nút tra cứu khi tin nhắn khớp câu hỏi thanh toán đã cho phép. Giữ nguyên tra ghế riêng, câu hỏi hoàn tiền, xác thực và tách khoản thu khi biên nhận gồm nhiều dịch vụ. Không thay đổi ghi giao dịch.
- D:/wt/vp-ai-deno-cache/vp-followup-150/ chứa ticket-payment-20261230084826.log tái hiện thiếu số tiền và ticket-payment-20261230084844.log đạt 54/54 kiểm thử Deno. Bao gồm miễn phí, thiếu chứng cứ và không hiện số tiền đã thu khi chỉ hỏi ghế của vé đã xác nhận.
- payment-seat-20261230084934.log đạt --ticket-http trên PG17 và PostgREST loopback, C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-Okcsqt. Tại bước moved, 6 ngôn ngữ x 2 cách hỏi cùng khớp 1,000,000 VND và bàn 7 ghế 6 dù biên nhận cũ ghi ghế 4. Có kiểm tra chờ ghế, chứng cứ xung đột, sai tài khoản và hoàn tiền. Chỉ thêm khai báo kiểu number cho biến đếm của bài thử sau lần chạy. deno check --frozen --no-remote localFood.ts customerMain.ts và lint 4 tệp đạt.
- Telegram mô phỏng, dữ liệu thử. Chưa thử kênh thật, UAT hoặc production. Không đổi trạng thái T001–T500.

### VP-AI-05 · Tra cứu khi tin nhắn xác nhận đã bị xóa · 773ced9d0450f6da30db0632c8063c854f361b3e

- Khi Telegram báo nội dung không đổi, kết thúc xử lý. Nếu tin đã mất hoặc không thể sửa, kiểm tra cờ rồi gửi riêng lệnh tra cứu được bảo vệ cho hành trình, gói dịch vụ hoặc món ăn. Không thực hiện lại giao dịch để gửi biên nhận.
- D:/wt/vp-ai-deno-cache/vp-followup-150/ chứa receipt-retry-20261230085157.log và food-retry-20261230091403.log tái hiện lỗi trước sửa. food-retry-20261230091439.log đạt 55/55 kiểm thử Deno. Lint, deno check --frozen --no-remote localJourney.ts localFood.ts customerMain.ts và node --check http-fixture.mjs đạt.
- PG17 và PostgREST cục bộ, Telegram mô phỏng. food-receipt-20261230091518.log đạt --food-http (vp-ai-00-3S4LbZ), tra cứu gói và món ăn sau khi mất tin, kiểm tra tồn và đơn sau hủy phòng, đóng bàn.
- service-receipt-20261230091556.log đạt --service-http (vp-ai-00-c9mhp8), đối chiếu thanh toán, chờ ghế, chuyển ghế, từ chối nút và tin trả lời sau khi hủy liên kết.
- journey-shared-receipt-20261230091621.log đạt --journey-http (vp-ai-00-xbmKp4), hết xe vẫn giữ phòng, tra đúng kết quả một phần, thao tác cũ sau khởi động lại không làm đổi tồn.
- Chưa thử kênh thật, UAT hoặc production. Không đổi trạng thái T001–T500.

### VP-AI-07 · Tổng đơn bot tạo trong bản tin sáng · 8b8a13fc710bca2a3a8fbe8a1c6054e963c1d3a0

- Tính theo cùng CLB, ngày vận hành và phiên bản snapshot. Cộng số ID đăng ký qua bot (registrations.bot), số mã phòng xác nhận (khóa bookings.rooms), lượt xe xác nhận (bookings.rides) và đơn món ăn (food.created). Giữ đơn đã tạo rồi hủy. Không cộng hành trình cha, số đêm, các mốc thanh toán hoặc giao hàng. Không dùng tổng này làm doanh thu hay số khách.
- D:/wt/vp-ai-deno-cache/vp-followup-150/ chứa owner-orders-20261230092006.log tái hiện thiếu tổng, owner-orders-20261230092020.log tái hiện mất số chiến dịch khi gần giới hạn tin nhắn. owner-orders-20261230092110.log đạt 68/68 kiểm thử Deno sau khi tách nhóm chi tiết. Kiểm tra số 0, thiếu nhóm, sai định dạng, vượt phạm vi, báo cáo dài và giữ tỷ lệ cùng mẫu số. Lint 3 tệp và deno check --frozen --no-remote localOwnerHttp.ts ownerMain.ts đạt.
- owner-orders-http-20261230092119.log đạt node tests/assistant/run-local.mjs --booking-owner-http, PG17 và PostgREST loopback tại Temp/vp-ai-00-7lCiW4. Bản tin mô phỏng có đúng một tổng 8 đơn (3 đăng ký bot trong 6 lượt, 1 phòng hai đêm, 1 xe, 3 F&B gồm 1 hủy). Telegram mô phỏng. Chưa thử kênh thật, UAT hoặc production. Không đổi trạng thái T001–T500.

### VP-AI-07 · Đối chiếu tổng đơn từ bản tin sáng tới trang Owner · 2ef5403d39fbf12bd2f7e320ace38d41cd5e5c5f

- Mở báo cáo CSKH đúng CLB, ngày và phiên bản, chọn Xem mã đơn theo dịch vụ. Hiển thị các nhóm có bằng chứng riêng. Tổng chỉ hiện khi đủ bốn nguồn cùng bản, theo định nghĩa 8b8a13fc7. Danh sách mã chỉ dựng khi mở, bỏ khi đóng hoặc chuyển phạm vi.
- Log tại D:/wt/vp-ai-deno-cache/vp-followup-150/. gross-red-20261230092343.log tái hiện thiếu tổng, gross-test-20261230092422.log phát hiện nhân đôi mã trong DOM khi đang đóng. gross-suite-20261230092445.log đạt 194/194 Vitest OwnerSupportDay.test.tsx. gross-ts-20261230092458.log tsc -p tsconfig.assistant-owner.json --noEmit exit 0. gross-ui-20261230092539.log đạt owner-ui.local.cjs --bot-orders với RPC mô phỏng.
- gross-route-20261230092700.log thiếu cờ Owner cục bộ. gross-build-20261230092753.log esbuild từ src/main.tsx, chỉ giữ import động Auth và OwnerDailyDigest tại App.tsx, VITE_ASSISTANT_OWNER=true, API loopback. Còn cảnh báo khóa feed trong tệp dịch. VINPOKER_OWNER_BUILD trỏ tới Temp/vp-orders-es-P7fgz0. Chưa build Vite toàn ứng dụng cho thay đổi này.
- gross-route-20261230092805.log đúng mã nhưng ảnh 390 ở vị trí cuộn ban đầu bị thanh dưới che. gross-route-20261230092910.log đạt node tests/assistant/run-local.mjs --booking-owner-http trên PG17 và PostgREST cô lập (Temp/vp-ai-00-7CzgAJ), Auth và Telegram mô phỏng. Mở đường dẫn bản 4, khớp 8 đơn (3/1/1/3) và từng mã. Cuộn vào giữa màn hình rồi kiểm tra mép trên và dưới từng mã bằng elementFromPoint. Đạt 390/820/1440, ảnh C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-Nhdoei/orders-{390,820,1440}.png. Đổi trạng thái ghế, thu hồi quyền 403 và đối chiếu bất biến báo cáo, biên nhận gửi và Cashier đạt.
- Chưa UAT, chưa thử kênh thật hoặc production. Không đổi trạng thái T001–T500.

### VP-AI-07 · Đơn F&B sau giảm trừ theo nguồn · a304ecdc6bce678b6fa523a52c83f9ca77fbfe35

- CRITICAL. Migration chờ 20270130000033_assistant_food_totals.sql và ROLLBACK cùng tên. Chỉ bổ sung vào bản mới sau hai trigger chứng từ. Server đối chiếu tổng thu và hủy, tách giảm trừ các đơn thu kỳ trước và ghi số sau giảm trừ cho từng nhóm bot hoặc nhân viên có AI hỗ trợ. Không suy ra tiền hoàn, lợi nhuận hay tác động tăng thêm. Khi thiếu chứng từ không công bố tổng mới. Bản cũ giữ nguyên, giao diện không tự tính thay.
- Log D:/wt/vp-ai-deno-cache/vp-followup-150/. net-red-20261230093221.log tái hiện thiếu số trên PG17. net-native-20261230093311.log --food-native đạt thu, hủy cùng kỳ và khác kỳ, chứng từ sai, đồng thời và tồn kho, cụm Temp/vp-ai-00-16baHs. net-chain-20261230093347.log --migration-chain đạt gán nguồn nhân viên, chặn gọi hàm trực tiếp, số 0 và rollback bảo toàn snapshot tại Temp/vp-ai-00-Nzen5j. release-order.test.mjs đạt 2/2, 190 migration được chọn.
- net-off-20261230093627.log --archived-off với schema cashier-live-catalog-44958496021 tại Temp/vp-ai-00-qvVPXr. Tournament, Cashier, Floor, Dealer Swing và F&B đạt các ca native trước và sau 190 migration khi khóa 65 bảng AI. Chỉ dữ liệu giả cục bộ.
- net-ui-red-20261230093445.log thiếu số trước sửa. net-suite-20261230093507.log đạt 200/200 Vitest. Sau khi giữ ký hiệu tiền cùng dòng với số, net-final-tests-20261230093716.log đạt lại 14 ca liên quan, net-final-ts-20261230093702.log tsc tsconfig.assistant-owner.json exit 0. net-ui-20261230093658.log build esbuild giới hạn báo cáo Owner, RPC mô phỏng. Ảnh C:/Users/Lenovo/AppData/Local/Temp/vp-owner-JawWLV/{bot,staff}-balance-{390,820,1440}.png.
- Chưa thử liên thông số mới từ PostgREST tới Chromium, build toàn ứng dụng, UAT hoặc production. Không đổi T001–T500.

### VP-AI-07 · Chứng từ F&B từ PostgreSQL đến Chromium · 53ab55c291b04abcafdcdb1883fc03c394e06730

- Chạy node tests/assistant/run-local.mjs --food-ledger-http với SCHEMA_ARTIFACT_DIR trỏ đến cashier-live-catalog-44958496021. PostgreSQL 17, PostgREST loopback, 190 migration không kích hoạt lịch. Dữ liệu giả, Auth mô phỏng theo vai trò và Telegram mô phỏng. Build esbuild giới hạn ở màn thu ngân, xác nhận của khách và phần FoodSales của báo cáo Owner. Không chạy lại các bài di chuyển bàn, kết thúc flight ngoài phạm vi.
- D:/wt/vp-ai-deno-cache/vp-followup-150/net-browser-20261230094019.log đã kết nối được nhưng hai cửa sổ có thể chồng lấn. Chỉ dùng net-browser-20261230094149.log cho kết luận về biên kỳ. Hai cửa sổ giả lập 24 giờ liền nhau, lấy đúng cancelled_at của đơn bot làm mốc, giữ nguyên timestamp gốc. Bài này kiểm tra biên đóng mở của snapshot, không kiểm tra lịch chạy 06:00/07:00.
- Lập đơn bot qua assistant_fnb_quote và assistant_fnb_confirm ở ghế 3, thu tiền qua F&B. Đơn quầy từ thao tác chọn ghế, có phiếu bàn giao, trả lời nhân viên và khách xác nhận nguồn. Kỳ đầu bot thu 15.000 ₫, nhân viên thu 30.000 ₫ rồi hủy còn 0 ₫. Kỳ tiếp bot giảm 15.000 ₫ từ đơn thu trước, nhân viên 0 ₫. Gửi lại lệnh hủy không tạo thêm chứng từ. RPC assistant_support_version trả 403 cho thu ngân và người chơi, chủ CLB đọc lại đúng bản cũ. Đối chiếu ID đơn, thanh toán, hủy, phiếu và phản hồi. Khi đổi kỳ mã hủy cũ không còn hiển thị.
- Ảnh Chromium C:/Users/Lenovo/AppData/Local/Temp/vp-ai-00-A7co6o/{same-period,prior-period}-{390,820,1440}.png. node --check ba tệp đạt. Chưa build toàn ứng dụng, UAT hay production. Không thay đổi T001–T500.

### VP-AI-07 · Tạm dừng riêng hai hàng đợi Telegram · 7bc5a91ba40d0ef0a9451a856a1f2c2177ac115c

- Với từng tiến trình bot khách của một CLB, VP_CUSTOMER_AUTO_REPLIES_ENABLED=false dừng gửi hàng đợi tự động, VP_CUSTOMER_STAFF_REPLIES_ENABLED=false dừng gửi hàng đợi nhân viên. Nếu không khai báo, mỗi hàng đợi giữ hành vi cũ theo VP_CUSTOMER_ENABLED. Khi đã khai báo chỉ chuỗi true cho phép gửi. Tắt bot vẫn thắng mọi cờ con. Thay biến môi trường cần khởi động lại tiến trình. Không thay đổi môi trường vận hành trong bài thử.
- Cờ chỉ chặn worker nhận và gửi tin từ hàng đợi tương ứng. Webhook vẫn tiếp nhận yêu cầu và có thể xếp hàng. Tra cứu trực tiếp, chiến dịch và nhắc lịch có cờ riêng. Khi cần dừng toàn bộ bot khách dùng VP_CUSTOMER_ENABLED=false. Trước khi mở lại, kiểm tra tin còn xếp hàng, tin đang gửi và tin chưa rõ kết quả. Tin chưa nhận việc có thể gửi khi bật lại. Đã nhận việc rồi dừng trước gửi thì kết thúc với biên nhận null để đối soát, không tự phát lại. Telegram đã nhận thì giữ mã trả về kể cả khi vừa dừng.
- Log tại D:/wt/vp-ai-deno-cache/vp-followup-150/. lane-red-20261230094528.log tái hiện gửi khi đã yêu cầu dừng. lane-tests-20261230094553.log 56 đạt gồm 9 ca mới, 1 bỏ qua vì thiếu quyền mạng. lane-loop-20261230094713.log chạy riêng ca đó với --allow-net=127.0.0.1 đạt. deno check customerMain.ts localTopicSwitch.ts đạt. Lint 4 tệp đạt, customerMain_test.ts còn lỗi require-await dòng 158 đã có tại 03c30e5e4.
- lanes-http-20261230094716.log PostgREST dừng khi khởi động. Nén NTFS tại chỗ 7 cụm thử đã dừng, đối chiếu SHA-256 tệp từ 8 KiB tại vp-ntfs-fa7d717babae4d6aa0ba85e1b5580a71. lanes-http-20261230094925.log node tests/assistant/run-local.mjs --quality-http đạt PG17, PostgREST, Telegram mô phỏng, Temp/vp-ai-00-ZBB8wn. T489–T500 hai CLB, tạm dừng rồi mở lại trước lần nhận việc, 12 chuyển người và 12 từ chối, 12 phản hồi nhân viên, không gửi trùng và không nhận công AI. Cờ thay đổi giữa các bước qua hàm cấu hình thử, chưa diễn tập thay env trên máy vận hành.
- Chưa UAT, Telegram thật hoặc production. Không đổi trạng thái nghiệm thu 500 ca.

### VP-AI-07 · Khôi phục lượt gửi mất biên nhận · d1db034962bfd9b80d090ccbc6e54ba3f3ce16eb

- CRITICAL, chỉ thử cô lập. Khi được duyệt, dừng các worker cũ, đợi hết lượt gửi đang chạy và nâng cấp cả hai luồng trước migration 20270130000034. Worker kiểm tra cửa sổ 90 giây tính từ trước lúc xin việc, kể cả sau khi xác thực lại nhân viên. Khi hoàn tác, tạm dừng và đợi xử lý xong trước khi chạy ROLLBACK_20270130000034. Giữ nguyên bằng chứng, không tự gửi lại.
- Mỗi lần lấy việc chỉ xử lý tối đa 100 lượt sending quá 5 phút chưa có biên nhận trong đúng hàng đợi, bot và CLB. Giữ attempt, ghi unknown để đối soát, không tính là đã gửi thành công. Hàng đợi tắt phải đợi lần lấy việc tiếp theo.
- Bằng chứng trong D:/wt/vp-ai-deno-cache/vp-followup-150/ gồm hai ca lỗi trước sửa reply-recovery-20261230095234.log và rr-red-20261230095348.log. Sau sửa recovery-deno-20261230095401.log đạt 100/100, lint hai tệp TS đạt. Node release-order.test.mjs đạt 2/2, thứ tự 191 migration.
- node tests/assistant/run-local.mjs --quality-http với GHCRTS=-N1, log reply-recovery-20261230095757.log, cụm tạm vp-ai-00-yWH8Qi. PostgreSQL 17 và PostgREST cục bộ, Telegram giả lập. T489–T500 trên hai CLB, 12 bàn giao đồng ý, 12 từ chối, 12 phản hồi nhân viên, báo cáo chủ CLB gửi một lần. Kiểm tra phân tách, quyền đã thu hồi, tiếp quản và trả phiếu, từ chối biên nhận cũ. Hai phiên SQL giữ biên nhận tự động đang ghi và khôi phục lượt khác. Hoàn tác giữ dữ liệu và quyền gốc.
- Mô phỏng thời gian bằng đồng hồ thử và thời điểm nhận việc trong dữ liệu giả. Chưa thử treo tiến trình thực 5 phút, Telegram thật, UAT hay production. Không suy rộng thành nghiệm thu 500 ca.

### VP-AI-07 · Báo cáo sáng bị gián đoạn · cfbbaf8cddf03389cb4fcbf132904355730e9c12

- CRITICAL, chưa triển khai. Sau phê duyệt, dừng bot nội bộ cũ và chờ hết lượt đang chạy. Cập nhật worker kèm claimWindow.ts trước migration 20270130000035. Khi hoàn tác, dừng và đợi xử lý xong trước ROLLBACK_20270130000035. Giữ nguyên biên nhận và snapshot.
- Cửa sổ bắt đầu gửi là 90 giây từ trước khi xin việc, kiểm tra lại sau bước xác thực. Lần lấy việc tiếp theo của cùng CLB và bot chuyển tối đa 100 lượt sending quá 5 phút thiếu biên nhận sang unknown. Giữ mã lần gửi, ngày và revision. Không tự gửi lại kể cả khi chưa biết Telegram đã nhận chưa. Nếu bot dừng hẳn thì chưa có lần quét tiếp theo.
- Bằng chứng tại D:/wt/vp-ai-deno-cache/vp-followup-150/. Trước sửa owner-recovery-20261230100036.log ghi lỗi gửi muộn, owner-recovery-pg-20261230100100.log ghi stranded digest. Sau sửa owner-recovery-20261230100146.log đạt 163/163 Deno gồm Owner, CSKH và chuyển chủ đề. Lint 4 tệp đạt. Node release-order.test.mjs đạt 2/2 với 192 migration trong danh sách thử.
- owner-recovery-pg-20261230100219.log từ node tests/assistant/run-local.mjs --quality-http, PostgreSQL 17 và PostgREST cô lập vp-ai-00-UVwPId, Telegram mô phỏng. Xác minh gửi một lần, quyền đang hiệu lực, cô lập bot và CLB, từ chối biên nhận trễ và không lấy lại báo cáo đã quá hạn. Hoàn tác 035 rồi 034 giữ nguyên 4 bảng gồm cả snapshot và khôi phục quyền 3 hàm.
- Thời gian giả lập trong fixture. Chưa chạy lại toàn bộ chuỗi trên bản lưu, chưa thử dừng tiến trình thật, Telegram thật, UAT hoặc production. Không đổi trạng thái nghiệm thu toàn bộ ma trận.

### VP-AI-07 · Mua lại qua Cashier khi tắt AI · 824b120c034610e71782dc968cb30834460674fd

- Bổ sung kiểm thử vì --archived-off trước đây dừng ở 190 migration và chưa mua lại trong lúc khóa các bảng AI. Chạy node tests/assistant/run-local.mjs --archived-off với PostgreSQL 17 cục bộ, schema cashier-live-catalog-44958496021 đã kiểm tra SHA, dữ liệu giả. Không kích hoạt lịch. Kiểm tra trước và sau 192 migration, phiên khác giữ khóa độc quyền trên 65 bảng AI trong lần sau. Giữ kiểm tra khác biệt sẵn có về bảng của entry sau chuyển ghế giữa schema gốc và bản có sửa Floor.
- Sau chuyển bàn và đổi dealer, người còn chơi bị từ chối mua lại. Floor ghi loại, Cashier tạo lại cùng đăng ký chờ khi gửi trùng, chưa thu và chưa gán ghế. Tra cứu trước khi ghi trả unknown. Khách không thể ghi khoản thu hoặc đọc chứng từ thu ngân. Hai lần ghi cùng ý định cho cùng kết quả. Đổi số tiền thêm 1 hoặc thay mã đăng ký bị từ chối, đọc lại đúng chứng từ gốc. Tổng hai lượt có hai khoản thu tiền mặt, mỗi lần 100.000, một ghế hiện hành có chứng từ khớp phiên và stack 20.000. Lượt đầu đã bị loại và còn 0 chip.
- D:/wt/vp-ai-deno-cache/vp-followup-150/native-reentry-20261230100551.log là lần đầu. Sau bổ sung kiểm tra quyền và xung đột, native-reentry-20261230100649.log đạt cả hai pha tại Temp/vp-ai-00-yFgxdM. SHA256 log a169ee905eeca9d759cde272e3b76d7d360a271dd621538867116dde0a650276. node --check và git diff --check đạt.
- Chỉ kiểm tra RPC và bảng trong giao dịch thử được hoàn tác. Mô phỏng danh tính và kênh gửi, không chứng minh thao tác UI, mất mạng thật hoặc diễn tập vận hành trên production. Sổ accepted-cd9d59a7a-20261229195926.csv vẫn có 500 dòng UAT chưa xác minh.

### VP-AI-07 · Phân biệt tài khoản đã phục vụ trong bản tin sáng · 21c542fef47eb87fb5292a6fb07439043ff2eee9

- Bản tin nội bộ tách số tài khoản Telegram có biên nhận, tài khoản có tin xếp hàng và tài khoản VinPoker tra cứu riêng. Chỉ hiển thị tổng Telegram khi có bằng chứng gộp. Nếu chỉ có số CSKH thì ghi rõ chưa gộp, kể cả khi số này bằng 0. Thiếu nguồn hiện chưa đủ dữ liệu. Khi có trả lời nhưng không có người nhận CSKH hoặc hai nguồn đếm CSKH trái nhau, yêu cầu đối soát. Biên nhận của Telegram không chứng minh khách đã đọc.
- D:/wt/vp-ai-deno-cache/vp-followup-150/owner-coverage-20261230100938.log ghi ca thiếu nguồn trước sửa. owner-coverage-20261230100956.log phát hiện mất nhóm chiến dịch ở bản dài. Sau khi đưa hai dòng phòng thiếu dữ liệu xuống cuối phần chi tiết, owner-coverage-20261230101030.log đạt 64/64 Deno, kể cả giới hạn 4096 ký tự và liên kết đúng phiên bản. Lint 4 tệp đạt.
- PostgreSQL 17, PostgREST loopback, Telegram mô phỏng. owner-coverage-http-20261230101047.log từ --booking-owner-http tại Temp/vp-ai-00-1dpzKg kiểm tra báo cáo thiếu nguồn, đơn, tiền và ghế theo phiên bản. owner-coverage-trip-20261230101134.log từ --trip-http tại Temp/vp-ai-00-t6oL6L xác minh 1 tài khoản VinPoker với 15 tra cứu vé, 4 tra cứu hành trình, mất phản hồi, điều chỉnh và không gửi trùng sau hai lần khởi động lại.
- Không thay đổi DB. Chưa chạy lại nhánh --archived-owner-http kiểm tra hợp nhất trên schema lưu trữ. Ổ C và D đều còn dưới 200 MB sau hai cụm thử. Chưa UAT, chưa gửi Telegram thật hoặc triển khai production.

### VP-AI-00–07 · Đối chiếu 30/12/2026 · 64b654ad09b747ad76669895e1e709bda63b41a9

Xem [tiến độ và phần chưa xác minh từng đợt](STATUS.md). Mốc gốc của Draft #2280 là 829344e93, tiếp tục bằng worktree D:/wt/vinpoker-ai-continue-1230. So với origin/main 78bc67d6e, không nhập thay đổi ngoài bot. Chỉ TEST cục bộ Windows, Node 24.15.0, Deno 2.8.0, PostgreSQL 17.11, PostgREST 14.1. Danh tính thử, Telegram chặn tại bộ mô phỏng, dữ liệu giả, không gọi thanh toán, lương, model hay gửi tin thật. Các tệp dưới đây ở D:/wt/vp-ai-deno-cache/continue-1230/ trừ khi ghi khác. Chỉ mục 57 tệp gồm cả lần lỗi, log, ảnh và dữ liệu kiểm tra là evidence-64b654ad0.sha256, SHA-256 f97d9c6db3a8e5628f3bf25fb6faebcd315b88ef38e5597903a4bdd6473638bf.

- 00 và 02 · 5a42ec7ec. Sổ trước tại vp-followup-150/revision-boundary-20261230101706.log tái hiện lệnh phiên bản 99 được nhận sau 100. Bài đồng thời cũ có lỗi cú pháp ở khối DO. Migration mới 20270130000036 sắp xếp theo số, giữ mã phiên bản kiểu chuỗi và khóa phiếu. handoff-20261230104518.log qua hai cuộc tranh nhận, cấp lại quyền cũ, gửi, đóng, hoàn tác dừng ghi và bật lại trên TEST. release-order.test.mjs đạt 2/2. native-193-20261230104622.log đối chiếu nghiệp vụ gốc trước và sau 193 migration không bật lịch, giữ khóa 65 bảng AI, dùng schema cashier-live-catalog-44958496021 có kiểm tra SHA. Tournament, Cashier, Floor, Dealer Swing và F&B qua kiểm tra đăng ký, thu tiền, mua lại, ghế, chuyển bàn, bếp và chống trùng ở lớp RPC.
- 01–03 · 65ea85398. registry-red-20261230104709.log và pause-red-20261230105058.log là các ca trước khi có chính sách chung. registry-service-20261230105218.log đạt 106/106. http-20261230105252.log kiểm tra lịch, liên kết, thu hồi, phản hồi và gửi trùng ở hai CLB. registry-catalog-20261230104943.log kiểm tra chữ ký và quyền gọi 64 RPC, cột lịch giải, nhắc lịch, đồng ý và giữ biên nhận khi hoàn tác. Bài nhắc lịch chạy trước khi có cờ dừng chung, catalog được đối chiếu lại trong bản thử đầy đủ cuối.
- 03 · 64b654ad0. topic-http-20261230105319.log phát hiện bài kiểm tra vẫn mong đợi nhãn tương tác cũ. topic-http-20261230105854.log chạy 6 ngôn ngữ, 52 sự kiện có biên nhận ở hai CLB, 12 yêu cầu độc lập. Một CLB có 13 tài khoản xếp hàng, đúng 12 có biên nhận CSKH, 6 yêu cầu với 3 đã xác nhận và 3 còn mở. Kiểm tra chi phí, điều chỉnh và không gửi trùng. Lần này dùng bản tin trước khi bổ sung tỷ trọng đăng ký.
- 04–05 · 65ea85398 và bài thử trên cùng mã giao dịch. register-http-20261230110025.log, reentry-http-20261230110043.log và service-http-20261230110102.log kiểm tra trước xác nhận, thử lại, chờ ghế khi đã thu đủ, hoàn, mua lại, chuyển bàn, khôi phục món, hủy liên kết. trip-http-20261230110120.log cho đăng ký, phòng hai đêm và xe, ấn đúp và khởi động lại. journey-http-20261230110143.log cho lượt xe cuối, giữ phòng, đổi giờ đến và tồn. journey-help-http-20261230110157.log cho chuyển người sau thành công một phần, mất mạng, quyền nhân viên và liên kết mới.
- 06 · private-http-20261230110246.log kiểm tra đồng ý, rút lại, nhận việc, hết thời gian chờ, mất phản hồi, không gửi lại và ghi nhận tương tác. staff-http-20261230110304.log kiểm tra lịch của nhân viên, ngày kế tiếp, vai trò, thu hồi, lệnh trùng và biên nhận sau khởi động lại. Chưa thử kênh thật.
- 07 · 64b654ad0. share-red-20261230110123.log thiếu tỷ trọng, share-unit-20261230110158.log mất chiến dịch ở báo cáo dài. Sau sửa share-unit-20261230110229.log đạt 65/65. booking-owner-http-20261230110327.log đối chiếu tỷ trọng 3/6 đăng ký qua bot, 8 đơn các dịch vụ kể cả hủy. Không suy tổng tiền thu thành contribution. Giữ đường dẫn đúng revision và cảnh báo thiếu nguồn tài chính.
- archived-owner-http-20261230110736.log chạy bộ 193 migration, hai lịch giả lập, 64 RPC và phép đọc lịch. 12 chuyển người, 12 từ chối, không ghi công AI. 10 phiếu nhân viên chỉ 1 đủ dữ liệu, 8 thiếu thời gian, 1 thiếu mẫu, không công bố con số tiết kiệm. Chromium dùng bản dựng esbuild cục bộ vp-orders-es-P7fgz0 từ phiên trước, các trang Auth và OwnerDailyDigest, không phải bản dựng Vite toàn ứng dụng. vp-owner-route-Wtwpaj/ có ảnh ở 390, 820 và 1440 px, 14 tài khoản Telegram, 3 nhóm, mã nguồn, chi tiết theo kỳ và gỡ dữ liệu khi bị từ chối. Đã gỡ lịch mô phỏng và kiểm tra dữ liệu qua hoàn tác. Chưa UAT trên thiết bị thật.
- Sổ cũ baseline-829344e93.csv có SHA trùng bản lưu. Cập nhật 310 mã do thay đổi nguồn hội thoại, webhook và giao phiếu. faq-current-20261230110423.log đạt 261/261 gồm 184 mã, registry-service-20261230105218.log có 36 mã còn lại. owner-20261230110432.log gồm T301–350 và T391–430 trên cụm isolated/vp-ai-00-RHBoKO. Kế thừa 190 quan sát đã lưu từ 5 tệp JSON, không gán cho chúng kết quả chạy mới. SHA của 5 kết quả SLA trùng bản kiểm tra bổ sung tại Temp/vp-ai-00-J3NCr6. verified-outcomes-1230.log đạt 40/40 phép kiểm tra sổ. verified-500-v2.csv SHA-256 489cd56312c33d7d03e0e1357b52d87e6769d9277b8fe50720973ea4e9b44070 đủ 500 mã, 24 bằng chứng bổ sung không tăng số ca. Toàn bộ 500 UAT chưa xác minh.
- Các lần khởi động PostgREST thỉnh thoảng thoát mã 3 trên Windows, chưa kết luận nguyên nhân. Bộ thử nay cho khởi động lại một lần trước khi chạy bước có vai trò, không thử lại giao dịch. Kiểm tra kiểu Deno đạt các entry point liên quan và lint đạt 13 tệp. customerMain_test.ts dòng 175 còn require-await sẵn có tại 829344e93 dòng 158. Không sửa migration cũ, không triển khai Edge, kích hoạt lịch, cờ hay thay đổi production. Bằng chứng kỹ thuật cục bộ chưa cho phép phát hành.

### VP-AI-06 và 07 · 30/12/2026 · 3b4063fba154bdbe345145b0468d91c5dcc4840a

Tiếp theo b16b68dbc, cùng môi trường Windows và phiên bản công cụ ở mục trước. Thêm migration chờ 20270130000037 cùng bản hoàn tác. Đã đối chiếu tệp theo origin/main 78bc67d6e và catalog TEST đã lưu, chưa kiểm tra production. Không có CLB bật sẵn. Sổ D:/wt/vp-ai-deno-cache/continue-1230/evidence-3b4063fba.sha256 có 43 tệp, SHA-256 5a23087b6a08ab09a6fad7c516f28e08518d647ce25f253aa3f475219b682a94. Các tên log dưới đây thuộc cùng thư mục. Các cụm PostgreSQL, ảnh cuối và bản dựng cuối thuộc %LOCALAPPDATA%/Temp. Chỉ dùng người, giải, tiền và kênh TEST.

- 06 · node tests/assistant/run-local.mjs --archived-agenda. Bản đầu thiếu RPC ở archived-agenda-20261230111655.log. Bản sau archived-agenda-20261230112029.log, vp-ai-00-ZTiWRW. PostgreSQL 17 dùng riêng 037 với schema gốc. Kiểm hai CLB, quyền nhân viên và chủ CLB, lập nháp theo phiên bản, đổi nội dung sau duyệt, từ chối, hết hạn và thu hồi quyền người lập. Hai phiên duyệt đồng thời rồi hai phiên công bố đồng thời vào đúng một lô gốc, hai giải TEST với buy-in 100000 và 0. Kiểm biên nhận sau thử lại, không tạo lại lịch trùng, không có quyền gọi từ bot. Hoàn tác giữ hai giải, phiên bản, quyết định và một biên nhận. Không thử gửi thông báo thật hoặc tạo cấu trúc blind. Không áp dụng quy tắc này lên thao tác thủ công ngoài luồng AI.
- 06 · Trong hộp thoại Floor, dùng VITE_ASSISTANT_AGENDA_CLUBS riêng cho CLB giả với server cho phép riêng từng CLB. Chủ CLB duyệt đề xuất mới nhất, xác nhận công bố riêng. Một chuỗi phiên bản theo CLB. Thời hạn do nhân viên đặt trước giải sớm nhất. Bản trước mất hiệu lực khi nộp bản mới. Không có thay đổi luồng tạo giải gốc cho CLB không bật. Kiểm tra kiểu bằng tsconfig.assistant-agenda.json exit 0 ở agenda-ts-scoped-20261230113030.log. Vitest agenda-ui-final-20261230113041.log đạt 24/24 gồm AgendaReview, parsedTournamentSchedule, tournamentScheduleBatch.
- 06 · node tests/assistant/agenda-route.local.cjs. Lần đầu thiếu font cục bộ trong bộ chặn mạng. Đã cấp font từ public/fonts. agenda-screen-scoped-20261230113010.log, ảnh vp-agenda-route-W67FKV. Chromium dùng esbuild, hộp thoại Floor và bản dịch thật, Auth, OCR và RPC mô phỏng. CLB tắt vẫn có nút tạo gốc. CLB bật cho nhân viên gửi, chủ CLB duyệt, hủy xác nhận rồi công bố. Có biên nhận, không gọi tạo trực tiếp. Đã kiểm tra bàn phím và chiều rộng 320, 390, 768, 820, 1024, 1440 px. Chưa nối hộp thoại với Auth và dịch vụ OCR thật. Còn cảnh báo khóa feed trùng từ bản gốc.
- 07 · Đổi chuỗi SQL và bản dựng nên kiểm tra lại phần phụ thuộc. release-order.test.mjs đạt 2/2. --archived-off lần đầu hết chỗ ở ổ D khi phục hồi catalog. Không dùng kết quả cụm dở. Sau nén NTFS các cụm TEST đã tắt và đối chiếu SHA-256 trước và sau, chuyển sang ổ C. archived-off-20261230112619.log, vp-ai-00-rV9XhN. Kiểm đúng lớp RPC gốc trước và sau 194 migration, giữ khóa độc quyền 69 bảng AI khi Tournament, Cashier, Floor, Dealer Swing và F&B hoạt động. Không có thao tác production.
- Vite build lần đầu thiếu heap. agenda-build-20261230113216.log dùng Node old space 2250 MiB, semi space 4 MiB, GOMAXPROCS=2, GOMEMLIMIT=220MiB, RAYON_NUM_THREADS=2. Bật cờ Owner, Daily và lịch của CLB TEST trong bản cục bộ với URL loopback, đầu vào giả như 739deb851. 5964 mô-đun, 51,39 giây, cảnh báo chunk lớn và dữ liệu trình duyệt cũ. vp-build-3b4063fba-322239 có player, ops và OwnerDailyDigest-C8o5XYOL.js, version 1798605137208. Chỉ mục .sha256 kế bên có 1478 tệp, SHA-256 b906f471cce090afcb77749d26f60c034fed7e425396e8a8859aba5c289b6abe.
- --archived-owner-http dùng bản dựng trên, PostgreSQL 17 và PostgREST 14 cục bộ, hai định nghĩa lịch không phát gửi, danh tính và Telegram giả. archived-owner-http-20261230113348.log, vp-ai-00-vlYdpE, ảnh vp-owner-route-aff0Lh. Đối chiếu 64 RPC và lịch giải, chuyển bàn, re-entry, 12 yêu cầu chuyển người và 12 từ chối, phục hồi biên nhận. Một bản tin Owner được nhận ở kênh mô phỏng. 10 phiếu nhân viên chỉ 1 đủ thời gian và mẫu, 8 thiếu thời gian, 1 thiếu mẫu nên chưa công bố giờ tiết kiệm. Đúng 14 tài khoản kênh, ba phiếu mở, đúng kỳ và bản, gỡ nguồn khi mất quyền ở 390, 820 và 1440 px. Đã gỡ lịch và kiểm tra sau hoàn tác.
- Đây là bằng chứng bổ sung, không tăng số mã T001–T500 và không tính là UAT. Còn thiếu diễn tập với tài khoản thiết bị được phép, luồng duyệt chung các bộ phận và đối soát tài chính, vận hành, CRM & AI trong cùng kỳ. PR #2280 vẫn là Draft. Vercel báo giới hạn tần suất ở b16b68dbc. Không tự triển khai lại.

### VP-AI-06 · 30/12/2026 · f8a26de211617db57fb339ec6a8d370a2129620d

- PostgreSQL 17 cục bộ, Node 24, Windows, dữ liệu TEST. Kho D:/wt/vp-ai-deno-cache/continue-1230. Trước sửa, shift-proposals-20261230114007.log ghi nhận duyệt thành công dù ca đầu đã bắt đầu. Bộ thử hoàn tác bản sao giả ngay trong giao dịch.
- Migration chờ 20270130000038 giữ cùng hạn với điều kiện công bố gốc. Kiểm tra lại khi ghi quyết định và biên nhận. node tests/assistant/run-local.mjs --shift-proposals đạt ở shift-proposals-20261230114114.log, SHA-256 4ba859ebd7bed62f45b9df7af2472792447923b0b3bcbdedf3706fa7eaa1ea26, cụm %LOCALAPPDATA%/Temp/vp-ai-00-7NDbdo. Kiểm ca qua đêm, hạn sớm nhất, hai quản lý cạnh tranh, khóa theo CLB, bản cũ, thử lại, hoàn tác và giữ biên nhận. RPC duyệt thật trên PostgreSQL, save_shift_run và publish_shift_run giả lập.
- Thứ tự và SHA của 195 migration đạt 2/2. Chưa chạy lại trên toàn catalog 195. Bằng chứng toàn bộ chuỗi, tắt AI và màn Owner trước đó tại 194. Kho archive-3b4063fba/test-3b4063fba.zip đã kiểm tra 1521 tệp với chỉ mục. Không tính thêm ca UAT. Chưa triển khai.

### VP-AI-06 và 07 · 30/12/2026 · 63225cbc93b11615890bb8b292be73641185f6d8

- Kiểm tra mới do 038 thay đổi điều kiện ghi quyết định và biên nhận phân ca. Windows, Node 24, PostgreSQL 17.11, PostgREST 14.1, cùng catalog lưu trữ chỉ có schema cashier-live-catalog-44958496021. Baseline origin/main f24f1a588. Dữ liệu hai CLB TEST, không có kênh gửi hay thanh toán thật. Kho D:/wt/vp-ai-deno-cache/continue-1230, chỉ mục evidence-63225cbc9.sha256 gồm 23 tệp, SHA-256 21b95f5c36bb2d7e693a6b63568082beaed4306be041ac6cc25178269937b230.
- archived-off-20261230114438.log, cụm 0Ncq2Q. Sau 195 migration, khóa độc quyền 69 bảng AI vẫn chạy được luồng gốc Tournament, Cashier, Floor, Dealer Swing, F&B. Sau mở khóa, archived-shifts.pg17.sql kiểm nhân viên lập lịch 21 giờ đến 03 giờ hôm sau, chặn tự duyệt, người ngoài CLB và công bố trước duyệt. Duyệt chưa ghi lịch. Hai lần gọi công bố cùng bản qua save_shift_run và publish_shift_run gốc trả cùng biên nhận, đúng một lịch, một phân công, một sự kiện shift_published. Đối chiếu người tạo lịch, dealer, giờ, ngày, CLB và rollback giao dịch TEST.
- archived-owner-http-20261230114515.log, cụm DeRxqE, thư mục ảnh vp-owner-route-Y1FxtW. Giữ bản dựng 3b4063fba vì nguồn web trên nhánh không đổi. Đã chạy lại với 195 migration, 2 lịch giả, 64 RPC và lịch giải. Chromium 390, 820, 1440 px, 14 tài khoản đã phục vụ, 3 phiếu mở, xóa dữ liệu khi bị từ chối, giữ biên nhận và snapshot sau hoàn tác. Auth và Telegram mô phỏng. Chưa UAT, chưa đối chiếu production. Hai cụm TEST đã tắt và nén NTFS, kiểm lại SHA-256 ở D:/wt/vp-ai-deno-cache/vp-ntfs-454ae252ac6148c3ab322f68f3dfb225.

### VP-AI-06 · 30/12/2026 · f3296a13572738a70106ac11108269e4411328e0

- Migration chờ 20270130000039 thêm assistant_approval_inbox cho chủ CLB hiện tại. Chỉ đọc việc cần xử lý. Giữ nguyên kiểm tra quyền, thời gian, phiên bản và đối tượng nhận ở từng lệnh duyệt. Không đưa nội dung tin hay định danh khách vào danh sách này. Hoàn tác thu hồi quyền đọc hàm mới.
- Windows, Node 24, PostgreSQL 17.11, catalog TEST đã lưu, 2 CLB giả. D:/wt/vp-ai-deno-cache/continue-1230/archived-off-20261230114959.log tái hiện thiếu hàm, archived-off-20261230115113.log lỗi tên actor, archived-off-20261230115158.log đạt sau sửa (SHA-256 8bf8f814101864396dcdcb097b3ad81c4667690d2932223e033601a57504bb4e). Cụm CMBEUT. Kiểm 196 migration với 69 bảng AI khóa khi chạy nghiệp vụ gốc, thứ tự SQL đạt 2/2.
- Ba việc gồm đề xuất ca, lịch giải và bản nháp chiến dịch. Không tính bài thủ công. Từ chối lịch giải còn hai, duyệt ca chuyển sang chờ công bố, công bố ca còn một. Từ chối nhân viên và chủ CLB khác. Đã thử thu hồi quyền hàm. Còn kiểm tra chiến dịch đổi đối tượng, gửi riêng và giao diện danh sách. Chưa nối web, chưa UAT hoặc phát hành. Kiểm tra Owner HTTP gần nhất ở 195.

### VP-AI-06 · 30/12/2026 · b7d5e99019e25c49af67b50e24e12abb0c6c7919

- OwnerDailyDigest trên web, VITE_ASSISTANT_APPROVALS=true chỉ trên bản TEST cục bộ. Không bật mặc định. Mở danh sách hiện tại bằng nút riêng, không gộp với KPI lịch sử. Tự gỡ sau tối đa 60 giây hoặc hạn gần nhất, khi ẩn trang, đổi CLB, đổi tài khoản hoặc bị từ chối. Liên kết mở các khu vực nghiệp vụ, không tự chọn bản hay duyệt.
- Windows, Node 24.15, kho D:/wt/vp-ai-deno-cache/continue-1230, evidence-b7d5e9901.sha256 (8143d224511ddbbbf309a98dfb5b1b515b1e74001026524a848f8ead3c0b4430). inbox-ui-red-20261230115447.log thiếu component, inbox-ui-first-20261230115552.log phát hiện khởi tạo client khi chưa cần. Sau sửa inbox-ui-scoped-20261230115613.log đạt 9 ca danh sách và 31 ca báo cáo. inbox-types-20261230115627.log kiểm tsconfig.assistant-owner.json exit 0.
- approval-build-20261230115702.log Vite đạt, cảnh báo kích thước chunk. Dùng cấu hình loopback 3b4063fba thêm cờ trên. %LOCALAPPDATA%/Temp/vp-build-b7d5e9901-b67454 version 1798606622869, chỉ mục .sha256 cạnh bản dựng gồm 1478 tệp, SHA-256 9f9e78be75d0a949c14ddb350165b2c935eee70b4ebf5f7ce1ab8a922f91c092.
- VINPOKER_APPROVAL_TEST=1 node tests/assistant/owner-route.local.cjs với đường dẫn bản dựng. approvals-visible-20261230115903.log, ảnh vp-owner-route-im9MAO/approvals-{390,820,1440}.png. Chromium dùng Auth và RPC mô phỏng. Kiểm không đọc trước mở, 4 dòng, đường dẫn, bàn phím, khả năng bấm liên kết cuối, gỡ dữ liệu sau 403. Nâng chiều cao từ 900 lên 1180 px chỉ khi chụp toàn danh sách 390 px sau kiểm liên kết. Chưa kiểm tích hợp web tới RPC 039 trên PostgreSQL, thiết bị thực, kênh thật hay UAT.

### VP-AI-06 · 30/12/2026 · d7f7868f40dabe030110c5a12efe8baeadd5c6c4

- Chạy VINPOKER_APPROVAL_TEST=1 với VINPOKER_OWNER_BUILD của b7d5e9901 và node tests/assistant/run-local.mjs --archived-owner-http. PostgreSQL 17.11, PostgREST 14.1 trên loopback, cashier-live-catalog-44958496021, 196 migration, hai lịch vô hiệu. Auth và Telegram mô phỏng, dữ liệu giả.
- Trình duyệt 390, 820, 1440 px đọc bốn việc qua RPC thật, mở nguồn và chặn chủ CLB khác. Ở 1440 px đổi đích gửi rồi tải lại còn ba việc, lô gửi riêng biến mất và chiến dịch cần xem trước lại. Trang chỉ đọc. Chưa thử gửi thật, thiết bị thật, UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d7f7868f4.sha256 gồm ba ảnh vp-owner-route-gjrhiI/approvals-*.png và archived-owner-http-20261230120235.log. SHA-256 của chỉ mục 1EAD4F4D9080052910E87E7F69FFD8B8E5D080E1796BE39733BD70B37F91CBE7.

### VP-AI-07 · 30/12/2026 · eef6ca30d3a41646648e1e378ed185a99d8367a2

- CSKH kiểm hai biên 06:00 theo múi giờ CLB như V2 và chỉ nhận bản tạo từ 07:00 ngày kế tiếp. Năm ca lỗi tái hiện trước sửa. Vitest digest đạt 393/394 lần đầu sau sửa, ca còn lại phụ thuộc lịch sử gọi mock. Sau khi tách lịch sử, chạy lại tệp thay đổi đạt 205/205, kế thừa 189 ca ở 18 tệp. tsc -p tsconfig.owner-digest.json trả 0.
- Vite 5.4.19 build player và ops 1798607414486, giới hạn bộ nhớ nên tắt sourcemap và reportCompressedSize cục bộ. Chạy --archived-owner-http như đợt 06 trên build mới, PG17/PostgREST với 196 migration trong vp-ai-00-S97xzK. Đạt 390/820/1440 px, gồm lịch sử, danh sách việc, nguồn và xóa báo cáo khi bị từ chối. Auth và Telegram mô phỏng.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-eef6ca30d.sha256 gồm ảnh vp-owner-route-yQ63Sf và log archived-owner-http-20261230121118.log, period-*.log cho build, typecheck và Vitest. SHA-256 chỉ mục 99F8A3D00B29B3CFFB2CA8946484E0C8563C3B76319B79F2FCAE5D4CF4586BE3. Còn đối soát ba nguồn, thiết bị thực, UAT. Không thao tác production.

### VP-AI-07 · 30/12/2026 · 603b6819e67743e7a7072aaebc249a5a88c14443

- 20270130000040_assistant_digest_source.sql thêm thông tin nguồn trên bản CRM mới, có rollback riêng. Thời điểm đọc là lúc bắt đầu câu lệnh thu thập, chưa chứng minh mọi nguồn nghiệp vụ đã cập nhật đến mốc đó. Không sửa lịch sử. Dùng mã CLB, ngày và phiên bản độc lập từng nguồn, không ghép tỷ lệ.
- 7 ca đỏ trước sửa. Hai tệp Vitest đạt 243/243, gồm V2 giả cùng mốc, lệch một microgiây và dữ liệu một phần. Typecheck tsconfig.owner-digest.json đạt sau khi dùng kiểu từ schema. release-order.test.mjs đạt 2/2. Build Vite 1798607876769 cục bộ như eef6ca30d, không source map.
- --archived-owner-http với 197 migration, 2 lịch giả, cùng catalog và môi trường d7f7868f4. PostgreSQL 17 và PostgREST, Auth và Telegram mô phỏng. Đối chiếu mã CRM với kỳ và revision, hiện mã Digest V1 và cảnh báo thiếu mốc ở 390/820/1440 px. Rollback giữ báo cáo. D:/wt/vp-ai-deno-cache/continue-1230/evidence-603b6819e.sha256 gồm vp-owner-route-OMSZOP/sources-*.png và archived-owner-http-20261230121850.log. SHA-256 chỉ mục 948DE82C43491EFE1BCBDFC7B1685BE5D69D502AF426B6CE95BE3DFE8B203EB6.
- --archived-off chạy lại do thêm trigger. So trước và sau 197 migration, khóa 69 bảng AI, đạt luồng gốc giải, Cashier, Floor, Dealer Swing, F&B, re-entry, thao tác lại và phân quyền. Cùng thư mục, archived-off-20261230122059.log SHA-256 9F846BFFBBC381C9D68720EACCC8B63D1F421730C967849DCE558E4203A34C37.
- Vẫn thiếu đối soát đủ ba nguồn với V2 thực, nhóm khách và chứng từ. Chưa UAT, chưa thao tác production.

### VP-AI-00 và 07 · 30/12/2026 · f24cecdf940b43fe5fc0bbd9f9ae8e885e5ae38e

- Kiểm lại do bộ đọc V2 và nguồn CRM đã thay đổi. Node 24 trước sửa không nạp được import thiếu đuôi .ts, bài kiểm tra cũ còn chờ web từ chối schema 2. Hai ca mới tái hiện web nhận số đã đổi và mã kiểm tra không khớp. Bộ tạo bản tin và web nay dùng cùng thứ tự trường. Web đối chiếu nội dung với cả bốn mã SHA-256 trước khi hiển thị. Kiểm tra tính nhất quán này không xác thực nguồn gửi.
- 5/5 owner-snapshot-bridge.test.js, 5/5 contracts.test.js, 8/8 Vitest của bộ đọc và giao diện, tsc -p tsconfig.owner-digest.json đạt. Vite 1798608451922 cùng cấu hình TEST giảm bộ nhớ như eef6ca30d. VINPOKER_TEST_DIGEST_V2=1 với owner-route.local.cjs, dữ liệu giả qua bộ tạo thật, RPC và Auth mô phỏng. 390/820/1440 px đọc 128 lượt, giữ CRM khi loại bản đổi thành 129, xóa dữ liệu sau 403. Chưa có chứng cứ về RPC V2 thật hoặc đối soát từng chứng từ. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-f24cecdf9.sha256 gồm bridge-*.log và 6 ảnh vp-owner-route-J3x3sz/generated-v2-*.png. SHA-256 chỉ mục 7A9B0E0CD27DDFF5600BA06991562F1524D9EBF9B090C939BB5AF616BCEAC72E. Chỉ mục bốn build TEST cũ ở build-index-9f7133474e9b404d8b7962395de4b111, nén NTFS tại chỗ và so lại từng tệp.

### VP-AI-07 · 30/12/2026 · cf6a7f039 và c55af1699

- Migration mới 20270130000041_assistant_owner_digest_v2.sql và rollback riêng giữ bằng chứng. digest_v2_enabled mặc định tắt. Web chỉ chọn RPC V2 theo ngày cho chủ CLB thuộc VITE_ASSISTANT_DIGEST_V2_CLUBS khi VITE_ASSISTANT_OWNER bật. Chưa bật ở môi trường thật.
- PostgreSQL 17 TEST từ cashier-live-catalog-44958496021, 198 migration và 2 lịch giả. Mẫu Cashier riêng trong cửa sổ giả có 1 khách, 2 lượt, rake 24.000 và phí dịch vụ 10.000 VND. Kiểm lịch tạo bản, loại Cashier, giữ V1, sửa và gọi lại không đổi bản cũ, tắt V2. Kiểm tra tắt AI với 69 bảng bị khóa đạt trên luồng gốc. Không dùng số tiền từ ca Cashier để suy ra đóng góp.
- c55af1699 kiểm bản theo lịch của CLB giả qua PostgREST 14, bộ kiểm tra hợp đồng và bộ đọc web, đúng revision, mới nhất và thiếu bản. Rake bằng 0, F&B thiếu nguồn. Auth và Telegram mô phỏng. Trình duyệt 390/820/1440 px kiểm tương thích với bản cũ f24cecdf9 đọc V1. Chưa chứng minh UI bật V2. Vitest 8 ca nguồn và 31 ca ngày đạt riêng, tsc tsconfig.owner-digest.json đạt. Build mới gặp giới hạn bộ nhớ và bị gián đoạn. Còn kiểm UI V2, chứng từ payout và lương, đối soát ba nguồn, thiết bị thực và UAT. Chưa thực hiện production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c55af1699.sha256 gồm log kiểm tra và các lần build chưa đạt. SHA-256 chỉ mục 69D18A483EDDD9550F5BAA1D535214CCD6BBF75A4FF6AE5D41379A3CEC66D86F. Cụm TEST vp-ai-00-ORN8jD.

### VP-AI-07 · 30/12/2026 · 0dbfb526e và b3c7f364a

- Đã khắc phục giới hạn build trước. Vite player và ops 1798615777614 từ 0dbfb526e, bỏ source map và thống kê nén cục bộ. VITE_ASSISTANT_DIGEST_V2_CLUBS chỉ chứa CLB A giả. VINPOKER_PG_DIGEST_V2=1, VINPOKER_APPROVAL_TEST=1, --archived-owner-http, 198 migration, PG17 và PostgREST 14 thật trên loopback, Auth và Telegram mô phỏng.
- Cả 390/820/1440 px đọc đúng bản V2 và CRM cùng thời điểm, kiểm cửa sổ và revision, cảnh báo tài chính thiếu, chủ CLB khác bị từ chối, xóa báo cáo sau 403. Đạt rollback. Số đăng ký và rake 0 là ca lịch giả, không dùng làm bằng chứng cho phí khác 0 trên web. Payout và payroll còn thiếu.
- b3c7f364a tách chữ ký TypeScript V1 và V2 sau lỗi CI tại Ops Intelligence. esbuild cho kết quả JS giống hệt bản đã thử. tsc đạt ops-v3-registry, ops-v3-finance-series, ops-v3-floor-cashier, ops-v3-tracker-dealer, owner-digest. tsconfig.app.json hết heap 1850 MB, cần CI. Không UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b3c7f364a.sha256 gồm v2-http-20261230143034.log, ảnh vp-owner-route-CakTvE/sources-*.png và log build, typecheck. SHA-256 chỉ mục 6E42F11CC0CF77EDF8A2F7E0679B61DEE817B584797B03838365286D687DD1BE.

### VP-AI-07 · 30/12/2026 · 4cb57ae4e13d09dc89d14ea1d715dc53c6aaab17

- 20270130000042_assistant_digest_payroll.sql, V2.1.0. Tổng lương dealer còn chờ tại lúc tạo, theo net_pay_vnd đã lưu của các kỳ đã gửi, đã duyệt, đã khóa hoặc đã chuẩn bị chi. Với kỳ chuẩn bị chi, đối chiếu tổng và số dealer với payment_records. Không có kỳ đủ căn cứ, thiếu chứng từ hoặc lệch dữ liệu thì để UNAVAILABLE. Chỉ đọc dữ liệu nghiệp vụ, giữ lịch sử. Payout vẫn chưa có nguồn đầy đủ.
- PG17 và PostgREST cô lập như b3c7f364a, dữ liệu giả, Auth và Telegram mô phỏng, build 1798615777614 không đổi UI. 199 migration. Kỳ TEST 450.000 VND, thiếu bản ghi, lệch 1 đồng, lệch số dealer, CLB khác, bản điều chỉnh sau trả về 0 và giữ nguyên bản cũ. Kiểm tra hợp đồng, phản hồi RPC ở 390/820/1440 px và khôi phục định nghĩa hàm khi rollback. Kiểm tra tắt AI đạt với 69 bảng khóa. Hai ca release-order đạt. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-4cb57ae4e.sha256 gồm v2-http-20261230143852.log, payroll-off-20261230144121.log và ảnh nguồn vp-owner-route-wO3A7S. SHA-256 chỉ mục 912387E84845B494860E11F2745712E115AD0D28A96A6FB5A24981C12D9FD754.

### VP-AI-07 · 30/12/2026 · 6604b98e56d64ec735f6b20c9058528ef1419414

- Migration 20270130000043_assistant_digest_payout.sql và rollback riêng. V2.2.0 đối chiếu nợ thưởng tại lúc tạo, kể cả giải cũ. Kiểm từng vị trí, người có kết quả, số hạng nhận giải và tổng tiền so với phương án đã áp dụng. Không bù khoản trả thừa ở hạng này sang hạng khác. Thiếu chứng cứ thì để UNAVAILABLE. Giải nhiều ngày dùng nguồn GLOBAL khi đủ điều kiện, còn cần kiểm thử tích hợp chốt giải nhiều ngày và nghĩa vụ cá nhân.
- PostgreSQL 17 và PostgREST 14 cô lập, cùng build 1798615777614, Auth và Telegram mô phỏng. 200 migration. Giải TEST thường 1.000.000 VND, trả 600.000, 400.000 bị trả lại vẫn là nợ. Phát hiện trả thừa 1 đồng. Bản điều chỉnh trả đủ về 0, giữ bản cũ. Kiểm tra RPC trên 390/820/1440 px, khôi phục hàm trước khi rollback và kiểm tắt AI với 69 bảng khóa đạt. release-order đạt 2/2. Không UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-6604b98e5.sha256 gồm v2-http-20261230144541.log, payout-off-20261230144742.log và ảnh nguồn vp-owner-route-IjldZG. SHA-256 chỉ mục FE2A6153FFAEEFEDDC5BC82BB131451636246807F1C648314AD2D1D6021A29B7.

### VP-AI-07 · 30/12/2026 · 3ccdbce9100473b56dc420610d0d4fa26e51c769

- Ca mới trong digest-v2.pg17.sql chạy trong giao dịch hoàn tác trên PostgreSQL 17.11 cô lập. Dùng bản ghi chốt giả có 450.000 đồng trực tiếp và 300.000 đồng chuyển vào. Hàm kế toán GLOBAL và RPC Owner thật trả tổng còn nợ 1.150.000 đồng khi cộng 400.000 đồng giải thường. Có cảnh báo, giữ nguyên revision 1, CLB thứ hai không có số liệu. Chưa chạy chu trình chốt giải, nối nghĩa vụ cá nhân hoặc chi thưởng nhiều ngày.
- Sau rollback ca trên, bộ tích hợp 200 migration, PostgREST 14.1 và web build 1798615777614 ở 390/820/1440 px đạt với dữ liệu giải thường. Mô phỏng Auth và Telegram. Kế thừa ca tắt AI của 6604b98e5 vì chỉ đổi test SQL. Không tăng số mã T đã nghiệm thu, chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/v2-http-20261230145224.log SHA-256 1988DAB794AEE6A75DB8CD347E8A0F5E6431BFCF46E205AA1629525C05C6B5D6.

### VP-AI-07 · 30/12/2026 · 9905269731fa4ba944726e12dd3280909f9816bc

- Sửa đối chiếu Owner khi CRM và Digest V2 cùng ngày và thời điểm đọc nhưng khác phiên bản. Hai ca FRESH và PARTIAL thất bại trước sửa. Sau sửa Vitest OwnerSupportDay đạt 214/214, tsc tsconfig.assistant-owner.json đạt. Không thay đổi phép tính, quyền hoặc dữ liệu. Kế thừa ca tắt AI của 6604b98e5.
- Vite build mặc định và bản cục bộ bật cờ Owner, Daily, Inbox, Approvals, Digest V2 cho CLB A giả (1798617474317, bỏ source map và thống kê nén) đạt, còn cảnh báo kích thước bundle. Chromium 390/820/1440 px, RPC mô phỏng đạt 9 tổ hợp cùng phiên bản, tổng bị đổi, khác phiên bản. PG17 và PostgREST 14 cô lập, 200 migration, Auth và Telegram giả, cả ba chiều rộng khớp CLB, ngày, revision, thời điểm đọc, đầu và cuối kỳ. F&B vẫn thiếu trong mẫu này. Chưa đối soát đóng góp theo chứng từ, chưa UAT trên thiết bị thực hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-990526973.sha256 gồm build, log, ảnh vp-owner-route-PhYb9v và vp-owner-route-XkbDxY. SHA-256 chỉ mục AB421606AAA42DB878D3909742215F6C8B0AD9FD9CD995B3D3B4F11AB79075C1.

### VP-AI-07 · 30/12/2026 · 3c6478c128a6d4e8fc08dcd61435f67729f8a1f9

- 20270130000044_assistant_digest_completeness.sql và rollback riêng. V2.3.0 tạo FRESH khi cả chín chỉ số đều AVAILABLE có giá trị số. Giữ PROVISIONAL, cảnh báo nợ và phiên bản cũ. Thiếu nguồn F&B vẫn PARTIAL. Đây là độ đầy đủ của các chỉ số tại lúc đọc, chưa chứng minh đóng góp của AI.
- PG17.11 cô lập, hai CLB TEST. Đơn tại quầy 30.000 đồng qua RPC tạo, trả, hủy và thử lại, hai biên nhận ca, tổng về 0. Dữ liệu lịch sử giả qua cổng ghi ca kiểm mốc đầu bao gồm, cuối loại trừ, bán 45.000 và hoàn 70.000 từ kỳ trước thành âm 25.000, CLB B riêng 99.000. Bản điều chỉnh qua SQL, hợp đồng tự động và bộ đọc web kiểm SHA-256. Luồng PostgREST 14.1 và Chromium 390/820/1440 px dùng bản thiếu F&B, build 1798617474317, Auth và Telegram mô phỏng.
- Trước sửa lỗi complete digest marked partial. Lần đầu rollback lệch ký tự xuống dòng, đã giữ đúng định dạng hàm cũ và chạy lại toàn chuỗi thành công, so sánh nguyên định nghĩa. Thứ tự SQL 2/2. Tắt AI trước và sau 201 migration, khóa 69 bảng AI, nghiệp vụ gốc và duyệt ca đạt. Chưa UAT, chưa production. Không thay đổi số mã T nghiệm thu.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-3c6478c12.sha256 gồm log lỗi, kiểm tra thứ tự, chạy lại, tắt AI và ảnh nguồn vp-owner-route-73xgJk. SHA-256 chỉ mục 73F90C505F8E6228218A5B3FEE621B9F0D045CD4ECDBE5289561F81D730F7A19.

### VP-AI-07 · 30/12/2026 · 7252dbaba303f4952a01f340386fb9cc0935df0b

- 20270130000045_assistant_fee_confirmation.sql và rollback riêng. RPC assistant_bot_fees đối chiếu báo giá đã xác nhận với liên kết còn hiệu lực lúc xác nhận, CLB, kỳ, người chơi, giải, đăng ký, giá và nguồn re-entry. Trả loại đăng ký và thời điểm xác nhận theo mã đơn. Thiếu xác nhận khớp thì không tính vào phí đã xác minh. Giao diện cũ thiếu thời điểm được đánh dấu. Chưa tính biên đóng góp khi chưa có sổ thu khác, khoản bù và chi phí trực tiếp toàn giải theo EVENT_PNL.
- Ca SQL trước sửa thiếu biên nhận. PG17 thật cô lập, đăng ký và re-entry của một khách TEST, hai lần thu 117.000 đồng, 24.000 rake và 10.000 phí dịch vụ. Trong giao dịch con thử giá lệch ở re-entry, còn 12.000 và 5.000, lượt lệch chuyển kiểm tra. Đã hoàn tác ca giả. Lần đầu tiến trình dừng sau SQL. Cụm mới chạy hết PostgREST 14, web Owner 390/820/1440 px, phục hồi đúng hàm trước 045. Tắt AI kiểm nghiệp vụ gốc trước và sau 202 migration, khóa 69 bảng. Kiểm thứ tự 2/2.
- Sáu ca UI mới lỗi trước sửa, sau sửa Vitest 220/220 và tsc tsconfig.assistant-owner.json đạt. Chromium ba chiều rộng với RPC phí mô phỏng, ảnh vp-owner-PhD3Nh. Vite thiếu heap ở 1450 MB, đạt ở 2400 MB với version 1798618708619, không source map và thống kê nén. Auth và Telegram mô phỏng. Chưa xác minh số phí xuyên suốt từ RPC thật đến màn hình, chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-7252dbaba.sha256 gồm log, ảnh và build. SHA-256 chỉ mục 8BA7A06285B067C521237A7F8DAA25BBCFC59214E850BE1B5DE575B5D9AAD1F4.

### VP-AI-07 · 30/12/2026 · ff27f63b3946a08402778702127b0d8ef11df0f9

- Sửa giờ hiển thị xác nhận báo giá, đối soát và thời điểm ghi nhận phí toàn giải theo múi giờ báo cáo của CLB. Giữ nguyên thời điểm gốc trên thẻ time. Trước sửa hai ca lệch ngày, sau sửa Vitest OwnerSupportDay 220/220 và tsc tsconfig.assistant-owner.json đạt. Vite build 1798619277421 trên máy, bỏ source map và thống kê nén, có cảnh báo kích thước bundle.
- PG17.11, 202 migration, PostgREST 14.1, Chromium 390/820/1440 px. Tạo dữ liệu lịch sử giả cho ngày đã đóng, đọc qua assistant_support_version và assistant_bot_fees thật. Ba đăng ký, hai người chơi, hai đơn qua bot của một khách gồm lượt đầu và đăng ký lại, liên kết thu hồi sau đó. Đối chiếu từng mã, thời điểm 00:00:01 và 01:00:01 ngày kế trước mốc 06:00, hai biên nhận thu, 24.000 đồng rake và 10.000 đồng phí dịch vụ. Loại đơn thủ công. Chủ CLB B nhận 403. Luồng tạo đăng ký thật trong DB cô lập vẫn chạy riêng ở archived-floor. Kế thừa ca tắt AI của 7252dbaba vì không đổi SQL nghiệp vụ.
- Auth và Telegram mô phỏng. Bản chốt phí toàn giải và bộ lọc còn dùng RPC giả trong owner-ui.local.cjs. Chưa chứng minh chi phí trực tiếp, chưa UAT hoặc production. Không tăng số ca T nghiệm thu.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ff27f63b3.sha256 gồm build, log, ảnh phí trước và sau sửa (vp-owner-route-NP4fRA/fees-*.png sau sửa). SHA-256 chỉ mục 318BEA59D1FD68DB661EF2C7F8EAA72D37634AF93A4DBF6ECD334FC21DD04B1C.

### VP-AI-07 · 30/12/2026 · 23a36ec8c3d4c5e56217695dafb597f3c8173882 và e78f8edd64ca7cd5841594282ab2034cd492aa7c

- 23a36ec8c dùng close_tournament_buy_v1 và get_tour_revenue_buy_close_v1 thật trên PostgreSQL 17 cô lập, dữ liệu đăng ký lịch sử TEST. Trước đóng chưa có bản chốt. Gọi đóng lần hai trả already_closed và giữ nguyên bản chốt. Hai người, ba lượt thu, 36.000 đồng rake và 15.000 đồng phí dịch vụ toàn giải. Hai lượt qua bot nằm trong số này, 24.000 và 10.000 đồng. Không cộng hai nhóm, không hiển thị 351.000 đồng thành doanh thu. Vitest 223/223, tsc, Vite 1798619709181.
- e78f8edd6 thêm 20270130000046_assistant_tour_expenses.sql và rollback. Chủ CLB đọc sổ chi hiện tại theo ngày nghiệp vụ và mã giải đã có trong revision. Chỉ lấy dòng ghi riêng cho giải, không phân bổ series. Chưa có chứng từ thì không công bố số 0. Chưa tính biên đóng góp toàn giải hoặc gán chi phí cho AI. Còn thiếu đối chiếu phí giữ lại, thu khác, bù đảm bảo, lương theo giải và giá vốn món tặng.
- Dữ liệu giả qua record_club_expense thật. Thử lại khoản 30.000 đồng, điều chỉnh âm 5.000, chưa trả 12.000. Tổng đã trả 25.000, loại tiền thuê chung và khoản 06:00 kỳ sau. Từ chối thu ngân, chủ CLB khác, giải và revision ngoài phạm vi. Kiểm mã điều chỉnh, không trả nội dung riêng. Vitest OwnerSupportDay 230/230, tsc tsconfig.assistant-owner.json, Vite 1798620073982, thứ tự SQL 2/2. Cả hai build không source map và thống kê nén, cảnh báo kích thước bundle. PostgREST 14.1 và Chromium 390/820/1440 px. Auth và Telegram mô phỏng. Hoàn tác RPC và tắt AI đạt sau 203 migration, khóa 69 bảng. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e78f8edd6.sha256 gồm hai build, log và ảnh sau sửa vp-owner-route-V2Kz0N/fees-*.png. SHA-256 chỉ mục C5DDE6ED82F5A7976147F998F0845E0354FABE75DC7EE7FF94CF58A3F4D127B9.

### Đợt 07 · 38ec14c6c · Phiếu lương theo phiên bàn

- 20270130000047_assistant_tour_pt_receipts.sql và rollback khôi phục đúng định nghĩa RPC 046. Chủ CLB đọc phiếu hiện tại trong phạm vi ngày, revision và giải có đăng ký qua bot. Chỉ tính số đã trả trên phiếu có một đoạn giờ nằm trọn trong phân công duy nhất của ca đã kết thúc, thuộc phiên bàn giải đã đóng. Ca và thanh toán cùng kỳ. Loại ca có sửa phân công. Chưa đủ căn cứ thì để trống. Tách khỏi sổ chi vì có thể trùng. Chưa xác định tổng lương, chi phí nhiều phiên hay biên đóng góp của AI.
- PG17 với schema lưu cục bộ và hai CLB TEST. Phiếu giả 71.000 đồng, đơn giá hiển thị 80.000. Loại phiếu hủy, nhiều ca, sai giờ, ngoài phiên và ở đầu ngày sau. Kiểm tra sau sửa phân công, quyền chủ CLB khác và thu ngân. Không tạo thanh toán thật. Lần đầu trùng bàn số 94, sửa fixture chọn bàn trống của CLB. Lần sau qua PostgREST 14.1 và Chromium 390/820/1440 px. Auth và Telegram giả lập. Chưa thử thiết bị thật, UAT hay production.
- Vitest OwnerSupportDay 233/233, tsc tsconfig.assistant-owner.json, thứ tự SQL 2/2, Vite 1798620708631 không source map hay thống kê nén, cảnh báo bundle lớn. Hoàn tác đạt, nghiệp vụ gốc chạy khi khóa 69 bảng AI sau 204 migration.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-38ec14c6c.sha256 gồm build, log pt-route-20261230155428.log, pt-off-20261230155011.log và ảnh vp-owner-route-ywl8rK/fees-*.png. SHA-256 chỉ mục C2C530123E6C8FDAA943CE6529586224C19E44F17B4690F6B49DDBED492916B7.

### Đợt 07 · aa64bd3ea · Đổi bàn trong ca

- 20270130000048_assistant_tour_pt_sessions.sql thay trường session bằng sessions trên từng phiếu. Cần dùng đúng phiên bản giao diện tương ứng. Hoàn tác đã khôi phục định nghĩa RPC 047. Tổng lấy nguyên số tiền từng phiếu khi các khoảng được trả đều có phân công hợp lệ trong cùng ca, tất cả phân công thuộc cùng giải. Giữ riêng với sổ chi. Chưa tính phiếu nhiều ca, lương tháng hay biên đóng góp.
- PG17, schema lưu cục bộ và hai CLB TEST. Một phiếu giả 71.000 đồng, hai bàn với 30 và 25 phút, nghỉ 5 phút. Kiểm tra đủ hai mã phiên, một phiếu. Loại giờ tính cả khoảng nghỉ, giờ trùng, thiếu dữ liệu, ca sửa phân công và ca có thêm giải khác trong khoảng nghỉ. Chủ CLB khác và thu ngân bị từ chối. Auth và Telegram giả lập, PostgREST 14.1 và Chromium 390/820/1440 px. Chưa thử thiết bị thật, UAT hoặc production.
- Vitest OwnerSupportDay 235/235, tsc tsconfig.assistant-owner.json, thứ tự SQL 2/2, Vite 1798621138257 không source map hay thống kê nén. Nghiệp vụ gốc đã kiểm vẫn chạy sau 205 migration khi khóa 69 bảng AI.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-aa64bd3ea.sha256 gồm build, log multi-route-20261230160038.log, multi-off-20261230155956.log và ảnh vp-owner-route-TlAhCR/fees-*.png. SHA-256 chỉ mục 5AB3CEABD1F0C483DEE1C53A2AE5F582AED87F968F1B6BC77435520B1E0F14CB.

### Đợt 07 · c48700e9b · Phiếu gộp nhiều ca

- 20270130000049_assistant_tour_pt_shifts.sql giữ hợp đồng 048. Xét mọi ca theo mã chấm công trong phiếu. Chỉ ghi nhận cả phiếu khi tất cả đều phục vụ cùng một giải, cùng dealer, trong kỳ và có đủ phân công bao phủ giờ trả. Mã phiên lặp giữa hai ca chỉ liệt kê một lần. Không tính lại lương hay cộng chung với sổ chi. Chưa có căn cứ phân bổ ca nhiều giải, phiếu xuyên kỳ và lương tháng.
- PG17 cô lập, hai CLB TEST, PostgREST 14.1, Auth và Telegram mô phỏng. Phiếu giả 71.000 đồng có ba đoạn giờ không theo thứ tự, hai ca và hai phiên. Kiểm tra thiếu ca, nhầm ca, sai giờ, trùng đoạn, phục vụ giải khác và điều chỉnh ca thứ hai. Kiểm quyền chủ khác, thu ngân và từ chối revision sai. Chromium 390/820/1440 px với build 1798621138257 của aa64bd3ea vì không đổi giao diện. Thứ tự SQL 2/2, hoàn tác khôi phục RPC 048. Sau 206 migration, khóa 69 bảng AI và kiểm tra lại nghiệp vụ gốc. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c48700e9b.sha256 gồm chỉ mục build trước, log shifts-route-20261230160437.log, shifts-off-20261230160640.log và ảnh vp-owner-route-FZ8MsW/fees-*.png. SHA-256 chỉ mục 3D155D85F216E0DB63B95AC555CFC81363CD4E1E81C6D12914D43F423CF2B90C.

### Đợt 07 · ac81c9ad5 · Nguồn payout theo phiên bản Digest V2

- 20270130000050_assistant_payout_sources.sql lưu riêng payout_sources cùng lúc tính Digest V2. Chỉ chủ CLB đang bật V2 đọc được các dòng khớp mã bản tin và tổng payout. Đối chiếu nguồn → Xem payout theo giải. Hiển thị mã bản chia thưởng hoặc mã sự kiện và biên nhận chốt GLOBAL, gồm khoản bù quỹ ghi nhận khi chốt. Không suy ra chi phí thực trả, biên đóng góp hoặc phần AI tạo. Không dựng lại bản cũ. Hoàn tác khôi phục hai hàm cũ, gỡ hàm mới và giữ cột bằng chứng.
- PG17 cục bộ, hai CLB TEST. Giải thường còn 400.000 đồng, thêm bản chốt nhiều ngày giả còn 750.000 đồng có 50.000 đồng bù quỹ, tổng 1.150.000 đồng. Bản thứ ba lệch một đồng gây lỗi gốc 23514 multi_day_payout_correction_unreconciled. Payout chưa xác minh, lương 450.000 đồng vẫn có và nguồn bản hai không đổi. Không chạy chốt hoặc chi thưởng thật. Kiểm quyền đọc và tắt V2. PostgREST 14.1, Chromium 390/820/1440 px kiểm giải thường, chủ khác bị từ chối. Auth và Telegram giả lập. Chưa UAT hoặc production.
- Đã sửa lỗi kết thúc hàm và chuyển số nguyên có đuôi .00 sau kiểm tra phần lẻ. Thứ tự SQL 2/2, Vitest OwnerSupportDay 241/241, tsc tsconfig.assistant-owner.json, Vite 1798621831397 không source map hay thống kê nén. Tắt AI sau 207 migration, khóa 69 bảng và kiểm luồng gốc.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ac81c9ad5.sha256 gồm build, log cuối paytrace-route-20261230161323.log, paytrace-off-20261230161516.log và ảnh vp-owner-route-4l6gA4/sources-*.png. SHA-256 chỉ mục 76EBE8B8F3CBA6E2CF5C6CF30078734FE5C242264808D43CBDAB08629CFA2EDC.

### Đợt 07 · bf42984a0 · Lương dealer chờ chi theo kỳ

- 20270130000051_assistant_payroll_sources.sql lưu payroll_sources cùng lúc tính Digest V2. Đối chiếu nguồn → Xem lương dealer theo kỳ. Chủ CLB đọc đúng bản tin, khoảng ngày, trạng thái kỳ, số chờ chi và mã chứng từ nếu có. Không trả tên hay mức lương từng người. Không gán khoản này cho từng giải. Không dựng lại nguồn các bản cũ. Hoàn tác khôi phục hai hàm, gỡ hàm mới và giữ cột bằng chứng.
- PG17 cục bộ với dữ liệu giả hai CLB. Kỳ đã trình 100.000 đồng và kỳ đã lập chứng từ 450.000 đồng. Lệch một đồng trên chứng từ thì không đưa tổng một phần. Kiểm riêng cùng chứng từ trước và sau trạng thái đã trả, bản đầu vẫn 450.000 đồng, bản hai còn 0. Từ chối thu ngân, chủ khác và ngừng trả nguồn khi tắt V2. Không thực hiện chi lương thật.
- Thứ tự SQL 2/2, Vitest OwnerSupportDay 250/250, tsc tsconfig.assistant-owner.json, Vite 1798622323523 không source map hay thống kê nén. PostgREST 14.1 và Chromium 390/820/1440 px. Auth và Telegram mô phỏng. Sau 208 migration khóa 69 bảng AI, kiểm luồng gốc. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-bf42984a0.sha256 gồm build, log wagetrace-route-20261230161949.log, wagetrace-off-20261230162206.log và ảnh vp-owner-route-L9Lhe9/sources-*.png. SHA-256 chỉ mục C246BE6FA2DD2B813E774BCFBD012986169A9E26362833806405873E25198F70.

### Đợt 07 · 6dccb35f4 · Chứng từ vận hành theo bản Digest V2

- 20270130000052_assistant_operating_sources.sql lưu nguồn cùng truy vấn tính bảy chỉ số. Đối chiếu nguồn → Xem đăng ký, chấm công và F&B. Mã đăng ký, lượt chơi và bút toán theo giải bắt đầu trong ngày. Chỉ dùng bút toán thu đúng giải và CLB cho phí. Nhóm khách và hồ sơ theo vai trò, giữ mã ca, không chuyển tên hoặc mã người. F&B tách thu và hủy theo ngày phát sinh. Không dựng lại bản cũ. Hoàn tác khôi phục hai hàm, gỡ hàm mới, giữ cột bằng chứng.
- PG17 cô lập, hai CLB TEST. Đăng ký mới và re-entry gốc cùng một khách, hai lượt. Phép thử khác trên ngày có ba chứng từ lịch sử giả, hai khách đăng ký, một khách đã đến, một lượt chơi, 36.000 đồng rake và 15.000 phí dịch vụ. Đối chiếu riêng hai đơn bot và một đơn thủ công. Hai ca của một dealer. Kiểm F&B thu 45.000 và hủy 70.000, bản sau âm 25.000, bản trước thiếu nguồn. Chặn chủ khác, tắt V2. Không phát sinh giao dịch thật.
- Thứ tự SQL 2/2, Vitest OwnerSupportDay 259/259, tsc tsconfig.assistant-owner.json, Vite 1798622737111 không source map hay thống kê nén, cảnh báo bundle lớn. PostgREST 14.1 và Chromium 390/820/1440 px kiểm ngày trống và ngày có đăng ký. Ảnh 390 px có thông báo đăng nhập tạm thời che một phần mô tả. Auth và Telegram mô phỏng. Sau 209 migration khóa 69 bảng AI, kiểm luồng gốc. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-6dccb35f4.sha256 gồm build, log cuối optrace-route-20261230162907.log, optrace-off-20261230163113.log và ảnh vp-owner-route-e5oiUc/operating-*.png. SHA-256 chỉ mục D06134A01FA82B0FAF64C055D7A6DFADE191027DF6B82592EE23259A6BFA5DBC.

### Đợt 07 · 2419732b8 · Đối chiếu phí theo ngày giải bắt đầu

- 20270130000053_assistant_finance_match.sql dùng floor_private.tour_revenue_live_source_v1 cùng nguồn phí với Tài chính & Đối soát. Lưu cùng bản Digest V2. Chỉ tách phần phí qua bot khi khớp lượt, rake, phí dịch vụ, chứng từ Cashier và xác nhận hợp lệ. Đăng ký theo ngày giải bắt đầu có thể khác nhóm đơn tạo trong ngày. Không cộng hai nhóm. Chưa trừ chi phí hoặc tính biên đóng góp. Bản lịch sử không có nguồn này giữ nguyên. Hoàn tác khôi phục hàm 052.
- PG17 hai CLB TEST. Phát hiện xác nhận tạo sau mốc đọc khi đặt và đọc cùng câu lệnh, tách phép thử để kiểm cả trước và sau mốc. Đã kiểm báo giá re-entry sai và trường hợp thêm một khách đã thu chờ ghế. Khi khớp, ba đăng ký ghi 36.000 đồng rake và 15.000 phí dịch vụ, gồm hai đơn qua bot 24.000 và 10.000. Kiểm riêng mã đăng ký, loại đơn thủ công. PostgREST 14.1, Chromium 390/820/1440 px, chờ thông báo đăng nhập biến mất trước khi lưu ảnh. Auth và Telegram mô phỏng. Chưa UAT hay production.
- Thứ tự SQL 2/2, Vitest OwnerSupportDay 266/266, tsc tsconfig.assistant-owner.json, Vite 1798623334063 không source map hay thống kê nén. Sau 210 migration khóa 69 bảng AI và kiểm nghiệp vụ gốc.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-2419732b8.sha256 gồm build, log cuối finmatch-route-20261230163750.log, finmatch-off-20261230163952.log và ảnh vp-owner-route-PbtbzO/operating-*.png. SHA-256 chỉ mục 3F2B19C555982A5D8E1315A2FEACA9E24A4A6173342EB2C1194102B714CEF142.

### VP-AI-07 · Tóm tắt đầu ngày · 5540b8d48

Owner xem số tài khoản nhận phản hồi, đơn, yêu cầu giải quyết có xác nhận, phần còn mở phía AI và nhân viên, nhóm thu đủ chờ ghế toàn CLB. Mở nguồn ngay cả khi tỷ lệ là 0/12. Thời gian chỉ tính từ chứng từ cùng phiên bản. Mẫu giả chỉ có số đo cho 1/10 phiếu nên chưa ước tính tổng. Phần tài chính dẫn tới đối chiếu, chưa chốt biên đóng góp.

- Vitest OwnerSupportDay 270/270, tsc tsconfig.assistant-owner.json và Vite 1798624370507 đạt. Không còn cảnh báo trùng khóa.
- PostgreSQL 17, PostgREST 14.1 và trình duyệt cục bộ 390/820/1440 px qua --archived-owner-http, Auth và Telegram mô phỏng. Đúng 14 tài khoản, 12 yêu cầu chuyển người, tồn 3 phiếu, truy 2 đơn ngày khác. PostgREST lần đầu thoát 3 trước kiểm HTTP, chạy lại cô lập đạt. Kế thừa kiểm tắt AI 2419732b8 vì không đổi DB. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm keybrief-route-20261230165426.log, vp-owner-route-BQtefh/morning-390.png và evidence-5540b8d48.sha256 (4163 tệp, SHA-256 chỉ mục A3B7A2CDE39BF62FE1DB0FA12FADC1E9065A7B866DD1ABD5D3E01283458B6CEB).

### VP-AI-07 · Đối chiếu khoản chi và lương PT · 18ecb620f

Sổ chi trong ngày của giải có đăng ký qua bot nhóm chứng từ gốc đã trả cùng số tiền với phiếu lương PT, kèm điều chỉnh trực tiếp trong ngày. Dữ liệu tra cứu theo thời điểm mở sổ. Hai nguồn chưa có khóa chung, không tự ghép cặp, bù trừ hay tính biên đóng góp. Chưa phát hiện khoản chia nhỏ, khác ngày hoặc chỉ khớp sau điều chỉnh.

- Ca mới thất bại trước khi thêm giao diện, sau đó Vitest OwnerSupportDay 271/271, tsc tsconfig.assistant-owner.json và Vite 1798624837721 đạt. Có trường hợp hai chứng từ và hai phiếu lương cùng số tiền, điều chỉnh âm, khoản chưa trả và tải lại.
- PostgreSQL 17 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng. --archived-owner-http kiểm 390/820/1440 px, 96.000 ₫ đã trả gồm khoản bổ sung 71.000 ₫, 12.000 ₫ chưa trả, phiếu lương riêng 71.000 ₫ qua hai phiên bàn. Xác minh mã, không tràn ngang và CLB khác bị từ chối. Chỉ đổi giao diện và fixture, kế thừa AI-off 2419732b8. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm overlap-route-20261230170129.log, vp-owner-route-cc0qxH/expense-review-390.png và evidence-18ecb620f.sha256 (1063 tệp, SHA-256 chỉ mục DF8BC85B9DF01799FBDBED0422EC5D2D65E8931EF15EBAC487F10FE326EC9895).

### VP-AI-07 · Đăng ký và re-entry khác ngày · 6905aa183

Giao diện so mã đăng ký bot trong ngày với nhóm phí theo ngày bắt đầu giải khi nguồn CRM và V2 cùng CLB, ngày, revision, múi giờ và thời điểm đọc. Tách mã chỉ có ở từng nguồn, không suy diễn nguyên nhân từ chênh lệch. Thiếu liên kết giải thì không hiển thị tỷ lệ.

- Hai ca mới đỏ trước sửa, sau sửa Vitest OwnerSupportDay 273/273, tsc tsconfig.assistant-owner.json và Vite 1798625244214 đạt. Có kiểm hai nhóm cùng số lượng nhưng khác mã.
- --archived-owner-http với PostgreSQL 17 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng, lịch sử TEST giả. 390/820/1440 px khớp 2/3 mã. Đơn bot ngày gồm đăng ký mới và re-entry (rake 24.000 ₫). Nhóm phí bot thêm lượt đầu hôm trước (36.000 ₫). Chốt đăng ký mọi kênh gồm cả lượt thủ công, 4 lượt của 3 khách (48.000 ₫). Chốt lặp không đổi bản ghi và CLB khác bị từ chối. Chưa kiểm chốt kết quả cuối giải nhiều ngày. Kế thừa AI-off 2419732b8 do không đổi DB, chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm multiday-route-20261230170814.log, vp-owner-route-YBAfym/multiday-390.png và evidence-6905aa183.sha256 (1066 tệp, SHA-256 chỉ mục 1973F21A98ED3DCF6B79DF51E626F65EAEC9156A9C7DBF7A7C104A9A76F809DA).

### VP-AI-07 · Payout cá nhân trước bản chốt toàn giải · a103b24c5

Migration chờ duyệt 20270130000054_assistant_individual_payout.sql và ROLLBACK tương ứng. Hàm đọc kiểm tra sự kiện, giải cuối, lượt thi đấu, ghế lịch sử, kết quả và biên nhận trước khi dùng nghĩa vụ INDIVIDUAL từ sổ kế toán. Sau chốt chỉ đọc GLOBAL. Không thay đổi đường chi, Edge hay cờ.

- Kiểm kê và SHA-256 SQL 2/2. Hai ca giao diện mới đỏ trước sửa, sau đó Vitest OwnerSupportDay 279/279, tsc tsconfig.assistant-owner.json và Vite 1798625744605 đạt. Nhánh có biên nhận đã chi mới kiểm ở mức giao diện.
- PostgreSQL 17 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng. Dữ liệu lịch sử TEST giả cho 400.000 ₫ thường và 250.000 ₫ cá nhân, hiển thị tổng 650.000 ₫ trên 390/820/1440 px. Cùng mã tham gia có trong GLOBAL giả 750.000 ₫, tổng thành 1.150.000 ₫. Kiểm đọc lặp, không trả mã khách và hoàn tác về định nghĩa cũ. Chưa chạy chốt giải cuối hay chi trả thật. AI-off đạt sau 211 migration với 69 bảng bị khóa. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm individual-route-20261230171650.log, individual-off-20261230171339.log, vp-owner-route-JolsoS/individual-390.png và evidence-a103b24c5.sha256 (1070 tệp, SHA-256 chỉ mục 3A5832019FCBE0DF96A0A026D0D3CFEFA2C56AD9A9B825BA8FB9FD5836C0A695).

### VP-AI-07 · Chốt kết quả hai flight và đối chiếu chi thưởng · e26f2c5b6

Chạy node tests/assistant/run-local.mjs --archived-final-payout trên PostgreSQL 17 cục bộ với catalog lưu trữ và 211 migration. Hai khách TEST, một đăng ký ứng dụng và một qua bot. Dựng sự kiện, luật, bảng thưởng và số chip ban đầu bằng fixture. Dùng RPC gốc đóng flight, niêm phong, khóa danh sách, xếp chỗ, loại người chơi, đóng bàn, đóng giải và chốt nghĩa vụ. Thử lại chốt giữ một biên nhận, người chơi không lấy được biên nhận Owner. Chốt không tự chi.

- Mô phỏng ghi chi tiền mặt bằng RPC Cashier trên DB dùng một lần. Hạng nhì 70.000 ₫, hạng nhất 130.000 ₫. Digest V2 và chứng từ theo ba revision lần lượt còn 200.000, 130.000 và 0 ₫. Kiểm lại số cũ sau khi ghi chi, gửi lại yêu cầu, đổi phương thức, hai kết nối đồng thời cùng và khác mã yêu cầu. Tổng hai bản ghi là 200.000 ₫. Chưa kiểm chi cá nhân trước GLOBAL. Không chuyển tiền, không UAT hay production.
- --staff-food-http đạt lại luồng một và hai flight, SELECT_LARGEST, SUM_STACKS, kiểm đổi ghế và đóng flight đồng thời. Node dùng đường dẫn ES module của Playwright và esbuild có sẵn qua registerHooks cục bộ. Không đổi phụ thuộc. Chỉ sửa bộ kiểm thử nên kế thừa AI-off a103b24c5.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm final-native-20261230172736.log, final-regression-20261230172943.log và evidence-e26f2c5b6.sha256 (14 tệp gồm cả log phát triển, SHA-256 chỉ mục 485861C96F1ADDA13395FE324BA55AA888391D58B584ED9BE94377138C5A22C0).

### VP-AI-07 · Thưởng cá nhân trước khi chốt toàn giải · 4b220f9bb

PostgreSQL 17 cô lập, catalog lưu trữ, dữ liệu TEST hai flight. Chạy node tests/assistant/run-local.mjs với --archived-final-payout và --archived-early-race. Gọi RPC gốc chốt hạng nhì, ghi chi mô phỏng rồi chốt toàn giải. Ba bản Digest V2 còn phải chi lần lượt 70.000, 0 và 130.000 ₫. Kiểm lại bản cũ, quyền người chơi, gửi lại sau GLOBAL, xác nhận cũ, đổi phương thức và hai kết nối khác mã yêu cầu chỉ ghi một lần. Không chuyển tiền thật.

- V2 ghi rõ thưởng đã chốt chưa chi và tách nguồn. Giữ V1. Hai bộ Vitest đạt 283/283, tsc tsconfig.assistant-owner.json và Vite đạt. --archived-owner-http dùng PostgREST 14.1 và Telegram mô phỏng, bộ dữ liệu riêng gồm 250.000 ₫ cá nhân và 400.000 ₫ thường. Kiểm tra cuộn và mở biên nhận ở 390, 820 và 1440 px. Kế thừa AI-off a103b24c5 vì không đổi server. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm early-native-20261230173440.log, early-race-20261230173508.log, earlyview-route-20261230174014.log, vp-owner-route-RNyRLG/, vp-earlyview-20261230173714/ và evidence-4b220f9bb.sha256 (1.124 tệp kể cả log phát triển, SHA-256 chỉ mục F0F5D70010AD76B247D0AEA9B1096B603A6576AA8D94C8971AA985ED75557F1D).

### VP-AI-07 · So sổ chi sau điều chỉnh với phiếu lương dealer · 99ebc6b60

Owner xem chứng từ của cùng giải trong ngày. Giữ số gốc và xét thêm số sau điều chỉnh đã trả kể cả điều chỉnh nhiều cấp. Khoản chưa trả vẫn hiển thị riêng. Không suy ra số gốc từ điều chỉnh thiếu chứng từ trong ngày. Hai nguồn chưa có mã thanh toán chung nên chỉ gợi ý đối chiếu, không cộng gộp, loại chi hay phân bổ lương tháng.

- Ca mới thất bại trước sửa rồi OwnerSupportDay đạt 280/280, tsc tsconfig.assistant-owner.json và Vite 1798627629512 đạt. node tests/assistant/run-local.mjs --archived-owner-http với PostgreSQL 17, PostgREST 14.1, Telegram mô phỏng và hai CLB TEST. Ở 390, 820, 1440 px, chứng từ 76.000 ₫ giảm 5.000 ₫ và chứng từ 71.000 ₫ cùng khớp một phiếu 71.000 ₫. Giữ sổ đã trả 142.000 ₫ và chưa trả 12.000 ₫, từ chối CLB khác. Kế thừa AI-off a103b24c5 vì không đổi server. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm adj-green.log, adj-ts.log, adj-build-20261230174709.log, adj-http-20261230174806.log, vp-owner-route-1ejblx/, vp-adj-20261230174709/ và evidence-99ebc6b60.sha256 (1.073 tệp kể cả log phát triển, SHA-256 chỉ mục D963934B51A26AB7783787E55C7D030DF177C23F0BDE1CBAE0C106AF7882D546).

### VP-AI-07 · Doanh thu F&B theo nguồn trong bản tin sáng · 89c31e981

20270130000055_assistant_owner_food_revenue.sql và rollback chờ duyệt CRITICAL cùng bot nội bộ. Chỉ đọc hai nhóm từ đúng CLB, ngày và revision sau khi nhận quyền gửi. Không trả mã chứng từ cho Telegram. Kiểm lại tổng thu, giảm trừ, hủy đơn thu kỳ trước, nguồn chuyển nhân viên và trùng mã. Thiếu một nhóm, có đơn cần xem lại hoặc sai bằng chứng thì không công bố cả cặp. Doanh thu theo nguồn tạo đơn chưa chứng minh mức tăng do AI, lợi nhuận hay hoàn tiền. Dừng và đợi xử lý xong các lượt gửi trước hoàn tác.

- Deno ownerRuntime_test.ts từ 1 ca đỏ đến 66/66. Node release-order.test.mjs 2/2, kiểm phiên bản và SHA-256 cục bộ. PostgreSQL 17, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-reminder kiểm quyền, gửi lặp, khôi phục, rollback. --archived-off kiểm nghiệp vụ gốc khi khóa 69 bảng AI sau 212 migration. --archived-owner-http xác nhận hai số 0 từ DB đến tin mô phỏng, mở đúng revision, chặn CLB khác và hoàn tác giữ bằng chứng. Dùng lại bản web vp-adj-20261230174709 vì không đổi giao diện.
- --food-ledger-http kiểm thu và hủy qua RPC gốc trên DB TEST. Hai kỳ giả liên tiếp của đơn bot lần lượt 15.000 và −15.000 ₫. Đơn nhân viên được AI hỗ trợ thu 30.000 ₫ rồi hủy cùng kỳ còn 0 ₫. Đối chiếu hàm SQL với biên nhận trên web ở 390, 820, 1440 px. Hai lần đầu lỗi nạp module trước ca trình duyệt, lần đạt dùng registerHooks cục bộ trỏ Playwright index.mjs và esbuild có sẵn. Chưa gửi Telegram thật, chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm meal-green.log, meal-order.log, meal-reminder-20261230175352.log, meal-off-20261230175437.log, meal-food-ledger-http-20261230175618.log, meal-owner-20261230175653.log, vp-ai-00-wbUpDt/, vp-owner-route-GC7k2O/ và evidence-89c31e981.sha256 (65 tệp kể cả log phát triển, SHA-256 chỉ mục 0C913F7A3B7F63F9A1B1399934DCD663C09E057A8C21E8E50911CF1615518C7B).

### VP-AI-07 · Phí qua bot theo ngày bắt đầu giải · 1fbcbf3ee

Web Owner V2 dùng nguồn đã đối chiếu của cùng revision. Chỉ hiện tổng khi mọi giải trong nguồn đều đủ căn cứ tách phí. Khách tính một lần qua các giải và re-entry, chỉ tính đến khi có bằng chứng trên lượt do bot tạo. Mở mã đăng ký và bút toán theo số thứ tự khách trong nguồn chung. Phí tạm tính là một phần của tổng mọi kênh, chưa trừ chi phí. Không suy ra lợi nhuận hay mức tăng do AI.

- Ba ca đỏ trước sửa và một ca từ chối sai giải đã có hiệu lực. Sau sửa OwnerSupportDay 284/284, tsc tsconfig.assistant-owner.json và Vite 1798628575091 đạt. Kiểm nhiều giải, nguồn một phần, thủ công, sai giải. Kế thừa AI-off 89c31e981 vì không đổi server.
- --archived-owner-http với PostgreSQL 17, PostgREST 14.1, Auth và Telegram mô phỏng. Dữ liệu TEST có 4 lượt, 3 lượt qua bot gồm một lượt ngày trước và một re-entry. Hai khách qua bot, một khách đã đến. Rake 36.000 ₫ và phí dịch vụ 15.000 ₫ trong tổng 48.000 ₫ và 20.000 ₫. Mở ba bút toán, loại lượt thủ công và từ chối CLB khác ở 390, 820, 1440 px. Chưa UAT, chưa thiết bị thật hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm botfee-green.log, botfee-ts.log, botfee-build-20261230180253.log, botfee-http-20261230180358.log, vp-owner-route-ZtH92a/, vp-botfee-20261230180253/ và evidence-1fbcbf3ee.sha256 (1.075 tệp gồm log phát triển, SHA-256 chỉ mục 191D427A2E970BA79C44E0CDB454B3EC2AD56C681170158C6EF0E4046BFBF892).

### VP-AI-07 · Khách qua bot theo kỳ giải trong bản tin nội bộ · d92cb57f1

20270130000056_assistant_owner_tour_cohort.sql và rollback chờ duyệt CRITICAL cùng bot nội bộ. Chỉ đọc nguồn lưu cùng CLB, ngày, khung giờ và revision với CRM và Digest V2. Kiểm phí từng giải và tổng ngày, số khách, lượt đến, mã thanh toán và lượt vào giải. Nhóm mới chỉ mang ba số đếm hoặc cảnh báo. Không đưa mã hay số tiền đăng ký ra tin. Cờ digest_v2_enabled được đọc lúc nhận việc gửi. Không thêm nhóm cho V1. Dừng và chờ hết lượt gửi trước hoàn tác.

- Deno ownerRuntime_test.ts từ 1 ca đỏ đến 67/67. Node release-order.test.mjs 2/2. PostgreSQL 17, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-reminder kiểm một đơn đặt từ hôm trước, không có đơn bot mới, tắt V2 sau tạo trước nhận gửi, không nhận trùng và rollback. --archived-off đạt sau 213 migration với 69 bảng AI bị khóa.
- --archived-owner-http kiểm hai giải, trùng chứng từ, sai nguồn, khách đã đến bằng lượt thủ công, re-entry qua RPC gốc và nhóm chờ ghế. Tin mô phỏng qua PostgREST kiểm nhóm rỗng có đủ nguồn. Bản lưu TEST ngày trước đối chiếu 2 khách, 3 đăng ký, 1 khách đến với web 390, 820, 1440 px trên bản vp-botfee-20261230180253. Hoàn tác giữ chứng từ. Chưa UAT, Telegram thật hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm cohort-green.log, cohort-order.log, cohort-http-20261230180952.log, cohort-reminder-20261230181207.log, cohort-off-20261230181253.log, vp-owner-route-Somslm/ và evidence-d92cb57f1.sha256 (57 tệp gồm log phát triển, SHA-256 chỉ mục 06D7040E676F8E956F8C51E0B58E2FDCE52D5C1C6BC9A7D44F245FB8D3D23C12).

### VP-AI-07 · Kiểm lại cờ V2 trước gửi · 1601a39c4

20270130000057_assistant_owner_delivery_scope.sql và rollback chờ duyệt CRITICAL. Máy chủ ghi includes_digest_v2 theo nội dung đã nhận trong cùng giao dịch. Khi duyệt gửi, vẫn kiểm quyền, kênh, liên kết, kỳ và revision như cũ, đồng thời kiểm digest_v2_enabled nếu có tourCohort. Không tự gửi lại. Lượt cũ thiếu dấu phạm vi không được duyệt tiếp. Dừng và đợi hết lượt xử lý trước áp dụng hoặc hoàn tác. Giữ cột bằng chứng khi rollback. Thay đổi sau lần duyệt cuối không thu hồi được tin đang gửi.

- PostgreSQL 17 cô lập tái hiện lỗi với guard-reminder-20261230182010.log. Một lần PostgREST thoát mã 3 trước khi thử HTTP. Lần đạt guard-reminder-20261230182213.log kiểm V2 tắt trước nhận và sau nhận, V1 vẫn gửi khi phù hợp, lượt dừng có trạng thái unknown và không có mã tin, quyền gọi, chống gửi lại, phục hồi và rollback. Node release-order.test.mjs 2/2. --archived-off đạt sau 214 migration với 69 bảng AI bị khóa.
- --archived-owner-http qua PostgREST 14.1, Auth và Telegram mô phỏng. Kiểm biên nhận V2 đã nhận, 390, 820, 1440 px dùng bản vp-botfee-20261230180253, hoàn tác giữ bằng chứng và khôi phục hai hàm. Không đổi mã bot, kế thừa 67 ca Deno của d92cb57f1. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm guard-order.log, guard-off-20261230182304.log, guard-http-20261230182336.log, vp-owner-route-vqUwJS/ và evidence-1601a39c4.sha256 (57 tệp gồm log phát triển, SHA-256 chỉ mục 4775256FFE809AA25A19A0F5C011F90BE3A6DF0B0BF9D5F24DA3E02E1C149D43).

### VP-AI-01 · Hội thoại sáu ngôn ngữ qua webhook · 3299dbbe0

node tests/assistant/run-local.mjs --conversation-http với PostgreSQL 17 cô lập, PostgREST 14.1 loopback, grammY thật và Telegram mô phỏng. Dữ liệu giả hai CLB, tri thức đăng qua RPC với quyền chủ CLB. Mỗi nhóm 30 mã trong T001–T180 kiểm 12 mã đầu. Tách thời gian thi đấu và chuyến bay, hỏi nhiều ý, giá theo giải, rút bài, đổi phiên bản và chọn tên trùng. Đổi CLB dùng cùng mã chat với bot khác. Đổi ngôn ngữ giữ cùng chat. Gửi lại từng update và kiểm không thêm phản hồi.

- 72 kết quả và 54 tin tạo ngữ cảnh. Kiểm trạng thái, nguồn và phiên bản từng lượt trong DB. 60 mã trước chỉ có ca hàm trả lời, 12 mã từng có --topic-http. Giữ các bằng chứng cũ. Deno conversation_test.ts đạt 78/78 sau khi tách câu hỏi dùng chung. Không đổi bot production. Chưa UAT, chưa dùng kênh thật.
- node tests/assistant/acceptance-evidence.mjs với thư mục bằng chứng và CSV đầu ra mới đối chiếu đủ 500 mã, 72 dòng bổ sung theo mã và ngôn ngữ. UAT vẫn chưa xác minh 500/500. Đã xem sổ chi tiết trước test. Tra lookup-live VP-AI-07 trước khi chuyển sang hội thoại, tra bổ sung VP-AI-01 sau lần chạy, cả hai không có tham chiếu.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm dialog-20261230182920.log, dialog-unit.log, dialog-matrix-20261230183249.csv và log đầu bị trùng mã bài thử. evidence-3299dbbe0.sha256 gồm 4 tệp, SHA-256 chỉ mục CE6EA9F9061007E28B51FEF9B575995556196D147B07F4954093B16CFBE0E740.

### VP-AI-01 · Lịch giải qua webhook · 49214cd54

Sau khi tra VP-AI-01 và đối chiếu sổ, bổ sung kiểm thử tích hợp cho mã thứ 13–18 của mỗi nhóm ngôn ngữ T001–T180. Không đổi logic production.

- node tests/assistant/run-local.mjs --calendar-http đạt 36/36 với PostgreSQL 17 cô lập, schema thử rút gọn, RPC lịch 115, PostgREST 14.1 loopback, grammY và Telegram mô phỏng. Hai CLB giả, giờ CLB lấy từ thiết lập TEST. Kiểm giải 23:59 và 00:00, thứ tự, loại bài giá, giải đã qua, múi giờ không hợp lệ và lịch khác CLB. Đối chiếu gửi lại, chat, ngôn ngữ, biên nhận, nguồn, phiên bản, ngày tương đối và đề nghị hỗ trợ chưa tạo phiếu. Không chờ đồng hồ thật qua nửa đêm.
- calendar_test.ts đạt 42/42 sau khi tách câu hỏi dùng chung, gồm kiểm đổi ngày bằng thời điểm giả lập. acceptance-evidence.mjs xác minh tham chiếu 500 mã, 108 mã có dòng webhook riêng. Không cộng thêm mã nghiệm thu. Chưa UAT hoặc phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm calmatrix-20261230183650.log, calmatrix-unit.log, calmatrix-index-20261230183800.csv. SHA-256 của evidence-49214cd54.sha256 là 2EE6969DD70A85D9682613B8D7AFAF7F7BA14B9F042511601B53433948CAD8FD.

### VP-AI-01 · Đồng ý chuyển nhân viên và tra dịch vụ · afad1c3c5

Tra VP-AI-01 và kiểm sổ trước khi bổ sung lớp tích hợp cho mã thứ 19–30 trong từng nhóm ngôn ngữ T001–T180. Dùng PostgreSQL 17 cô lập với schema TEST rút gọn, PostgREST 14.1 loopback, createServerWebhook, createReplyWorker và grammY với Telegram mô phỏng. Không đổi logic production.

- node tests/assistant/run-local.mjs --service-http đạt 72/72. Gửi lại từng update, đối chiếu DB cho 108 biên nhận gồm 36 lời đề nghị ban đầu. Đúng 12 phiếu chờ gắn tin gốc. 12 từ chối, 6 câu nghi vấn và 6 câu có điều kiện không tạo phiếu. Kiểm nội quy, phòng, menu, câu hỏi kết hợp và nguồn trùng. Bộ thử giới hạn RPC của webhook, không thực hiện đặt dịch vụ thật.
- Sáu ca rút bài dùng bản đọc giá phòng từ PostgreSQL lưu trước khi chủ CLB TEST rút qua RPC. Mô phỏng lần chọn đầu bằng bản lưu, đọc lại qua PostgREST trước khi xếp hàng. Không còn nguồn giá, bot đề nghị gặp nhân viên. Chưa thử đồng thời trên kênh thật.
- Deno services_test.ts và support_test.ts đạt 84/84, test --no-run --cached-only --frozen localTopicSwitch.ts đạt. acceptance-evidence.mjs xác minh tham chiếu 500 mã, đủ 180 dòng webhook riêng T001–T180. Chưa UAT 500/500, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm svcflow-20261230184218.log, svcflow-unit.log, svcflow-types.log, svcflow-index-20261230184420.csv. Giữ svcflow-20261230184044.log của lần đầu dừng T023 do bộ thử thiếu quyền gọi đọc ngữ cảnh và svcflow-check.log khi deno check không hỗ trợ --cached-only. SHA-256 của evidence-afad1c3c5.sha256 gồm 6 tệp là 0F9ABAA12E7FEB4E22825A56B8B74D233D7845EC260B558D12573021BB17623A.

### VP-AI-07 · Đối chiếu lương khi chia hoặc gộp chứng từ · 28cbfa827

Sổ chi theo giải trên màn Owner so toàn bộ khoản bổ sung lương đã trả trong ngày sau điều chỉnh với tổng lương dealer PT đủ căn cứ của cùng giải. Một bên cần có nhiều chứng từ gốc hoặc phiếu lương. Khi bằng nhau, hiển thị mã, thời gian và số từng khoản. Không suy ra khoản trùng, không thay đổi tổng, không ghép tập con hoặc khác ngày. Chưa phân bổ lương tháng hay tính biên đóng góp. Không thay đổi DB, Edge, cờ hoặc kênh gửi.

- Sau tra VP-AI-07 và sổ cũ, 3 ca mới thất bại trước sửa. Sau sửa OwnerSupportDay đạt 290/290, gồm cả chênh một đồng, thiếu chứng từ gốc và gốc chưa trả. tsc tsconfig.assistant-owner.json đạt sau sửa khai báo kiểu dữ liệu thử, Vite 1798631285383 đạt. Kế thừa bằng chứng tắt AI 1601a39c4 do không đổi đường chạy server.
- node tests/assistant/run-local.mjs --archived-owner-http với PostgreSQL 17, PostgREST 14.1 cô lập, dữ liệu TEST hai CLB, Telegram mô phỏng. Đã cập nhật kiểm tra số chứng từ thiết lập từ 6 lên 8 sau lần chạy đầu. Màn 390, 820 và 1440 px đối chiếu 41.000 ₫ và 30.000 ₫ với một phiếu 71.000 ₫. Giữ 6 chứng từ của giải, đã trả 213.000 ₫ và chưa trả 12.000 ₫. Kiểm nguồn riêng, điều chỉnh, biên ngày và từ chối khác CLB. Chưa UAT thiết bị thật hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm split-green.log, split-types.log, split-http-20261230185005.log, vp-owner-route-ohOhtJ/expense-batch-390.png và vp-split-20261230184804/. Chỉ mục evidence-28cbfa827.sha256 gồm 1.080 tệp kể cả log phát triển, SHA-256 DAEF35E83FFF2D230156319CA02299C0C593233E23486619E1D7A4892EAB38DE.

### VP-AI-07 · Chi phí yêu cầu có lượt hỏi tiếp · 475a55283

Màn Owner dùng intakeUsage và directTurns trong cùng bản CSKH. Tính cả lượt liên kết trực tiếp trước 06:00. Mỗi yêu cầu chỉ góp một lần vào mẫu số. Bình quân nhóm đã giải quyết chỉ lấy yêu cầu có kết quả verified và phản hồi khách tương ứng. Thiếu mẫu hiển thị không áp dụng. Giữ trạng thái chờ đối soát theo nhóm. Lượt used giá 0 vẫn là có dùng model. Chưa đủ bằng chứng sử dụng thì ẩn tỷ lệ không gọi. Không suy số hội thoại từ số yêu cầu hay tài khoản. Chưa thay đổi bản Telegram, DB, Edge hoặc cờ.

- Tra VP-AI-07, đọc lại kế hoạch và KPI. Sáu ca mới thất bại trước sửa, sau sửa OwnerSupportDay đạt 296/296, tsc tsconfig.assistant-owner.json và Vite 1798631806090 đạt. Kế thừa kiểm tắt AI 1601a39c4 do không thay đổi nghiệp vụ server.
- node tests/assistant/owner-route.local.cjs trên bản dựng, Auth và RPC mô phỏng. Lần đầu thiếu contacts đã bị từ chối, bổ sung liên hệ TEST. Đạt 390, 820, 1440 px. Hai lượt 5 và 4 micro USD trên một yêu cầu có xác nhận, yêu cầu còn lại không dùng model. Bình quân toàn nhóm 5 micro USD sau làm tròn, nhóm xác nhận 9 micro USD, tỷ lệ không gọi 1/2. Kiểm mã đối soát từng lượt và xóa màn hình khi mất quyền. Chưa kiểm KPI mới với dữ liệu thật, chưa UAT hay phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm linked-green.log, linked-ts.log, linked-route-20261230185825.log, vp-owner-route-jgT9Uc/linked-costs-390.png và vp-linked-20261230185645/. Chỉ mục evidence-475a55283.sha256 gồm 1.035 tệp kể cả log phát triển, SHA-256 C87582756A1FCC0B77075892AD5BE496FFD6CA05E77313EF5EB9551E62EA4E8E.

### VP-AI-07 · Chi phí có lượt hỏi tiếp trong bản tin Owner · 38dd211b0

20270130000058_assistant_linked_usage.sql, rollback và ownerRuntime.ts chờ duyệt CRITICAL. Không đổi cờ. Chỉ đọc cùng bản CSKH đã lưu. Tính một lần theo mã yêu cầu, kể cả câu mở đầu và lượt trả lời trực tiếp cùng nguồn trước 06:00. Tách nhóm khách đã xác nhận, mẫu số 0 không áp dụng. Khoản đang giữ chưa rõ cách dùng thì chờ đối soát. Không đưa mã sự kiện lên Telegram. Thiếu dữ liệu lượt hỏi tiếp thì giữ cách trình bày cũ. Không suy số hội thoại từ yêu cầu, chưa bao gồm hạ tầng hay thời gian nhân viên.

- Sau tra VP-AI-07, ca mới Deno thất bại trước sửa. ownerRuntime_test.ts đạt 68/68. Node release-order.test.mjs đạt 2/2 sau khi thêm mã băm cho cả hai tệp, kiểm collision trong repo. Chưa đối chiếu catalog đích.
- --topic-http đạt trên PG17 cô lập và PostgREST, Telegram mô phỏng, 52 biên nhận ở hai CLB. Bản tin gửi một lần. Đối chiếu chi phí đến muộn, nguồn trùng, chuỗi đứt và quyền gọi. Hoàn tác khôi phục định nghĩa hàm cũ. Với VINPOKER_NATIVE_BROWSER=1, web đọc PostgREST ở 390, 820, 1440 px. Trung bình 4 micro USD trên 6 yêu cầu và 3 micro USD trên 3 yêu cầu được xác nhận sau làm tròn. Không dùng model 4/6. Bản điều chỉnh vẫn giữ bình quân nhóm đã xác nhận khi khoản chờ thuộc nhóm khác.
- --archived-off đạt sau 215 migration, 69 bảng AI bị khóa. --archived-reminder đạt với 64 hợp đồng RPC, giữ biên nhận khi gián đoạn và rollback. Không gửi tin thật, chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm lc-unit.log, lc-order.log, lc-topic-20261230190253.log, lc-web-20261230190617.log, vp-intake-native-3dg306/, lc-off-20261230190809.log và lc-reminder-20261230190850.log. Giữ log phát triển gồm lỗi thiếu mã băm, trùng tên biến trong runner và thiếu đường dẫn module trình duyệt đã sửa. Chỉ mục evidence-38dd211b0.sha256 gồm 13 tệp, SHA-256 74578F1189279CA7780EF9BCA7FD4D48AAA5B07B7C4B6D0B2049BBCF8BDFE783.

### VP-AI-07 · Chi phí theo hội thoại Telegram trong ngày · 9694ab12c

20270130000059_assistant_chat_day.sql và rollback cùng thay đổi bot Owner và web chờ duyệt CRITICAL. Không thêm cờ. Trong một CLB và kỳ từ 06:00, mỗi chat riêng với cùng bot có yêu cầu độc lập mở trong kỳ được tính một lần. Không chia phiên theo thời gian im lặng. Chỉ tính phí model của nhóm này và lượt trả lời trực tiếp đã liên kết trước giờ chốt. Không đại diện mọi tin CSKH, kênh khác hoặc số khách duy nhất. Dùng mã yêu cầu đại diện trong bản lưu, không thêm mã chat vào báo cáo. Không dựng lại bản cũ. Bản tin chỉ nhận số tổng hợp. Khi rollback giữ dữ liệu bản đã chốt.

- Tra VP-AI-07 và sổ cũ. Ca Deno và 4 ca UI mới thất bại trước sửa, sau sửa ownerRuntime_test.ts 69/69, OwnerSupportDay 305/305, tsc tsconfig.assistant-owner.json, Vite 1798632836719, release-order.test.mjs 2/2 đạt. Kiểm collision tại repo, chưa kiểm catalog đích.
- Màn dựng với Auth và RPC mô phỏng cho 2 yêu cầu trong một hội thoại, 9 micro USD/hội thoại và 5 micro USD/yêu cầu sau làm tròn. --topic-http với VINPOKER_NATIVE_BROWSER=1 kiểm web qua PostgreSQL 17 và PostgREST 14.1, Telegram mô phỏng, 2 CLB, 52 biên nhận. Web và bot cùng 4 micro USD trên 6 hội thoại. Kiểm ghép hai yêu cầu thành một chat bằng dữ liệu giả trong giao dịch hoàn tác, từ chối CLB khác, đổi revision khi phí đến muộn và giữ bản cũ, giao diện 390/820/1440 px. Chưa UAT, chưa production.
- --archived-off đạt sau 216 migration, 69 bảng AI bị khóa. --archived-reminder đạt sau một lần khởi động lại PostgREST trước test, kiểm 64 RPC và rollback. D:/wt/vp-ai-deno-cache/continue-1230/ gồm chatday-route-20261230191459.log, chatday-web-20261230191531.log, chatday-off-20261230191707.log, chatday-reminder-20261230191736.log, vp-owner-route-jHyIvr/, vp-intake-native-8H5RN2/, vp-chatday-20261230191355/. Chỉ mục evidence-9694ab12c.sha256 gồm 1.042 tệp, SHA-256 C612A4ABA8763CA2AB7CBBC47CE045F05C21C772EE419345683F34B8FCD51D78.

### VP-AI-07 · Thời gian làm lại trên phiếu tiếp nối · bae782ab9

20270130000060_assistant_followup_effort.sql và rollback, telegram-player-assistant (ownerRuntime), web Owner và Ops chờ duyệt CRITICAL. Không thêm cờ. Chỉ áp dụng khi khách xác nhận tiếp nối trong cùng liên kết, CLB, bot và chat. Trừ xử lý và sửa lại từng phiếu, chỉ cộng trung vị cho phiếu gốc. Vẫn yêu cầu đủ mẫu cùng nhóm. Phiếu độc lập có mốc riêng. Không sửa biên nhận đã lưu. Khi phục hồi giữ web đọc được cả hai định dạng.

- Tra VP-AI-07 và kế thừa sổ cũ. PostgreSQL 17 cục bộ, dữ liệu TEST. Ca mới trả +180 thay vì -20 giây trước sửa. Sau sửa một mốc 100 giây trừ ba lần 30 giây xử lý và 10 giây sửa lại. Kiểm tiếp nối cùng ngày và khác ngày, thiếu mẫu, ghi lặp, claim một lần, khớp chứng từ và rollback hai hàm. Kiểm tắt AI trước và sau 217 migration với 69 bảng bị khóa. Kiểm thứ tự và hash SQL 2/2. Chưa kiểm catalog đích.
- Deno ownerRuntime_test.ts 70/70 với gửi tin giả. Vitest 329/329 và một ca mới về chuỗi, vòng, trùng phiếu và phiếu AI. Typecheck tsconfig.assistant-owner.json đạt. Vite lần đầu hết heap, lần sau đạt 1798633666006. Trình duyệt với Auth và RPC giả, kiểm số giây và phiếu trước trên 390, 820, 1440 px, cuộn thẻ vào giữa và kiểm không tràn. Chưa UAT trên thiết bị thật, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm rework-reminder-20261230192113.log (lỗi trước sửa), rework-reminder-20261230192341.log, rework-off-20261230192548.log, rework-route-20261230192943.log, vp-owner-route-x3kLDn/, vp-rework-20261230192745/. Chỉ mục evidence-bae782ab9.sha256 gồm 1.046 tệp, SHA-256 A2A5CFE92C584EADE3C1F4DBD3C9979DBDC7C3D1E6206E9AED22DEC481C681AF.

### VP-AI-07 · Thu và hủy F&B trong bản tin Owner · 2550f63aa

20270130000061_assistant_food_reversals.sql, rollback và telegram-player-assistant (ownerRuntime) chờ duyệt CRITICAL. Không thêm cờ. Chỉ mở rộng hàm tổng hợp nội bộ sau khi đối chiếu đủ hai nhóm từ bản lưu đúng CLB, ngày và revision. Không chuyển mã giao dịch sang Telegram. Tách thu, hủy, phần hủy đơn thu kỳ trước và số sau giảm trừ của từng nhóm. Hủy không chứng minh hoàn tiền, nguồn tạo đơn không chứng minh mức tăng doanh thu. Không ghi sổ tiền. Bản tin cũ vẫn đọc được số ròng. Dừng và đợi gửi xong trước rollback.

- Tra VP-AI-07 và kế thừa bản web 1798633666006 từ bae782ab9 vì không đổi web. Deno trước sửa thiếu chi tiết. Sau khi sửa một ca dữ liệu giả (giảm trừ 1 đồng từ kỳ trước vẫn có thể hợp lệ khi tổng thu bằng tổng hủy), đạt 71/71. Kiểm thứ tự và hash SQL 2/2. Chưa kiểm catalog đích.
- PostgreSQL 17, PostgREST 14.1, Auth và Telegram mô phỏng. Lần đầu lỗi phân giải module, sau sửa lệnh registerHooks cục bộ thì ca mới phát hiện thiếu chi tiết. --food-ledger-http đạt với đơn bot 15.000 ₫ rồi −15.000 ₫ ở kỳ sau và đơn nhân viên có AI hỗ trợ 30.000 ₫ hủy cùng kỳ. Đối chiếu biên nhận trên 390, 820, 1440 px. --archived-owner-http kiểm hai nhóm bằng 0 từ DB tới Telegram giả, web theo revision và bảo toàn bằng chứng. Số khác 0 ở Telegram kiểm bằng fixture Deno riêng. --archived-reminder kiểm quyền, gửi lặp, gián đoạn và khôi phục định nghĩa hàm. --archived-off kiểm luồng gốc khi khóa 69 bảng AI sau 218 migration. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm cancelled-ledger-20261230193414.log, cancelled-owner-20261230193459.log, cancelled-reminder-20261230193703.log, cancelled-off-20261230193749.log, vp-ai-00-Oh8okN/, vp-owner-route-mp3IPB/. Chỉ mục evidence-2550f63aa.sha256 gồm 72 tệp kể cả log phát triển, SHA-256 90C6AAB873E3338FA7B7071FBB937C22916FD4584D596CB328381009FDA3E37E.

### VP-AI-07 · Điều chỉnh cần kiểm tra khi so lương dealer · d796d9667

Chỉ thay web Owner đọc assistant_tour_expenses và bộ kiểm thử TEST. Không thay migration, Edge, cờ hay tổng tiền. Tách các điều chỉnh đã trả thiếu chứng từ trong ngày, đi qua khoản chưa trả, đổi loại chi hoặc khép vòng. Giữ nguyên số do server trả, bỏ gợi ý theo số sau điều chỉnh khi chuỗi không đủ căn cứ. Vẫn cho đối chiếu số gốc độc lập. Không xác nhận trùng, tự bù trừ, đọc chứng từ ngoài kỳ hoặc tính biên đóng góp.

- Tra VP-AI-07, kế thừa ca tắt AI 2550f63aa vì không đổi DB và nghiệp vụ gốc. Bốn ca mới lỗi trước sửa, sau sửa còn thiếu mã khi qua chứng từ chưa trả, sau bổ sung đạt 309/309 OwnerSupportDay, tsc tsconfig.assistant-owner.json, Vite 1798634522319.
- --archived-owner-http trên PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Ghi qua RPC gốc 85.000 ₫ kỳ trước, điều chỉnh −3.000 ₫ kỳ này. 7 chứng từ riêng của giải trong ngày có 210.000 ₫ đã trả, 12.000 ₫ chưa trả. Chỉ hiện mã liên quan ngoài kỳ. Đối chiếu riêng một phiếu PT 71.000 ₫ với hai khoản bổ sung lương, kiểm khác CLB, rollback giữ báo cáo. Trình duyệt 390, 820, 1440 px. Chưa UAT thiết bị thật hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm gap-red.log, gap-green.log (lỗi trung gian), gap-pass.log, gap-ts.log, gap-build-20261230194201.log, gap-owner-20261230194305.log, vp-owner-route-CgQB0W/, vp-gap-20261230194201/. Chỉ mục evidence-d796d9667.sha256 gồm 1.082 tệp, SHA-256 78486640831FA46C9A65016E42E3BCBA63127D061922086B3258F5327444A0B4.

### VP-AI-07 · Đối soát F&B theo kỳ · ae1db55ee

20270130000062_assistant_period_food.sql và rollback, web Owner chờ duyệt CRITICAL. Không đổi Edge hoặc cờ. Dùng quyền Owner và đúng các bản ngày mà assistant_owner_period đã chọn. Mỗi đơn có tối đa một lần thu và một lần hủy, cùng nguồn, biên nhận, số tiền và liên kết hỗ trợ. Phân biệt hủy đơn đã thu trước ngày với trước kỳ. Không cộng lại số giảm trừ trước kỳ vào phần đã hủy. Thiếu căn cứ thì giữ các chỉ số khác, không công bố cặp doanh thu. Không xác nhận hoàn tiền, lợi nhuận hoặc mức tăng do AI.

- Tra VP-AI-07. Trước sửa thiếu foodRevenue trong RPC và 7 ca giao diện mới chưa đạt. Sau sửa 39/39 OwnerSupportDayPeriod, tsc tsconfig.assistant-owner.json, Vite 1798635115026, release-order.test.mjs 2/2. Chưa kiểm catalog đích.
- PostgreSQL 17 --owner-period trên dữ liệu giả gồm thu 30/4 hủy 1/5, tuần ròng 0 ₫ và tháng 5 ròng −15.000 ₫, revision cũ sai mã thu, bản sửa muộn, lặp hủy và ngày thiếu nguồn. --food-ledger-http qua PostgREST 14.1 với RPC gốc trên hai kỳ giả, đơn bot 15.000 ₫ và nhân viên 30.000 ₫. Kiểm hai nhóm trong một và hai ngày trên web 390, 820, 1440 px, chặn nhân viên và khách, giữ bằng chứng. --archived-owner-http kiểm bản build, hai nhóm 0 ₫, rollback định nghĩa và giữ lịch sử. --archived-off kiểm luồng gốc khi khóa 69 bảng AI sau 219 migration. Auth và Telegram mô phỏng. Chưa UAT thiết bị thật hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm periodfood-week-20261230194950.log, periodfood-ledger-20261230195055.log, periodfood-owner-20261230195317.log, periodfood-off-20261230195018.log, vp-ai-00-Stly4m/, vp-owner-route-EHnrmR/, vp-periodfood-20261230195154/. Chỉ mục evidence-ae1db55ee.sha256 gồm 1.101 tệp, SHA-256 9FCA4C81A10CC8FB56B524884B19AA33025F4FC52F222F8A6EE4CF5E481E5916.

### VP-AI-07 · Thời gian tiết kiệm theo kỳ · e749958f0

20270130000063_assistant_period_effort.sql và rollback, web Owner chờ duyệt CRITICAL. Không đổi Edge hoặc cờ. Báo cáo tuần, tháng và khoảng chọn lấy số đo hiện tại của đúng các phiếu ở bản ngày đã chọn. Chọn chung 30 ngày trước kỳ theo cửa sổ mặc định của báo cáo ngày. Trừ công xử lý và sửa lại của phiếu tiếp nối, không cấp thêm mốc thủ công. Đếm mẫu riêng biệt, giữ nửa giây và kết quả âm. Thiếu thời gian hoặc mẫu thì chỉ nêu độ phủ, không ước tính toàn kỳ. Đối chiếu qua Nguồn theo ngày, chọn cùng ngày mẫu trong phần thời gian. Không sửa bản tin đã lưu.

- Tra VP-AI-07. Ca PostgreSQL và 10 ca giao diện mới chưa đạt trước sửa. Sau sửa 49/49 OwnerSupportDayPeriod, tsc tsconfig.assistant-owner.json, Vite 1798635689907, release-order.test.mjs 2/2. Chưa kiểm catalog đích hoặc tải tối đa 366 ngày.
- PostgreSQL 17, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-reminder kiểm bốn phiếu trong hai ngày gồm hai tiếp nối, 1 mẫu cho 40 giây, loại mẫu trong kỳ, sau mẫu bổ sung còn 41 giây, một ngày −19,5 giây và bản tin cũ giữ −20 giây. PostgREST khởi động lại một lần trước ca. --owner-period kiểm quyền, tháng rỗng, sửa muộn, bản ngày, mốc thời gian. Chạy lại sau khi sửa thứ tự cài và rollback fixture. --archived-owner-http kiểm 1/10 phiếu đủ số đo, thiếu thời gian 8 và mẫu 1, giữ trống tổng ở 390, 820, 1440 px. Rollback phục hồi định nghĩa. --archived-off kiểm luồng gốc khi khóa 69 bảng AI sau 220 migration. Chưa UAT thiết bị thật hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm periodwork-reminder-20261230200003.log, periodwork-week-20261230200522.log, periodwork-owner-20261230200311.log, periodwork-off-20261230200544.log, vp-owner-route-EtIuIl/, vp-periodwork-20261230200128/. Chỉ mục evidence-e749958f0.sha256 gồm 1.090 tệp, SHA-256 120B9A4EB9F7F08D25F512BDECFA690AA73CE88870AA59924366731782B65040.

### VP-AI-07 · Năm nhuận đủ 366 ngày · 9307d5d99

Web Owner hiển thị thời gian theo giờ, phút và giây trong báo cáo kỳ. Giữ kết quả âm và nửa giây. Mỗi ngày có số đo dẫn thẳng tới đúng CLB, ngày, revision. Chọn lại cùng khoảng mẫu ở bản ngày để đối chiếu. Không thay migration, RPC, Edge hay cờ sản phẩm. Kế thừa kiểm tắt AI của e749958f0. Chưa UAT thiết bị thật hay production.

- Tra VP-AI-07 và sổ cũ. Ca trước chỉ kiểm giới hạn khi thiếu ngày. Bốn ca định dạng và liên kết mới lỗi trước sửa, sau sửa 53/53 OwnerSupportDayPeriod. Chỉnh kiểu tham số liên kết theo schema để qua tsc tsconfig.assistant-owner.json. Vite 1798636759069.
- Chỉ chạy trên bản lưu schema TEST. Đặt VINPOKER_TEST_PERIOD_YEAR=1 riêng cho tiến trình node tests/assistant/run-local.mjs --food-ledger-http để chọn ca năm thay ca sổ đồ ăn trong cùng bộ dựng môi trường. Cần PostgreSQL 17, PostgREST 14.1, module Playwright và esbuild như ca 2550f63aa. Lần đầu HTTP bị ngắt sau thời gian khởi tạo dài. Sau khi tạo đầy đủ dữ liệu trước khi mở PostgREST, khởi tạo 232.414 ms và hai lần đọc tuần tự 4.403 ms, 3.685 ms, mỗi JSON khi tuần tự hóa lại 56.364 byte. Chưa đo tải đồng thời hoặc tốc độ production.
- Năm 2024, tạo phản hồi, xác nhận và số đo giả rồi dùng hàm báo cáo ngày. Sáu tài khoản lặp qua 366 ngày, 2.196 yêu cầu có xác nhận ở sáu ngôn ngữ, 180 mẫu. Mỗi ngày 234 giây sau trừ thời gian xử lý và làm lại, cả kỳ 85.644 giây. Đã kiểm từng ngày, lần đọc lặp, từ chối nhân viên và khách, không chấp nhận 367 ngày. Màn hình component esbuild với Auth giả và RPC cục bộ ở 390, 820 và 1440 px hiện 23 giờ 47 phút 24 giây và đúng href bản 1 ngày 29/02. Không dùng số TEST làm kết quả CLB thật.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm year-http-20261230201242.log, year-green.log, year-ts.log, year-build-20261230201915.log, vp-ai-00-nBVR1Z/, vp-year-20261230201915/. Chỉ mục evidence-9307d5d99.sha256 gồm 1.029 tệp, SHA-256 526AEFE5C2272FBF1E1ECA3D3C7D894B260B862B64C373F6592929668E73A612.

### VP-AI-07 · Chi phí model theo kỳ · 0099d1671

Owner xem số lượt gọi, số lượt đã đối soát, USD đã ghi nhận, USD đang giữ và số lượt vượt dự toán theo bộ phận và model. Mỗi nhóm dẫn tới đúng bản ngày. Giữ nguyên ngày giữ ngân sách khi có điều chỉnh. Không cộng hạ tầng, không quy đổi sang VND hay suy ra lợi nhuận. Thiếu bằng chứng, lặp mã yêu cầu hoặc sai tổng thì ẩn phần chi phí. Phân biệt chưa đo với 0.

- CRITICAL, chỉ TEST. Thêm 20270130000064_assistant_period_costs.sql và ROLLBACK cùng mã, cập nhật assistant_owner_period và web Owner. Không đổi Edge hoặc cờ. Chưa merge, UAT, triển khai hoặc bật trên production.
- Tra VP-AI-07 và kế thừa sổ cũ. Chạy lại phần đổi dependency. PostgreSQL 17 cô lập lỗi trước sửa rồi đạt với bản ngày cũ và bản điều chỉnh, phân quyền, thiếu ngày và trùng mã. Kiểm thứ tự và hash SQL 2/2. OwnerSupportDayPeriod thêm 13 ca lỗi trước sửa, sau sửa 66/66. TypeScript tsconfig.assistant-owner.json và Vite 1798638061532.
- modelperiod-off-20261230202820.log kiểm nghiệp vụ gốc trước và sau 221 migration với 69 bảng AI bị khóa. modelperiod-owner-20261230204221.log dùng schema lưu trữ cashier-live-catalog-44958496021, PostgreSQL 17, PostgREST cục bộ, xác thực TEST và Telegram mô phỏng. Trình duyệt 390/820/1440 px kiểm 3/4 lượt đã đối soát, 32 micro USD thực tế, 18 đang giữ, 1 lượt vượt, nhóm có chi phí 0 và đường dẫn về bản ngày. Kiểm định nghĩa RPC sau rollback. Chưa đối soát đủ ba nguồn, chưa kiểm thiết bị thật.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm modelperiod-*.log, vp-owner-route-0m3oz8/period-costs-*.png và vp-modelperiod-20261230204059. Chỉ mục evidence-0099d1671.sha256 gồm 1.091 tệp, SHA-256 7554183F0D67B7CC9ADCCF37ED6AD9140A61200B885D85A92287460AFB0BE3C8.

### VP-AI-07 · Chi phí theo yêu cầu trong kỳ · 397968a33

Tuần, tháng hoặc khoảng ngày lấy đúng nguồn và revision từng ngày. Mỗi cuộc trò chuyện với một bot tính một lần mỗi ngày theo chatDay. Cùng người ở hai ngày có thể có hai lượt hội thoại. Số tài khoản duy nhất vẫn theo served. Tính chi phí mở yêu cầu cùng các lượt hỏi tiếp liên kết trước mốc chốt từng ngày. Nhóm khách xác nhận AI giải quyết dùng chi phí và số yêu cầu của riêng nhóm. Giữ riêng chưa đối soát, không gọi model, thiếu nguồn và mẫu số 0. Không cộng chi phí hạ tầng hay chia toàn bộ chi phí CLB cho nhóm này.

- CRITICAL, chỉ TEST. Thêm 20270130000065_assistant_period_intake_costs.sql và ROLLBACK cùng mã, cập nhật assistant_owner_period và web Owner. Không thay đổi Edge hoặc cờ. Chưa merge, chưa UAT, không triển khai production.
- Tra VP-AI-07 và sổ cũ. Kiểm dependency mới với PostgreSQL 17, ban đầu thiếu chỉ số rồi đạt. Ba yêu cầu, một lượt tiếp nối mô phỏng từ chờ sang 11 micro USD sau chỉnh bản ngày, ranh giới tháng, quyền và revision. Kiểm thứ tự và hash SQL 2/2. OwnerSupportDayPeriod lỗi 11 ca trước sửa, đạt 78/78 sau khi bổ sung cả mẫu số 0. TypeScript tsconfig.assistant-owner.json. Build 20261230205418 ngắt trước index.html. Vite 1798642785332 đạt, còn cảnh báo kích thước chunk.
- intakeperiod-off-20261230220058.log kiểm nghiệp vụ gốc trước và sau 222 migration, 69 bảng AI bị khóa. intakeperiod-owner-20261230220152.log dùng schema cashier-live-catalog-44958496021, PostgreSQL 17 và PostgREST cục bộ, xác thực TEST và Telegram mô phỏng. Trình duyệt 390/820/1440 px đối chiếu 12 yêu cầu, 12 lượt hội thoại theo ngày và liên kết bản ngày. Kiểm định nghĩa RPC sau rollback. intakeperiod-mock-20261230220409.log dùng RPC mô phỏng cùng ba kích thước, 1 hội thoại, 2 yêu cầu, 2 lượt tiếp nối, tổng 9 micro USD, 1 yêu cầu không gọi model. Chưa đo chi phí nhà cung cấp thật, chưa UAT thiết bị.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm intakeperiod-*.log, vp-owner-route-SmafqN/period-intake-live-*.png, vp-owner-route-9BkX1b/period-intake-*.png và vp-intakeperiod-20261230215944. Chỉ mục evidence-397968a33.sha256 gồm 1.114 tệp, SHA-256 0EA586C41161C82E8B2E7CED849B891CC662619E73BC0450A9ADFA7FC89CDE54.

### VP-AI-07 · Đối chiếu khoản chi theo giải · bfa31680b

Mở báo cáo ngày, chọn một giải có đăng ký qua bot và xem sổ chi. RPC assistant_tour_expense_groups gọi assistant_tour_expenses với quyền người đọc và nhóm đúng các dòng đã trả về theo loại chi. Giữ riêng đã trả, chưa trả, điều chỉnh âm và phiếu lương dealer. Sổ chi hiện tại lọc theo CLB, ngày và giải có trong revision. Không coi đó là ảnh chụp lúc lập báo cáo. Theo EVENT_PNL.md còn cần nguồn thu khác, phí giữ lại, bù bảo đảm, giá vốn trợ giá, phân bổ lương và loại khoản trùng trước khi công bố biên đóng góp.

- CRITICAL. Thêm 20270130000066_assistant_tour_expense_groups.sql và ROLLBACK cùng mã. Không đổi RPC cũ, Edge hoặc cờ. Chưa merge, chưa UAT thiết bị thật, không triển khai production.
- Tra VP-AI-07 và kế thừa sổ cũ. Bài giao diện ban đầu lỗi khi nhận nhóm chi. Sau sửa OwnerSupportDay 316/316, thứ tự và hash SQL 2/2, tsc tsconfig.assistant-owner.json và Vite 1798643346252 đạt. Build còn cảnh báo kích thước chunk.
- tourcat-owner-20261230221012.log trên schema cashier-live-catalog-44958496021, PostgreSQL 17, PostgREST cục bộ, Auth TEST và Telegram mô phỏng. So từng dòng với RPC cũ, sai revision, khác CLB và rollback. Trình duyệt 390/820/1440 px với 7 chứng từ, tiếp thị 142.000, bổ sung lương 71.000, vật tư −3.000 đã trả và 12.000 chưa trả. Giữ riêng phiếu dealer 71.000 đồng. tourcat-off-20261230221223.log kiểm trước và sau 223 migration khi khóa 69 bảng AI.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm tourcat-*.log, vp-owner-route-6KpsI0/expense-categories-*.png và vp-tourcat-20261230220905. Chỉ mục evidence-bfa31680b.sha256 gồm 1.095 tệp, SHA-256 24EF2E9D45D0C12958EEF89DC8F410684896A36071ACDCD786D358F88B785653.

### VP-AI-07 · Mốc chốt bù quỹ nhiều ngày · bc3d98148

Web Owner giữ khoảng nghiệp vụ của Digest V2 và so cả hai đầu với bản CSKH. Lệch cửa sổ thì hiển thị hai khoảng, không ghép nguồn. Giữ độ chính xác dưới mili giây khi kiểm thời điểm đọc và chứng từ. Phân loại biên nhận chốt toàn giải trước, trong hoặc sau ngày nghiệp vụ, hiển thị giờ CLB. Không cộng khoản bù vào payout, không dùng để suy ra chi phí riêng của đơn qua bot. Chưa chứng minh khoản bù bằng toàn bộ trợ cấp GTD hoặc tính biên đóng góp.

- Tra VP-AI-07 và kế thừa kiểm tắt AI của bfa31680b trên cùng 223 migration. Không đổi DB, Edge, cờ hay đường ghi. Draft CRITICAL chưa merge, chưa UAT hoặc triển khai production.
- 10 ca mới lỗi trước sửa. OwnerSupportDay 326/326, ba bộ kiểm đọc và hiển thị Digest 39/39, tsc tsconfig.assistant-owner.json và Vite 1798644054286 đạt.
- overlayday-owner-20261230222215.log trên schema cashier-live-catalog-44958496021, PostgreSQL 17 và PostgREST cục bộ, Auth TEST và Telegram mô phỏng. Ba bản chốt giả trước đầu ngày 1 micro giây, trước cuối ngày 1 micro giây và đúng cuối ngày. Mỗi bản bù 50.000 đồng, còn phải trả 750.000 đồng. Cùng bản ngày có 250.000 thưởng cá nhân và 400.000 payout thông thường, tổng còn phải trả 2.900.000 đồng. Trình duyệt 390/820/1440 px, kiểm khác CLB và rollback. Không thực hiện chốt hay chi tiền thật.
- D:/wt/vp-ai-deno-cache/continue-1230/ gồm overlayday-*.log, vp-owner-route-GZGS7b/overlay-*.png và vp-overlayday-20261230222052. Chỉ mục evidence-bc3d98148.sha256 gồm 1.103 tệp, SHA-256 7A37365A723881D03C099DDCA5B1AD441767F0A30856A5AE331159A7B54AC869.

### VP-AI-06 · Khôi phục lịch giải từ hộp thoại Floor · c6b1f1b46

Chỉ sửa kiểm thử. Tra VP-AI-06 và sổ các đợt trước. 3b4063fba đã thử độc lập giao diện và RPC. Lần này chạy cùng một đề xuất, người lập, chủ CLB và biên nhận trong cả hai lớp. Không thay đổi sản phẩm, migration, Edge hay cờ. Không gửi lịch hoặc ảnh ra ngoài.

- node tests/assistant/run-local.mjs --archived-agenda-browser dùng schema TEST cashier-live-catalog-44958496021, PostgreSQL 17, PostgREST 14 cục bộ và Chromium qua esbuild. Chỉ áp dụng 20270130000037 trong cụm tạm. Auth và OCR mô phỏng, hai CLB giả. Lần đầu 403 vì bộ dựng schema chỉ đọc danh tính phiên SQL. Dùng cách đọc claims của archived-owner trong cụm TEST. Đã xác minh chủ CLB khác bị từ chối và nhân viên không tự duyệt được.
- agenda-integrated-20261230223019.log, ảnh vp-agenda-route-DU4pzP. Sau mỗi lần gửi, duyệt và công bố, server đã ghi nhưng trình duyệt nhận lỗi mô phỏng. Tải lại lấy đúng phiên bản, không gửi lại lệnh. Hủy xác nhận không tạo giải. Đối chiếu một bản duyệt, một biên nhận với duy nhất một giải gốc, tên, giờ, CLB và buy-in TEST. Gọi lại cùng lệnh giữ mã giải, rollback giữ biên nhận và chặn công bố. Kiểm màn duyệt ở 320/390/768/820/1024/1440 px, biên nhận ở 390/820/1440 px.
- Tách khỏi --archived-agenda. Lệnh cũ đạt với gọi đồng thời, thay quyền, hết hạn và rollback trong agenda-integrated-race-20261230223158.log. Bài RPC mô phỏng đạt trong agenda-integrated-mock-20261230223135.log. Còn cảnh báo khóa feed trùng trong bản dịch cũ. Chưa UAT, Auth thật, OCR thật, lịch đề xuất tự động hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c6b1f1b46.sha256 gồm 34 tệp log và ảnh các lần thử. SHA-256 DAC8C09A7907B5B30EA925F699DD42F34DC9664224379F3804782E011D3DF2F2.

### VP-AI-06 · Duyệt lịch giải từ báo cáo Owner · 150e26a52

Tra VP-AI-06, kế thừa sổ và c6b1f1b46. Khi cả Approval Center và lịch giải được bật cho CLB TEST, Owner có thể xem lịch từ hàng chờ, duyệt hoặc từ chối. Công bố cần xác nhận riêng. Sau khi ghi, đọc lại phiên bản trên server và tải lại danh sách. Chỉ hiện mã giải từ biên nhận đã kiểm tra. Không đổi migration, Edge hoặc giá trị cờ triển khai.

- 28/28 Vitest, hai cấu hình TypeScript assistant-owner và assistant-agenda, Vite vp-centeragenda-20261230224519 bản 1798645520251. Có ca thu hồi quyền, thay đề xuất, mất phản hồi, từ chối và hủy công bố. Chromium lần đầu dừng ở 390 px vì hai RPC trả cùng hạn theo UTC và GMT+7. centeragenda-zone-red.log tái hiện lỗi, centeragenda-zone-green.log đạt sau khi so sánh thời điểm, giữ độ chính xác microgiây.
- --archived-owner-http, PostgreSQL 17, PostgREST 14, schema TEST cashier-live-catalog-44958496021. centeragenda-owner-20261230224703.log kiểm tra lịch trên ba kích thước. Ảnh 390 px lần đầu bị thanh điều hướng che một phần nên kiểm tra thêm khả năng bấm sau cuộn trong centeragenda-owner-20261230224936.log. Ảnh vp-owner-route-xrPj74 tại 390/820/1440 px. 1440 px thực hiện duyệt, hủy xác nhận rồi công bố, đối chiếu người lập khác người duyệt, người công bố, mã giải và CLB trong bảng gốc. Auth và Telegram mô phỏng.
- Kiểm lại Floor vì dùng chung AgendaReview, --archived-agenda-browser với OCR mô phỏng. centeragenda-floor-20261230225219.log và vp-agenda-route-gOG4np. Kế thừa kiểm thử đồng thời, rollback và AI tắt do không đổi SQL. Chưa có UAT, thiết bị vật lý, OCR và kênh thật hoặc production. Phần lịch này chưa chứng minh các loại phê duyệt khác hay toàn bộ T001–T500.
- Bằng chứng D:/wt/vp-ai-deno-cache/continue-1230, evidence-150e26a52.sha256, SHA-256 9E3FD180B903A8C53E8805B0E4A34B23D7928BCC288226FAE1216564FE06DF1B.

### VP-AI-06 · Duyệt phân ca trực tiếp từ Owner · 4452ea63b

Đã tra VP-AI-06, Storage và sổ đến 150e26a52. Kế thừa 63225cbc9 cho RPC gốc, lần này kiểm tra giao diện với cùng đề xuất, CLB, ngày làm việc, người lập, người duyệt và biên nhận. Không đổi migration, Edge hay cấu hình cờ. Vẫn dùng VITE_ASSISTANT_APPROVALS của trang Owner. Chưa UAT, chưa chạy thiết bị vật lý hoặc production.

- Chromium lần đầu 390 px không hiện danh sách. PostgreSQL 17 trả đối tượng gồm các trường null cho quyết định và biên nhận chưa có. centershift-contract-20261230230114.log xác nhận cấu trúc và kiểm tra hạn, duyệt đồng thời, xung đột lịch thủ công, retry, rollback với --shift-proposals và RPC lưu lịch mô phỏng. Bộ đọc chung của Owner và trình xếp ca nhận đúng hai dạng rỗng, từ chối bản ghi dở dang.
- centershift-empty-red.log tái hiện lỗi. centershift-empty-final.log đạt 44/44 Vitest, kiểm tra thu hồi quyền, thay phiên bản, từ chối, mất phản hồi, bấm đúp và hết hạn khi mở danh sách. TypeScript assistant-owner và assistant-shifts đạt. Vite vp-centershift-20261230230306 bản 1798646586618.
- centershift-owner-20261230230417.log chạy --archived-owner-http, schema TEST cashier-live-catalog-44958496021, PostgreSQL 17 và PostgREST 14 cục bộ, Auth và Telegram mô phỏng. vp-owner-route-aj2uAu/shift-inbox-{390,820,1440}.png kiểm tra ca 21 giờ đến 3 giờ sáng ngày kế tiếp. 1440 px duyệt, hủy xác nhận, công bố. Trả lỗi mô phỏng sau khi ghi cả quyết định và công bố, đọc lại không gửi lệnh lần hai. shift-receipt.png hiển thị mã lịch đã đối chiếu với phân công và sự kiện shift_published gốc. Không gửi tin cho dealer.
- Còn chiến dịch, tin riêng và nghiệm thu toàn bộ trên các kênh được phép. Chưa có bằng chứng UAT T001–T500. Bằng chứng D:/wt/vp-ai-deno-cache/continue-1230, evidence-4452ea63b.sha256, SHA-256 477DBCB812D22311706BA32B87A85F026DE89A5842E79AD42102DF8177F22854.

### VP-AI-06 · Tách duyệt đăng kênh và tin riêng trên Owner · 724e75065

Tra VP-AI-06, Storage và sổ đến 4452ea63b. Mở một việc đang chờ duyệt chỉ đọc chi tiết của phiên bản hiện hành. Bài cần xem trước lại hoặc cần kiểm tra tiếp tục mở Marketing. Duyệt tin riêng yêu cầu cấu hình bot của CLB. Không thay đổi Edge hoặc cờ triển khai.

- CRITICAL. Migration chờ 20270130000067_assistant_marketing_review_detail.sql chỉ thêm RPC đọc cho chủ CLB hiện tại. Rollback tương ứng chỉ gỡ RPC. Đã tra thư mục migration và schema lưu cục bộ, chưa kiểm tra catalog production. Hai ca release-order đạt, 224 migration chưa gồm kích hoạt lịch. centermarketing-off-20261230231024.log đối chiếu luồng gốc trước và sau khi cài vào PostgreSQL 17 TEST với 69 bảng AI bị khóa.
- centermarketing-red.log có 15 ca mới chưa đạt trước khi sửa. centermarketing-final.log đạt 54/54 Vitest, TypeScript assistant-owner và Vite vp-centermarketing-20261230231428 bản 1798647269477. Sáu ngôn ngữ, kiểm giao diện tiếng Việt trên Chromium 390/820/1440 px. Ảnh vp-owner-route-pBU5wE/campaign-*.png, private-*.png và marketing-receipt.png.
- centermarketing-owner-20261230231607.log chạy --archived-owner-http, schema cashier-live-catalog-44958496021, PostgreSQL 17 và PostgREST 14 cục bộ. Auth, Telegram mô phỏng. Kiểm tra người lập và CLB khác bị từ chối, chọn sai mã duyệt, khách rút đồng ý còn 0/1, đổi TEST_A sang TEST_B làm mất hiệu lực bản cũ. 1440 px hủy rồi xác nhận riêng từng thao tác, giả lập mất phản hồi sau ghi, đọc lại mã quyết định. Một lệnh mỗi loại. Đối chiếu bài xếp lịch đúng kênh và tin riêng đã duyệt vẫn chờ, chưa có lần gửi. Rollback gỡ RPC. Chưa UAT, chưa thử kênh thật, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-724e75065.sha256, SHA-256 B4D29AC7F0F6B07D4A91857663AAA33C023498C3501ACB1A3858B64522C913B5.

### VP-AI-07 · Đối chiếu từng đơn F&B trên báo cáo sáng · 17a87be27

Tra VP-AI-07, Storage và sổ đến 724e75065. Dùng lại số sau giảm trừ từ bản CRM cố định. Tách bot tạo và nhân viên tạo có AI hỗ trợ, mở chứng từ từng nhóm. Chỉ đối chiếu với sổ toàn CLB khi khớp CLB, ngày, phiên bản, múi giờ, khoảng nghiệp vụ và thời điểm đọc. Đối chiếu riêng thu và hủy theo mã đơn, không cộng vào tổng toàn CLB hoặc suy ra lợi nhuận, hoàn tiền hay tăng trưởng. Không thay migration, Edge, cờ hoặc Telegram.

- foodmatch-red.log tái hiện thiếu đối chiếu. foodmatch-green.log đạt 336/336 Vitest, gồm 10 ca mới về chênh lệch bù trừ, trùng mã, thiếu chứng từ, đơn nhân viên thiếu phản hồi, lệch phiên bản và dữ liệu cũ. TypeScript assistant-owner đạt sau khi bổ sung hai trường vào SupportDaySource. Vite vp-foodmatch-20261230232414 bản 1798647855136.
- foodmatch-owner-20261230232521.log chạy --archived-owner-http với PostgreSQL 17, PostgREST 14 và schema TEST cashier-live-catalog-44958496021. Chứng từ lịch sử giả của một đơn bot thu kỳ trước và hủy sát cuối ngày 70.000 ₫, đơn tại quầy 45.000 ₫. CRM bot −70.000 ₫, nhân viên có AI hỗ trợ 0 ₫, Digest V2 toàn CLB −25.000 ₫. Truy ngược đúng mã đơn, biên nhận thu và hủy qua Chromium 390/820/1440 px. Ảnh vp-owner-route-vPfhOl/food-morning-*.png và food-origin-*.png. Auth và Telegram mô phỏng, chưa UAT, chưa production. Đơn nhân viên có giá trị khác 0 kiểm bằng Vitest ở bước này.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-17a87be27.sha256, SHA-256 D1AD747FC8260F9F9D9ED022ECAFDBC3B26F423869F41796C684BD6EC3BCE4DC.

### VP-AI-07 · Giờ bàn theo giải · e63b2ff28

Tra VP-AI-07, Storage và sổ tới 17a87be27. Bổ sung 068 và rollback, chỉ đọc khi chủ CLB mở giải có đăng ký qua bot trong bản chốt ngày. Ngày và giải lấy theo revision, phiên và phân công lấy lúc tra cứu. Chỉ cộng phần giao với ngày nghiệp vụ. Phiên chưa đóng hoặc dữ liệu ca mâu thuẫn làm ẩn tổng. Chưa phân bổ lương tháng, chưa chốt biên đóng góp.

- Vitest Owner 12 ca mới phát hiện thiếu chức năng, sau đó 348/348 đạt. Typecheck assistant-owner, kiểm tra thứ tự SQL 2/2, Vite TEST 1798648486497.
- PostgreSQL 17 từ schema lưu trữ, PostgREST 14.1, Auth và Telegram mô phỏng. Sửa kiểm thử so sánh số JSON thay vì chuỗi. Hai phiên, ba phân công khớp 55 phút, loại khoảng nghỉ, thử ranh giới ngày, thiếu 5 phút, phiên mở, chấm công kết thúc sớm và CLB khác. Chromium 390/820/1440, ảnh vp-owner-route-4b2jRE/table-hours-*.png. Tắt AI, kiểm tra luồng gốc trước và sau 225 migration với 69 bảng AI khóa. Chưa UAT, chưa kiểm thiết bị thật, chưa chạy trên môi trường đích.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e63b2ff28.sha256, SHA-256 636CDFB25635E5EFB806B83815CCEFFD7585107218279D1FCBF82090A6A525F6.

### VP-AI-07 · Đăng ký qua bot và phí trong cùng ngày · 14b4614af

Tra VP-AI-07, Storage và sổ tới e63b2ff28. Kiểm tra mới vì thay cách đối chiếu trên web. Dùng lại bản CRM và Digest V2 cùng CLB, ngày, múi giờ, khoảng thời gian, revision và thời điểm đọc. Đối chiếu từng đăng ký với giải, nguồn bot, thu đủ trước mốc chốt và tất cả mã bút toán của đăng ký trong bản vận hành. CRM lưu tập mã thu của ngày, liên kết từng mã với đơn do nguồn vận hành cung cấp. Khi hai nguồn mâu thuẫn thì ẩn tổng nhóm. Nếu giải chưa có trong nhóm phí thì liệt kê riêng, chỉ hiện phần khớp kèm mẫu số. Không cộng với tổng theo ngày bắt đầu giải.

- Vitest phát hiện thiếu đối chiếu ở 10 ca mới. Sau sửa 358/358 đạt, typecheck assistant-owner và Vite TEST 1798648952742 đạt.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Chromium 390/820/1440 kiểm 4 đơn, 3 qua bot và 2 qua bot trong ngày. Đối chiếu đúng 2 khách, 1 đăng ký mới, 1 đăng ký lại, rake 24.000 ₫ và phí dịch vụ 10.000 ₫. Loại đơn cũ và đơn thủ công cùng bút toán. Ảnh vp-owner-route-FHstZy/daily-receipts-*.png.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-14b4614af.sha256, SHA-256 7A48F1C2097D131016DE9CD56F6F07E048098EC955DD2D4F55EEA22CD7D3DFB2. Kế thừa kiểm tra tắt AI ở e63b2ff28 vì không đổi SQL, Edge hay luồng ghi. Chưa tính biên đóng góp, chưa UAT hoặc phát hành.

### VP-AI-07 · Giá vốn và hoàn giá vốn F&B · 2d362cfa7

Tra VP-AI-07, Storage và sổ tới 14b4614af. Migration 069 chỉ thêm chứng từ vào bản chốt mới có nguồn F&B khả dụng. Giữ nguyên vector V2, sổ kho và các bản trước khi rollback. Khớp từng dòng với bản lưu khi thu, làm tròn tổng theo đơn, dùng hàm hoàn giá vốn gốc tại kỳ hủy. Thiếu dòng thì giữ tổng chưa xác định. Tách món tặng, chưa có khóa quy trực tiếp vào giải nên chưa trừ vào biên đóng góp.

- Vitest 10 ca mới phát hiện thiếu chứng từ trên web, sau sửa 368/368 đạt. Typecheck assistant-owner, thứ tự SQL 2/2, Vite TEST 1798649467289. PostgreSQL 17 từ schema lưu trữ, PostgREST 14.1, Auth và Telegram mô phỏng. Dữ liệu dòng hàng và bản lưu kho dựng giả, không gọi thanh toán. Hai mã món khác nhau cho phần đã giao và phần hoàn.
- Đơn trước kỳ giá vốn 40.000 ₫ hoàn 10.000 ₫ theo chứng từ hủy, đơn quầy 2 × 3.999,9 ₫ ghi nhận 8.000 ₫, tổng sau hoàn −2.000 ₫. Món tặng riêng 7.000 ₫. Thử thiếu dòng kho ở giao dịch cô lập. Chromium 390/820/1440, ảnh vp-owner-route-EYlJNS/food-costs-*.png. Thử rollback và kiểm tra nghiệp vụ gốc trước và sau 226 migration với 69 bảng AI khóa.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-2d362cfa7.sha256, SHA-256 91C0688A51CC536A548B660677B4DF5E1B68BCBE1DD4DF3BCB2DBCF387B58D62. Chưa UAT, chưa chạy trên môi trường đích.

### VP-AI-07 · Chênh lệch F&B theo nguồn tạo đơn · 1ef62d2d7

Tra VP-AI-07, Storage và sổ tới 2d362cfa7. Migration 070 đối chiếu trên server khi ghi bản chốt mới. Khớp CRM, chứng từ vận hành và giá vốn theo mã đơn, mã bản Digest V2, kỳ thu và kỳ hủy. Món tặng và đơn quầy độc lập nằm ngoài hai nhóm. Không cộng số này với doanh thu CLB hay coi là lợi nhuận hoặc biên đóng góp của giải. Rollback bỏ chức năng ghi mới và giữ lịch sử.

- Vitest phát hiện thiếu phần hiển thị ở 10 ca mới. Sau sửa 378/378 đạt, typecheck assistant-owner, thứ tự SQL 2/2 và Vite TEST 1798649996733. Sau sửa xuống dòng tiền tệ chạy lại 10 ca bị ảnh hưởng, typecheck và Chromium với Vite TEST 1798650250422. PostgreSQL 17 từ schema lưu trữ, PostgREST 14.1, Auth và Telegram mô phỏng. Kiểm hai nguồn có giá trị khác 0 bằng SQL và Vitest. Thử thiếu chứng từ, sai nguồn, trùng dòng, sai bản và sai số hoàn.
- Chromium 390/820/1440 trên đơn bot kỳ trước hủy 70.000 ₫ và hoàn giá vốn 10.000 ₫. Chênh lệch −60.000 ₫. Nhóm nhân viên có AI hỗ trợ không có đơn trong ca trình duyệt. Ảnh vp-owner-route-OFnrpm/food-margin-*.png. Kiểm rollback, luồng gốc trước và sau 227 migration với 69 bảng AI khóa.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-1ef62d2d7.sha256, SHA-256 3AF0E4D528032D37ADA4DE03218B8CC282431ED7C10703A01603A12F7938E059. Chưa UAT, chưa chạy trên môi trường đích.

### VP-AI-07 · Bản tin riêng của chủ CLB và giá vốn F&B · bb6526542

Tra VP-AI-07, Storage và sổ tới 1ef62d2d7. Migration 071 và rollback bọc RPC nhận việc hiện có, giữ phạm vi gửi của 057. So khớp nguồn CRM, Digest V2, cùng CLB, ngày, revision, thời điểm đọc, chứng từ và quyền nhận V2. Phần bổ sung chỉ gồm giá vốn sau hoàn và chênh lệch cho từng nhóm, không gửi mã đơn hay dòng kho. Phải dừng nhận việc và chờ xử lý xong trước khi thay RPC. Chưa triển khai Edge telegram-player-assistant hay áp dụng SQL.

- Deno cached-only với grammY giả lập. Ca mới thất bại trước sửa, sau sửa 72/72 đạt, gồm số âm, dữ liệu mâu thuẫn, thiếu nguồn, độ dài và liên kết. Kiểm tra thứ tự SQL 2/2. PostgreSQL 17 trên schema lưu trữ kiểm hàm tổng hợp của đơn hủy 70.000 ₫ hoàn giá vốn 10.000 ₫, sai CLB, revision, lệch thu và tắt nhận V2. Kiểm quyền gọi và khôi phục định nghĩa RPC.
- PostgREST 14.1 và Telegram mô phỏng kiểm gửi một lần khi thiếu nguồn kho. Số khác 0 kiểm riêng ở SQL và Deno, chưa xác nhận gửi thật. Dùng lại bản web TEST 1798650250422 do chỉ đổi SQL và Edge. Kiểm nghiệp vụ gốc trước và sau 228 migration với 69 bảng AI khóa. Chưa UAT hoặc phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-bb6526542.sha256, SHA-256 E26BD70567B1CCD899CF8089718C4DDFF006C6927A684AB57E97E24AC5E1EE48. Ảnh ở C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-3swoM3.

### VP-AI-07 · Kiểm tra gửi chênh lệch F&B qua hai CLB · 9f317cf32

Tra VP-AI-07, Storage và sổ tới bb6526542. Trước đó số khác 0 mới kiểm riêng ở SQL và Deno. Lệnh node tests/assistant/run-local.mjs --archived-owner-margin chạy trên schema lưu trữ, PostgreSQL 17 và PostgREST 14.1 cục bộ. Dùng dữ liệu giả về thanh toán, tồn kho, liên kết và bàn giao. Dùng hàm chốt ngày, RPC và ownerService của ứng dụng. grammY chặn gửi để trả biên nhận Telegram mô phỏng trong tiến trình.

- CLB A hủy 70.000 ₫ của kỳ trước, hoàn giá vốn 10.000 ₫, chênh lệch −60.000 ₫. Đơn nhân viên có AI hỗ trợ thu 30.000 ₫, giá vốn 19.000 ₫, còn 11.000 ₫. CLB B không có đơn, hai nhóm đều 0 ₫.
- Hai lần gọi tick đồng thời và một lần thử lại trên mỗi CLB. Mỗi chủ nhận một tin riêng có bảo vệ nội dung, đúng CLB, revision 1 và không có UUID chứng từ trong nội dung. Hai biên nhận V2 đã nhận vẫn nguyên sau rollback. Deno check --frozen và Node --check đạt. Kế thừa kiểm tra tắt AI và kiểm tra web vì chỉ đổi bộ thử. Chưa gửi ra ngoài, chưa UAT hoặc phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-9f317cf32.sha256, SHA-256 C5A2F0941DECD3562FE4AB7128C614898612D30A5C991B2F034B69E44EA26CFD. Cụm đã dừng tại vp-ai-00-D0uQWd cùng thư mục.

### VP-AI-07 · Đăng ký sau phản hồi chiến dịch riêng · 83ac434a3

Tra VP-AI-07, Storage và sổ tới 9f317cf32. Migration 072 chỉ bổ sung khi tạo bản chụp mới. Đếm tài khoản duy nhất có đăng ký mọi kênh sau phản hồi đầu tiên, trước khi hết liên kết, rút đồng ý hoặc kết thúc ngày gửi. Tính cả lượt đã hủy. Tách lần đầu và đăng ký lại. Không suy ra doanh thu hoặc tác động nhân quả. Web truy được mã nguồn, Telegram chỉ có tổng số theo phạm vi 057. Dừng nhận việc và chờ xử lý xong trước khi thay hoặc hoàn tác RPC. Chưa áp dụng SQL, Edge hay cờ.

- OwnerSupportDay 387/387, sau chỉnh kiểu kiểm lại 9/9 ca mới và typecheck. Deno 73/73 và check localTopicSwitch. Thứ tự SQL 2/2. Kiểm nghiệp vụ gốc trước và sau 229 migration với 69 bảng AI khóa.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Web TEST 1798651510045 trên Chromium 390/820/1440 hiển thị 1/2 tài khoản, một đăng ký lại. Loại trùng thời điểm phản hồi hoặc rút đồng ý. Ca Telegram ban đầu sai cú pháp fixture, đã sửa. Sau một lần thử lại khởi động PostgREST, xác nhận 1/2 tài khoản có hai lượt lần đầu ở hai giải, CLB còn lại không có phản hồi. Hai tiến trình và chạy lại chỉ gửi một lần mỗi CLB, giữ biên nhận qua rollback. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-83ac434a3.sha256, SHA-256 22CA410E86EF5130C47769DAAEB43D4F547A19DBDAFC008036491A85280C6A7A. Ảnh trong vp-owner-route-qFJp4B cùng thư mục.

### VP-AI-07 · Hạn phản hồi trong bản tin dài · 10e7f68b7

Tra VP-AI-07, Storage và sổ đến 83ac434a3. Bản rút gọn trước đây có thể thiếu số chờ phản hồi đầu và quá hạn lúc 06:00 khi có cả chi tiết F&B. Giữ nhóm hạn của các bộ phận cùng KPI chính. Khi thiếu chỗ, ưu tiên việc cần xử lý trước thống kê chi tiết đăng ký, phòng, xe và tra cứu. Giữ liên kết đúng ngày và phiên bản. Bản đủ vẫn giữ thứ tự cũ.

- Deno cached-only, grammY mô phỏng. Tái hiện mất cảnh báo 72/73, sau sửa đạt 73/73. Ca dài có sáu bộ phận, giá vốn và chiến dịch cùng ca cũ thiếu nguồn. Kiểm một tin tối đa 4096 ký tự, không lặp nhóm cảnh báo, đủ liên kết.
- Chạy lại --archived-owner-margin do thay mã gửi. PostgreSQL 17 và PostgREST 14.1 cô lập với hai CLB giả, Telegram mô phỏng. Mỗi CLB một lần gửi qua hai tiến trình và thử lại, số F&B và đăng ký vẫn đúng, biên nhận còn sau rollback. Ca vượt giới hạn kiểm riêng ở Deno. Không thay web, SQL, cờ hoặc quyền. Chưa triển khai telegram-player-assistant, chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-10e7f68b7.sha256, SHA-256 D06C19D5D5E810E50CA54956A5F898DE294E13C9C5DD74556624B4B7B37C252F.

### VP-AI-07 · Đối chiếu chứng từ trước kỳ · 95bf8c8b8

Tra VP-AI-07, Storage và sổ tới 10e7f68b7. Migration 073 thêm RPC chỉ đọc assistant_tour_prior_expense cho chủ CLB. Dùng lại quyền và phạm vi sổ chi theo CLB, giải, ngày, revision. Chỉ theo liên kết trực tiếp của điều chỉnh đã trả tới chứng từ trước kỳ khi người dùng yêu cầu. Hiển thị thời điểm phát sinh, trạng thái trả hiện tại, loại và số tiền riêng. Không đưa vào tổng ngày hoặc ghép lương theo số tiền. Không gửi ghi chú hay tự kết luận trùng. Chưa xử lý toàn bộ chuỗi xuyên kỳ.

- Ca mới thất bại trước sửa, sau sửa 397/397 OwnerSupportDay đạt, typecheck assistant-owner và build TEST 1798652454380 đạt. Thứ tự SQL 2/2. Kiểm luồng gốc trước và sau 230 migration với 69 bảng AI khóa.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Chromium 390/820/1440 tra điều chỉnh vật tư −3.000 ₫, chứng từ 85.000 ₫ trước kỳ, tổng đã trả trong ngày vẫn 210.000 ₫. Kiểm từ chối CLB khác, mã không liên quan và cùng ngày, rollback gỡ RPC. Chưa áp dụng SQL, chưa UAT, chưa production. Không đổi Edge hoặc cờ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-95bf8c8b8.sha256, SHA-256 9063DB7A72F17FB8DEB56DF37E9FA0AFD1B515B433071857B50A1E88E97616C6. Ảnh trong vp-owner-route-gsXzen cùng thư mục.

### VP-AI-07 · Theo điều chỉnh qua nhiều ngày · 45a41a573

Tra VP-AI-07, Storage và sổ tới 95bf8c8b8. Migration 074 và rollback cho RPC chỉ đọc assistant_tour_expense_chain. Giữ hợp đồng 073, kiểm chủ CLB, ngày, phiên bản và phạm vi giải. Theo từng liên kết trực tiếp về chứng từ gốc trước kỳ. Thiếu liên kết, vòng lặp hoặc quay vào ngày đang xem thì không trả chuỗi một phần. Không lấy nhánh khác, gộp chi phí, tính lại lương hay tự kết luận trùng. Khi hoàn tác giao diện, dùng lại 073 trước khi gỡ 074.

- Ca mới thất bại trước sửa. Sau sửa 404/404 OwnerSupportDay, kiểm kiểu và thứ tự SQL 2/2 đạt. Kiểm nghiệp vụ gốc trước và sau 231 migration với 69 bảng AI khóa. Ảnh lần đầu cho thấy phải cuộn trong một phiếu. Sau chỉnh chiều cao kiểm lại 21/21 ca liên quan, typecheck và dựng bản TEST 1798653198039.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Chromium 390/820/1440 xác minh điều chỉnh −3.000 ₫ dẫn qua 85.000 ₫ đã trả tới 92.000 ₫ chưa trả, tổng chi đã trả vẫn 210.000 ₫. Kiểm quyền, mã không liên quan, thời điểm ngoài phạm vi, gọi lại, tương thích 073 và rollback. Chưa UAT, chưa áp dụng SQL hoặc phát hành. Không đổi cờ hoặc Edge.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-45a41a573.sha256, SHA-256 AEAED74BE872C3C860D8112751AB56F20E31900363BD3C979DAFC435EA502C69. Ảnh trong vp-owner-route-ESeITD cùng thư mục.

### VP-AI-07 · Kiểm tra các nguồn cùng phiên bản · d44116ef1

Tra VP-AI-07, Storage và sổ tới 45a41a573. Web chỉ mở kiểm tra khi CRM và Digest V2 khớp CLB, ngày, múi giờ, khoảng nghiệp vụ, phiên bản và thời điểm đọc. Một thao tác gọi các RPC đọc hiện có. Mỗi nhóm chứng từ có thể kiểm tra lại riêng. Không tính biên đóng góp, phân bổ lương hoặc chốt số tiền.

- 411/411 OwnerSupportDay và typecheck assistant-owner đạt. Bảy ca mới gồm nhấn lặp, thiếu nguồn, sai mã báo cáo, thử lại, mất quyền và đổi phiên bản hoặc mã bản chụp. Ghi nhận các lần dựng gián đoạn hoặc thiếu bộ nhớ trước bản TEST 1798679929726.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Lần đầu lịch TEST quá 10 giây khi đọc múi giờ. Cụm mới đạt với cùng giới hạn, chưa xác định nguyên nhân chậm. Chromium 390/820/1440 kiểm chứng từ vận hành, phí bằng 0, payout 400.000 ₫ và lương 450.000 ₫ cùng bản. F&B thiếu vẫn hiển thị thiếu. Bản khác có F&B âm kiểm riêng. Chưa UAT hoặc phát hành. Không thay SQL, Edge, cờ hoặc quyền.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d44116ef1.sha256, SHA-256 5A9929F3E1C1CED97EC588A2ECE624A6379F38AD54636E6E030F0E0AB17662C9. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-oiyvz7.

### VP-AI-07 · Lịch lập báo cáo sáng · 65336a8e8

Tra VP-AI-07, Storage và sổ tới d44116ef1. Migration 075 chỉ dùng lại tên múi giờ đã được kiểm tra và khóa trong truy vấn lập lịch. Hàm riêng xác nhận lại tên khớp cài đặt CLB. Lệnh thủ công vẫn kiểm tra danh mục. Giữ giờ 06:00 và 07:00, giới hạn 10 CLB, khóa, quyền, cơ chế phục hồi và thời hạn 10 giây. Không cài lịch. Dừng nhận việc, đợi tiến trình hiện tại kết thúc trước thay hàm hay rollback.

- PostgreSQL 17 cô lập, node tests/assistant/run-local.mjs --archived-owner-timing. Hai CLB khác múi giờ, cùng cụm trước, sau, hoàn tác lần lượt 2.314,22 / 1.399,43 / 1.959,94 ms. Khi đã có báo cáo 369,51 / 434,47 / 380,68 ms. Thời gian thay đổi theo tải, chưa chứng minh hết lỗi quá hạn. Cập nhật fixture dùng chủ riêng cho 12 CLB. Kiểm phục hồi, hủy nhận, quyền, giờ chưa đến hạn, xung đột đọc thủ công, không lặp ngày. Đồng bộ xuống dòng với SQL gốc, kiểm định nghĩa hai hàm sau rollback và giữ hai bản V2.
- Thứ tự 2/2. Nghiệp vụ gốc trước và sau 232 migration với 69 bảng AI khóa. Lần đầu luồng web dừng sau khi kiểm lịch, đã chạy lại với bản TEST 1798679929726, PostgreSQL và PostgREST cục bộ, Auth và Telegram mô phỏng. Ba lần gọi câu lệnh lịch tạo một bản. Chưa chạy cron thật, UAT hoặc production. Không thay Edge, cờ hay frontend.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-65336a8e8.sha256, SHA-256 5583DAB8016AB51E2E7E55DC687B8A4CAB62FE0EFBE9407A7F48D9601596AD5C. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-VQ69GU.

### VP-AI-07 · Đối chiếu F&B trên báo cáo sáng · c35c4412d

Tra VP-AI-07, Storage và sổ tới 65336a8e8. Khi kiểm tra nguồn vận hành cùng kỳ và phiên bản, chủ CLB thấy ngay kết quả đối chiếu đơn AI trước khi mở sổ F&B toàn CLB. Hai khoản sai lệch bù nhau có thể giữ nguyên tổng CLB. Nếu sai thu hoặc hủy từng đơn thì vẫn cảnh báo và ẩn chênh lệch theo nguồn. Giữ riêng chi phí AI, vận hành và lương chưa phân bổ. Không thay cách tính, quyền, SQL, Edge hay cờ.

- Trước sửa 14 ca không đạt. Sau sửa 411/411 OwnerSupportDay, typecheck assistant-owner và build TEST 1798681359187 đạt.
- PostgreSQL 17 và PostgREST 14.1 cô lập, Auth và Telegram mô phỏng. Chromium 390/820/1440 kiểm tra đơn bot hủy từ kỳ trước, thu sau hủy −70.000 ₫, giá vốn sau hoàn −10.000 ₫, chênh lệch −60.000 ₫ khi sổ đang đóng. Tổng CLB −25.000 ₫ gồm cả đơn tại quầy. Mở sổ kiểm tra lại mã đơn. Chưa UAT hay phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c35c4412d.sha256, SHA-256 F18204B963A539757CC9CE0A4709710A27B8DDA1AD562E42FD69DC1E48F7D23D. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-84zlYW.

### VP-AI-07 · Chi phí model trong bản tin dài · 68c813ff2

Tra VP-AI-07, Storage và sổ tới c35c4412d. Chuyển dòng chi phí vào phần chính của cả bản đầy đủ và bản rút gọn. Tách số đã đối soát và ngân sách đang giữ bằng USD. Không quy đổi sang VND hoặc trừ vào chênh lệch F&B. Không thay công thức, migration, quyền, cờ và frontend. Cần duyệt phiên bản dịch vụ gửi bản tin trước phát hành.

- Deno ownerRuntime_test.ts dùng cache và lock cố định. Lần đầu thiếu quyền môi trường cho thư viện. Sau khi cấp quyền đọc môi trường, trước sửa 72/73, mất dòng chi phí khi thu gọn. Sau sửa 73/73, giữ các cảnh báo, liên kết phiên bản và giới hạn 4096 ký tự.
- PostgreSQL 17 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng. --booking-owner-http kiểm chi phí một lần ở đầu bản 4. --archived-owner-margin kiểm hai CLB TEST, hai tiến trình và lần gọi lại tạo đúng một tin mỗi CLB. CLB A vẫn báo đã đối soát 125 và đang giữ 300 micro USD dù sau lúc lập đã quyết toán thêm 211. Loại 899 kỳ trước. CLB B không có lượt gọi. Hai biên nhận V2 còn sau rollback. Chưa UAT, chưa gửi thật hay triển khai.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-68c813ff2.sha256, SHA-256 91DC46A028F055A17D3BB778A7E84F84B0895C656672F1219E3E8D8163918B6E.

### VP-AI-06 · Thời gian nghỉ sau ca đêm · d2f455008

Tra VP-AI-06, Storage và sổ tới 68c813ff2. Bộ xếp ca dùng chung shift-planner-v2.1.1 lấy giờ kết thúc muộn nhất của ca bắt đầu trước ngày cần xếp, kể cả ca qua nửa đêm. Từ chối giờ trùng ngay cả khi nghỉ tối thiểu bằng 0. Không thay chính sách nghỉ, ca thủ công đã giữ, lịch đã công bố, xoay bàn, lương, RPC, migration, Edge hoặc cờ. Có ảnh hưởng tới đề xuất tự xếp trong trình lập lịch gốc kể cả khi tắt trợ lý. Giữ cổng CRITICAL.

- Bốn ca mới không đạt trước sửa. Sau sửa 58/58 Vitest và tsc --noEmit -p tsconfig.assistant-shifts.json đạt. Ca Chủ nhật kết thúc 02:00 thứ Hai. Với nghỉ 0 giờ, 01:00 bị loại và 02:00 hợp lệ. Với nghỉ 10 giờ, 11:59 bị loại và 12:00 hợp lệ. Kiểm cả chỉ định chia final.
- node tests/assistant/run-local.mjs --archived-off dùng esbuild nạp bộ lập lịch và hàm tạo dữ liệu gửi gốc. Hai CLB TEST trên PostgreSQL 17. Đầu vào lịch sử giả lập, kết quả tự xếp thực đi qua RPC đề xuất, duyệt, công bố và gọi lại. Không tự duyệt, chỉ một ca 21:00–03:00, một sự kiện và một biên nhận. Lần hai thêm trường hợp hai đề xuất đã duyệt trước khi công bố. Máy chủ chặn ca 01:00–07:00 ngày kế tiếp trùng giờ, giữ nguyên lịch trước và đề xuất chờ xử lý.
- Kiểm nghiệp vụ gốc trước và sau 232 migration với 69 bảng AI khóa. Chỉ chứng minh các đường đã kiểm. Ràng buộc nghỉ tối thiểu được kiểm ở bộ tự xếp, máy chủ kiểm trùng giờ khi công bố. Chưa UAT xuyên suốt trình duyệt với Auth thật hoặc phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d2f455008.sha256, SHA-256 39E1504E72CCFD6A401DD51CDBD3C02EB338BCE8D5FF47928CD13020D3434637.

### VP-AI-06 · Ca liền sau và rà soát bản nháp · 8ccd4f04b

Tra VP-AI-06, Storage và sổ tới d2f455008. Bộ xếp lịch dùng chung shift-planner-v2.1.2 xét ca kế tiếp theo giờ VN cả khi qua tuần. Không tính giờ và ca đêm tuần sau vào tổng tuần hiện tại. Đề xuất tự động và chỉ định chia final loại ca trùng hoặc thiếu nghỉ. Giữ lựa chọn gán thủ công hiện có, hiện cảnh báo cho người duyệt và tính lại số thiếu, các giờ thiếu theo danh sách đang xem. Thay đổi áp dụng cả khi tắt trợ lý. Chưa đổi chính sách nghỉ, quyền, RPC, migration, Edge hay cờ. Giữ cổng CRITICAL.

- Sau sửa hàm giả lập truy vấn, tái hiện xếp sai hai ca trước khi sửa logic. Ca Chủ nhật 21–03 với ca thứ Hai 01:00 hoặc 12:59 không đủ nghỉ, 13:00 đủ 10 giờ. Loại ca hủy và không đến. Hai ca giữ nháp thiếu cảnh báo trước sửa. 67/67 Vitest, tsc theo tsconfig.assistant-shifts.json và build Vite TEST 1798682739020 đạt.
- node tests/assistant/shift-rest-browser.mjs dựng riêng thành phần thật với dữ liệu giả, Chromium 390/820/1440. Bắt được thông báo hết cảnh báo sai. Sau sửa kiểm gán thủ công, cảnh báo nghỉ khi đóng hộp chọn, điểm thấp và cập nhật sau xóa. Ảnh cuối tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-next-shift-XW1glO.
- --archived-off PostgreSQL 17 hai CLB cô lập, bộ xếp lịch tới công bố, chặn ca trùng đã được duyệt và giữ biên nhận. Kiểm đường gốc trước và sau 232 migration, khóa 69 bảng AI. Kiểm nghỉ tối thiểu phía bộ xếp, máy chủ kiểm trùng giờ. Chưa kiểm tra xuyên suốt với Auth thật hoặc UAT, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-8ccd4f04b.sha256, SHA-256 13F8D87E3E9E9FCCB204791984D99106797567F1621815476AF082A212C2F086.

### VP-AI-06 · Nghỉ giữa ca khi duyệt · 311fcd99e

Tra VP-AI-06, Storage và sổ tới 8ccd4f04b. Migration chờ 20270130000076_assistant_shift_rest.sql và ROLLBACK cùng tên. RPC assistant_shift_review_state chỉ bổ sung số phút tròn trước và sau cùng dấu hiệu trùng giờ cho người có thể duyệt hoặc công bố ở lần đọc đó. Không sửa đề xuất hay quyết định cũ. Hộp phân ca và Approval Center cảnh báo dưới mốc mặc định 10 giờ của bộ xếp lịch. Đây là cảnh báo lúc đọc, không khóa lịch. Máy chủ vẫn chặn trùng giờ khi công bố. Không đổi quyết định, quyền duyệt, Edge hay cờ. Chưa áp dụng SQL hoặc phát hành. Giữ cổng CRITICAL.

- Trước sửa PostgreSQL thiếu thông tin nghỉ và 7 ca giao diện không đạt. Sau sửa 51/51 Vitest, TypeScript assistant-shifts và assistant-owner, 24 khóa của 6 ngôn ngữ và 2/2 kiểm thứ tự SQL đạt. Lần dựng đầu thiếu bộ nhớ. Bản TEST 1798683273413 dựng thành công sau khi đủ tài nguyên.
- --archived-off kiểm nghiệp vụ gốc trước và sau 233 migration với 69 bảng AI khóa, hai CLB TEST. Kiểm ca sát ngưỡng, hủy, trùng phát sinh sau duyệt, người tạo, quyền đọc hàm phụ, lịch sử đã công bố và phục hồi đúng định nghĩa hàm sau rollback.
- VINPOKER_APPROVAL_TEST=1 và VINPOKER_PG_DIGEST_V2=1 với --archived-owner-http. PostgreSQL 17 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng. Chromium 390/820/1440 tiếng Việt hiện nghỉ 9 giờ 59 phút và 8 giờ 1 phút. 1440 kiểm mất phản hồi duyệt và công bố, hủy hộp xác nhận, mở lại, một lịch và một sự kiện đúng biên nhận. Chưa UAT với Auth và thiết bị thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-311fcd99e.sha256, SHA-256 EF14A72225F8B60F5CF9BAEC1795DF465EFB2023ED50A431C00178DC6042DDB5. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-gv31iq.

## VP-AI-05 · e0e66f678 · Phòng và xe hết chỗ

- Bản chờ 20270130000077 và 078. Chỉ ghi SOLD_OUT nếu giá, giờ, nhãn và tài nguyên khớp khi khóa tồn. Giữ trạng thái từng mục NEEDS_REVIEW để hỗ trợ nhân viên. DRAFT khi toàn bộ phòng và xe đều hết, khách dùng /book tạo báo giá khác hoặc /triphelp. Không tự ghi lại. Đăng ký và F&B trong gói vẫn có trạng thái riêng. Hoàn tác theo thứ tự 078 rồi 077, giữ đầu đọc mới cho các biên nhận đã lưu.
- PostgreSQL 17 cô lập, PostgREST 14.1, Telegram mô phỏng. --journey đối chiếu T231–T270 gồm tranh suất cuối, đọc lại sau tăng tồn, khác CLB, đổi giá. --trip-loss-http mất phản hồi khi xác nhận, giữ đăng ký và hai đêm, đổi riêng xe, đọc lại hai biên nhận. --journey-http thử nút cũ sau khởi động lại. --journey-help-http xác minh đồng ý, gửi lại, liên kết mới và phản hồi nhân viên.
- --archived-off trên cashier-live-catalog-44958496021, 235 migration và 69 bảng AI bị khóa. Đối chiếu hàm, chủ sở hữu và quyền sau hoàn tác, chỉ chuẩn hóa CRLF. Deno 4/4, thứ tự SQL 2/2, kiểm tra sổ 40/40. Giữ log lần lỗi thiếu 043 trong fixture, khác CRLF và tham chiếu cũ trước khi sửa. Chỉ cập nhật nguồn T231–T270. 500 mã đã đối chiếu ngoại tuyến, cả 500 chưa UAT. Chưa thử kênh thật, nhà cung ứng hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/stock-500.csv và evidence-e0e66f678.sha256. SHA-256 của chỉ mục 34F29689C5A00079AC6C473A878C0D88971DCE8BCEAE70CB7C3BC1A555438D50.

## VP-AI-07 · c6212491b · Từ bản tin sáng tới việc còn mở

- Telegram nội bộ có thêm Phiếu còn mở và Chờ ghế khi số dương và khớp kiểm tra tổng từng nhóm. Không đưa mã phiếu, khách hay đăng ký vào URL. Giữ CLB, ngày, supportRevision và supportGroup qua đăng nhập. Chỉ mở bản đã yêu cầu qua assistant_support_version. Tồn và ghế là số ở bản báo cáo, cần kiểm tra lại trạng thái hiện hành trước khi xử lý.
- Deno ownerRuntime 74/74, Vitest OwnerSupportDay và digestNavigation 421/421, tsc tsconfig.assistant-owner.json. Vite 1798684747462. Trước sửa, 7 ca web và 2 ca Deno mới chưa đạt. Bản đầu mở đúng nhóm nhưng cuộn về đầu phần CSKH, đã sửa và kiểm lại vị trí.
- VINPOKER_TEST_SHORTCUTS=1, Chromium 390/820/1440 px, Auth và Telegram mô phỏng. Với VINPOKER_TEST_DIGEST_V2=1, owner-route.local.cjs kiểm hai nhóm bằng RPC mô phỏng, chặn đọc khác CLB và chưa xác nhận. Với --booking-owner-http dùng PG17 và PostgREST 14.1 cô lập, mở URL Chờ ghế từ payload Telegram, trùng mã ở bản 4 và giữ nguyên báo cáo, giao tin và bút toán. Lần đầu fixture so với ngày cố định, đã sửa lấy ngày thật của bản TEST. Dòng log seat refresh ở lần này là kiểm bất biến sau mở liên kết, chưa làm mới ghế trong lần này. Đã sửa nhãn log cho lần sau.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c6212491b.sha256 gồm 2065 tệp, SHA-256 7E5E50FBF778B26840AD2A5BC4B8933B9FA2E889B96DA3D24F7E98BB4D921D6A. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-EATa23 và vp-owner-route-IXmw9N. Chờ duyệt web và Edge telegram-player-assistant, không thêm migration hay cờ. Chưa UAT thiết bị, đăng nhập hoặc kênh thật, chưa production.

## VP-AI-07 · c65faa949 · Giờ giao nhau trên các phiếu lương đã trả

- Bản chờ 20270130000079_assistant_pt_overlap.sql và rollback. Phát hành đầu đọc web tương thích trước SQL khi được duyệt. Không thêm Edge hoặc cờ sản phẩm. Mở giải có lượt qua bot rồi chọn Xem sổ chi theo giải trong ngày. Chỉ kiểm tra các phiếu lương dealer bán thời gian đủ căn cứ của cùng giải trong cùng ngày báo cáo. Cùng dealer, cùng ca, có giao nhau giữa đoạn tính lương mới đưa vào danh sách. Hai khoảng liền nhau được tách. Không tiết lộ danh tính dealer trong cảnh báo, không điều chỉnh số đã trả hay mặc định đã trả trùng.
- PG17 từ cashier-live-catalog-44958496021, PostgREST 14.1, Vite 1798685325756, Auth và Telegram mô phỏng. --archived-owner-http với VINPOKER_PT_OVERLAP=1 và VINPOKER_PG_DIGEST_V2=1. Ba phiếu TEST 71.000, 71.001, 71.002 ₫ cho hai cặp. Không ghép hai phiếu có giờ liền nhau, không lặp cặp có nhiều đoạn, tổng 213.003 ₫. Đọc lại trùng khớp, người ngoài CLB nhận 403. Lần sau kiểm thêm từng dòng khi cuộn ở 390, 820, 1440 px. --archived-off kiểm nghiệp vụ gốc khi khóa 69 bảng sau 236 migration và hoàn tác.
- Kiểm kê SQL 2/2. Vitest 6/6 trường hợp cảnh báo và 50/50 ca liên quan. Trước sửa, mẫu legacy có trường undefined thay vì bỏ trường, đã sửa mẫu. TypeScript Owner đạt sau bổ sung kiểu tham số, esbuild xác minh JavaScript không đổi. Chưa kiểm thử với nền tảng thật hay phát hành. Chưa đối chiếu qua ngày, lương tháng hoặc loại trừ trùng với nguồn khác.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c65faa949.sha256 gồm 1038 tệp. SHA-256 A58F24A6B5D9348872232C22A8A90416A2811CA3E9400093C16880E963A8190F. Ảnh cuộn tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-ws3aGy.

## VP-AI-07 · ec47c13a6 · Dư lương đã trả và đã đối soát

- Bản chờ 20270130000080_assistant_paid_payroll_evidence.sql và rollback. Hàm đọc cho các bản tin mới kiểm số dealer và tổng thực nhận trên dòng lương đã lưu, đối chiếu người và thời điểm trả, tham chiếu thanh toán, người đối soát độc lập và thời điểm đối soát. Không tính lại lương, cập nhật kỳ hoặc sửa báo cáo cũ. Không đổi Edge, cờ hay web.
- Trước sửa, chứng từ 449.999 ₫ cho kỳ 450.000 ₫ đã trả vẫn cho số dư 0 ₫. PG17 từ cashier-live-catalog-44958496021, --archived-owner-http, PostgREST 14.1, Auth và Telegram giả lập. Lần đầu sau sửa thiếu bộ nhớ PG. Lần sau giới hạn Node 256 MB, đạt với cả paid và reconciled. Chứng từ khớp cho 0 ₫, lệch cho UNAVAILABLE và PAYROLL_AMOUNT_UNAVAILABLE, không trả chi tiết một phần. Bản gốc 450.000 ₫ giữ nguyên. Kỳ và chứng từ TEST dựng trực tiếp trong giao dịch hoàn tác, chưa thử quy trình trả lương thực tế.
- Kiểm kê SQL 2/2. --archived-off kiểm tra các luồng gốc khi khóa 69 bảng AI sau 237 migration, hàm đọc và quyền được phục hồi sau rollback. Chưa phân bổ chi phí lương tháng cho giải. Không dùng số dư còn nợ làm chi phí giải. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ec47c13a6.sha256 gồm 8 tệp, SHA-256 4758CEE6101CFC831597009EF93D12A5480B773C6FD35C7FBCD764DF282BFD01.

## VP-AI-07 · 337162d1a · 31/12/2026 · Phiếu bán thời gian và kỳ lương tháng

- PostgreSQL 17 từ schema lưu cục bộ, PostgREST, Auth và Telegram mô phỏng. Bản 20270130000081 chỉ đọc các đoạn làm việc đã quy đúng giải, so với kỳ lương bán thời gian của cùng dealer trong cùng CLB theo giờ Việt Nam. Không dùng ngày thanh toán để ghép kỳ. Cần đưa web tương thích lên trước SQL vì trình đọc cũ kiểm tra chặt các trường. Hoàn tác bằng ROLLBACK_20270130000081_assistant_pt_monthly_overlap.sql. Không thay Edge hoặc cờ.
- Ba phiếu TEST trong một kỳ khóa, nhiều đoạn giờ làm, chỉ một lần mỗi mã trong kỳ. Giữ nguyên 213.003 ₫. Bỏ qua lương toàn thời gian và kỳ cách hai tháng. Không trả mã dealer. Chạy lại cùng kết quả. Chưa thử phiếu trả khác tháng làm việc hoặc kỳ có dòng excluded. Chưa có kết luận trả trùng hay quy tắc phân bổ lương.
- Vitest 1 ca đỏ trước sửa, 50/50 ca liên quan đạt sau sửa. TypeScript Owner, Vite và kiểm kê SQL 2/2 đạt. Chromium 390/820/1440 kiểm mã kỳ, trạng thái, mã phiếu, tổng, chiều rộng và từ chối CLB khác. Ảnh tại D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-EpRh3W/pt-month-{390,820,1440}.png.
- --archived-off đạt các luồng gốc trước và sau 238 migration khi khóa 69 bảng AI. Hoàn tác khôi phục định nghĩa, chủ sở hữu và quyền. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-337162d1a.sha256 gồm 1034 tệp, SHA-256 D9F7390CB52221E32CCC2FA3A4705A5EE29C26F0FE95A1C9264A1CC4CD3D7D17.

## VP-AI-03/07 · 6a0b599b3 · 31/12/2026 · Nút Telegram cho yêu cầu còn ở AI

- Owner nhận thêm một hàng nút khi phân nhóm yêu cầu trong ngày hợp lệ và số còn ở AI lớn hơn 0. Tách khỏi phiếu nhân viên còn tồn và đăng ký chờ ghế. Đọc đúng bản đã gửi với supportGroup=case-open. Chỉ dẫn tới danh sách tại mốc chốt, không ghi hoặc phân công.
- Deno 74/74 và Vitest 12/12 ca liên quan đạt sau khi tái hiện lỗi trên cả bot và đường dẫn sau đăng nhập. TypeScript Owner và build Vite 1798687549590 đạt. Lần build giới hạn heap thấp đã lỗi, không dùng để kiểm thử.
- --booking-owner-http dùng PostgreSQL, PostgREST cục bộ, Telegram và đăng nhập mô phỏng. Ba yêu cầu TEST gồm một đã xác nhận, một còn ở AI, một chưa phân loại. Chromium 390/820/1440 đi theo URL trong nút, kiểm mã yêu cầu theo bản lưu và danh sách chờ ghế. Bản tin, biên nhận và bút toán Cashier bất biến. Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-vPdQMq/case-open-{390,820,1440}.png.
- Khi được duyệt cần triển khai web nhận nhóm mới trước Edge telegram-player-assistant. Không thêm migration hay cờ. Chưa thử trên thiết bị, tài khoản hoặc kênh thật, chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-6a0b599b3.sha256 gồm 1035 tệp, SHA-256 6BB6CD198A7EADA46F7D96495A1ABAC4ECFED016BB8E146DCB3A68A5979AE853.

## VP-AI-05/07 · e149d7544 · 31/12/2026 · Đơn xe và lịch đón

- SQL 20270130000082_assistant_ride_slots.sql đếm mã lịch đón riêng biệt từ chứng từ sử dụng xe theo CLB trong kỳ [start, endExclusive). Web nhóm mã đơn theo lịch. Telegram chỉ nhận số tổng hợp. Bản cũ thiếu mã hoặc nhóm lệch tổng thì web giữ số đơn và báo thiếu dữ liệu lịch. Số lịch có xác nhận trong ngày không chứng minh số xe thực chạy hay số hành khách ngoài tài khoản đã liên kết.
- 74/74 Deno, 18/18 Vitest liên quan, TypeScript Owner và kiểm kê SQL 2/2 đạt. Hai lần build thiếu bộ nhớ. Chromium 390/820/1440 dùng bản ESNext không nén 1798688272229. Bản Vite có nén 1798688430283 đã build đạt sau đó. Ảnh D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-EOjMXh/ride-slots-{390,820,1440}.png.
- --booking-owner-http trên PG17/PostgREST cục bộ, Telegram và Auth mô phỏng. Một tài khoản, hai đơn, hai lịch, loại mốc cuối kỳ. Ca riêng bổ sung đơn chung lịch trên bản sửa, vẫn một lịch, một tài khoản và giữ bản cũ. --campaign đạt sau khi kiểm hai nhãn thu đủ riêng cho toàn bộ đăng ký và nhóm bot. Đã kiểm duyệt, thu hồi, đồng thời, phát lại và biên nhận trong TEST.
- --archived-off với 69 bảng AI bị khóa sau 239 migration. Hoàn tác khôi phục định nghĩa, chủ sở hữu và quyền của hai hàm. Khi được duyệt cần web, migration 082 và Edge telegram-player-assistant. Không thêm cờ. Có ROLLBACK_20270130000082_assistant_ride_slots.sql. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e149d7544.sha256 gồm 2065 tệp, SHA-256 96022A08C89E1B20A02B562F6C8738251154643E56445B8415AF91E5158F3612.

## VP-AI-07 · ebc254a39 · 31/12/2026 · T475–T488

- Deno 14/14 ca bộ chọn và kiểm tra kiểu localTopicSwitch.ts đạt. Lệnh node tests/assistant/run-local.mjs --selector-http chạy grammY, PostgreSQL 17 và PostgREST qua loopback. Mô phỏng model cục bộ và Telegram, không gọi nhà cung cấp. Gửi lại từng câu và quyết định. Mỗi CLB có 14 lần gọi model và 28 biên nhận, không trả nội dung sai, không thay kho tri thức. CLB A có 14 phiếu chờ sau đồng ý, CLB B từ chối nên không có phiếu chuyển người. Không tính đã giải quyết.
- Dịch giờ sự kiện TEST sang ngày trước để đọc báo cáo sáng. Đối chiếu mã nguồn với từng yêu cầu, đúng CLB và số đo. Mỗi CLB có 13 lượt với 5 token đầu vào, 3 đầu ra, mỗi lượt 2 phần triệu USD theo đơn giá giả. T488 chưa rõ chi phí nên giữ dự toán 70 phần triệu USD và chưa công bố tổng. Không thử chi phí nhà cung cấp thực, lịch gửi thực hoặc UAT.
- acceptance-evidence.mjs kiểm SHA-256 và 5 dòng từng mã bổ sung, giữ bằng chứng Deno trước đó. D:/wt/vp-ai-deno-cache/continue-1230/selector-matrix-20261231104907.csv có 500 mã, 194 mã có dòng webhook riêng. Cả 500 chưa xác minh UAT. Chỉ thay bộ kiểm thử và sổ, không có migration, Edge hay cờ phát hành mới.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ebc254a39.sha256 gồm 5 tệp, SHA-256 BBADA4EEB5A23D0DDD92F740D5E8FAF780A732450FB80EA8E867AD36730FD409.

## VP-AI-07 · e95f2ce5a · 31/12/2026 · T461–T500

- T467 và T468 trước sửa trả 503 khi kết quả đọc FAQ lẫn bài nội bộ hoặc sai CLB. Webhook nay bỏ cả danh sách và mời gặp nhân viên, không gọi model hay trích nguồn. Lỗi kết nối vẫn trả 503 để thử lại. Deno 93/93 đạt, kiểm tra kiểu localTopicSwitch.ts đạt.
- --selector-http dùng grammY, PostgreSQL 17 và PostgREST cục bộ. Telegram và model mô phỏng. T461–T474 dùng phản hồi FAQ giả và thời điểm cố định, không kết luận RPC thật từng trả bài sai phạm vi. T475–T488 dùng RPC FAQ cục bộ, chạy lại do thay đổi đường đọc và nhóm báo cáo. Mỗi CLB có 28 yêu cầu, 14 không gọi model, 13 xác minh chi phí và 1 còn chờ. Mỗi yêu cầu có lời mời và quyết định. A đồng ý, B từ chối, không có ca AI tự giải quyết. Đã giữ log lỗi cú pháp SQL lần đầu và chỉ dùng lần hoàn chỉnh để đối chiếu.
- --quality-http kiểm thêm T489–T500 qua sáu ngôn ngữ với bộ đếm trước khi cấp ngân sách. Không yêu cầu nào tới cổng model. Đối chiếu 12 phiếu có đồng ý, 12 từ chối, 12 biên nhận nhân viên, 0 AI tự giải quyết. Kiểm dừng, mở lại và giữ biên nhận.
- D:/wt/vp-ai-deno-cache/continue-1230/kbflow-matrix-20261231105619.csv đối chiếu 500 mã, 220 mã có dòng webhook riêng, 5 dòng cho từng mã T461–T500. Cả 500 chưa UAT. Báo cáo sáng dùng giờ TEST dịch sang ngày trước. Chưa chạy kênh thật. Thay đổi Edge telegram-player-assistant chưa phát hành, không thêm migration hay cờ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e95f2ce5a.sha256 gồm 9 tệp, SHA-256 776FAA44FA9A5700C27EA51D893F6576CD7109A82BF30FDA4E09E4F43685207D.

## VP-AI-05 · a2e68cd4c · 31/12/2026 · Tìm lại mã hành trình

- Chat riêng /journeys chọn tối đa năm báo giá còn hạn hoặc hành trình đã có kết quả của liên kết hiện tại, xếp theo hạn báo giá. Nút ghi giờ bắt đầu dịch vụ sớm nhất theo UTC và tám ký tự đầu của mã. Sao chép rồi gửi /journey hoặc /bundle để tra cứu. Khi tắt bundle chỉ tra phần phòng và xe. Danh sách có kết quả dùng chỉ số tra cứu nếu bật, không phải đơn mới.
- Deno thất bại trước sửa, sau sửa kiểu đạt 14/14 ca liên quan. Kiểm kê SQL 2/2. PostgreSQL 17 và PostgREST cục bộ qua --journey-http khôi phục đúng biên nhận một phần sau khởi động lại, giữ nguyên tồn. Kiểm thêm sai CLB, bot, chat, tin cũ, thu hồi và liên kết lại. Telegram mô phỏng gửi lại lệnh từ copy_text, chưa UAT thao tác sao chép trên thiết bị thật.
- --archived-off kiểm 65 RPC và lịch, 240 migration, 69 bảng AI bị khóa và hoàn tác định nghĩa. Pending 20270130000083_assistant_journey_recent.sql và ROLLBACK tương ứng, Edge telegram-player-assistant, không thêm cờ. Không thao tác production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-a2e68cd4c.sha256 gồm sáu log, SHA-256 48C804B52DAACD7F93A1E535175E15F91469CA34AD969F9F4A31D64FDB85C1B1.

## VP-AI-03/04/05 · 96b81d62e · 31/12/2026 · T181–T195 và tra cứu gói

- --ticket-http qua grammY, PostgreSQL 17 và PostgREST cục bộ. Telegram mô phỏng. Kiểm không chứng từ, thu 400.000 trên 1.000.000, hoàn tiền, đã thu đủ chờ ghế và ghế đang dùng. T186–T195 thay từng trường của dữ liệu TEST. Mỗi lần chỉ thông báo đăng ký đã xác nhận và ghế cần kiểm tra. Khôi phục đúng dữ liệu và tra lại được bàn 7 ghế 4 sau từng ca. Giữ kết quả SQL ban đầu.
- --trip-http dùng thêm migration pending 20270130000083. Mô phỏng sao chép /bundle từ /journeys và gửi lại cả hai update sau khởi động lại. Hai biên nhận gắn đúng tài khoản đăng ký. Trong kỳ TEST có một tài khoản tra cứu, 15 lượt vé, 6 lượt hành trình gồm hai lượt mới, 0 lượt món. Hai bản Owner cùng kỳ giữ nguyên nguồn tra cứu, cập nhật trạng thái chờ ghế sang có ghế. Một đăng ký do bot tạo, hai khoản thu tổng 1.100.000, một đơn phòng hai đêm và một đơn xe. Không suy ra số yêu cầu tự giải quyết từ lượt tra cứu.
- Deno check localFood.ts và localOwnerHttp.ts đạt sau khi bỏ tùy chọn dòng lệnh không hỗ trợ. D:/wt/vp-ai-deno-cache/continue-1230/tickettrace-matrix-20261231110843.csv đối chiếu 500 mã, 235 mã có dòng webhook riêng. Cả 500 chưa UAT. Không thay đổi runtime, không chạy production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-96b81d62e.sha256 gồm năm tệp, SHA-256 865CC855D2F839F9C20353114E270665E294569AA14A5A87BB6F13D46E50B444.

## VP-AI-04 · 298056855 · 01/01/2027 · Khôi phục khi Telegram không sửa được báo giá

- Đăng ký mới và re-entry. Trước sửa hai ca xóa tin trả lỗi webhook. Nay chỉ khi Telegram trả lỗi 400 xác định tin đã mất hoặc không cho sửa, bot đọc lại assistant_quote_ticket trên liên kết hiện hành và đối chiếu loại vé, mã vé. Chỉ gửi /ticket kèm mã đã xác minh trong tin riêng được bảo vệ và không thông báo. Không xác nhận lần nữa trong nhánh khôi phục. Nếu không xác minh được thì hướng dẫn hỏi thu ngân, không gửi mã. Dừng khi tắt luồng. Lỗi Telegram khác vẫn được chuyển cho cơ chế thử lại.
- Deno 25/25 đạt và kiểm tra kiểu localRegistration.ts đạt. Lưu cả log lỗi tên biến lúc viết test và hai ca thất bại trước sửa. --register-http và --reentry-http dùng PostgreSQL 17, PostgREST cục bộ và Telegram mô phỏng. PostgREST tự thử khởi động lại một lần trước bài đăng ký mới. Sau khởi động lại, phát lại xác nhận đã lưu với tin bị xóa ở năm trạng thái mỗi loại. Tra lại đúng chưa xác minh thanh toán, đã thu đủ chờ ghế, đã hoàn tiền. Không trả mã sau thu hồi và sau liên kết sang người khác. So trước và sau từng ca, lượt chơi, đăng ký, báo giá, bút toán, yêu cầu hoàn và lượt miễn rake giữ nguyên.
- Bổ sung bằng chứng luồng, không cộng mã T mới. Chưa UAT Telegram thật. Edge telegram-player-assistant chưa phát hành, dùng lại migration pending 20270130000014 và cờ hiện có. Không thao tác production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-298056855.sha256 gồm sáu log, SHA-256 68244F51CE19E94CBC1003165B3E9ED5F88131C2B8098ACFE92AA5A5B57F592F.

## VP-AI-03/04 · 801c636bc · 01/01/2027 · Lượt tra vé trên báo giá

- Trước sửa cả hai nút tra vé đăng ký và re-entry trả trạng thái nhưng thiếu biên nhận KPI. Khi bật đo tra cứu, ghi sau khi Telegram nhận câu trả lời riêng có vé. Dùng mốc bắt đầu đọc trên Edge trước khi server kiểm tra liên kết vì ngày tin báo giá có thể đã cũ. Giữ cửa sổ thời gian và kiểm tra tài khoản của assistant_lookup_accepted. Lỗi ghi KPI không gửi lại phản hồi. Không tính chỉ dẫn /ticket khôi phục hay báo giá chưa có đăng ký.
- Deno 34/34 đạt sau sửa, kiểm tra kiểu localRegistration.ts đạt. --register-http và --reentry-http dùng PostgreSQL 17, PostgREST, bảng snapshot trích từ migration 013 và trigger ghi nguồn 015 cục bộ. Telegram mô phỏng. Mỗi bộ kiểm riêng ghi ba lượt tra vé cho một tài khoản gốc, gồm chờ trả, thu đủ chờ ghế và đã hoàn tiền. Đối chiếu update, tin trả lời, liên kết và mã biên nhận. Phát lại update thu đủ không tăng lượt. Thu hồi và đổi liên kết không thêm lượt. Giữ nguyên đăng ký, lượt chơi, báo giá, bút toán, hoàn tiền và lượt miễn rake.
- Mô phỏng cửa sổ 24 giờ trên dữ liệu TEST. Không chạy bộ lập lịch hoặc gửi bản tin thật. Chỉ đo nút, tắt thu thập ở lệnh văn bản trong fixture này. Không suy ra số đơn hay số việc tự giải quyết từ lượt tra. Giữ 235 mã có dòng webhook riêng, còn UAT. Edge telegram-player-assistant chưa phát hành, không thêm migration hoặc cờ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-801c636bc.sha256 gồm năm log, SHA-256 4D3EC8EC55F70C83E2D3F8D4E0205C7C86F770A13A1D2A7CEA27AD81ECF22004.

## VP-AI-07 · ac4a900a0 · 01/01/2027 · Giải thích thời gian tiết kiệm

- Bản tin Owner dùng số liệu của cùng lần gửi, CLB, ngày và phiên bản. Đối chiếu tổng thời gian thủ công ước tính trừ thời gian xử lý và sửa lại với kết quả lưu. Phiếu tiếp nối không cộng thêm trung vị thủ công. Thiếu mẫu không công bố tổng giờ. Bản cũ vẫn đọc được. Không tính lại hoặc sửa biên nhận lịch sử.
- Deno Owner 75/75 đạt, gồm nửa giây, số âm, toàn phiếu tiếp nối, mâu thuẫn tổng và giới hạn 4096 ký tự. Lưu log thử ban đầu thiếu kiểu, ca chưa có chi tiết và ca bản tin dài làm rơi cảnh báo nhắc lịch trước khi rút gọn lời giải thích. Kiểm kê 2/2 đạt.
- --archived-reminder trên PostgreSQL 17 cục bộ kiểm ba phiếu, hai tiếp nối. Thủ công ước tính 100 giây, xử lý 90, sửa lại 30, tốn thêm 20. Kiểm đối chiếu biên nhận không đổi, gửi đồng thời và hoàn tác. Deno kiểm phần trình bày bằng dữ liệu mô phỏng riêng. --archived-off kiểm 65 RPC và lịch, thao tác gốc sau 241 migration với 69 bảng AI bị khóa, hoàn tác định nghĩa, chủ sở hữu và quyền. Không chạy Telegram thật, chưa UAT.
- Pending 20270130000084_assistant_effort_components.sql và ROLLBACK tương ứng. Edge telegram-player-assistant, không thêm cờ. Không thao tác production. D:/wt/vp-ai-deno-cache/continue-1230/evidence-ac4a900a0.sha256 gồm bảy log, SHA-256 9AD84A003DC81352F69161B1AC457BD784BD4867F5FDCE7C09DCA8982E400D00.

## VP-AI-07 · 751107764 · 01/01/2027 · Số đơn theo chứng từ F&B

- Bản tin Owner đếm đơn thu, đơn hủy, trong đó có đơn thu kỳ trước, tách nguồn bot và nhân viên có AI hỗ trợ. Một đơn thu và hủy cùng ngày hiện trong cả hai hoạt động, không cộng vào tổng tạo mới lần hai. Hủy chưa xác nhận hoàn tiền. Bản rút gọn ưu tiên số tiền và cảnh báo vận hành, có thể bỏ số đơn chi tiết theo nguồn.
- Deno Owner 76/76 đạt sau sửa, kiểm tra kiểu localTopicSwitch.ts đạt. Lưu log ca thiếu số đơn và bản dài mất cảnh báo trước sửa. Kiểm kê 2/2. PostgreSQL 17, PostgREST và Telegram mô phỏng qua --archived-owner-margin. Lần đầu bị ngắt, chỉ lấy kết quả lần 120909. CLB A có một đơn bot thu kỳ trước hủy 70.000 ₫ và một đơn có AI hỗ trợ thu 30.000 ₫. CLB B cả hai nguồn bằng 0. Kiểm tra thêm một đơn thu rồi hủy trong kỳ trên bản sao JSON và chặn trùng mã giữa hai nguồn. Hai tiến trình, mỗi CLB một bản, giữ biên nhận V2 qua hoàn tác.
- --archived-reminder kiểm trường hợp chuyển về V1, --archived-off kiểm 65 RPC và lịch, nghiệp vụ gốc khi khóa 69 bảng AI sau 242 migration, hoàn tác định nghĩa và quyền. Pending 20270130000085_assistant_food_order_counts.sql và ROLLBACK tương ứng. Edge telegram-player-assistant, không thêm cờ. Chưa UAT, không thao tác production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-751107764.sha256 gồm chín log, SHA-256 E0B2205093E4C70B86FC96C02576A3619C3FC3BAD14E9885B65A42CC14A4498D.

## VP-AI-04 · 9f7fc52bd · 01/01/2027 · T197–T206, T208, T209

- --register-http chạy trên PostgreSQL 17, PostgREST và grammY cục bộ với Telegram mô phỏng. Giải cùng tên của CLB khác không có báo giá. Gửi lại một yêu cầu giữ đúng mã và giá 1.100.000 ₫. Chat khác không xác nhận được. Chưa đồng ý không ghi đăng ký. Thay phí dịch vụ lên 50.000 ₫ và hết hạn đều yêu cầu báo giá lại. Hai xác nhận đồng thời khi giá mới hợp lệ cùng một mã 1.150.000 ₫. Số lượt miễn rake đã dùng vẫn là một, đăng ký mới không được miễn. Kiểm gửi lại sau thu hồi.
- --reentry-http từ chối khi còn chơi, vượt cấp độ đăng ký muộn và đổi định danh lượt nguồn TEST. Khôi phục dữ liệu giả trước khi đối chiếu đăng ký lại thành công và hoàn tiền. Deno check localRegistration.ts đạt. T196 và T207 giữ kiểm tra DB gốc.
- D:/wt/vp-ai-deno-cache/continue-1230/regflow-matrix-20270101121642.csv có đủ 500 mã, 247 mã có dòng webhook riêng. Tất cả chưa UAT. Chỉ sửa kiểm thử, không đổi runtime hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-9f7fc52bd.sha256 gồm bốn tệp, SHA-256 717186E18CA8981050DF96DF5360FA31D4B8C5FCA325FCCDD58C01DFB49C7B44.

## VP-AI-04 · 25a8ecf9f · 01/01/2027 · T210–T215

- Khi server trả null cho lựa chọn gói, bot hướng dẫn lấy một báo giá mỗi dịch vụ và đợi báo giá cũ hết hạn. Deno kiểm sáu ngôn ngữ và menu cũ. Lỗi mạng vẫn dùng thông báo chưa xác minh. Không đổi migration hoặc cờ.
- --reentry-bundle-http dùng PostgreSQL 17, PostgREST và grammY cục bộ, Telegram mô phỏng. Tạo báo giá phòng qua RPC với tồn một phòng, hai báo giá re-entry qua webhook. Không tự chọn, không giữ phòng trước khi xác nhận. Khi báo giá đầu hết hạn, hiển thị tổng 1.100.500 ₫. Nút xác nhận riêng chỉ trỏ đến gói.
- Hai lần bấm đồng thời và thử lại sau khởi động lại Deno trả cùng biên nhận. Tra gói đối chiếu đúng mã phòng, lượt nguồn thứ hai và 1.100.000 ₫ đang chờ thanh toán. Một phòng, một re-entry, không thêm lượt miễn rake hay biến động Cashier. Đã kiểm gỡ RPC tra cứu trong fixture.
- D:/wt/vp-ai-deno-cache/continue-1230/rebundle-matrix-20270101122239.csv có 253 dòng webhook riêng, 500 mã chưa UAT. Chỉ dùng log HTTP 20270101122143 cho đối chiếu. Hai lần trước dừng do bộ giả lập xử lý bàn phím undefined và so sánh dư lệnh tra cứu cuối tin.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-25a8ecf9f.sha256 gồm chín tệp, giữ cả lần lỗi. SHA-256 49C3C6D1FA8CEA5BEF3FCF36394CED1A44A90328A3055BABD391D5AA35DC0C12. Chưa triển khai Edge hoặc thử kênh thật.

## VP-AI-04 · 8420a41e3 · 01/01/2027 · T216–T230

- --ticket-scope-http dùng PostgreSQL 17, PostgREST và grammY cục bộ với Telegram mô phỏng. T220, T221 và T223 chỉ kiểm qua API bằng vai trò TEST. Mười hai ca còn lại có dòng webhook riêng. Kiểm tra Deno localFood.ts đạt. Không đổi runtime, migration hoặc cờ.
- Vé re-entry đã hủy không báo đã hoàn tiền. Tin trước liên kết, khác bot, khác chat, thiếu ngày, ngày tương lai, mã không hợp lệ hoặc không có trong hệ thống đều không trả vị trí. Sau gỡ liên kết và đổi tài khoản TEST, không đọc được vé cũ.
- Đối chiếu đúng phiên tại bàn 7 ghế 4. Chuyển ghế khi thiếu bằng chứng chỉ báo cần kiểm tra. Sau khi có bằng chứng, Floor từ chối vé cũ và bot trả ghế 6. Đóng phiên thì ẩn tọa độ.
- Đối chiếu snapshot Owner với sáu mã sự kiện và mã tin trả lời riêng, một tài khoản, không tăng khi gửi lặp. Không đổi dữ liệu đăng ký hay biến động Cashier. Chưa UAT hoặc thử kênh thật.
- D:/wt/vp-ai-deno-cache/continue-1230/tscope-matrix-20270101122755.csv gồm 500 mã, 265 dòng webhook và ba dòng API vé riêng. Log 20270101122715 kiểm thêm mã tin từng lần trả lời. D:/wt/vp-ai-deno-cache/continue-1230/evidence-8420a41e3.sha256 gồm năm tệp, SHA-256 BF2CEE861B9B8026AF3B066F4F7B9523C8F64230FBB5A5E9AF3BF12F5CDC4A96.

## VP-AI-04 · 9deb74462 · 01/01/2027 · Khôi phục biên nhận khi mất phản hồi Cashier

- Nếu RPC xác nhận mất phản hồi và tra vé đang bật, bot đọc lại đúng báo giá qua assistant_quote_ticket. Chỉ trả trạng thái và mã khi loại đăng ký, liên kết và biên nhận khớp. Không xác nhận thêm để khôi phục. Chưa có biên nhận hoặc tra vé tắt thì vẫn giữ cơ chế trả lỗi cho Telegram thử lại. Không thay migration hay cờ.
- Deno registration_test.ts đạt 3/3 sau khi hai ca mất phản hồi tái hiện lỗi. Đã kiểm loại không khớp, chưa có biên nhận và tắt trong lúc đọc. Deno check localRegistration.ts đạt.
- --register-http và --reentry-http với PostgreSQL 17, PostgREST và Telegram mô phỏng. Mỗi luồng bấm hai lần đồng thời và bỏ hai phản hồi thành công sau khi đã ghi. Đếm hai lần đọc lại, không phát sinh lệnh xác nhận thứ ba. Đối chiếu cùng mã chờ thanh toán, đúng giá, không tăng lượt miễn rake, không tính khôi phục là lượt tra của khách. Đã kiểm gỡ RPC đọc trong fixture.
- T196 kiểm trực tiếp quyền EXECUTE của hai RPC xác nhận trong PostgreSQL. T207 dùng báo giá re-entry qua webhook và kiểm từ chối đăng ký sai loại ở SQL, không tiêu thụ báo giá. Không tính hai ca này là kiểm thử trình duyệt hay webhook độc lập.
- D:/wt/vp-ai-deno-cache/continue-1230/qloss-matrix-20270101123216.csv có 500 mã chưa UAT. T181–T230 có 45 dòng webhook, ba dòng API và hai dòng SQL riêng. D:/wt/vp-ai-deno-cache/continue-1230/evidence-9deb74462.sha256 gồm bảy tệp, SHA-256 5DE285ED0C4FCB4F97C36333FFE976473653DB4A212094291B4D7A3338729C0E. Chưa thử kênh thật hoặc production.

## VP-AI-05 · ec2465309 · 01/01/2027 · T231–T240

- Sau khi mất phản hồi xác nhận hoặc hủy báo giá phòng, xe, bot đọc lại trạng thái một lần, kiểm tra mã hành trình và điều khoản từng đơn trước khi hiện biên nhận. Nếu kết quả vẫn chưa rõ, khách có thể tra lại bằng /journey. Khi chưa xác minh được chat lúc mở báo giá, bot không nhắc lại mã. Danh mục trống có hướng dẫn riêng cho sáu ngôn ngữ.
- Deno booking_test.ts tái hiện lỗi và đạt sau sửa. Deno check localJourney.ts đạt. --journey-http dùng PostgreSQL 17, PostgREST và Telegram mô phỏng. Kiểm suất khác CLB, ba suất đúng liên kết, gửi lặp vẫn một báo giá, khôi phục đúng bản xem trước, chat khác không xem hoặc xác nhận được.
- Khách thứ hai đặt xe cuối cùng giá 80 ₫ TEST. Khách thứ nhất vẫn giữ hai đêm Twin tổng 1.001 ₫ TEST. Giả lập mất phản hồi sau ghi ở cả hai lượt xác nhận và khi hủy báo giá trước đó. Mỗi lượt chỉ gửi một lệnh ghi và đọc lại trạng thái. Tra lại sau khởi động lại Deno, mất tin hoặc bấm nút cũ giữ nguyên mã và tồn. Tổng tăng đúng ba suất, CLB còn lại không đổi. Đã kiểm gỡ và áp dụng lại phạm vi báo giá, gỡ RPC danh sách gần đây trong fixture.
- D:/wt/vp-ai-deno-cache/continue-1230/jourrecover-matrix-20270101123627.csv có 275 mã với dòng webhook riêng, cả 500 mã chưa UAT. D:/wt/vp-ai-deno-cache/continue-1230/evidence-ec2465309.sha256 gồm bảy tệp, SHA-256 49D69B9FBB6687437EE44033B9F360E48759BF7A03DCF26946D23C23D42446C9. Chưa kiểm nhà cung cấp thật, chưa phát hành.

## VP-AI-05 · 95b8720d6 · 01/01/2027 · T241–T252

- Bot hướng dẫn khách chọn ít nhất một suất, chọn các đêm liên tiếp và lấy báo giá mới sau hết hạn bằng sáu ngôn ngữ. Không gọi RPC tạo báo giá nếu thiếu mã suất, chọn trùng hoặc chưa chọn gì. Server vẫn kiểm tra tồn, giá, giờ và tính liên tục của các đêm.
- Deno booking_test.ts và journey_test.ts tái hiện lỗi trước sửa. Sau sửa cùng bundle_test.ts đạt 6/6. Deno check localJourney.ts đạt. --journey-http chạy lại T231–T240 do thay đổi xử lý báo giá /book, thêm T241–T252 trên PostgreSQL 17, PostgREST cục bộ và Telegram mô phỏng.
- Đổi giá đêm thứ hai sau báo giá hai đêm giữ nguyên mã đơn, trạng thái NEEDS_REVIEW và tổng xác nhận 0. Đọc báo giá hết hạn hai lần và bấm xác nhận không đổi bản ghi. Chín trường hợp chọn sai không tạo báo giá và không đổi số suất đã giữ. T245 kiểm thiếu phần mã trên nút mô phỏng, giữ bằng chứng SQL gốc với NULL. Chưa thử kênh hay nhà cung cấp thật.
- D:/wt/vp-ai-deno-cache/continue-1230/jinputs-matrix-20270101124028.csv gồm 287 mã có dòng webhook riêng, 500 mã chưa UAT. D:/wt/vp-ai-deno-cache/continue-1230/evidence-95b8720d6.sha256 gồm sáu tệp, SHA-256 FAF9630C1F807BB6DBD22AE9D5CD5A94B59176BBD24AA5BBA7BA30A67C4973B2. Không đổi migration, cờ hoặc production.

## VP-AI-05 · 79fd596a9 · 01/01/2027 · T253–T270

- Gắn nút chia sẻ với nội dung bản xem trước. Từ chối tin chuyển tiếp khi xác nhận, rút thông tin hoặc yêu cầu hủy. Nút chia sẻ giờ đến cũ chưa có dấu đối chiếu sẽ yêu cầu khách kiểm tra lại, cần tạo bản xem trước mới bằng /arrival. Server vẫn xác minh liên kết, chuyến xe và bản mới nhất. Không đổi migration, Edge đang chạy hoặc cờ.
- Deno serviceStop_test.ts đạt 12/12 sau khi tái hiện ba trường hợp tin chuyển tiếp. Deno check localJourney.ts đạt. --journey-http với PostgreSQL 17, PostgREST và Telegram mô phỏng. T253–T264 gồm bảy ca webhook và năm ca đọc API. Giờ nháp không hiện trên danh sách, bấm lại không nhân đôi, không nhận nội dung đã sửa hoặc bản cũ, giữ giờ cũ đến lúc khách xác nhận thay đổi. Chuyến đến trễ được đánh dấu kiểm tra, giờ xe không đổi. Hủy chờ duyệt vẫn giữ xe. Duyệt qua API bằng chứng từ TEST trả đúng một chỗ và loại dữ liệu chuyến bay khỏi danh sách.
- Kế thừa T265–T270 từ stock-XQjlim/journey-checks.json sau đối chiếu SHA-256 và checkJourney. Không chạy lại. journey-race.mjs, journey.pg17.sql, arrival.pg17.sql và các migration hành trình dùng trong bài đồng thời không đổi từ e0e66f678. T231–T270 có 29 dòng webhook, năm API điều phối và sáu PostgreSQL nhiều kết nối.
- D:/wt/vp-ai-deno-cache/continue-1230/etaflow-matrix-20270101124628.csv có 294 mã với dòng webhook riêng, 500 mã chưa UAT. Chỉ log HTTP 20270101124504 dùng đối chiếu. Ba lần trước dừng do nạp trùng manifest, thiếu tham số và bộ mô phỏng gộp nội dung cảnh báo vào tin trả lời. D:/wt/vp-ai-deno-cache/continue-1230/evidence-79fd596a9.sha256 gồm chín tệp, SHA-256 3CD464CF04D593B339B750E9FF98596F0EAAC517E021F9BE0FCC8DC1B1940D98. Chưa thử kênh hay nhà cung cấp thật.

## VP-AI-05 · bb9d50282 · 01/01/2027 · T271–T300

- Bot báo thực đơn trống và hướng dẫn kiểm tra lại giá, ghế bằng sáu ngôn ngữ. Khi mất quyền xem, bot không nhắc lại mã báo giá.
- Deno kiểm tra kiểu và 3 ca menu đạt. PostgreSQL 17 và PostgREST cục bộ với Telegram, bếp và thu tiền mô phỏng. Chạy run-local.mjs với --food-flow-http đạt 22 mã qua webhook và 8 mã API trên cùng đơn. Ca đầu thiếu thiết lập mất bằng chứng Floor đã được sửa trong fixture. Sổ trỏ đến log thành công 125122.
- --service-http kiểm tra hội thoại sáu ngôn ngữ. Dùng --ticket-service-http cho vé, thanh toán một phần, đổi ghế, mất phản hồi và thu hồi liên kết vì nhánh cũ bị lệnh hội thoại che khuất. Cả hai đạt.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-bb9d50282.sha256 gồm chín tệp, SHA-256 1054977B6B99A7AD894A4EEA6A08976823D88D48094CDB7523F9DECAA7A1B619. Chưa thử kênh thật, UAT hoặc production.

## VP-AI-07 · 2eed6d440 · 01/01/2027 · Trung vị thời gian

- Đối chiếu sổ 500 mã tại bb9d50282. Kế thừa 40 kết quả PostgreSQL T351–T390 theo từng mã, trạng thái, tổng tiền, tồn và đơn. Không chạy lại giao dịch.
- Đầu vào đo theo giây nguyên. Một mẫu duy nhất hoặc một phiếu với số mẫu lẻ không thể tiết kiệm lẻ nửa giây. Bản tin Telegram Owner yêu cầu đối soát nếu gặp mâu thuẫn này. Nhiều nhóm có tổng số mẫu lẻ vẫn có thể có trung vị lẻ nửa giây.
- Deno ownerRuntime_test.ts tái hiện trước sửa, sau sửa đạt 77/77 với dữ liệu giả. D:/wt/vp-ai-deno-cache/continue-1230/evidence-2eed6d440.sha256 gồm hai log, SHA-256 D662AC3076E645E33EB01935B6F9F0FDA3A600134A643C2EDBC4D3691C986CF0. Chưa gửi Telegram thật, UAT hoặc phát hành.

## VP-AI-07 · 046f20296 · 01/01/2027 · Chi phí trên bản tin rút gọn

- Tính trên cùng nhóm Telegram, cộng lượt hỏi tiếp trước khi làm tròn. Khi đủ nguồn, giữ chung ba mức bình quân USD và tỷ lệ không gọi model. Nếu trạng thái chưa rõ thì báo chờ đối soát. Không thay số hội thoại thiếu bằng số yêu cầu. Ưu tiên công việc đang mở, hạn phản hồi, chờ ghế và đơn dịch vụ. Khi không đủ 4.096 ký tự cho cả nhóm chi phí, xem chi tiết qua liên kết cùng revision.
- Deno tái hiện mất nhóm chi phí. Sau sửa đạt 77 ca ownerRuntime_test.ts và một ca bổ sung kiểm tra giới hạn ký tự. --topic-http trên PostgreSQL 17 và PostgREST cô lập với Telegram mô phỏng đạt 52 sự kiện, hai CLB, sáu ngôn ngữ và 12 mã yêu cầu. Bản tin gửi một lần cho CLB thử, sáu yêu cầu, ba đã giải quyết có xác nhận, ba còn mở. Đối chiếu chi phí, đọc lại và rollback cục bộ đạt.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-046f20296.sha256 gồm tám tệp, SHA-256 36FB2A73AA68D45904E53F7252FFA1CEFCF1DCB4AD191766E05885EB79F07C11. Log thành công rate-final, rate-coverage và rate-topic-20270101130123. Không đổi DB hay cờ. Chưa gửi thật, UAT hoặc phát hành.

## VP-AI-03/07 · 858451938 · 01/01/2027 · Bốn nhóm yêu cầu trên bản tin

- Chỉ hiện nút khi số lượng nhóm dương và phân loại khớp tổng, tách yêu cầu chuyển người khỏi tổng số phiếu nhân viên chưa đóng. Giữ CLB, ngày và revision sau đăng nhập. Không ghi hay phân công.
- Tái hiện Deno thiếu nút và Vitest mất ba liên kết. Sau sửa Deno 78/78, Vitest 18/18 ca liên quan, TypeScript Owner đạt. Build Vite đầu thiếu cấu hình TEST, không vào được đăng nhập. Build 1798783861007 đặt VITE_ASSISTANT_OWNER=true với API loopback đạt.
- --booking-owner-http với VINPOKER_TEST_SHORTCUTS=1 dùng PostgreSQL 17, PostgREST cục bộ, Telegram và Auth mô phỏng. Mở từ nút, đối chiếu từng mã của ba yêu cầu TEST trên Chromium 390/820/1440 và kiểm tra nhóm chờ ghế. Bản chốt, biên nhận và bút toán Cashier không đổi. Ảnh tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-EIFlTz.
- Nhóm chuyển người không có trong bộ chứng từ trên. VINPOKER_TEST_SHORTCUTS=staff dùng owner-route.local.cjs với phản hồi web mô phỏng riêng, kiểm mã yêu cầu và phiếu gốc chờ nhận ở cả ba kích thước. Ảnh cùng thư mục cha, vp-owner-route-0GgjGB. Chưa đối chiếu nút này với PostgREST, chưa thử thiết bị thật hoặc UAT.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-858451938.sha256 gồm 2070 tệp, SHA-256 68409DE02FFD02EDE6477793217FAD88F229CBE1B606CCCC6EBC372A9440C583. Khi được duyệt cần đưa web hỗ trợ nhóm mới lên trước Edge telegram-player-assistant. Không thêm migration hay cờ. Chưa phát hành.

## VP-AI-03/07 · 330390555 · 01/01/2027 · T489–T500 từ tin nhắn tới phiếu gốc

- Kế thừa build 1798783861007 đã xác minh SHA-256 theo evidence-858451938.sha256. Chỉ sửa bộ kiểm thử và sổ. Deno check --frozen đạt. Chạy --quality-http với VINPOKER_TEST_SHORTCUTS=handoffs và VINPOKER_OWNER_BUILD trỏ tới build trên. PostgreSQL 17 và PostgREST cục bộ, webhook, Telegram và đăng nhập mô phỏng. Hai CLB TEST, sáu ngôn ngữ, 12 đồng ý, 12 từ chối, không gọi model hay tạo trùng khi thử lại.
- Chromium 390/820/1440 mở URL từ từng nút sau đăng nhập. Đối chiếu đúng CLB, ngày và revision, 12 nguồn và mã phiếu gốc qua từng yêu cầu T489–T500. Mười phiếu đã đóng, T499 đang xử lý và T500 chờ nhận. Danh sách tồn chỉ có hai phiếu mới chưa đóng và một phiếu chờ từ hôm trước. Không tính phiếu cũ vào 12 yêu cầu mới. Biên nhận, khôi phục, thử lại và rollback đạt trong cụm tách biệt.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-i80sAQ. Sổ 500 mã giữ 316 liên kết theo dòng webhook, 12 mã có thêm sáu dòng kết quả nhóm trên web. D:/wt/vp-ai-deno-cache/continue-1230/evidence-330390555.sha256 gồm mười tệp, SHA-256 D1F68C8F45D6B065E5132D27DDFAB1AF5CECF0469D190BD8EFB8ADE43C0DB807. Chưa kiểm tra thiết bị, kênh thật, UAT hoặc production.

## VP-AI-03/07 · bba7367fa · 01/01/2027 · Đơn bot tạo và ghế cần kiểm tra

- Hai nút đọc từ cùng số liệu của bản tin. Chỉ hiện khi tổng hợp lệ và dương. Dẫn tới cùng CLB, ngày, revision sau đăng nhập. Kiểm tra ghế áp dụng cho nhóm thu đủ toàn CLB tại thời điểm lập bản tin. Không suy ra vị trí hiện hành.
- Tái hiện thiếu nút và mất nhóm sau đăng nhập. Deno 79/79, Vitest 22/22 ca điều hướng, Deno check localOwnerHttp.ts và TypeScript Owner đạt. Build Vite 1798784591104 chỉ dùng API loopback và VITE_ASSISTANT_OWNER=true.
- VINPOKER_TEST_SHORTCUTS=1 với --booking-owner-http, PostgreSQL 17, PostgREST cục bộ, Telegram và Auth mô phỏng. Chromium 390/820/1440 mở đúng tám mã theo bốn nhóm gồm ba đăng ký, một phòng, một xe và ba F&B kể cả đơn đã hủy. Một lượt cần kiểm tra thuộc toàn CLB, không thuộc nhóm bot tạo. Một lượt khác chờ ghế. Kiểm tra lại nhóm yêu cầu, giữ nguyên bản lưu, biên nhận và bút toán Cashier.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-5e0rkV. D:/wt/vp-ai-deno-cache/continue-1230/evidence-bba7367fa.sha256 gồm 1050 tệp, SHA-256 992A3D628B99C4B6CAF4C7D29EF40A09146C87BF6BE0E2EE61666523B75F66BA. Chưa thử thiết bị thật, UAT hay production. Khi được duyệt cần phát hành web trước Edge telegram-player-assistant. Không thêm migration hay cờ.

## VP-AI-03/07 · e34015628 · 01/01/2027 · Tài khoản Telegram đã phục vụ

- Nút theo tổng đã kiểm tra của bản tin, không cộng riêng hai kênh. Khi chỉ có bằng chứng CSKH, giữ nhãn và đường dẫn riêng. Thiếu dữ liệu, tổng không hợp lệ hoặc bằng 0 thì không thêm nút. Giữ đúng CLB, ngày và phiên bản sau đăng nhập.
- Deno 79/79, kiểm tra kiểu hai bộ chạy Deno và TypeScript Owner đạt. Vitest 49 ca liên quan đạt, bộ ngày thiếu URL TEST lúc nạp nên chạy riêng với loopback đạt 31/31. Build 1798784974782 đúng dữ liệu nhưng ảnh 390 px cho thấy vị trí cuộn lệch sau khi báo cáo phía trên tải xong. Build 1798785236946 đã sửa, bổ sung kiểm tra khung và từng tiêu đề không bị che.
- --archived-owner-http với VINPOKER_TEST_SHORTCUTS=peers và VITE_ASSISTANT_OWNER=true lúc build. PostgreSQL 17, PostgREST cục bộ trên schema lưu 44958496021, Telegram và Auth mô phỏng. Chromium 390/820/1440 mở liên kết từ nút tổng hợp, kiểm đủ 11 chỉ CSKH, hai chỉ tra cứu và một dùng cả hai, tổng 14. Phân biệt 15 tài khoản có tin xếp hàng. Bản chỉ CSKH dùng URL thử cùng định dạng và một mã đại diện từ PostgREST. Nút CSKH kiểm riêng qua Deno. Kiểm tra lại rollback và biên nhận Owner.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-v85oKJ. D:/wt/vp-ai-deno-cache/continue-1230/evidence-e34015628.sha256 gồm 2067 tệp, SHA-256 6E1489B6CDFBDD17CFFED164DEA3F100C340D5EF91994D6C3F146CBF67CCBA88. Chưa thử thiết bị thật, UAT hoặc production. Khi được duyệt cần đưa web lên trước Edge telegram-player-assistant. Không thêm migration hay cờ.

## VP-AI-07 · e41c04c16 · 01/01/2027 · Đối chiếu thời gian từ bản tin

- Nút chỉ hiện khi có nhóm đo hợp lệ. Bản đầy đủ ghi số phiếu, bản thiếu ghi số chưa đủ dữ liệu trên tổng phiếu. Sau đăng nhập, web chỉ đọc assistant_support_version và assistant_effort_receipt theo CLB, ngày và revision. Không mở trình nhập, không tự lấy số đo mới thay thế. Khi quyền thay đổi thì đóng báo cáo.
- Deno 80/80, Vitest 36 ca đường dẫn và tóm tắt, 24 ca số đo, TypeScript Owner và build Vite 1798785645719 đạt. Lần đầu bộ chạy nạp RPC 096 sau trình duyệt, đã chuyển lên trước PostgREST. Lần thứ hai đo vị trí sau khi bấm mẫu làm cuộn màn hình, đã kiểm riêng vị trí ban đầu và khả năng nhìn thấy từng mẫu.
- VINPOKER_TEST_SHORTCUTS=work, PostgreSQL 17 và PostgREST cục bộ, Auth và Telegram mô phỏng. Chromium 390/820/1440 mở từ nút. --booking-owner-http bản 4 có mẫu 60 và 91 giây, xử lý 60, sửa lại 40, tốn thêm 24,5 giây. --archived-owner-http bản 1 chỉ đủ 1/10 phiếu, thiếu giờ 8, thiếu mẫu 1, không ngoại suy. Rollback và biên nhận giữ nguyên.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-uaMkyD và vp-owner-route-QIPYsI. D:/wt/vp-ai-deno-cache/continue-1230/evidence-e41c04c16.sha256 gồm 1047 tệp, SHA-256 93EE3905F22494299CBD49D6008AF7D41387314A2DC129771F4BEF0895EEDD4F. Cần phát hành web trước Edge telegram-player-assistant khi được duyệt. Không thêm migration hay cờ. Chưa thử thiết bị, kênh thật, UAT hoặc production.

## VP-AI-07 · 0c8652c75 · 01/01/2027 · Đối chiếu bổ sung lương

- Giữ nguyên tổng trên sổ. Khi nhiều khoản bổ sung lương đã trả cùng giải trong ngày có đủ chuỗi điều chỉnh, so tổng với từng phiếu nếu không khớp cả lô. Mỗi phiếu cùng giá trị là một khả năng riêng. Chưa đủ căn cứ xác định trùng, chưa phân bổ lương tháng hay kết luận biên đóng góp.
- Vitest tái hiện hai lỗi với một và nhiều phiếu cùng số tiền. Sau sửa đạt 66 ca liên quan, TypeScript Owner và Vite 1798786277534 đạt. PostgreSQL 17 từ cashier-live-catalog-44958496021 và PostgREST 14.1 cục bộ, Auth và Telegram mô phỏng. --archived-owner-http với VINPOKER_PT_OVERLAP=1 và VINPOKER_PG_DIGEST_V2=1.
- Chromium 390/820/1440 bản 1 đối chiếu 41.000 và 30.000 ₫ với đúng phiếu 71.000 ₫ trong ba phiếu, tổng giữ 213.003 ₫. Không gọi thêm RPC khi mở mục, CLB khác bị từ chối, rollback đạt. Chưa thử thiết bị thật, UAT hay production. Thay đổi này không thêm migration, Edge hoặc cờ.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-2SO9vt. D:/wt/vp-ai-deno-cache/continue-1230/evidence-0c8652c75.sha256 gồm 1035 tệp, SHA-256 64E233E616507F522815004CC96952DEC5D22CB616AC5297B51A744E75822C54.

## VP-AI-07 · b2fddbca7 · 01/01/2027 · Phí và nghĩa vụ theo mã giải

- Dùng chứng từ CRM, Cashier, vận hành và payout đã kiểm cùng bản Digest V2. Ghép theo mã giải sau đối chiếu mã đăng ký và bút toán. Chỉ hiển thị phần phí đã khớp. Tách thưởng cá nhân, giải thường, khoản bù toàn sự kiện và nghĩa vụ còn lại. Thiếu mã tương ứng không suy ra đã trả hết. Lỗi tải lại xóa phần ghép. Không tính biên đóng góp khi còn thiếu chi phí.
- Trước sửa thiếu năm trường hợp. Vitest 42/42, kiểm lại 14 ca trong nhóm sau bổ sung giờ chốt địa phương và lỗi tải lại. TypeScript Owner, Vite 1798786703951 đạt. Ba loại thưởng cùng mã giải đã kiểm bằng RPC mô phỏng.
- --archived-owner-http với VINPOKER_TEST_SHORTCUTS=finance và VINPOKER_PG_DIGEST_V2=1. PG17 từ cashier-live-catalog-44958496021, PostgREST 14.1 cục bộ. Auth và Telegram giả lập. Chromium 390/820/1440 bản 1, hai đăng ký cùng giải khớp rake 24.000 ₫ và phí dịch vụ 10.000 ₫. Không gán khoản còn phải trả 2.900.000 ₫ của các giải khác. Khôi phục 012 đạt. Chưa chạy cùng mã giải có thưởng qua PostgreSQL, thiết bị thật, UAT hay production. Không thêm migration, Edge hoặc cờ phát hành.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-fpZBcr. D:/wt/vp-ai-deno-cache/continue-1230/evidence-b2fddbca7.sha256 gồm 1097 tệp, SHA-256 C3BDA5AE541BBEA000B14F389652BF7104477071694FDBACBEA8B3EFC9DCA9C9.

## VP-AI-07 · c09a0ab49 · 01/01/2027 · Cùng giải, chi sau bản tin

- --archived-owner-http, VINPOKER_TEST_SHORTCUTS=prize và VINPOKER_PG_DIGEST_V2=1. PostgreSQL 17 từ cashier-live-catalog-44958496021, PostgREST 14.1. Hai CLB TEST cục bộ, Telegram và Auth giả lập. Dùng dòng thưởng và thanh toán lịch sử tổng hợp để thử đường đọc. Không gọi quy trình chốt giải hoặc chi tiền thật.
- Hai giải cùng còn phải trả 400.000 ₫, chỉ một giải có hai đăng ký bot trong ngày. Kiểm đúng mã chia thưởng từ sổ, rake 24.000 ₫ và phí dịch vụ 10.000 ₫. Sau ghi nhận chi giả lập cho lượt đăng ký lại, nghĩa vụ hiện tại giảm từ 3.300.000 xuống 2.900.000 ₫, trong khi bản 1 vẫn trả đúng 3.300.000 ₫, đọc lại giống hệt. CLB khác bị từ chối, rollback 012 đạt.
- Lần đầu dùng build b2fddbca7 đã kiểm lại mã băm. Ảnh 390 bị thanh điều hướng che phần cuối. Bổ sung mốc asOf và cảnh báo khoản chi sau mốc đó. Vitest trước sửa thiếu mốc 5 ca, sau sửa 14/14 đạt, TypeScript Owner và Vite 1798787295343 đạt. Sau khi cuộn tới giữa, Chromium 390/820/1440 xác nhận từng dòng không bị che. Chưa kiểm cùng mã giải nhiều ngày qua PG, thiết bị thật, UAT hay production. Không thêm migration, Edge hoặc cờ phát hành.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-p6DmnJ và vp-owner-route-R4sukn. D:/wt/vp-ai-deno-cache/continue-1230/evidence-c09a0ab49.sha256 gồm 1033 tệp, SHA-256 DE0E6CC111E10861D067C02B52ED4B4061C307D773D44A53BE5F624D69C51D4E.

## VP-AI-07 · 0c3169dd5 · 01/01/2027 · Đối chiếu vòng loại và chung kết

- Migration chờ duyệt 20270130000086_assistant_flight_payout.sql và rollback. Khi có chứng từ cùng sự kiện và CLB, lưu mã vòng loại, chung kết và sự kiện trong bản mới. Không sửa lịch sử, không suy ra người nhận thưởng, ghế hay lợi nhuận của bot. Không thêm Edge hoặc cờ phát hành.
- Ban đầu thử gắn đăng ký trực tiếp vào chung kết đã khóa và tạo vòng loại sau khóa đều bị PostgreSQL từ chối. Đã chuyển sang dữ liệu vòng loại trước khóa và lượt chung kết riêng. Giữ nguyên kiểm tra nghiệp vụ. Vitest trước sửa thiếu liên kết, lần chạy sau hết RAM và một lần ngắt. Sau khôi phục đạt 38 ca liên quan và 1 ca hai vòng loại cùng chung kết. TypeScript Owner, Vite 1798788261366, kiểm kê SQL 2/2 đạt.
- --archived-owner-http với VINPOKER_TEST_SHORTCUTS=multi và VINPOKER_PG_DIGEST_V2=1. PG17 từ cashier-live-catalog-44958496021, PostgREST 14.1, Auth và Telegram mô phỏng. Chứng từ lịch sử TEST, không thực hiện chốt thưởng thật. Bản 1 cá nhân 250.000 ₫, bản 2 toàn sự kiện 750.000 ₫ gồm bù 50.000 ₫. Tổng CLB 2.900.000 → 3.400.000 ₫. Không nhầm với ba sự kiện bằng tiền, đọc lại và điều chỉnh lặp giữ nguyên, CLB khác bị từ chối. Chromium 390/820/1440 kiểm từng dòng khi cuộn ở cả hai bản. Rollback giữ báo cáo. --archived-off đạt luồng gốc với 69 bảng AI bị khóa sau 243 migration.
- Ảnh C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-B9swD2. D:/wt/vp-ai-deno-cache/continue-1230/evidence-0c3169dd5.sha256 gồm 2065 tệp, SHA-256 97CC3D06EEF6DC41D5B2A938700DFD8670EA0C86C49EFE3E54FB16854CBFCE17. Hai vòng loại cùng chung kết mới thử bằng RPC mô phỏng. Chưa chạy thiết bị thật, UAT hay production.

## VP-AI-07 · d3ac240bb · 01/01/2027 · Hai vòng loại chung một chung kết

- Kế thừa build Vite 1798788261366 sau xác minh SHA-256 của 1021 tệp trong chỉ mục 0c3169dd5. Chỉ thay bộ thử. origin/main 96a96b001 thay đổi bản dịch và màn hình xác thực. Bản thử dùng Auth mô phỏng, không bao gồm thay đổi mới đó.
- --archived-owner-http với VINPOKER_TEST_SHORTCUTS=multi, VINPOKER_PG_DIGEST_V2=1. PostgreSQL 17 trên schema lưu 44958496021, PostgREST 14.1 và Telegram mô phỏng. Đăng ký mới ở vòng B và đăng ký lại ở vòng A khớp mã đơn, mã vòng và hai bút toán riêng. Rake 24.000 ₫, dịch vụ 10.000 ₫. Chung kết hiện một lần, bản 1 có 250.000 ₫ thưởng cá nhân, bản 2 có 750.000 ₫ toàn sự kiện gồm 50.000 ₫ bù quỹ. CLB khác bị từ chối. Đọc lặp, điều chỉnh lặp, rollback giữ bản tin.
- Chromium 390/820/1440 đạt cả hai bản, ảnh trước và sau cuộn C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/vp-owner-route-7g0DfV. D:/wt/vp-ai-deno-cache/continue-1230/evidence-d3ac240bb.sha256 gồm 13 tệp, SHA-256 235AFF510933B7CB5757341F180EB4F5C724A09B40CF6425E76ACBB566FC2CB3. Dữ liệu TEST lịch sử, chưa UAT, chưa thử thiết bị thật hay production. Không thêm migration, Edge hoặc cờ.

## VP-AI-07 · e4c36eb94 · 01/01/2027 · Ca dealer theo giải

- Migration chờ duyệt 20270130000087_assistant_shift_basis.sql và rollback. Khi phát hành cần web hỗ trợ trường basis trước SQL vì trình đọc cũ kiểm chặt. Chỉ đọc số microgiây theo mã phân công. Ca qua ngày hoặc có phân công ngoài bộ phiên đã xác minh cần đối chiếu riêng. Không sửa sổ lương. Owner chọn phân bổ lương cơ bản theo giờ chấm công đã xác minh và giữ giờ chờ ở cấp ngày. Chưa thực hiện phép phân bổ tiền trong revision này.
- Vitest ban đầu thiếu dữ liệu ca, sau sửa 16/16, TypeScript Owner, Vite 1798789160000 và kiểm kê SQL 2/2 đạt. PostgreSQL 17, schema lưu 44958496021, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-owner-http với VINPOKER_TEST_SHORTCUTS=finance, VINPOKER_PG_DIGEST_V2=1. Đã sửa bí danh trùng và so sánh số dạng chuỗi trong bộ thử, một lần PostgREST lỗi khởi động. Lần cuối đạt. Hai phiên với ba phân công 30, 10, 15 phút. Khi thêm 5 phút ở giải khác, 40 phút cần đối chiếu, 15 phút ca riêng, tổng 55 phút giữ nguyên, không lộ mã phiên ngoài giải. Đọc lặp và từ chối CLB khác đạt. --archived-off đạt 244 migration, khóa 69 bảng AI và khôi phục hàm đọc.
- Chromium 390/820/1440 ca riêng, ca chung kiểm SQL và Vitest. Chưa UAT, thiết bị thật hay production. Ảnh D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-nsHXzy. Cùng thư mục cha có evidence-e4c36eb94.sha256 gồm 1100 tệp, SHA-256 419E3B7C90CDA37E263C5A961A68154C19E7719BA00D0FCC01C17F6C0C711334.

## VP-AI-07 · bc5be3011 · 01/01/2027 · Phân bổ lương cơ bản dealer

- 20270130000088_assistant_day_base_pay.sql và rollback chờ duyệt. Owner tra theo CLB, ngày và revision, số liệu tại thời điểm đọc. Lương cơ bản lưu trong kỳ khóa theo giờ Việt Nam, đối chiếu số ca và giờ chấm công toàn kỳ. Chia theo chênh lệch số nguyên lũy kế đến microgiây, giữ phần ngoài bàn ở ngày, truy từng dòng lương, phân công, phiên và giải. Chưa cộng vào biên đóng góp. Không ghi sổ, không gồm tăng ca, điều chỉnh, phiếu bán thời gian.
- Vitest ban đầu thiếu chức năng, sau sửa 10/10 ca chọn, TypeScript Owner, Vite 1798789928122 và kiểm kê SQL 2/2 đạt. PostgreSQL 17, schema lưu 44958496021, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-owner-http với VINPOKER_TEST_SHORTCUTS=basepay, VINPOKER_PG_DIGEST_V2=1. Kỳ TEST 180 phút, cơ bản 180.001 đ, thực nhận 195.001 đ. Trong ngày 120 phút ứng 120.001 đ gồm 30.000 đ đứng bàn và 90.001 đ ngoài bàn. Lệch giờ thì ẩn dòng, đọc lặp ổn định, từ chối CLB khác. --archived-off đạt sau 245 migration, khóa 69 bảng AI và kiểm rollback gỡ hàm.
- Chromium 390/820/1440. Chưa thiết bị thật, UAT hoặc production. Ảnh D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-eRIN9c. Cùng thư mục cha có evidence-bc5be3011.sha256 gồm 1031 tệp, SHA-256 66CDC0898DF8D33DFDAA3713E22A6945E3B9FCC008D4B39018F6930276D102CA.

## VP-AI-07 · 0fcbfdc42 · 01/01/2027 · Sổ chi và phân bổ theo giải

- Owner mở sổ chi trong ngày, chọn đối chiếu lương cơ bản của giải. Hai lần đọc riêng cùng CLB, ngày và revision, hiển thị thời điểm từng nguồn. Chỉ cộng các phân công cùng giải theo dòng lương, giữ giờ chờ ở ngày và ẩn tổng khi có dòng chờ. Hiển thị khoản bổ sung, số tiền trùng, phiếu bán thời gian cùng phiên để người duyệt tra lại. Không tự bù trừ. Chưa có mã chung chứng minh trùng giữa các sổ, chưa chốt biên. Không thêm SQL, Edge hay cờ. Kế thừa rollback và tắt AI ở bc5be3011.
- 7 ca mới thất bại trước sửa, sau sửa 24/24 ca chọn và TypeScript Owner đạt. Build đầu thiếu bộ nhớ. Vite 1798790481317 đạt với minify=false, GOMAXPROCS=1, GOMEMLIMIT=160MiB. PostgreSQL 17 schema 44958496021 và 245 migration chờ duyệt, PostgREST 14.1, Auth và Telegram mô phỏng. --archived-owner-http VINPOKER_TEST_SHORTCUTS=basepay VINPOKER_PG_DIGEST_V2=1. Chromium 390/820/1440 xác nhận phân bổ 30.000 đ, hai chứng từ 41.000 và 30.000 đ, không cộng 90.001 đ ngoài bàn, từ chối CLB khác. Chưa thiết bị thật, UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-dSTBjS. Cùng thư mục cha có evidence-0fcbfdc42.sha256 gồm 1033 tệp, SHA-256 9B334C3028B4D9684C9204D1F4E101EC91C5FFC8A5D63A2858199BAA969F20E4.

## VP-AI-03 · 25b1082b4 · 01/01/2027 · T391–T430 từ liên kết tới từng đánh giá

- Bổ sung kiểm thử ứng dụng đã build, kế thừa kiểm thử component và PG17. Không thay đổi runtime. Đã kiểm SHA-256 1.021 tệp build 1798790481317 của 0fcbfdc42 và đầu vào isolated/vp-ai-00-RHBoKO/owner-windows.json theo acceptance-evidence.json. Không chạy lại SQL. Đặt VINPOKER_OWNER_WINDOWS=D:/wt/vp-ai-deno-cache và chạy node tests/assistant/owner-route.local.cjs D:/wt/vp-ai-deno-cache/continue-1230/tourbase-20270101150120.
- Sửa bộ kiểm tra để chọn vùng ngoài tiêu đề và tách danh sách điểm sao khỏi trạng thái giải quyết. Chromium 15 lượt mở liên kết, luân phiên 390/820/1440 giữa ngày gốc, hôm sau và đọc lại. Năm cửa sổ gồm Việt Nam, Nepal, Kiritimati, New York 23 và 25 giờ. Kiểm ngày, múi giờ, tham số RPC theo CLB và bản, danh sách tài khoản, tin đã gửi và chưa xác nhận, trung vị 2.500 ms, mẫu số 2/3, điểm 5 và 2, điểm 1 ở ngày sau, bản cũ giữ nguyên. Không tăng số mã trong ma trận. Auth và RPC mô phỏng, chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/windows-web-20270101150837.log và ảnh vp-owner-route-Sqkz1S. Cùng thư mục cha có evidence-25b1082b4.sha256 gồm 20 tệp, SHA-256 8BB57F0312551E2A6460EDF51A4A0047966FA05306149B19BAA273BDB85DB131.

## VP-AI-02 / 06 · 47f102407 · 01/01/2027 · Quyết định tiếp thị cũ

- CRITICAL. 20270130000089_assistant_marketing_conflict.sql và rollback đang chờ duyệt. Chỉ đổi lỗi phiên bản cũ của assistant_marketing_choice từ 40001 sang PT409 để PostgREST trả 409. Kiểm hàm bằng SHA-256 trước cả hai chiều. Giữ nguyên khóa, điều kiện chủ liên kết, quyền và lịch sử. Không đổi Edge hoặc cờ. Kiểm trùng với thư mục migration và schema 44958496021 đã lưu. Chưa kiểm catalog đích. Trước phát hành cần đối chiếu bên gọi có phụ thuộc 40001. Rollback khôi phục hành vi cũ có thể lặp yêu cầu, cần dừng thao tác thay đổi đồng ý trong lúc hoàn tác.
- T434 cũ qua SQL trực tiếp vẫn được giữ trong sổ với 40001. Qua PostgREST 14.1 cục bộ trước sửa đã chờ quá 35 giây. crm-browser-20270101151543.log đo 4.892 giao dịch rollback trong lúc chờ 6,5 giây ở DB riêng. Một lượt PostgREST dừng khi khởi động. Sau sửa crm-browser-20270101151648.log trả HTTP 409 với chênh lệch một rollback. Chênh lệch thống kê có độ trễ. Bằng chứng chính là mã HTTP, quyết định đã lưu và quyền gửi theo từng phiên bản.
- node tests/assistant/run-local.mjs --crm-browser, PostgreSQL 17 TEST, PostgREST 14.1, TelegramLink đóng gói riêng bằng esbuild, Chromium 390/820/1440 trong cùng hành trình, Auth và cầu nối RPC mô phỏng. Không gửi Telegram. crm-browser-20270101151808.log đạt T431–436, T440–444, T457–460. Hai lần 403 sai người và CLB, mất phản hồi sau khi rút đồng ý, hai cửa sổ đồng ý lại cho một 200 và một 409. Phiên bản cũ mất hiệu lực. Không tự nối phiếu hoặc chia sẻ hồ sơ, hủy rồi xác nhận xóa nội dung hai lần vẫn giữ đúng một biên nhận xóa, giữ chứng từ gửi và nội dung phiếu kia. Hủy liên kết ngừng cấp quyền. Rollback khôi phục định nghĩa hàm và ACL, giữ ba quyết định. Không thay cho UAT.
- Kiểm kê SQL 2/2. crm-off-20270101151711.log --archived-off kiểm nghiệp vụ gốc với 69 bảng AI khóa sau 246 migration, gồm hoàn tác. Không phát hành. Ảnh crm-browser-*.png và log tại D:/wt/vp-ai-deno-cache/continue-1230. evidence-47f102407.sha256 gồm 12 tệp, SHA-256 D2C24B6B6141B287D01CBBA61B6C8FC0604AE660D1A9556D24505CC444A50652.

## VP-AI-02 / 06 · 72de4dbb0 · 01/01/2027 · T431–T460 và lịch trả lời

- CRITICAL. Migration chờ duyệt 20270130000090_assistant_sla_conflict.sql đổi lỗi phiên bản cũ của assistant_sla_rule từ 40001 sang PT409. Giữ khóa, quyền và quy tắc tính hạn. Kiểm tra mã băm hàm trước thay đổi và rollback. Không đổi Edge, cờ hay giao diện. Đã đối chiếu tên với thư mục migration và schema lưu 44958496021. Chưa kiểm catalog đích. Rà bên gọi phụ thuộc 40001 trước phát hành. Khi hoàn tác dừng sửa lịch vì bản cũ có thể lặp khi gặp xung đột.
- node tests/assistant/run-local.mjs --crm-browser với PostgreSQL 17 và PostgREST 14.1. Cụm TEST tối thiểu, Auth giả, không gửi Telegram. Chromium 390/820/1440 kiểm giao diện TelegramLink đóng gói riêng, các ca sai phạm vi, mốc giờ, định tuyến và xung đột SLA gọi thẳng RPC nội bộ qua PostgREST. Sử dụng mốc giờ giả trên phiếu TEST. Ban đầu thiếu 014 khiến lần đọc đầu chưa có dữ liệu nối phiếu. Sau khi đưa đúng dependency vào, crm-all-20270101152129.log ghi nhận timeout khi lưu lịch cũ. Tách chủ A/B và đặt múi giờ cả hai vì dữ liệu FAQ ban đầu dùng chung chủ, B chưa có múi giờ.
- crm-all-20270101152427.log đạt T431–T460. Không nối sai người, CLB hoặc phiếu. Chặn xóa phiếu mở, tin chờ và đang gửi. Giữ nội dung và lịch sử khi sai người, CLB hoặc liên kết. Nối lúc 06:00 chỉ tính kỳ sau. Lịch 22:00–02:00 hạn 90 phút qua cuối tuần, giữ chính xác giây cuối. Tắt lịch không tính hạn giả. Chuyển thu ngân giữ người phụ trách. Hai quyết định đồng thời chỉ ghi một bản, phía còn lại nhận 409. Thu ngân và hai chủ thao tác chéo CLB đều nhận 403. Rollback 090 và 089 khôi phục hàm và ACL, giữ ba quy tắc và ba quyết định.
- Kiểm kê 2/2. crm-all-off-20270101152300.log --archived-off kiểm nghiệp vụ gốc sau 247 migration, 69 bảng AI bị khóa. Bằng chứng D:/wt/vp-ai-deno-cache/continue-1230/evidence-72de4dbb0.sha256 gồm 10 tệp, SHA-256 D3D347B9B4B29A040E4044FB5162EB95FC39B059A090ED1048A4054ACE31B7C8. Không tăng số mã nghiệm thu. Chưa UAT, chưa phát hành.

## VP-AI-03 / 07 · 1296c15a7 · 01/01/2027 · Tra lại bản điều chỉnh

- CRITICAL. Migration 20270130000091_assistant_correction_receipt.sql và rollback chờ duyệt. Chủ CLB hiện tại chỉ đọc lại điều chỉnh do mình tạo, khớp ngày, mã yêu cầu, phiên bản gốc và lý do. Không tự ghi lại. Web giữ mã yêu cầu trong bộ nhớ màn hình đến khi tải được kết quả hoặc chuyển phạm vi. Sau khi đóng trang cần tra lịch sử. Bản đọc lại chỉ xem vì có thể đã có bản mới hơn. Lỗi phiên bản cũ chuyển 40001 sang PT409, web xử lý cả hai. Kiểm SHA-256 hàm trước cả hai chiều, không đổi Edge hay cờ. Đã đối chiếu tên với migration và schema lưu 44958496021, chưa kiểm catalog đích. Cần kiểm tra các bên gọi dựa trên 40001 trước phát hành. Khi rollback dừng điều chỉnh để tránh lặp ở đường ghi cũ.
- 7/8 ca mới thất bại trước sửa, sau sửa 10/10 ca chọn, TypeScript Owner, kiểm kê 2/2, Vite 1798792069179 minify=false. --archived-owner-http với VINPOKER_TEST_SHORTCUTS=correction, VINPOKER_PG_DIGEST_V2=1. PostgreSQL 17 và PostgREST 14.1, Auth và Telegram mô phỏng. Chromium 390 mất phản hồi sau khi ghi bản 2, đọc lại đúng bản 2 dù máy chủ đã có bản 3. Kiểm sai mã, lý do, phiên bản, người ngoài và lặp đồng thời. 820 xung đột sau khi tạo bản 4, 1440 tạo bản 5. Tổng bốn mã điều chỉnh, năm bản báo cáo, bản 1 và lịch sử gửi giữ nguyên. --archived-off kiểm sau 248 migration với 69 bảng AI khóa, rollback khôi phục hàm, chủ sở hữu và quyền, gỡ hàm đọc. Chưa UAT hoặc production.
- Ảnh C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-D1iUX1. Build cùng thư mục cha correction91-20270101152748. D:/wt/vp-ai-deno-cache/continue-1230/evidence-1296c15a7.sha256 gồm 1031 tệp, SHA-256 B7B736B9C68517F8DFB8DCFF918CB44F362733AB0F0FCFB1DFCEA96E5B242387.

## VP-AI-07 · 66decbda0 · 01/01/2027 · Chứng từ F&B từ bản tin riêng

- Hai nhóm bot tạo và nhân viên tạo có AI hỗ trợ. Đếm đơn thu trong kỳ cộng đơn thu kỳ trước hủy trong kỳ. Đơn thu và hủy cùng kỳ tính một lần. Không tạo nút khi thiếu số lượng, dữ liệu mâu thuẫn hoặc nhóm rỗng. Giữ CLB, ngày và phiên bản qua đăng nhập. Không thêm SQL hoặc cờ. Kế thừa kiểm tra tắt AI và rollback 1296c15a7. Quyết định lương đã khớp bc5be3011 và 0fcbfdc42. Chưa chốt biên khi chưa đối chiếu chứng từ chi.
- Deno ownerRuntime lỗi trước sửa, sau đạt 80/80. Vitest 42 ca chọn đạt. Chromium 390 ban đầu lệch vị trí khi V2 tải sau. Sau sửa 23 ca chọn và một ca đổi ngày đạt (bổ sung URL loopback giả cho bộ test ngày), tsc tsconfig.assistant-owner.json, Vite 1798792853981 minify=false. --archived-owner-http với VINPOKER_TEST_SHORTCUTS=foodreceipts, VINPOKER_PG_DIGEST_V2=1. PostgreSQL 17, schema 44958496021 với 248 migration, PostgREST 14.1. Telegram và Auth mô phỏng. Chromium 390/820/1440 dùng đường dẫn TEST nhóm bot, đúng mã đơn, thu kỳ trước, hủy và số âm 70.000 đ. Nhóm nhân viên kiểm bằng Deno và Vitest. Chưa UAT hoặc production.
- C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-JbvdHc và foodlinks-focus-20270101154053. D:/wt/vp-ai-deno-cache/continue-1230/evidence-66decbda0.sha256 gồm 1037 tệp, SHA-256 A8EE735A1C95D676237D9E5770068761312C9CF5E8C00B6167C83C369719F44C.

## VP-AI-07 · 99ed12236 · 01/01/2027 · Tra cứu lượt thu đủ từ bản tin

- Nút mở các nhóm thu đủ trước hoàn, thu đủ qua bot, có ghế khi lập báo cáo, từng xếp ghế có chứng từ, đã hoàn và đã đóng hoặc hủy. Không cộng nhóm qua bot và lịch sử vào tổng trạng thái. Liên kết giữ CLB, ngày và revision. Không thêm migration hoặc cờ. Kế thừa kiểm tra tắt AI ở 1296c15a7.
- Deno ownerRuntime lỗi trước sửa rồi đạt 81/81. Vitest 47 đạt, 1 chưa chờ danh sách mở. Sau chỉnh kiểm thử 13/13 ca chọn đạt gồm 6 nhóm và lịch sử ghế. tsc tsconfig.assistant-owner.json và Vite 1798793240483 minify=false đạt. --archived-owner-http thiếu bộ đường dẫn đăng ký. Dùng --booking-owner-http với VINPOKER_TEST_SHORTCUTS=paidlinks trên PostgreSQL 17, PostgREST 14.1, Telegram và Auth mô phỏng.
- Chromium 390/820/1440 mở 18/18 đường dẫn sau đăng nhập từ nút gửi thử bản 4. Thu đủ 5, trong đó qua bot 2. Có ghế, chờ, cần kiểm tra, hoàn, đóng mỗi nhóm 1. Một chứng từ lịch sử. Mã đăng ký, phân công và biên nhận khớp nguồn. Báo cáo, giao nhận và sổ Cashier không đổi. Chưa thiết bị thật, UAT hoặc production.
- Ảnh D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-A7xwVY. Build C:/Users/Lenovo/AppData/Local/Temp/seatlinks-20270101154719. D:/wt/vp-ai-deno-cache/continue-1230/evidence-99ed12236.sha256 gồm 1047 tệp, SHA-256 69494E4E9C8B7AB649C2AA743CBE355AB43F1436B5E10CBBD3E3B34E4080DCB6.

## VP-AI-07 · 0eb63b8a2 · 01/01/2027 · Đăng ký lần đầu và re-entry qua bot

- 20270130000092_assistant_bot_entries.sql và rollback chờ duyệt. Đối chiếu mã trong created, bot, reentries, paid trên cùng CLB, ngày, revision. Không trả mã cho Telegram. Phân loại theo nguồn đăng ký đã lưu, thu trước 06:00 chưa trừ hoàn. Không cộng số người chơi hoặc lượt check-in. Không sửa bản cũ. Dừng nhận việc và đợi tiến trình gửi hoàn tất trước đổi hàm hoặc hoàn tác. Không thêm cờ.
- Deno và Vitest ban đầu chưa đạt. Sau sửa ownerRuntime 82/82, Vitest 7/7 ca chọn, tsc tsconfig.assistant-owner.json, Vite 1798793790016 minify=false và kiểm kê SQL 2/2. PostgreSQL 17, schema lưu 44958496021, PostgREST 14.1, Telegram và Auth mô phỏng. --archived-off sau 249 migration, khóa 69 bảng, nghiệp vụ gốc và hoàn tác đạt. Khôi phục hàm claim, chủ sở hữu, quyền và gỡ hàm phụ. Kiểm trùng, thiếu hoặc sai mã, đổi giao tập thanh toán, số 0 và quyền gọi.
- VINPOKER_TEST_SHORTCUTS=entries, Chromium 390/820/1440. --booking-owner-http từ nút bản 4 mở ba lượt đầu thu đủ hai, không re-entry, giữ nguyên bản tin và sổ Cashier. --archived-owner-http với VINPOKER_PG_DIGEST_V2=1 mở đường dẫn TEST bản 1 của ngày hỗn hợp, khớp một lượt đầu và một re-entry thu đủ, loại thủ công và ngày trước. Chưa có UAT, kênh thật hoặc production.
- Ảnh D:/wt/vp-ai-deno-cache/continue-1230/vp-owner-route-6s20ls và C:/Users/Lenovo/AppData/Local/Temp/vp-owner-route-o5K9Tz. Build entry92-20270101155629 trong Temp. D:/wt/vp-ai-deno-cache/continue-1230/evidence-0eb63b8a2.sha256 gồm 1037 tệp, SHA-256 D8B43AFCC6188F15F79C6D951BA7B333EE723E91E22F01E4B405CC2A2360AA76.

## VP-AI-05 · 263a068f4 · 01/01/2027 · Biên nhận sau phục hồi và xử lý đồng thời

- Bổ sung lớp kiểm thử thiếu trong T265–T270 và T351–T390. Giữ bằng chứng SQL cũ. Cần dữ liệu TEST mới trong cùng tiến trình PostgreSQL để đọc qua PostgREST sau khi các giao dịch kết thúc. Không thay runtime, migration hoặc cờ. PostgreSQL 17, PostgREST 14.1, Deno và grammY cục bộ, Telegram mô phỏng. Không gửi tin thật, không UAT hoặc production.
- --recovery-http áp dụng thêm 122 và 013 trên bộ journey. Ngắt trước commit, bỏ phản hồi sau commit, nhấn trùng và lệnh ngược thực hiện ở lớp SQL. Ba tiến trình bot mới thực hiện 40 tra cứu và 80 lần nhấn nút cũ qua webhook TEST. Đối chiếu toàn văn với trạng thái, mã, lịch từng suất và giá trị chưa xác minh thanh toán. Bảng hành trình và tồn giữ nguyên sau mỗi lượt chạy.
- --journey-race-http kiểm T265 qua API danh sách đón và điều phối sau hai thứ tự rút và xác nhận giờ đến. T266–T270 qua webhook sau các lệnh SQL đồng thời. Từ chối hủy giữ 1.081 đ, duyệt hủy phòng còn 80 đ tiền xe. Hai tài khoản đã gỡ liên kết không nhận chi tiết. Mục thuộc gói dẫn về gói. Tranh suất cuối có một khách đặt thành công, người còn lại thấy hết chỗ ở cả phòng và xe.
- Kiểm kiểu localJourney.ts đạt. acceptance-evidence.mjs đối chiếu 500/500 mã theo SHA-256, 361 mã có dòng webhook. Đã kiểm riêng 46 mã với đúng dòng, tệp và khóa kết quả mới. UAT 500 mã chưa xác minh. D:/wt/vp-ai-deno-cache/continue-1230/triprace-matrix-20270101160722.csv và evidence-263a068f4.sha256, 8 tệp, SHA-256 EF255078028851EE4F01A16761F5E3FED595C7FA6EA4C97D8C0281BD0F8719BB.

## VP-AI-02 / 03 / 07 · 7faa1c6e8 · 01/01/2027 · CSAT theo ngày chấm

- Trước sửa 81 đạt, 3 lỗi, gồm điểm 1,01 với chỉ một người chấm. Sau sửa 84/84 Deno đạt, gồm đối chiếu 40.501 cặp điểm và số lượt. Tách ngày chấm khỏi ngày mời. Luồng --booking-owner-http qua PostgreSQL 17 và PostgREST cô lập đạt với Telegram mô phỏng.
- Đối chiếu ngoại tuyến 500 mã, 361 mã có dòng webhook. Bổ sung chỉ mục T391–T430 từ 25b1082b4 (Chromium, Auth và RPC mô phỏng từ kết quả PG17) và T431–T460 từ 72de4dbb0 (PostgREST TEST, danh tính giả, một phần qua TelegramLink). T434 ghi nhận PT409 cho lần kiểm mới. Giữ chứng cứ gốc. Ảnh dùng chung theo nhóm. Kiểm tra Node phát hiện mất, trùng dòng, sai thứ tự múi giờ và thiếu ảnh. Không chạy lại 500 ca.
- Kế thừa phân bổ lương cơ bản theo giờ chấm công đã xác minh, giữ giờ chờ ở ngày (bc5be3011, 0fcbfdc42). Không đổi DB, kế thừa kiểm tra tắt AI ở 0eb63b8a2. Chưa UAT, chưa phát hành. Cần duyệt riêng SHA, migration, Edge, cờ và phạm vi trước khi kích hoạt.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-7faa1c6e8.sha256 gồm 5 tệp csat70-*, SHA-256 2D15F6DEA97AE0724DCFC649AE1DF565082071FA2B9D2B7F1857818A3AADBF6E.

## VP-AI-07 · 2ded245cd · 01/01/2027 · Mở nhóm lượt chấm từ Telegram

- Nút CSAT mang CLB, ngày, revision và supportGroup=ratings, không đưa mã phản hồi lên URL. Chỉ hiện khi điểm và cỡ mẫu hợp lệ. Web mở các nhóm sao của ngày chấm và giữ riêng trạng thái giải quyết. Không đổi DB, quyền hay giá trị cờ triển khai.
- Trước sửa 2 lỗi Vitest (đăng nhập, tiêu điểm) và 1 lỗi Deno (thiếu nút). Sau sửa 52 kiểm thử Vitest theo bộ lọc và 85/85 Deno đạt. Sau điều chỉnh vị trí cuộn, Vite build TEST và tsc -p tsconfig.assistant-owner.json --noEmit đạt. Lần dựng đầu thiếu cờ Owner và bộ kiểm thử cũ giả định mọi liên kết mở một thẻ details. Đã sửa cấu hình thử và yêu cầu kiểm tra riêng nhóm sao.
- VITE_ASSISTANT_OWNER=true chỉ cho build cục bộ ratinglink-20270101162122. VINPOKER_OWNER_WINDOWS trỏ kho bằng chứng, Chromium với Auth và RPC giả đọc lại 5 bộ dữ liệu PostgreSQL 17 đã ghim SHA. 15 lượt T391–T430 ở 390/820/1440 px, ngày 23/24/25 giờ, đúng một lần đọc revision sau đăng nhập. Log ratinglink-web-20270101162222.log và 15 ảnh vp-owner-route-8KVmir. Giữ nguyên chỉ mục cũ và 500 mã.
- Kiểm tra riêng --booking-owner-http với PostgreSQL 17 và PostgREST cô lập, kiểm đúng nội dung và URL nút CSAT bản 4, Telegram mô phỏng. Log ratinglink-pg-20270101162317.log. Chưa UAT, chưa triển khai. Cần phê duyệt CRITICAL trước khi phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-2ded245cd.sha256 gồm 37 tệp, SHA-256 A7F98034AFECC660A3FC25DC13CFFBF1F996650C41A499BC60C367DE2704C5F8.

## VP-AI-06 / 07 · 0c48d1624 · 01/01/2027 · Tài khoản phản hồi chiến dịch

- Nút Telegram đưa Owner về đúng CLB, ngày và phiên bản sau đăng nhập. Mẫu số là tài khoản nhận duy nhất. Không hiện nút khi không có người nhận hoặc số liệu mâu thuẫn. Mở từng danh sách mã gửi, người nhận, phản hồi và đăng ký có căn cứ. Không quy kết chiến dịch tạo doanh thu.
- Trước sửa 1 lỗi Deno và 2 lỗi Vitest. Sau sửa 86/86 Deno, 64 kiểm thử Vitest theo bộ lọc, tsc -p tsconfig.assistant-owner.json --noEmit và Vite build TEST đạt. VITE_ASSISTANT_OWNER=true chỉ trong bản dựng cmp07-20270101162722. --campaign qua PG17 đạt sau khi sửa kiểm tra bàn phím cũ chỉ mong đợi nút mở báo cáo. Deno phát lại kết quả claim, Telegram mô phỏng.
- --booking-owner-http, VINPOKER_TEST_SHORTCUTS=reach, Chromium và PostgREST/PG17 cô lập. Đăng nhập và Telegram mô phỏng. Sáu lượt mở URL thu từ bot bản 4 ở 390/820/1440 px. Đúng CSAT 4/5 một lượt và 3 tin, 2 tài khoản, 1 phản hồi. Kiểm tra bất biến bản chốt, gửi và Cashier đạt. Log cmp07-http-20270101162937.log dùng nhãn cũ seat refresh cho phép so sánh này. Đã sửa nhãn. Ảnh vp-owner-route-qfzHt1.
- --archived-owner-http với cùng cấu hình, URL dựng từ phiên bản 1 của dữ liệu giả. Hai tài khoản phản hồi, một tài khoản có đúng một re-entry sau phản hồi. Ba màn hình đạt, hoàn tác 012 giữ bằng chứng. Ảnh vp-owner-route-r6CXv7. Log cmp07-archive-20270101163110.log. Không tăng số ca trong ma trận. Không đổi DB hay cờ triển khai. Chưa UAT, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-0c48d1624.sha256 gồm 29 tệp, SHA-256 B9767C9193DC4978E31140231EF8CE9E9D08179B62C494E2994CA1BCB8709B24.

## VP-AI-03 / 07 · 736467210 · 01/01/2027 · Phiếu còn mở lúc 06:00

- Mở nhóm backlog theo phiên bản. Lọc chờ nhận, quá hạn hoặc khiếu nại, có thể trùng phiếu. Hiển thị bộ phận, hạn phản hồi, mã sự kiện phân loại trên cùng dòng. Kiểm từng nguồn độc lập, ẩn bộ lọc thiếu căn cứ. Phải xem danh sách hiện tại trước khi phân công.
- Bốn kiểm thử thiếu bộ lọc trước sửa. Sau sửa 38 Vitest theo bộ lọc và 1 ca riêng đối chiếu hàng đợi hiện tại đạt. Đã sửa kiểu phân loại sau lỗi TS2339. tsc -p tsconfig.assistant-owner.json --noEmit và Vite build bl07-20270101163631 với VITE_ASSISTANT_OWNER=true cục bộ đạt.
- --archived-reminder trên PG17 cô lập, xác nhận assistant_support_version trả đúng bản 1 theo chủ CLB giả trước rollback. Phản hồi trước 06:00 một micro giây và đúng 06:00 thuộc hai kỳ khác nhau. Tái sử dụng vp-ai-00-95GdgF/backlog.json qua VINPOKER_TEST_BACKLOG trong owner-route.local.cjs, Chromium với Auth và RPC mô phỏng. 390/820/1440 px, mỗi lượt đọc đúng một bản, 5 phiếu tồn, 3 chờ nhận, 2 quá hạn, 2 khiếu nại, 1 phiếu vừa quá hạn vừa khiếu nại. Ảnh vp-owner-route-lqTb42. Chưa thử thiết bị thật, chưa UAT hay triển khai. Không đổi migration, Edge hoặc cờ thực tế. Không cộng thêm mã nghiệm thu.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-736467210.sha256 gồm 21 tệp, SHA-256 102A932103F9DCCF10BB2DEAC546A3C9C3EC7C9E58778C62F62EFE9426D2C4FF.

## VP-AI-07 · af64e6a28 · 01/01/2027 · Tổng đơn theo kỳ

- CRITICAL, chỉ thử cô lập. 20270130000093_assistant_period_orders.sql và ROLLBACK_ tương ứng đã ghim SHA-256 LF trong release-sql.json. RPC assistant_owner_period dùng đúng CLB, ngày và revision đã chọn. Không cộng mã lặp trong cùng dịch vụ hoặc coi nguồn thiếu là 0. Không thay đổi Edge hay cờ triển khai. Chưa kiểm catalog đích, chưa áp dụng, chưa UAT.
- Trước sửa PG17 thiếu số theo ngày và 9 ca web chưa đạt. Sau sửa --owner-period với dữ liệu giả, tuần, tháng và khoảng ngày, hai đăng ký, một phòng ba đêm, một xe, một đơn F&B, mã xe lặp giữa hai ngày, mã rỗng, quyền Owner và hoàn tác đạt. Vitest 87/87, TypeScript sau sửa tương thích test, Vite với VITE_ASSISTANT_OWNER=true chỉ cục bộ. Hai ca Node kiểm thứ tự, 157+93 bản. --archived-off kiểm nghiệp vụ gốc sau 250 migration với 69 bảng AI bị khóa và hoàn tác, không bật lịch.
- VINPOKER_TEST_PERIOD_ORDERS dùng vp-ai-00-1Liw2P/period-orders.json trong owner-route.local.cjs. Chromium 390/820/1440 px dùng Auth và RPC mô phỏng từ kết quả PG17. Đúng tổng 5 đơn, tách 3 và 2, đối chiếu URL hai ngày ở bản 1. Ảnh vp-owner-route-Ip2zgp. Chưa đi tiếp vào hai URL bằng tài khoản thật. Không cộng mã mới vào ma trận.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-af64e6a28.sha256 gồm 23 tệp, SHA-256 87C272BC4EF74C0B14D85D2B29CF6931A93196AD0268B706BEAFD9C4B547A9F1.

## VP-AI-07 · be1382d7d · 01/01/2027 · Từ kỳ đã điều chỉnh tới mã đơn

- Chỉ bổ sung kiểm thử và dữ liệu giả. VINPOKER_OWNER_BUILD trỏ bản Vite po07-20270101164601 đã kiểm SHA theo evidence-af64e6a28.sha256. Chạy node tests/assistant/run-local.mjs --owner-period-http với PostgreSQL 17, PostgREST cục bộ, đăng nhập mô phỏng và các nhóm đơn TEST điền vào bản chốt bằng trigger của fixture. Không phát sinh thu tiền hay gửi tin thật.
- Lần đầu bài thử kỳ vọng HTTP 403 trong khi chủ FAQ sở hữu cả hai CLB. Đã tách chủ ở fixture HTTP, xác nhận cả hai chủ nhận 403 khi đọc kỳ hoặc phiên bản ngày của CLB kia. Chủ B đọc đúng hai ngày không có đơn. Chủ A vẫn đọc được bản cũ có 2 đăng ký. Dữ liệu period-orders.json là kết quả SQL trước điều chỉnh, 5 đơn.
- Sau điều chỉnh, duyệt web qua PostgREST được 6 đơn. Trên Chromium 390/820/1440 px, bấm từng liên kết, so đúng mã đơn 01/07/2024 bản 2 (ba đăng ký, một phòng ba đêm) và 02/07 bản 1 (xe, F&B đã hủy). Đối chiếu kho bản chốt trước và sau khi xem. Ảnh vp-owner-route-CdBnQ0, log pth07-http-20270101165119.log. Chạy riêng --owner-period kiểm nhánh hoàn tác sau khi thay fixture, log pth07-rollback-20270101165217.log. Không tăng số mã nghiệm thu. Chưa UAT, chưa thử Auth thật hay triển khai.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-be1382d7d.sha256 gồm 15 tệp, SHA-256 33CEB594095C42660534076B272360C685F1B32BF1AB97B17CFBD153A18348A9.

## VP-AI-07 · 64edac945 · 01/01/2027 · Tổng phân bổ lương cơ bản trong ngày

- Từ RPC assistant_day_base_pay đã có, cộng các giá trị phân bổ nguyên đã xác minh và giữ giờ chờ ở cấp ngày. Không ghi lương, thay RPC hoặc tính lại sổ. Ẩn tổng nếu còn dòng cần đối chiếu, thiếu dữ liệu hoặc sai tổng thời gian hay số tiền.
- Ca hai dòng lương thiếu tổng trước sửa. Sau sửa 18/18 ca phân bổ và đối chiếu, 16/16 ca thời gian bàn, TypeScript Owner và Vite 1798797405937 (minify=false) đạt. Fixture hai dòng gồm 60.000 đ bàn giải, 30.000 đ bàn ngoài giải và 150.002 đ ngoài bàn.
- PostgreSQL 17 cục bộ, schema lưu 44958496021 và 250 migration chờ duyệt, PostgREST, Auth và Telegram mô phỏng. --archived-owner-http VINPOKER_TEST_SHORTCUTS=basepay VINPOKER_PG_DIGEST_V2=1. Chromium 390/820/1440 đối chiếu 120.001 đ trong ngày, 30.000 đ của giải, 0 đ bàn ngoài giải, 90.001 đ ngoài bàn, từ chối CLB khác. Chưa thiết bị thật, UAT hoặc production. Giữ kết quả T001–T500 trước đó, không thêm mã.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-64edac945.sha256 gồm 13 tệp, SHA-256 8C0D277C49118DB387FDE91551CAFE78B275FB6CB26DA5D4C0DE48EF269303A2.

## VP-AI-01 · 948b8eeef · 01/01/2027 · Hai câu hỏi công khai trên một dòng

- Ưu tiên câu nguyên văn đã duyệt. Nếu chưa khớp, nhận hai câu có từ nối theo ngôn ngữ hoặc dấu phẩy khi cả hai khớp tri thức hợp lệ. Giữ thứ tự, loại nguồn lặp, giữ số có dấu phẩy giữa các chữ số. Khi cả hai ý còn mơ hồ, không dùng bộ chọn đoán giá.
- Sáu ca thiếu tách câu và sáu ca bộ chọn chọn nhầm đều thất bại trước sửa tương ứng. Deno dùng cache và lockfile, 158/158 ca trong conversation_test, publicKnowledge_test và topicSwitch_test đạt sau sửa.
- PostgreSQL 17 và PostgREST cục bộ, --conversation-http, Telegram mô phỏng. PostgREST tự thử lại một lần khi khởi động. Hai CLB TEST, 72 kết quả và 54 bản ghi ngữ cảnh, thêm 6 biến thể đảo giờ chuyến bay và giờ thi đấu của T005/T035/T065/T095/T125/T155. Đúng 132 bản ghi, thứ tự nguồn và phiên bản, phát lại không gửi trùng. Không tăng số mã T001–T500. Chưa UAT hoặc production, chưa triển khai Edge.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-948b8eeef.sha256 gồm 5 tệp, SHA-256 A47E45B42BFF955E23A90799F1EF4C17BE9CE147FE503352362D0B85B737423F.

## VP-AI-05 · 58548572d · 01/01/2027 · Tra lại gói và xe thay thế

- /journeys hiển thị loại Gói hoặc Đặt riêng theo sáu ngôn ngữ từ thuộc tính bundle của RPC hiện có. Giữ giờ UTC và mã rút gọn. Nút chỉ sao chép lệnh, không đặt lại dịch vụ.
- Deno dùng cache và lockfile, ca nhãn thiếu trước sửa, sau sửa đạt 7/7 ca recent, booking, journey và bundle. Deno check không nhận --cached-only nên dùng deno test --no-run --cached-only --frozen để kiểm kiểu localFood.ts, đạt.
- --trip-loss-http trên PostgreSQL 17, PostgREST cục bộ với Telegram mô phỏng, thêm schema tra cứu và KPI như --trip-http. Lần đầu bộ đếm dùng sai dấu xuống dòng. Sau sửa kiểm trực tiếp update 1601/1602/1603 cùng liên kết. Mất phản hồi khi ghi gói, xe hết chỗ, giữ một đăng ký và hai đêm phòng, đặt riêng một xe khác. Khởi động lại, chọn hai lệnh từ danh sách không cần nhớ mã, biên nhận cũ và mới giữ nguyên. Phát lại cả ba lần tra cứu không tăng KPI hoặc tồn đã giữ. Đây là bằng chứng bổ sung hành trình 1, không tăng số mã T001–T500. Chưa UAT hay production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-58548572d.sha256 gồm 6 tệp, SHA-256 7BFAD02FCF952749CFFB9DF94D1B11A53FF7D7A707C12F76E89CC68D3C1A6969.

## VP-AI-04 và VP-AI-05 · 77c7e4fa8 · 01/01/2027 · Hành trình 2 từ thu ngân đến báo cáo

- --ticket-service-http trên PostgreSQL 17 và PostgREST cục bộ. Dữ liệu TEST, Telegram giả lập, mô phỏng hai khoản thu 400.000 và 600.000 đ, trạng thái bếp và thao tác Floor bằng SQL. Deno kiểm kiểu localFood.ts đạt. Chỉ bổ sung kiểm thử, không đổi RPC, migration, Edge hoặc cờ.
- Cùng CLB, tài khoản, đăng ký, giải, lượt và phiên bàn. Kiểm trạng thái trả một phần rồi đủ tiền chờ ghế ở sáu ngôn ngữ. Bàn 8 đổi từ ghế 4 sang 6. Một đơn hai món tổng 40.000 đ dù mất phản hồi hai lần. Chọn tiền vé và tiền món riêng bằng cả nút lẫn văn bản. Vé trả ghế mới, món yêu cầu xác minh vị trí. Không ghi đơn từ báo giá cũ sau thu hồi.
- Trigger Owner chạy trên hai bản chụp cùng cửa sổ TEST UTC. Một tài khoản, đúng 30 biên nhận vé (bao gồm 24 câu hỏi đa ngôn ngữ) và 4 biên nhận món. Đối chiếu từng mã nguồn, không tăng khi phát lại, hỏi chọn khoản hoặc thử lại sau thu hồi. Không coi lượt tra cứu là số đơn hay số việc giải quyết. Không thử gửi bản tin 07:00 ở ca này. Chưa UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-77c7e4fa8.sha256 gồm 2 tệp, SHA-256 3F538EA4517F2A4D695EFA76BE415615C0DB0EDC05F29D8A429C57E31B601F12.

## VP-AI-06 và VP-AI-07 · eafa2e89a · 01/01/2027 · Hành trình 3 từ phê duyệt tới bản tin

- Bài thử cũ tạo biên nhận nhóm nhưng thiếu club_id và trigger assistant_capture_telegram_reach. Bổ sung đối chiếu nguồn làm lộ thiếu sót trước khi sửa fixture. Dùng lại migration 20270129000083 trong PostgreSQL 17 tách biệt. Chỉ sửa kiểm thử.
- --campaign đạt 14 dòng PASS. Kiểm cổng 07:00 bằng múi giờ TEST, lịch phân ca, chặn nội dung thay đổi, biên nhận nhóm, gửi riêng, chi phí và sửa sau chốt. Một bài nhóm đúng mã, hai phản hồi cho một tài khoản Telegram, tin đúng ranh 06:00 của người khác thuộc kỳ sau. Chiến dịch có một tin cho một tài khoản VinPoker, bản điều chỉnh có hai tin vẫn một tài khoản. Nguồn bài nhóm và phản hồi riêng giữ nguyên, bản đầu bất biến và không phát lại.
- Kết quả claim thật trong giao dịch SQL đã rollback được phát lại cho Deno ngoại tuyến. Kiểm 16 mục bản tin ngày TEST 31/12/2026 bản 1, liên kết và đúng người nhận. RPC khi dựng tin và Telegram mô phỏng, chưa UAT hoặc production. Không tăng số mã T001–T500.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-eafa2e89a.sha256 gồm 3 tệp, SHA-256 648DBDF74745FD436A37A0C99345505F704FE5A5F8721FFAD7E85E0AA0B3C897.

## VP-AI-07 · 63d5c4e2e · 01/01/2027 · Đối chiếu ngoại tuyến T001–T500

- acceptance-evidence.mjs xác minh SHA-256 trước khi đối chiếu. Thêm sáu cột cho kiểm tra liên quan, revision, tệp, dòng, băm và bản tin quản lý. Các mục cùng dòng trong một ô theo cùng thứ tự. Tệp quản lý chỉ chứa kết quả kiểm 16 mục và thứ tự xử lý mô phỏng. Dùng bản sao đúng SHA của campaign-owner.json tại continue-1230/management-eafa2e89a.json.
- 72 mã có thêm Deno và webhook 948b8eeef, sáu biến thể câu ghép. 14 mã khác có tham chiếu theo chủ đề từ các hành trình 58548572d, 77c7e4fa8, eafa2e89a và kiểm V1/V2 1601a39c4. T392 và T398 có nguồn nhóm bổ sung, giữ nguyên kỳ và kỳ vọng của ca gốc. Chưa chạy lại giao dịch. Chưa xác minh UAT cả 500 mã.
- Node --test-name-pattern="Journey trace" tests/assistant/acceptance-checks.local.mjs <kho> phát hiện cả chín sai lệch trên bản sao trong bộ nhớ. PowerShell đọc ô trống cuối tệp cũ thành null, kiểm lại bằng Papa Parse cho 500 × 44 ô gốc giống hệt. 361 dòng webhook, 40 phục hồi, 6 đồng thời, 70 Owner và CRM giữ nguyên.
- D:/wt/vp-ai-deno-cache/continue-1230/journeys-matrix-20270101171651.csv và evidence-63d5c4e2e.sha256 gồm 4 tệp, SHA-256 chỉ mục 1151696B1A52281B4A4FF46E2450170A61AFBD023FCFF692E7D1F7DF10B52FD6.

## VP-AI-06 · 9225cbd88 · 01/01/2027 · Kiểm tra tích hợp Draft PR 2280

- GitHub báo Draft đang mở. git merge-tree với origin/main 96a96b0017b95f11c57f03568d8ae434deab059e phát hiện sáu xung đột đầu tệp dịch ở 6ab443e77. Chuyển hai nhóm ownerApproval và tourAgenda sau ownerDigest, không đổi giá trị. Không nhập commit từ main và không merge PR.
- Cây ghép thử c80daf6094ab73aca3e515005bd7c721f12e3811 tại 9225cbd88 khớp toàn bộ khóa và giá trị từ main cộng ba phần bổ sung ownerApproval, tourAgenda và paymentHold trong mỗi ngôn ngữ. FnbServe.tsx khớp mã nhánh cùng lớp giao diện mới của main. Không chạy lại giao diện do không thay nội dung hiển thị.
- Trạng thái Vercel target-source tại 6ab443e77 là failure. Không có quyền đọc danh sách preview qua Vercel (403), chưa kết luận nguyên nhân, chưa xác nhận CI bắt buộc, UAT hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-9225cbd88.sha256 gồm 2 log, SHA-256 6E8B17579140A5292D7467B02675F63BCBD1C82C1C66BE2E4C4070EDCA7E683D.

## VP-AI-07 · 391605a60 · 01/01/2027 · Yêu cầu trong bản tin sáng

- Đưa nhóm yêu cầu Telegram lên trước phần đăng ký, giữ trong bản rút gọn. Khi số phiếu AI vượt số xác nhận đã giải quyết hoặc thiếu căn cứ thì báo chưa đủ dữ liệu. Không hiện tỷ lệ, chi phí bình quân hoặc liên kết của nhóm đó. Không thay đổi số liệu gốc, SQL hay cấu hình phát hành.
- Ca mới tái hiện việc hiển thị sai khi chỉ có hai xác nhận cho ba phiếu. Sau sửa Deno ownerRuntime_test.ts 87/87 đạt. --topic-http lần đầu dừng mã -1073740791 trước kết quả, đã xác minh và đóng đúng PostgreSQL thử còn lại. Lần tiếp theo đạt với PostgreSQL 17, PostgREST, Deno và Telegram mô phỏng. Hai CLB, 52 sự kiện được chấp nhận và 12 yêu cầu. Bản tin CLB thứ hai chỉ gửi một lần, 12 tài khoản nhận CSKH, 13 xếp hàng, 6 yêu cầu, 3 đã xác nhận và 3 còn mở. Nút mở đúng nhóm và revision, kiểm chi phí và hoàn tác đạt.
- Chưa UAT hoặc production. D:/wt/vp-ai-deno-cache/continue-1230/evidence-391605a60.sha256 gồm 4 log, SHA-256 9E634275311244AEDC3414044C6D3C863CC8E33AD9775FE376DB0B5680D7D8F5.

## VP-AI-00 · d603b74da · 01/01/2027 · Tạm dừng từng hàng đợi

- Trước sửa, cả hai ca mới trong idle00-red.log thất bại. Tắt hai đường ghi biên nhận khiến dịch vụ khách thoát. Tạm dừng riêng một đường vẫn làm worker gọi RPC bị chặn.
- Khi khởi động lại với VP_AI_PAUSED_TOOLS, worker bỏ qua việc nhận mới theo cấu hình đã mở rộng từ toolRegistry. Tạm dừng lịch chiến dịch riêng vẫn cho phép kiểm tra lô cụ thể theo quyền cũ. Không thay đổi quyền, transport, DB, luồng xác nhận hay thao tác tiền.
- Deno với lockfile hiện tại, customerMain_test, customerRuntime_test, ownerService_test và serviceStop_test đạt 51 ca trong idle00-green.log. Ca HTTP bỏ qua do giới hạn mạng đã đạt riêng trên 127.0.0.1 trong idle00-http.log. Tổng 52/52. Hai entrypoint đạt deno check --frozen --unstable-cron trong idle00-check.log sau khi bỏ tùy chọn CLI không hỗ trợ ở idle00-entry.log.
- Telegram và RPC mô phỏng, HTTP loopback thật. Kiểm tra webhook nhận update rỗng, từng hàng đợi và mở lại với cấu hình mới. Kế thừa archived-off cho nghiệp vụ gốc vì SQL không đổi. Không quy đổi sang UAT T001–T500. Chưa kiểm tra gửi thật, chưa phát hành, giữ Draft #2280 và mọi cổng CRITICAL.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d603b74da.sha256 gồm 5 log, SHA-256 817B0D9E55DC673D33E58AA737241639D005536599FDCAF15D604ACEB092D7D5.

## VP-AI-00 / 04–05 · 33a5dd34f · 01/01/2027 · Tra cứu trong lúc tạm dừng gửi

- Chỉ thay đổi bộ kiểm thử. node tests/assistant/run-local.mjs --ticket-service-http dùng PostgreSQL 17 và PostgREST 14 cục bộ, Deno với lockfile, Telegram mô phỏng, tài khoản TEST, chứng từ giả. Thử runtime với readBotStops. Không gửi tin hoặc thu tiền thật.
- receipt00-pg-20270101173136.log lỗi khi mở lại vì bộ dữ liệu trước đây chỉ có bảng tối thiểu cho bàn giao. Nạp thêm migration có sẵn 20270129000001–10, 20270129000039 và 20270130000034 vào DB tạm. receipt00-pg-20270101173226.log đạt khi hàng đợi trống. receipt00-pg-20270101173317.log đạt với một yêu cầu đưa vào hai lần, vẫn chưa có attempt khi tạm dừng, mở lại nhận một biên nhận accepted và lần lấy tiếp trống. receipt00-check.log đạt deno check localFood.ts.
- Tạm dừng trả lời tự động, trả lời nhân viên, nhắc lịch và chiến dịch riêng. Khách tra cứu sáu ngôn ngữ khi đã thu 400.000 VND và khi thu đủ sau khoản 600.000 VND, tiếp tục xem bàn 8 ghế 4. Mở lại hai hàng đợi hỗ trợ khi chuyển sang ghế 6. Tin chờ đến đúng chat khác. Giữ một đơn món 40.000 VND, bếp chuyển sang kiểm tra lại. Hai bản báo cáo Owner khớp một tài khoản, 30 biên nhận vé và 4 biên nhận món kể cả sau thu hồi liên kết.
- Không thay đổi migration, Edge, cờ hay phạm vi phát hành. Kế thừa kiểm thử vòng đời dịch vụ tại d603b74da. Chưa UAT và không suy ra kết quả production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-33a5dd34f.sha256 gồm 4 log, SHA-256 15ED28DDF77FA6BEC44B0BBF534B58F28A11A7965C71B02B86ECB198E07BFFDB.

## VP-AI-07 · 5fa36bfba · 01/01/2027 · Tỷ lệ ghế của nhóm qua bot

- Bản tin Owner dùng trạng thái ghế tại kỳ báo cáo. Tính riêng tỷ lệ có ghế và chờ ghế trên lượt do bot tạo đã thu đủ. Giữ số đã hoàn, đã đóng/hủy, cần kiểm tra, lịch sử từng xếp ghế và nhóm toàn CLB riêng. Không tính khi không có mẫu hoặc bằng chứng không khớp. Nút seat-bot giữ revision của báo cáo.
- seatshare07-red.log có 2 ca thiếu tỷ lệ. seatshare07-green.log và seatshare07-inline.log đều còn lỗi thiếu cảnh báo nhắc lịch khi bản tin dài. seatshare07-short.log đạt 88/88 Deno ownerRuntime_test.ts sau khi rút gọn phần lặp. Mẫu giả 61/82 lượt thu đủ, 54 có ghế, 7 chờ hoặc 7 đã đóng cho tỷ lệ chờ 11,5% hoặc 0%. Không lấy số thu đủ trừ số có ghế.
- seatshare07-pg-20270101173636.log đạt node tests/assistant/run-local.mjs --booking-owner-http trên PostgreSQL 17, PostgREST 14 cục bộ và Deno. Nhóm qua bot 1/2 có ghế, 1/2 chờ. Toàn CLB 1/5 có ghế, 1/5 chờ. Đã kiểm tra hai lượt gửi cạnh tranh và biên nhận lưu sau khởi động lại. Telegram và danh tính mô phỏng. Chưa UAT, chưa phát hành. Không đổi SQL, cờ hoặc hành vi xếp ghế.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5fa36bfba.sha256 gồm 5 log, SHA-256 2C60335B425616C58890FD2EFFB8382CAB133FEB690F7208F51D3F1F16D2BD3E.

## VP-AI-00 / 04 · 43e1326d5 · 01/01/2027 · Giờ địa phương khi đăng ký

- Migration chờ duyệt 20270130000094_assistant_registration_zone.sql và ROLLBACK tương ứng. Bổ sung zone cho bốn hàm options, quote của register và reentry theo club_settings của CLB được liên kết. Không đổi giá, thời điểm hết hạn, điều kiện xác nhận, RPC ghi đăng ký hoặc quyền. Worker hiển thị ngày giờ và độ lệch GMT. Thiếu cấu hình, dữ liệu cũ hoặc không đọc được múi giờ thì ghi UTC.
- zone04-red.log tái hiện ba ca hiển thị sai múi giờ. zone04-green.log đạt 4/4 Deno registration_test.ts, gồm đổi ngày, giờ lặp khi kết thúc giờ mùa hè, lệch 45 phút và UTC. zone04-pins.log đạt 2/2 kiểm kê SQL và thứ tự. Không có collision trong catalog source. Chưa đối chiếu catalog đích.
- zone04-register-http-20270101174113.log và zone04-reentry-http-20270101174139.log đạt trên PostgreSQL 17, PostgREST 14, Deno cục bộ và Telegram mô phỏng. CLB A dùng Asia/Tokyo, B dùng Asia/Ho_Chi_Minh. Menu và báo giá B khớp GMT+07:00. Xác nhận đồng thời, thử lại, biên nhận sau mất kết nối, thu hồi liên kết, sổ Cashier và bản chụp Owner đều được kiểm. Rollback khôi phục bốn định nghĩa, chủ sở hữu và quyền.
- zone04-archived-off-20270101174213.log dùng schema lưu trữ cục bộ. Kiểm tra trước và sau 251 migration, khóa 69 bảng AI, nghiệp vụ gốc Tournament, Cashier, Floor, Dealer Swing, F&B và re-entry. Kiểm tra 65 RPC và lịch đọc, hoàn tác nhóm cuối có 094. Không kích hoạt hai lịch. Không UAT, không triển khai. Giữ CRITICAL cho cả SQL và worker.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-43e1326d5.sha256 gồm 6 log, SHA-256 6EEACAD5762CB5C50CF8FF7D6C77C2AA65B5AFC76C610A2E5A0CD3BF205EA446.

## VP-AI-05 · b8afe9958 · 01/01/2027 · Hỏi tiếp sau tra cứu hành trình

- Mỗi trang biên nhận có đơn giữ một dòng /journey để trả lời trực tiếp. Tra lại trạng thái qua server theo liên kết hiện hành, không tái xác nhận. Giữ tổng ở trang cuối cùng đơn cuối và chỉ ghi nhận lượt tra cứu khi gửi xong. Giá phòng và xe theo đơn đã xác nhận, kể cả đang đợi duyệt hủy. Đơn đã hủy, hết chỗ hoặc chưa xác nhận không có số tiền đang đặt. Tổng không xác minh thanh toán. Giờ dịch vụ vẫn hiển thị UTC.
- jr05-red.log tái hiện ba ca mất ngữ cảnh và thiếu giá. jr05-green.log đạt 7/7 Deno với booking, journey, bundle và journeyHelp. Bao gồm 16 đơn tách thành nhiều tin, sáu ngôn ngữ và thu hồi liên kết.
- jr05-journey-http-20270101174619.log kiểm sáu lượt hỏi tiếp sau /journeys khi xe hết chỗ. Hai đêm 1.001 VND được giữ, không cộng tiền xe và không thay đổi tồn. jr05-journey-race-http-20270101174650.log kiểm sáu kết quả đồng thời, hủy phòng giữ xe 80 VND, từ chối hủy và tranh suất cuối. jr05-recovery-http-20270101174712.log T351–T390 đối chiếu từng mã, giá, giờ và tổng sau khởi động lại. 40 lượt tra cứu và 80 lần bấm lại không đổi hành trình và tồn.
- PostgreSQL 17, PostgREST 14, Deno cục bộ, Telegram và khách giả. Không thay đổi SQL, cờ hay chính sách giao dịch. Chưa UAT, chưa phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b8afe9958.sha256 gồm 5 log, SHA-256 718BD7537E793A6E43A8FD8EF54758480D53BC8209CC7A8096D35C14EB0CA782.

## VP-AI-00 / 05 · 294904516 · 01/01/2027 · Múi giờ dịch vụ

- Migration chờ duyệt 20270130000095_assistant_service_zone.sql và ROLLBACK tương ứng. RPC chỉ đọc múi giờ CLB đã duyệt với liên kết còn hiệu lực theo bot và chat. Worker lấy lại mỗi lượt, không lưu chung giữa khách. Tạm dừng service_zone, thiếu RPC hoặc múi giờ không hợp lệ thì dùng UTC. Khi giờ hiển thị thay đổi, không ghi đơn từ nội dung cũ. Thời điểm trong kho, giá, mã đơn và giờ chuyến bay khách nhập không đổi.
- svz05-red.log có 9 lỗi giờ địa phương trước sửa. svz05-green.log đạt 22/22 ca Deno, svz05-more.log đạt 37/37 gồm HTTP loopback. svz05-clock.log ghi lỗi kiểu trong test mới, svz05-reload.log đạt 3/3 sau sửa gồm hai ca mới hoặc mở rộng về thay đổi múi giờ và một ca danh sách gần đây. Có một ca bundle chung giữa hai lượt, tổng 61 ca khác nhau.
- svz05-pins.log báo sai mã băm do xuống dòng Windows. svz05-lf.log đạt 2/2 sau chuẩn hóa LF của hai file mới. svz05-journey-http-20270101175220.log đạt PostgreSQL 17, PostgREST 14, Deno, Telegram mô phỏng. Kiểm menu gần đây, báo giá, biên nhận, xe đón, mất mạng, hủy liên kết, tách CLB và rollback RPC. Gói kết hợp và hủy dịch vụ kiểm giờ bằng Deno với nguồn mô phỏng.
- svz05-archived-off-20270101175316.log đạt trên schema lưu trữ cục bộ, 66 RPC và phép đọc lịch, nghiệp vụ gốc trước và sau 252 migration khi khóa 69 bảng AI, hoàn tác nhóm cuối. Không kiểm catalog đích, không bật lịch, chưa UAT hay phát hành. Giữ cổng CRITICAL.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-294904516.sha256 gồm 9 log, SHA-256 97F756527F6C050AB9B326BF08EDD1EA985DE3B334FA364DAD9E5B0B8D85DDE3.

## VP-AI-00 / 04 · 1ea9932b7 · 01/01/2027 · Giờ nhắc lịch giải

- Migration chờ duyệt 20270130000096_assistant_reminder_zone.sql dùng hàm đọc múi giờ của 095 sau bước giữ lượt gửi. Hoàn tác 096 trước 095. Giữ nguyên thời điểm UTC và số lần gọi RPC. Không thay đổi lịch chạy, điều kiện gửi hay quyết định đăng ký.
- Deno reminder_test.ts với Telegram mô phỏng từ 6 lỗi lên 21/21 đạt. Sáu ngôn ngữ, qua năm, hai độ lệch GMT khi trùng giờ, lệch 45 phút, dự phòng UTC, chặn ngày sai và 24:00. Bao gồm dừng gửi và rút đồng ý mô phỏng.
- Node release-order.test.mjs đạt 2/2. PostgreSQL 17 cục bộ --archived-off với schema lưu 44958496021 kiểm đăng ký giả, đúng giờ CLB, giữ nguyên UTC, sai CLB hoặc bot và gọi lại không nhận lượt. 66 hợp đồng RPC, nghiệp vụ gốc trước và sau 253 migration khi khóa 69 bảng AI, hoàn tác khôi phục định nghĩa, chủ sở hữu và quyền. Kế thừa kiểm tra bàn giao trước đó, chưa chạy Telegram thật, UAT hay production. Giữ cổng CRITICAL.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-1ea9932b7.sha256 gồm 4 log, SHA-256 FCB6F8BFCB26D5539418A94A81DFEFA370F2009D25EF90BF2DEAD0DE9F54EF59.

## VP-AI-04 · e3e2b3baa · 01/01/2027 · Tạm dừng nhận lịch nhắc

- Khi tiến trình gửi chưa chạy, gặp lỗi dẫn đến dừng hoặc công cụ nhận việc, cấp phép, ghi biên nhận hay lưu lựa chọn tạm dừng, không gợi ý đăng ký nhắc trên biên nhận. Lệnh /remind30 hợp lệ báo tạm dừng bằng ngôn ngữ của khách. Khi chỉ dừng gửi, /unremind vẫn có thể ghi nhận yêu cầu hủy theo mã. Giữ nguyên cờ toàn bot, cờ nhắc, giới hạn bàn giao và quyền reminder_set. Đối chiếu các lượt gửi chưa rõ kết quả trước khi khởi động lại.
- Deno dùng cache và lockfile hiện có. Tái hiện 5 lỗi ở nhóm lựa chọn và 1 lỗi trước khởi động. Log green đạt 73 ca, bỏ qua 1 ca HTTP. Sau khi sửa thời điểm nhận lệnh, log main chạy lại riêng customerMain_test.ts có quyền mạng 127.0.0.1 đạt 37/37 gồm cả HTTP. Tính kết quả cuối theo tệp được 75 ca đạt (37 main, 5 runtime, 4 đăng ký, 21 nhắc, 8 webhook). Có HTTP loopback thật, Telegram và RPC mô phỏng. Kế thừa kiểm tra SQL 1ea9932b7, không đổi DB, chưa UAT, chưa phát hành. Giữ cổng CRITICAL.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e3e2b3baa.sha256 gồm 4 log, SHA-256 3610FF80EECAF117290F2D077F9CB7CB7EB3C282CA96D6A4D396B959CF175B71.

## VP-AI-07 · b70a70c55 · 01/01/2027 · Phiếu tại mốc 06:00

- Bản tin Owner tách phiếu mở trong ngày còn tồn, đã đóng và số đóng từ tồn đầu ngày. Dựa trên cùng revision, hợp đồng 20270129000129, 134, 138 và 20270130000006. Đối chiếu mỗi yêu cầu mới chuyển nhân viên với số phiếu mở trong ngày ở trạng thái tương ứng. Phiếu tiếp nối vẫn thuộc cùng yêu cầu. Khi thiếu bằng chứng, giữ tổng tiếp nhận hợp lệ và không báo số yêu cầu mới còn mở gộp AI với nhân viên.
- Chỉnh dữ liệu giả của ca 3 yêu cầu mới đều đã đóng để có đủ 3 phiếu mới đóng. Thêm ca phát hiện dùng nhầm phiếu cũ, tổng bị làm tròn và kiểm tra 81 tổ hợp chờ nhận, đang xử lý, đã đóng của 4 phiếu. Deno dùng cache và lockfile hiện có, Telegram và RPC mô phỏng. Tái hiện 2 lỗi trước sửa. Sau sửa 90 ca Owner runtime, thêm 1 ca kiểm 81 tổ hợp và 6 ca dừng dịch vụ đạt. Không tính vào UAT T001–T500.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b70a70c55.sha256 gồm 4 log, SHA-256 1DD9DD9E3857778BA81431A845ED3BC06C3A1EF11829D99EA09490227C3176CB. Không đổi SQL, không chạy lại PostgreSQL, chưa kiểm Telegram thật, thiết bị hay UAT. Giữ cổng CRITICAL.

## VP-AI-07 · b62eeff9d · 01/01/2027 · Đối chiếu F&B lúc 06:00

- Theo các hợp đồng 20270129000097, 20270130000055, 069–071 và 085. Tách theo nguồn bot tạo và nhân viên tạo có AI hỗ trợ. Khi có đơn hủy và có đủ số đếm, bản tin chi tiết tách phần thu trong ngày chưa hủy và phần hủy cùng ngày. Kỳ ghi nhận dựa trên thu và hủy, có thể khác ngày tạo. Chỉ hiện cả nhóm nếu còn chỗ, giữ tiền ròng và liên kết cùng revision khi rút gọn. Chưa xác nhận hoàn tiền mặt.
- Có số đếm thì giá vốn âm cần đơn thu kỳ trước bị hủy, giá vốn dương cần đơn thu trong ngày. Không suy ra dấu từ tiền thu vì có đơn giá 0. Mâu thuẫn thì giữ doanh thu đã đối chiếu, ẩn giá vốn và chênh lệch. Chênh lệch chưa trừ chi phí AI và vận hành, chưa tính biên đóng góp giải.
- Deno cache theo lockfile, RPC và Telegram mô phỏng. Tái hiện hai lỗi rồi thêm kiểm tra mốc chốt. Kết quả cuối 94 ca runtime và 6 ca dịch vụ, thêm 1 ca đối chiếu 27 tổ hợp ba đơn cho cả hai nguồn, đạt 101 ca. Kiểm tra giới hạn Telegram, liên kết và cả số tiền sát giới hạn số nguyên an toàn. Không cộng vào UAT. Đã tra log owner-margin-e2e-20261231001738.log của lần trước, không chạy lại PostgreSQL hoặc PostgREST ở revision này.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b62eeff9d.sha256 gồm 5 log, SHA-256 D6C1444BE8AE80EE40029D782EE1C874652243D53B8F75A555254F6436D71CF6. Không đổi DB, chưa kiểm Telegram thật, chưa UAT hay phát hành. Giữ cổng CRITICAL.

## VP-AI-03 / 07 · 1804efd99 · 01/01/2027 · Phản hồi và lượt chấm theo ngày

- Dữ liệu 015, 018, 076, 127 và 155 của 20270129. Phản hồi cho lời mời trong ngày trước mốc chốt thuộc tổng phản hồi nhận trong ngày. Khi mâu thuẫn, không công bố tỷ lệ sai. Kiểm riêng lượt chấm sao và xác nhận xử lý. Số lượt đánh giá ngoài nhóm lời mời trong ngày không tự động quy cho ngày hôm trước.
- Deno, cache và lockfile hiện có. Tái hiện sai lệch, chỉnh hai mẫu thử đang khai báo 0 phản hồi chưa giải quyết cả ngày dù lời mời có 1 hoặc 29 phản hồi chưa giải quyết. Sau sửa 96 ca runtime và 6 ca dịch vụ đạt. D:/wt/vp-ai-deno-cache/continue-1230/evidence-1804efd99.sha256 gồm 4 log, SHA-256 66DA48F1737730969582CCC5C3B692E911C9837BE1AC2A06F9FF81F3471E6D8D.
- localOwnerWindows.ts kiểm SHA-256 owner-windows.json trong acceptance-evidence.json, dùng dữ liệu phản hồi tổng hợp từ PostgreSQL 17 đã lưu. RPC nhận việc và Telegram mô phỏng, không gọi mạng. 5 cửa sổ 23/24/25 giờ, mỗi cửa sổ kiểm bản gốc, ngày sau và đọc lại, gồm ngày báo cáo, revision, liên kết CSAT và biên nhận. 15 lượt bổ sung cho T395–398, T403–406, T411–414, T419–422 và T427–430. Không chạy lại SQL hoặc thay dữ liệu đã lưu.
- Node acceptance-evidence.mjs đối chiếu 500 mã và các tệp đã ghim, thêm 20 tham chiếu. D:/wt/vp-ai-deno-cache/continue-1230/vote07-matrix-20270101181501.csv, SHA-256 1A7160F7B14CD9214F1270E3606EA184FDB4E0E15549829F308D078FDFB6A01C. Cả 500 mã vẫn chưa xác minh UAT. Chưa phát hành, giữ cổng CRITICAL.

## VP-AI-04 / 05 / 07 · 5d6a49294 · 01/01/2027 · Tra lại vé khi chuyển ghế

- Thêm hai nút tra cứu trên kết quả vé riêng, sáu ngôn ngữ. Đọc lại assistant_ticket theo mã gốc, không dùng số ghế hay tiền trong tin cũ. Nút dùng thời điểm tin gốc theo hợp đồng 20270129000020. Sau hai phút, hướng dẫn khách trả lời tin có nút. Câu hỏi mới dùng thời điểm gửi mới. Nếu Telegram không còn gửi bàn phím thì cần mã vé hoặc trả lời tin xác nhận có /ticket. Không suy đoán vé gần nhất.
- Deno cache và lockfile hiện có. Sửa lỗi kiểu của bộ test, tái hiện 6 lỗi thiếu nút trước sửa. 204/204 ca đạt, gồm đăng ký và re-entry, dừng tính năng, rút liên kết, không ghi nhận lượt tra cứu lỗi. deno check --frozen localFood.ts đạt sau khi bỏ tham số không hỗ trợ của lệnh check.
- node tests/assistant/run-local.mjs --ticket-service-http đạt trên PostgreSQL 17 và PostgREST 14 cô lập. Telegram mô phỏng. Dùng tin từ ghế 4 sau khi khởi động lại, hai nút và trả lời tin đều nhận ghế 6 bàn 8. Hai chứng từ 400.000 và 600.000 VND, một đơn món 40.000 VND giữ nguyên, bếp cần kiểm tra. Gửi lại cùng update và gỡ liên kết, hai revision Owner vẫn khớp 1 tài khoản, 33 lượt vé, 4 lượt món. Không dùng tiền hoặc tin thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5d6a49294.sha256 gồm 7 log, SHA-256 84C72F9FFC4FE8F36ED0B2746E000ED0526F31DC9758027343E5F5C8AF7C28A6. Cùng thư mục có again04-matrix-20270101182037.csv, SHA-256 8CBF1A5848592E1090CAADD68D9644EE0CD4F1D0ADE24B07FBE66917825C9B2A. Bổ sung T182, T184, T185, T292, T392. 500 mã chưa UAT. Không đổi migration, không kích hoạt bot, giữ cổng CRITICAL.

## VP-AI-04 / 05 / 07 · 5d3b40ac3 · 01/01/2027 · Tra tiền vé từ tin chọn khoản thanh toán cũ

- Nút tiền vé trên tin chọn vé hoặc món từ 120 giây trở lên hướng dẫn trả lời bằng nhãn gốc hoặc /ticket kèm mã. Không truy vấn vé hay ghi KPI thành công khi hết hạn. Khi khách trả lời mới, dùng thời điểm tin mới với RPC hiện có. Kiểm tra cả đổi ngôn ngữ từ Nhật sang Việt.
- Deno cache và lockfile cũ. bundle_test.ts tái hiện expired bill guidance vi. Sau sửa 58/58 đạt ở bundle, ticket, serverWebhook, webhook, customerRuntime, menu, serviceStop. Kiểm tra bổ sung cùng ca bundle với 6 ngôn ngữ và KPI đúng một lượt theo update mới đạt. Telegram và RPC mô phỏng. Kế thừa PostgreSQL trước đó cho hợp đồng chưa đổi, chưa kiểm chứng luồng mới trên Telegram thật hoặc UAT. Không thay đổi migration hay cờ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5d3b40ac3.sha256 gồm 3 log, SHA-256 C6603CA9D40E2F3DE387DD44C360E721013DD186E2CDB97346ADEA0F97E51623. Ma trận again04-matrix-20270101182037.csv vẫn chưa UAT. Giữ cổng CRITICAL.

## VP-AI-05 / 07 · 1f66807d3 · 01/01/2027 · Tra lại món từ tin riêng

- Nút tra lại theo đúng báo giá của đơn đã xác minh trên kết quả /food và tin trả lời tiền món. Trả lời tin có nút để hỏi giao món hoặc thanh toán. Mỗi lần đọc lại dữ liệu hiện hành, kể cả khi ngừng nhận đơn mới. Ghi lượt bấm tra món theo lúc xử lý yêu cầu mới giống luồng tra đăng ký, giữ nguyên thời điểm gốc cho vé. Không thay đổi migration, hợp đồng tiền hoặc quyền.
- Deno cache và lockfile hiện có. Tái hiện 6 ca thiếu nút. Sau sửa menu 9/9 và 14 bộ liên quan 201/201, check localFood.ts đạt.
- node tests/assistant/run-local.mjs --ticket-service-http đạt trên PostgreSQL 17 và PostgREST 14 cô lập, Telegram mô phỏng. Sau khởi động lại dùng tin chờ thanh toán ghế 4, giả lập tin cũ 600 giây. Khi chuyển ghế 6, đơn 40.000 VND đã thanh toán, vị trí cần xác minh. Phát lại không đổi đơn hay dòng món. Gỡ liên kết thì không trả đơn. Hai revision Owner cùng một tài khoản, 33 lượt vé và 7 lượt món.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-1f66807d3.sha256 gồm 5 log, SHA-256 FFF69E3DD51CA6869DBED91F29716A7667ED0A8E00CA69C5B5D931FB286DD795. Cùng thư mục again05-matrix-20270101182830.csv SHA-256 4AB5710D8B7410F8C5E0C19BDC37CCF374FCB00085BF3DFF24C8163D14C6F770. Bổ sung bằng chứng chung T278, T288, T289, T292, T392. 500 mã chưa UAT. Giữ cổng CRITICAL.

## VP-AI-07 · 648e6873c · 01/01/2027 · Tra cứu riêng theo bản tin

- Nút Telegram Owner và Tóm tắt đầu ngày mở theo CLB, ngày và bản báo cáo. Đếm lượt vé, món, hành trình tách khỏi tài khoản, số yêu cầu AI giải quyết và số đơn. Không cộng mã đại diện vào lượt.
- Trước sửa thiếu nút và đường dẫn qua đăng nhập. Deno ownerRuntime_test 96/96, Vitest Telegram shortcut 55/55, tsc tsconfig.assistant-owner.json và Vite loopback không minify, không map đạt. Build tại C:/Users/Lenovo/AppData/Local/VinPokerEvidence/ai-1231/look07-20270101183205.
- Lần đầu --archived-owner-http thiếu service_zone ở bước kiểm catalog. Fixture thêm reader 095 cùng 083 rồi rollback ngược trước khi nạp cả chuỗi. Không đổi kiểm tra, migration hoặc quyền. Sau sửa 66 hợp đồng đạt, PG17/PostgREST 14 cô lập, V2, Telegram và đăng nhập mô phỏng, VINPOKER_TEST_SHORTCUTS=lookups. 390/820/1440 px đúng phiên bản, 2 tài khoản, 3 lượt, kiểm tra đủ mã, không tràn ngang. Ảnh 390 px thanh điều hướng dưới che phần hành trình tại vị trí ban đầu, chưa kiểm tra thao tác cuộn tiếp trên máy thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-648e6873c.sha256 gồm 8 log và 3 ảnh, SHA-256 939F4774759EC2111DDB44CE6FBB1C88AA7D023D382C8D28B46476A1C62A12D8. Chưa UAT, giữ cổng CRITICAL. C và D dưới mục tiêu, không dọn dữ liệu.

## VP-AI-07 · cfbace24a · 01/01/2027 · Vị trí danh sách tra cứu trên điện thoại

- Ảnh 390 px bản 648e6873c cho thấy thanh dưới che nhóm hành trình. Chuyển từ căn giữa tiêu đề sang cuộn đầu vùng tra cứu, cách trên 6rem, kể cả sau khi Digest V2 cập nhật. Bổ sung kiểm tra điểm cuối dòng bằng elementFromPoint cho luồng tích hợp.
- Vitest tái hiện thiếu cuộn vùng, sau sửa 29/29 Telegram shortcut đạt. tsc -p tsconfig.assistant-owner.json --noEmit và node --check owner-route.local.cjs đạt. Chromium cô lập, esbuild trong bộ nhớ từ OwnerSupportDay mới, CSS bản look07-20270101183205, RPC giả và thanh cố định giả 65/76 px. Mở theo revision và bấm tóm tắt ở 390×844, 390×900, 820×900, 1440×900 đều đủ 5 dòng của hai tài khoản và ba lượt. Không suy rộng cho danh sách dài.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-cfbace24a.sha256 gồm 4 log, 4 ảnh và mã kiểm tra mob07-browser.cjs chạy qua stdin từ VinPoker. SHA-256 74ED005EA8351DF6B2C78691A7DBA4F357A9376ACC5AB1600406F94A850A06B3. Cả hai ổ gần đầy. Còn build lại ứng dụng và chạy --archived-owner-http với VINPOKER_TEST_SHORTCUTS=lookups trên bản mới, gồm trường hợp V2 tải trễ. Chưa UAT hoặc phát hành.

## VP-AI-00 / 07 · 3c37cf603 · 01/01/2027 · V2 về sau khi đã mở danh sách tra cứu

- Chromium trên trang ứng dụng từ src/main.tsx tại 9dc58992f. Đăng nhập, RPC và dữ liệu giả, chỉ loopback, không gửi Telegram. Chuẩn bị bản thử esbuild 19.678.995 byte JS bằng delay07-build.cjs qua stdin tại VinPoker, dùng lại HTML và CSS của look07-20270101183205 với entry mới. Có cảnh báo khóa feed trùng trong tệp ngôn ngữ có sẵn. Bật VITE_ASSISTANT_OWNER và VITE_ASSISTANT_DIGEST_V2_CLUBS chỉ cho CLB A giả trong bản thử.
- VINPOKER_TEST_SHORTCUTS=late-lookups node tests/assistant/owner-route.local.cjs <scope07-NG1UoZ>. Chặn trả kết quả tài chính đến khi vùng tra cứu đã nhận focus. 9/9 tổ hợp gồm 390, 820, 1440 px với V2 đúng bản 2, V2 trống đọc V1 đúng ngày và CLB, V2 bản 1 bị từ chối và không đọc V1. Cả đường dẫn sau đăng nhập và nút tóm tắt giữ 2 tài khoản, 3 lượt trên cùng bản CSKH, không gọi lại RPC nguồn. Kiểm tra dòng cuối từng nhóm không bị thanh dưới che. Không thay đổi ứng dụng, migration hoặc cờ thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-3c37cf603.sha256 gồm 14 mục, SHA-256 F04A73630CD25665E26F59FFF95B6FAFCF07BCE44D080E754B24C55FCC0D6BC1. Log cuối delay07-route-20270101184318.log, 9 ảnh trong vp-owner-route-YBjDZV. Còn build Vite và chạy lại --archived-owner-http với PostgreSQL/PostgREST sau khi đủ dung lượng. Không thay trạng thái UAT 500 ca. Giữ cổng CRITICAL.

## VP-AI-07 · 322ea5f69 · 01/01/2027 · Đối chiếu lương cơ bản và sổ chi đã điều chỉnh

- Gợi ý cùng số tiền theo gốc đã trả và các điều chỉnh đã trả trong ngày trên cùng giải. Không tính dòng điều chỉnh rời, thiếu gốc hoặc chưa trả như khoản khớp riêng. Giữ các chứng từ liên quan để tra lại, kể cả dòng chưa trả. Không thay đổi nghiệp vụ trả lương, ghi sổ hay số tiền. Chưa có mã chung giữa sổ chi và lương. Chờ quyết định căn cứ xác nhận trùng trước khi loại chi phí và công bố biên đóng góp.
- Trước sửa 5 ca mới lỗi. Vitest 67/67 ca liên quan và tsc -p tsconfig.assistant-owner.json --noEmit đạt. Chromium trang Owner 390/820/1440 px với VINPOKER_TEST_SHORTCUTS=net-pay, Auth và RPC mô phỏng. Lần đầu thiếu bước mở báo cáo, đã sửa fixture và thêm kiểm tra cả vùng nằm trên thanh dưới sau khi cuộn. 37.000 − 9.000 + 2.000 = 30.000 ₫, bỏ 5.000 ₫ chưa trả khi so, không cộng giờ chờ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-322ea5f69.sha256 gồm 11 mục, SHA-256 186A3748D1A498D44DF06FA01D8D2269A889495754EF6B1CF667EEB2C30F1512. Log cuối netw07-route-20270101185042.log, ảnh vp-owner-route-FQckuu. Bản netw07-O0wtoX dùng esbuild từ source trước commit, CSS look07-20270101183205, cảnh báo feed trùng có sẵn. Còn Vite và tích hợp PostgreSQL/PostgREST khi đủ dung lượng, UAT chưa xác minh. Giữ cổng CRITICAL.

## VP-AI-07 · d19604dfd · 01/01/2027 · Tra chi phí theo yêu cầu từ bản tin Owner

- Nút chi phí model đi đến nhóm câu hỏi mở đầu, hội thoại và lượt hỏi tiếp của đúng CLB, ngày và bản CSKH. Chỉ mở khi có dữ liệu câu hỏi đầu hợp lệ. Ẩn tỷ lệ và bình quân nhóm AI giải quyết khi bằng chứng hỏi tiếp mâu thuẫn. Không coi lượt gọi đơn giá 0 là không gọi. Không đổi đơn giá, ngân sách, migration hoặc cờ.
- Trước sửa Deno tái hiện tỷ lệ không gọi 100% khi có chi phí, Vitest thiếu đường dẫn và điểm cuộn. Deno 97/97, bổ sung kiểm phí 0 và URL đầy đủ trong cùng ca, Vitest 72/72, tsc tsconfig.assistant-owner.json đạt. VINPOKER_TEST_SHORTCUTS=model-costs, Chromium 390/820/1440 px, Auth, RPC và Telegram mô phỏng. 2 yêu cầu, 1 hội thoại, 1 có xác nhận, hỏi tiếp 5 và 4 micro USD. Lần lượt bình quân 5, 9 và 9 micro USD, giữ mã nguồn từng lượt. Bản thử mc07-Oq3xRJ esbuild từ source trước commit, CSS look07-20270101183205, cảnh báo khóa feed trùng có sẵn.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d19604dfd.sha256 gồm 15 mục, SHA-256 2B4ED673AA30BDEE34394DCD58D121665695CE58BBD1F7EC946A9E89D1D6F08C. Log mc07-route-20270101185452.log, ảnh vp-owner-route-SJT727. Còn Vite và tích hợp PostgreSQL/PostgREST cho bản mới khi đủ dung lượng. UAT chưa xác minh. Giữ cổng CRITICAL.

## VP-AI-07 · 5ce07de79 · 01/01/2027 · Bản tin Owner dài

- Bản rút gọn giữ số hành trình có phiếu mở, chưa có phiếu, đã đóng và thiếu dữ liệu. Tách hành trình thiếu thời điểm toàn CLB khỏi số trong ngày. Giữ nhóm ghế thu đủ trước 06:00 và trạng thái lúc báo cáo. Chi tiết ghế riêng qua bot chỉ thêm khi còn chỗ.
- Deno cache cục bộ, ownerRuntime_test.ts, Telegram và xác thực mô phỏng. brief07-red.log tái hiện thiếu dòng hỗ trợ trên cbfae9a57. brief07-trial.log đo 4085 và 4056 ký tự. brief07-green.log đạt 97/97 sau khi dùng chung trạng thái ghế và thêm ca thiếu dữ liệu phiếu. Hai mẫu dài gửi một lần mỗi mẫu, giữ liên kết và giới hạn 4096.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5ce07de79.sha256 gồm 3 log, SHA-256 FB81ECC121AB3CFE5754BA962EB8CA9F081F35C4B556BD47E5B7ABAF4CFDD801. Kế thừa ma trận ngoại tuyến, chưa xác minh UAT T001–T500. Chưa chạy tích hợp DB cho revision này do dung lượng. Giữ cổng CRITICAL, chưa deploy Edge.

## VP-AI-00 · d4064715b · 01/01/2027 · Dừng bot khách trong lúc trả kết quả tra cứu

- Từ 6941a79cd, dừng nhận lệnh mới, chờ webhook đang chạy hoàn tất trước khi kết thúc dịch vụ. Cho phép ghi biên nhận lookup_accepted của tin riêng đã nhận phản hồi Telegram, giữ cờ KPI và tạm dừng công cụ riêng. Không gửi lại khi ghi biên nhận lỗi. Không đảm bảo lưu được nếu DB không phản hồi hoặc tiến trình bị buộc dừng.
- Deno cache cục bộ customerMain_test.ts, quyền mạng loopback. drain00-red lỗi kiểu của fixture ban đầu, drain00-failing thiếu 2 lần gọi ghi KPI, drain00-green đạt 42/42. drain00-stop thử phản hồi nhanh, drain00-late tái hiện dịch vụ kết thúc sớm khi phản hồi chậm 1200 ms. drain00-final đạt 43/43, gồm 6 ca mới. Kiểm update, tin, CLB, bot, chat, thời gian và loại tra cứu vé. Yêu cầu kế tiếp nhận 503.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d4064715b.sha256 gồm 6 log, SHA-256 D7EEEBA311F2CE5B65FFE96394E533EE97794B8B0511FC83D5B95CDB6CFA44DC. Telegram, RPC mô phỏng, AbortController tại dịch vụ. Chưa kiểm hệ điều hành dừng tiến trình và PostgreSQL cho bản này. Kế thừa ma trận ngoại tuyến, UAT chưa xác minh. Không thay đổi migration hoặc cờ vận hành, giữ cổng CRITICAL.

## VP-AI-00 · 17398f8e6 · 01/01/2027 · Hoàn tất phản hồi HTTP khi dừng

- Trên nền 583aa43b1, http00-red.log ghi lỗi kết nối khi tín hiệu dừng ngắt máy chủ giữa lúc trả lời khách. Đổi sang server.shutdown() để ngừng nhận kết nối và trả xong phản hồi đang xử lý. Giữ địa chỉ loopback, cổng mặc định 8090 và cờ hiện có.
- http00-grace.log xác nhận giữ kết nối qua biên nhận chậm 1200 ms. http00-pair.log kiểm hai khách tra vé song song. http00-final.log đạt 45/45 customerMain_test.ts trên Deno cache với quyền mạng 127.0.0.1. Hai yêu cầu HTTP đều nhận 204, mỗi khách một tin đúng ghế và một lần gọi ghi KPI đúng chat, update, message. Một lần ghi lỗi mô phỏng, không gửi lại. Cả hai lượt đều giải phóng.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-17398f8e6.sha256 gồm 4 log, SHA-256 7776AA9551F0E15779BFDFE99B8AC9B0EDD9D858DD4034B3B77FBA09F1A360BD. HTTP Deno thực cục bộ, AbortController trong tiến trình. RPC và Telegram mô phỏng. Chưa chứng minh lưu DB, tín hiệu OS hay khôi phục sau buộc dừng. UAT T001–T500 chưa xác minh, giữ cổng CRITICAL.

## VP-AI-04 · 4e7b548f5 · 01/01/2027 · T184 tra khoản đã nhận khi chờ ghế

- Câu hỏi thanh toán riêng dùng received của Cashier khi pending, paid_waiting_seat, matched, waiting, remaining bằng chuỗi 0 và không có hoàn tiền. Giữ thông báo không cần trả thêm. Tra trạng thái thông thường không thêm số tiền vào ca này. Không đổi RPC hoặc giao dịch.
- Deno cache, ticket_test.ts với Telegram và RPC mô phỏng. waiting04-red.log tái hiện 7 ca thiếu số tiền trên b410a825a. waiting04-green.log đạt 21/21, gồm giữ chính xác số nguyên vượt giới hạn an toàn của Number. Sau khi mở rộng 6 ca hội thoại, waiting04-paths.log đạt 6/6 ca thay đổi. Sáu ngôn ngữ qua nút, câu hỏi trực tiếp và trả lời tin riêng. Mỗi ca có 7 biên nhận trước gỡ liên kết, không thêm biên nhận khi tra thất bại.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-4e7b548f5.sha256 gồm 3 log, SHA-256 EF832E015374BAF75CCC29C658CD9BBA9219AD21A8CC84B1EF5F65D86C0141E9. Đối chiếu T184 đã lưu trong vp-followup-150/vp-ai-00-2wzNLq/transactions-checks.json đúng SHA-256 ma trận, có trạng thái và số dư, thiếu received và collection. Cần chạy lại phần mới với PostgreSQL và PostgREST khi đủ chỗ. UAT chưa xác minh. Giữ cổng CRITICAL.

## VP-AI-04 · 161168380 · 01/01/2027 · T184 và T392

- Mở rộng localFood.ts khi chờ ghế. Thêm 12 câu hỏi thanh toán bằng mã vé và trả lời biên nhận trên sáu ngôn ngữ. Dải update 12100–12111, message 17100–17111. Luồng service kiểm cùng 12 ID chứng từ sau phát lại và kỳ vọng báo cáo hai revision có 1 tài khoản, 45 lượt vé và 7 lượt món sau gỡ liên kết.
- Chạy Deno cục bộ với RPC và Telegram mô phỏng, không cấp quyền mạng. payproof04-before ghi 13 lượt, waiting và moved đều 25 lượt đọc và 25 update ghi KPI riêng trong mỗi kịch bản, paused cũng đạt. underpaid cố ý trả 999999 thay vì 1000000, kiểm thử phát hiện sai 1 đồng. Node kiểm cú pháp http-fixture.mjs và Deno test --no-run kiểm kiểu localFood.ts đạt. red và types là lỗi lệnh thử đã sửa.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-161168380.sha256 gồm 8 log, SHA-256 0234F4C99A2D3CFDC1C71D245D99AE04847B5DF25A008572BD2A720C36B78767. Chưa chạy PostgreSQL/PostgREST mới. Kết quả cũ 1f66807d3 ở 33 lượt vé và 7 lượt món không chứng minh 52 biên nhận mới. UAT chưa xác minh. Không đổi migration hay nghiệp vụ.

## VP-AI-00 · 92aaa367b · 01/01/2027 · Kiểm tra bộ bằng chứng T001–T500

- Trên dc578359d, trace00-red.log ghi 41/42 do bài kiểm tra chưa nạp nguồn tra lại vé, món và phản hồi. Sau khi nạp đủ, trace00-gaps.log phát hiện bỏ ngày cuối vẫn không báo lỗi. Bổ sung kiểm tra năm kỳ báo cáo và đường dẫn tệp bị thiếu, đối chiếu các revision của T392 và T398, thử thay số liệu trên bản sao.
- Node 24.15.0, acceptance-checks.local.mjs đạt 42/42 trong trace00-green.log. acceptance-evidence.mjs xuất trace00-matrix-20270101191418.csv có SHA-256 trùng again05-matrix-20270101182830.csv theo trace00-compare.log. 105 mã có tham chiếu bổ sung. D:/wt/vp-ai-deno-cache/continue-1230/evidence-92aaa367b.sha256 gồm 6 mục, SHA-256 62893480D62193D0059EB7CBFB7141FFD9DDCCB8A9A99141A00669033CCFAE90.
- Chỉ đối chiếu ngoại tuyến. Cả 500 mã UAT chưa xác minh. Còn kiểm 52 biên nhận cho 161168380 trên PostgreSQL và PostgREST khi đủ chỗ. Giữ các cổng CRITICAL.

## VP-AI-04 / 05 / 07 · 87ddf9691 · 01/01/2027 · 52 biên nhận tra cứu

- node tests/assistant/run-local.mjs --ticket-service-http đạt tại 87ddf9691c8f7fce596bd3f5c74aabf77afbabee. PostgreSQL 17.11, PostgREST 14 cục bộ, Deno 2.8.0. Telegram và thanh toán mô phỏng. T184 thu 400.000 và 600.000 đồng, chờ ghế khi đã đủ. Tra tiền bằng mã và trả lời tin riêng trên sáu ngôn ngữ. Sau phát lại, 12 ID biên nhận không đổi.
- Đối chiếu từ ghế 4 sang 6, không nhân đôi đơn món, kiểm tra lại vị trí giao, gỡ liên kết. Hai revision Owner cùng 1 tài khoản, 45 lượt vé và 7 lượt món. Đây là kiểm tra bổ sung T392, không thay ca hai khách gốc. T184, T289, T292, T392 đã nối vào ma trận tại ff93fea98.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ff93fea98.sha256 có 6 mục, SHA-256 852812D4E196305F3A690F823CE5AE503454FD6BBF04B648B5B74838FA657EAC. matched04-pg-20270101195651.log, matched04-matrix.csv. Node 24.15.0 kiểm ngoại tuyến 42/42, từ chối thay tiền hoặc thay cơ cấu lượt dù tổng bằng nhau. Cụm đã dừng và nén NTFS 1.240 tệp đủ điều kiện với SHA-256 trước và sau khớp. UAT 500 mã chưa xác minh. Chưa triển khai.

## VP-AI-07 · 9036f141c · 01/01/2027 · Đối chiếu lương theo giải

- Bổ sung tình huống thiếu trên bản Vite 1798808434026 từ 7e31caf78. PostgreSQL 17.11, PostgREST 14.1, 253 migration từ kho 44958496021, Digest V2 và Chromium 390/820/1440 chạy cục bộ. Auth, Telegram mô phỏng. Chạy --archived-owner-http với VINPOKER_TEST_SHORTCUTS=basepay và VINPOKER_PG_DIGEST_V2=1.
- Lương 120.001 đồng gồm 30 phút đứng bàn phân bổ 30.000 và 90 phút chờ giữ 90.001 ở cấp ngày. Phiếu 41.000 − 13.000 + 2.000 được gợi ý một lần. Phiếu 30.000 − 1.000 và khoản chưa trả 5.000 không được gợi ý. Từ chối CLB khác, rollback 012 đạt. Chờ xác nhận chứng từ trước khi kết luận trùng, không tự khấu trừ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-9036f141c.sha256 gồm log, 6 ảnh và chỉ mục 1.484 tệp build. Nén NTFS 3.167 tệp pgdata TEST sau khi dừng, SHA-256 khớp. Chưa UAT 500 mã, chưa phát hành, giữ cổng CRITICAL.

## VP-AI-07 · a544f60bd · 01/01/2027 · Từ Telegram tới mã đối soát chi phí

- Bổ sung tích hợp còn thiếu của d19604dfd. Đã đối chiếu SHA-256 của 1.484 tệp trước khi dùng lại bản Vite 1798808434026. Node kiểm cú pháp hai tệp. Deno check --frozen localTopicSwitch.ts đạt sau khi bỏ tham số --cached-only mà check không hỗ trợ.
- VINPOKER_TEST_SHORTCUTS=model-costs và VINPOKER_OWNER_BUILD trỏ vào chain07-20270101200031. node tests/assistant/run-local.mjs --topic-http với PostgreSQL 17.11 và PostgREST 14.1 loopback. Lần khởi động PostgREST đầu thoát 3, tự thử lại trước khi gửi yêu cầu nghiệp vụ. Hai CLB, sáu ngôn ngữ, 52 sự kiện được nhận, 12 yêu cầu. Telegram và Auth mô phỏng. Không dùng chi phí thật.
- Nút trong lần gửi duy nhất của CLB B mở đúng CLB/ngày/bản 1 sau đăng nhập. So trực tiếp kết quả assistant_support_version với bản lưu DB và các mã đối soát đang hiển thị. Sáu hội thoại, sáu yêu cầu, ba xác nhận, hai lượt tiếp theo. Bình quân 0,000004 USD/yêu cầu tính cả hỏi tiếp, 0,000003 USD/yêu cầu xác nhận, 4/6 không gọi model. Hoàn tác và bảo toàn lịch sử đạt. Kiểm thêm node tests/assistant/owner-route.local.cjs với RPC giả một hội thoại hai yêu cầu do dùng chung mã kiểm thử. Cả hai luồng đạt ở 390/820/1440.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-a544f60bd.sha256 gồm 19 mục, ảnh vp-owner-route-PQZ2Ij và vp-owner-route-8yJrut. Nén 1.215 tệp pgdata TEST sau khi dừng, SHA-256 khớp. Chưa UAT 500 mã, chưa phát hành. Giữ cổng CRITICAL.

## VP-AI-05 · 2ecb8931c và 5584466d9 · 01/01/2027 · Vị trí giao món sau đổi ghế

- Trước sửa, cả 5 ca mới của ServiceLocation đều thất bại. Phản hồi chậm từng được hiển thị thêm 15 giây từ lúc nhận. Giờ tính từ lúc bấm, bỏ phản hồi hết hạn, xóa ghế khi đổi trạng thái hiển thị hoặc rời trang, cho kiểm tra lại dù lượt trước chưa về. Đây là lần kiểm tra gần nhất, chưa có theo dõi Floor trực tiếp trong 15 giây đó. Không đổi đơn, luồng thu tiền, RPC hay cờ.
- Vitest ServiceLocation và FnbQueueReadError 15/15, tsc -p tsconfig.assistant-food.json --noEmit đạt. Vite 1798809430949 trên 2ecb8931c, 1.484 tệp có SHA-256. Sau khi ổn định callback ở 5584466d9, ESLint cấu hình từ Git sạch, typecheck và 15 ca đạt, Vite build riêng thành phần trong bộ nhớ. Có cảnh báo Browserslist và React Router.
- node tests/assistant/run-local.mjs --food-flow-http với VINPOKER_TEST_MEAL_CSS trỏ tới location05-20270101201710/assets/index-5-B3ObnQ.css. PG17, PostgREST 14, Telegram và thanh toán mô phỏng. Chromium chạy thành phần ServiceLocation qua esbuild, giao tiếp qua bộ đọc RPC loopback. Cùng đơn đã thu, giữ phản hồi bàn 7 ghế 4 qua lần chuyển sang ghế 6 và tới khi hết hạn, thử lại, trả phản hồi cũ, vẫn yêu cầu đối chiếu. 390/820/1440 px trước và sau chuyển. T271–T300 đạt 22 ca webhook và 8 ca RPC.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5584466d9.sha256 gồm 17 mục, cả chỉ mục 2ecb8931c. Hai cụm TEST đã dừng, mỗi cụm nén NTFS 1.198 tệp đủ điều kiện, SHA-256 khớp. location05-final-matrix.csv có 500 mã, 107 mã có tham chiếu hành trình bổ sung, bổ sung T279/T287, 42/42 kiểm tra ngoại tuyến. Chưa UAT, chưa phát hành. Giữ cổng CRITICAL.

## VP-AI-05 · e1b5c8a63 · 01/01/2027 · Biên nhận hành trình dài

- Giữ mã từng đơn theo nhóm trạng thái, giá đơn còn hiệu lực, tổng sau hủy và lệnh /journey để xem chi tiết khi không vừa một tin xác nhận. Bản ghép giữ riêng thông tin vé, món và lệnh hỗ trợ. Không thay đổi nguồn tiền, tồn kho, migration, cờ hoặc quyền.
- Deno dùng cache và lockfile có sẵn. Lần đầu thiếu quyền đọc biến môi trường của thư viện, sau đó dùng môi trường tiến trình tối thiểu. Tái hiện hai lỗi trước sửa, sau sửa đạt 7/7 ở booking, bundle, journey và journeyHelp. Kiểm tra 32 đơn phòng hỗn hợp và 24 chuyến xe trong gói ở sáu ngôn ngữ. Mở rộng ca hủy phòng còn xe và kiểm tổng sai, mã trùng, đạt trên sáu ngôn ngữ. Kiểm kiểu localJourney.ts đạt.
- VINPOKER_TEST_SHORTCUTS=compact node tests/assistant/run-local.mjs --journey-http. PG17 và PostgREST 14 loopback, Telegram mô phỏng. Tạo báo giá bằng RPC SQL TEST trước khi khôi phục qua bot. 16 chuyến xe, 15 đặt thành công, 1 hết chỗ, 1.200.000 VND. Sau khi khởi động lại bot, cả hai nút cũ cho cùng biên nhận, không đổi tồn hoặc đơn. Đây là bằng chứng bổ sung T237/T238 cho xe, giữ ca phòng và xe trước đó.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e1b5c8a63.sha256 gồm 6 log. compact05-matrix.csv SHA-256 4F64F85556AFDF852ECFF9D4BEC5F554B6ADD096898D097DC466828A1807BFBD. Kiểm tra ngoại tuyến đạt 42/42. PostgreSQL TEST vp-ai-00-ekZoTr đã dừng, kiểm tra trước nén báo cụm khác đang chạy nên giữ nguyên. UAT 500 mã chưa xác minh. Giữ cổng CRITICAL, chưa phát hành.

## VP-AI-07 · 5eb5c963e · 01/01/2027 · Nguồn thời gian tiết kiệm theo kỳ

- Mở Tổng hợp CSKH theo kỳ → Đối chiếu theo ngày có phiếu → Xem phiếu và mẫu. Chỉ đọc đúng phiên bản ngày và 30 ngày mẫu trước kỳ. Ẩn báo cáo khi mất quyền. Thiếu số đo hoặc mẫu thì không ước tính tổng.
- Vitest 6 ca mới và 111 ca hồi quy đạt, TypeScript assistant-owner đạt. Vite TEST 1798810784114, 1.021 tệp có SHA-256. PostgreSQL 17, PostgREST 14, schema lưu 44958496021, run-local.mjs --archived-owner-http với VINPOKER_PG_DIGEST_V2=1 và VINPOKER_TEST_SHORTCUTS=period-work. Auth và Telegram mô phỏng. Chromium 390/820/1440 kiểm 10 mã, 8 thiếu thời gian, 1 thiếu mẫu, 1 đủ số đo (300 − 60 − 10 = 230 giây), thu hồi quyền và rollback 012 đạt.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5eb5c963e.sha256 gồm 14 mục với ảnh vp-owner-route-VwKIpE. Nén tại chỗ 1.149 tệp TEST từ vp-ai-00-ekZoTr và 3.173 tệp từ vp-ai-00-afNVMA sau khi dừng, SHA-256 khớp. Chỉ mục bổ sung storage-5eb5c963e.sha256. Chưa UAT 500 mã, chưa phát hành. Giữ cổng CRITICAL.

## VP-AI-07 · 983e086fb · 01/01/2027 · Đối chiếu số đơn trong bản tin sáng

- Tổng đơn bot tạo kể cả hủy luôn kèm bốn nhóm F&B, đăng ký, phòng và xe khi đủ dữ liệu. Không cộng đêm phòng, hành trình hoặc các mốc xử lý sau tạo đơn. Giữ phản hồi thiếu dữ liệu và cần đối soát.
- Deno frozen cached ownerRuntime_test.ts với --allow-env cho grammY. Hai ca mới cập nhật thất bại trước sửa, đạt sau sửa. Toàn bộ 97 ca đạt, gồm bản tin 4.096 ký tự và cảnh báo. Lần đầu thiếu quyền env chưa chạy ca nào.
- node tests/assistant/run-local.mjs --booking-owner-http trên PostgreSQL 17 và PostgREST 14 cục bộ, Telegram mô phỏng. PostgREST thử lại khởi động một lần trước khi kiểm. localOwnerHttp.ts kiểm bản 4 có 8 đơn gồm 3 F&B, 3 đăng ký, 1 phòng và 1 xe. Gửi chồng lịch và khởi động lại giữ một biên nhận. Không phát hành, chưa UAT 500 ca.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-983e086fb.sha256 gồm 7 mục. Nén tại chỗ 1.293 tệp pgdata TEST vp-ai-00-SHf7C4 sau khi dừng, SHA-256 khớp. Giữ cổng CRITICAL.

## VP-AI-07 và 00 · 6b6f43919 · 01/01/2027 · Nguồn tài khoản đã phục vụ theo kỳ

- Tổng hợp CSKH theo kỳ → Đối chiếu từng tài khoản → Xem mã sự kiện. Mỗi tài khoản Telegram có tối đa một phản hồi CSKH và một biên nhận tra cứu đại diện. Chỉ gửi vị trí trong từng nguồn ngày và phiên bản trong báo cáo kỳ. Đọc lại bản ngày theo quyền Owner khi mở. Không suy ra khách đã đọc tin hay số người dùng thực. Ngày thiếu dữ liệu tra cứu vẫn ghi rõ phạm vi.
- CRITICAL · Pending 20270130000097_assistant_period_peers.sql và rollback tương ứng. Không đổi quyền, lịch, cờ hay Edge. Kiểm thứ tự và SHA-256 LF 2/2. Chưa đối chiếu catalog production. Không apply, merge hoặc bật cờ.
- Vitest 9 ca mới thất bại trước sửa, tổng 96/96 đạt sau sửa. TypeScript assistant-owner và Vite TEST 1798811981465 đạt. node tests/assistant/run-local.mjs --owner-period-http trên PostgreSQL 17 và PostgREST 14, đăng nhập mô phỏng, dữ liệu giả. Ba tài khoản từ 30/4 tới 1/5, một tài khoản thuộc cả hai nhóm. Xác minh phản hồi 1/5 bản 1 và biên nhận hành trình 30/4 bản 2, quyền bị thu hồi, hai CLB, sáu liên kết ngày đơn, snapshot bất biến và khôi phục hàm cũ. Chromium 390/820/1440. Chưa UAT trên thiết bị thật.
- --archived-off dùng schema lưu 44958496021. So sánh nghiệp vụ gốc trước và sau 254 migration, khóa 69 bảng AI. Kiểm 66 RPC, re-entry, thanh toán lặp, ghế, phân ca và hoàn tác trong DB cô lập. Chưa UAT 500 mã.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-6b6f43919.sha256 gồm 24 mục, ảnh vp-owner-route-eA144u, chỉ mục 1.021 tệp build. Đã nén 1.212 và 3.126 tệp pgdata TEST khi dừng, SHA-256 khớp.

## VP-AI-05 · a2e353007 · 01/01/2027 · Biên nhận nhiều trang sau khi gỡ liên kết

- /journey đọc lại trạng thái từ server trước mỗi trang tiếp theo. Dừng nếu không còn quyền, biên nhận thay đổi, công cụ tắt hoặc lỗi đọc. Chỉ ghi KPI sau trang cuối. Không thể thu hồi trang Telegram đã nhận hay hủy một lần gửi đang diễn ra. Không thay migration hoặc cờ.
- Deno booking_test.ts tái hiện gửi tiếp sau gỡ liên kết trước sửa. Sau sửa một bài kiểm thử nhiều nhánh đạt, gồm đổi đơn, lỗi mạng, dừng công cụ và chỉ ghi một lượt khi đủ trang. Kiểm kiểu localJourney.ts đạt.
- PostgreSQL 17 và PostgREST 14 cô lập, Telegram mô phỏng. VINPOKER_TEST_SHORTCUTS=compact node tests/assistant/run-local.mjs --journey-http. Một khách đọc đủ 16 đơn qua hai trang, 15 xe đặt được và một hết chỗ. Khách khác gỡ liên kết bằng assistant_unlink ngay sau trang đầu, không nhận đơn thứ 9 hoặc tổng tiền. Tồn của cả 9 đơn giữ nguyên. Kiểm KPI bằng Deno, chưa gửi Telegram thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-a2e353007.sha256 và pages05-index.sha256. Nén 1.150 tệp pgdata TEST đã dừng, SHA-256 khớp. 42 kiểm tra ngoại tuyến đạt, pages05-matrix.csv gồm 500 mã, 107 mã có tham chiếu liên quan. T237/T238 được bổ sung bằng chứng, chưa xác minh UAT cả 500 mã. Giữ cổng CRITICAL.

## VP-AI-04 và 05 · 3475d474b · 01/01/2027 · Một hành trình từ lịch giải tới bếp và Owner

- Mở rộng fixture, không đổi hành vi production. node tests/assistant/run-local.mjs --trip-http với PostgreSQL 17 và PostgREST 14 cô lập. Deno kiểm kiểu localFood và localOwnerHttp. Mô phỏng Telegram, dữ liệu giải, thu ngân, bàn, ghi đơn F&B và bếp. Hai lần đầu dừng do kỳ vọng vé 1.000.000 và thiếu nút tra cứu trong bộ so khớp. Đã sửa fixture theo đúng hai khoản thu và kiểm URL nút theo bản.
- Từ lịch đã duyệt, xác nhận hai lần và tra lại sau khởi động. Một đăng ký, phòng hai đêm, một xe. Hai chứng từ 400.000 và 700.000 đồng, phát lại không thu thêm. Đối chiếu 12 phản hồi thanh toán khi chờ ghế, sáu ngôn ngữ. Cùng liên kết và vé khi ngồi bàn 8 ghế 4, hai phản hồi bị mất sau xác nhận món. Một đơn 40.000 đồng, số lượng hai, giữ nguyên dòng món khi chuyển sang ghế 6 và bếp cần xác minh lại vị trí.
- Cửa sổ TEST nhân tạo. Bản 1 chờ ghế mất phản hồi gửi và bản 2 có ghế được nhận một lần. Cả hai giữ ba đơn thuộc kỳ và 27 lượt tra vé, 6 lượt tra hành trình. Kiểm riêng snapshot mở rộng với bốn mã đơn, hai chứng từ, 32 lượt tra vé, 9 lượt tra hành trình và 2 lượt tra món từ một tài khoản. Không suy ra đã gửi bản tin thứ ba.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-3475d474b.sha256 và four05-index.sha256. 1.249 tệp TEST đã nén tại chỗ, SHA-256 khớp. Giữ nguyên hai cụm chưa đạt. four05-matrix.csv gồm 500 mã, 110 có nguồn bổ sung. Hành trình chung tham chiếu 11 mã, không tính thành 11 lần chạy độc lập. 42/42 kiểm tra ngoại tuyến đạt. Chưa UAT, giữ các cổng CRITICAL.

## VP-AI-06 · b92b928d9 · 01/01/2027 · Đồng ý lại trong khi chờ gửi

- T433–T435 dùng chung một lượt node tests/assistant/run-local.mjs --private-http với PostgreSQL 17, PostgREST 14 và Deno cục bộ. Telegram mô phỏng. Bản TEST trước thiếu migration 089, lỗi 40001 lặp và hết thời gian ở choice06-pg-20270101212228.log. Giữ nguyên log và DB lỗi. Fixture hiện nạp 089 và kiểm PT409 trước HTTP.
- choice06-pg-20270101212344.log đạt. Khách 81 rút đồng ý ở phiên bản 2 sau khi nhận việc gửi. Quyết định cũ trả HTTP 409. Đồng ý lại ở phiên bản 3 không cho phép gửi danh sách phiên bản 1. Sau khởi động lại vẫn không gửi bù. Báo cáo ngày ghi một tài khoản nhận thành công và một phản hồi trực tiếp.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b92b928d9.sha256 và choice06-index.sha256 lưu chỉ mục. Đã nén 1.201 tệp DB TEST đạt, SHA-256 khớp. Kiểm tra ngoại tuyến 42/42, ma trận 500 dòng với 113 mã có dẫn chứng hành trình bổ sung. Chưa UAT hoặc phát hành. Giữ các cổng CRITICAL.

## VP-AI-06 · 23e48eda3 · 01/01/2027 · Thu hồi liên kết trước khi gửi

- T436 bổ sung lượt node tests/assistant/run-local.mjs --private-http. PostgreSQL 17, PostgREST 14 và Deno cục bộ, sáu khách giả, Telegram mô phỏng. Khách 86 hủy liên kết khi worker đã nhận việc. RPC trả true rồi false khi gọi lại. Lựa chọn nhận tin vẫn bật nhưng server không cấp phép, không ghi mã tin, không gửi lại khi khởi động lại.
- Lịch sử sáu lượt khớp trạng thái. Báo cáo ngày Owner chỉ tính một tài khoản nhận tin và một phản hồi trực tiếp. Kiểm tra ngoại tuyến 42/42 đạt. Ma trận 500 dòng có 114 mã dẫn chứng hành trình bổ sung. Chưa UAT, chưa gửi Telegram thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-23e48eda3.sha256 và unlink06-index.sha256. Log unlink06-pg-20270101212820.log. Nén 1.201 tệp pgdata sau khi dừng TEST và kiểm tra SHA-256. Không đổi migration hoặc cờ. Giữ cổng CRITICAL.

## VP-AI-07 · 3082dbd10 · 01/01/2027 · Cảnh báo tin bot lúc 06:00

- Bản tin dài ưu tiên số tin bot trong ngày chờ gửi, chờ biên nhận và chưa rõ kết quả cùng số đã chặn. Không cộng tin nhân viên hoặc lời nhắc vào nhóm này. Khi rút gọn, giữ số đơn F&B chưa giao và chưa hủy cùng phần đã thu trước khi thêm thống kê mốc giao hàng. Giữ liên kết đúng revision.
- Deno ownerRuntime_test.ts dùng cache và lockfile, tái hiện mất cảnh báo ở reply07-red.log, sau sửa 97/97 đạt tại reply07-final.log. Kiểm từng trạng thái riêng, một tin tối đa 4.096 ký tự, chi phí, số thu, hạn phản hồi, ghế và lời nhắc. Không thay đổi trạng thái gửi, quyền hoặc nguồn KPI.
- node tests/assistant/run-local.mjs --booking-owner-http đạt trên PostgreSQL 17, PostgREST 14, Deno và Telegram mô phỏng. PostgREST khởi động lại một lần trước khi kiểm. Kiểm hai tin chờ gửi, một chờ biên nhận, một chưa rõ, một bị chặn và phát lại sau khởi động. D:/wt/vp-ai-deno-cache/continue-1230/evidence-3082dbd10.sha256 và receipt07-index.sha256. Đã nén 1.293 tệp pgdata và xác minh SHA-256. Chưa UAT, chưa triển khai Edge, giữ cổng CRITICAL.

## VP-AI-07 · 3090421e6 và 3e31112f3 · 01/01/2027 · Chủ CLB xác nhận chi phí dealer

- Sau khi xem sổ chi và phân bổ lương của giải, chủ CLB chọn từng phiếu đã trả, kể cả điều chỉnh, xác nhận đã nằm trong lương hoặc ngoài lương. Quyết định gắn CLB, ngày, revision, giải, phiếu và phiên bản dữ liệu. Phiếu chưa trả không có nút. Cùng số tiền không tự xác nhận. Đổi dữ liệu phải đọc lại, đổi ý tạo bản ghi mới. Không thay đổi lương, tồn, sổ chi hoặc tự suy ra biên đóng góp.
- CRITICAL. Migration chờ duyệt 20270130000098_assistant_wage_review.sql, RPC assistant_wage_review chỉ dành cho chủ CLB hiện tại, không cấp service_role. Cờ giao diện VITE_ASSISTANT_WAGE_REVIEW mặc định tắt. Cờ chỉ ẩn giao diện, gỡ RPC bằng rollback 098 để chặn ghi và giữ bảng lịch sử. Phải rà bảng còn lại trước khi triển khai lại. Không cần Edge mới cho phần này.
- PostgreSQL 17 cô lập từ schema 44958496021. Kiểm thứ tự 2/2, --archived-owner-margin kiểm 180.001 đồng qua hai ngày gồm 90.000 đứng bàn và 90.001 ngoài bàn, hai phiên cạnh tranh, thay đổi nguồn, giữ ba bản ghi sau rollback. Hai lần đầu dừng khi so sánh xuống dòng 020 và 097. So sánh định nghĩa trong PostgreSQL với CRLF chuẩn hóa thành LF đã đạt. --archived-off giữ nghiệp vụ gốc khi khóa 70 bảng sau 255 migration.
- Vitest 19/19 ca chọn, TypeScript assistant-owner và Vite TEST 1798815421952 đạt. --archived-owner-http với basepay, Digest V2 và VINPOKER_WAGE_REVIEW=1. Sau khi sửa so sánh múi giờ và bộ chọn nút đọc lại, PostgreSQL, PostgREST và Chromium 390/820/1440 đạt. Cùng phiếu 41.000 đồng, mất phản hồi sau ghi, đọc lại lần 1, đổi lần 2 và lần 3. Auth và Telegram mô phỏng. Chưa UAT thiết bị thật hoặc phát hành.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-3e31112f3.sha256 gồm chỉ mục 1.484 tệp build, ảnh và log. Nén tại chỗ 9.425 tệp đủ điều kiện của ba DB đạt, SHA-256 khớp. Giữ DB của các lần lỗi. Không chạy lại T001–T500 trong lượt này.

## VP-AI-07 · 9e42e84ab và d7d916163 · 01/01/2027 · Phần chi phí theo giải trong ngày

- Theo EVENT_PNL.md, phần chi phí tạm tính chỉ bao gồm lương cơ bản đứng bàn đã phân bổ cho giải, phiếu bán thời gian đủ bằng chứng và chi ngoài lương do chủ CLB xác nhận. Không cộng lại phần trong lương. Không cộng phiếu chưa trả hoặc giờ chờ. Giữ từng nguồn riêng nếu còn phiếu chờ quyết định, điều chỉnh thiếu gốc, khoản chung, giờ chưa xác minh, lương thiếu hoặc chồng lấn và số tiền bất hợp lý. Không dùng số này làm biên toàn giải hay lợi nhuận.
- CRITICAL. Pending 20270130000099_assistant_tour_costs.sql sau 098, mở rộng assistant_wage_review. Không cấp quyền trực tiếp cho hàm bên trong. Rollback 099 khôi phục 098 và giữ phiên bản quyết định. Không thêm Edge, giữ VITE_ASSISTANT_WAGE_REVIEW tắt ngoài TEST.
- Kiểm thứ tự SQL 2/2. PostgreSQL 17 với schema 44958496021 qua --archived-owner-margin kiểm phiếu 60.000 trừ 1.000 nằm trong lương cho tổng 60.000, ngoài lương cho 119.000, đổi nguồn, xung đột và rollback. --archived-off kiểm 256 migration và 70 bảng AI bị khóa. Không ghi sổ thật.
- Vitest 23/23 ca chọn sau sửa, TypeScript assistant-owner và build Vite 1798816535353 đạt. --archived-owner-http trên Chromium 390/820/1440, PostgREST và PostgreSQL cục bộ, Auth và Telegram mô phỏng. Xác nhận đổi lựa chọn phiếu 41.000, 8 phiếu cần quyết định, 2 phiếu chưa trả và thiếu gốc điều chỉnh nên chưa cộng tổng. Chưa UAT thiết bị thật hoặc production.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d7d916163.sha256 lưu chỉ mục 1.484 tệp build, ảnh và log. Nén 9.427 tệp pgdata của ba lượt đạt, SHA-256 khớp. Không chạy lại toàn ma trận T001–T500.

## VP-AI-07 · 01382d982 và 5b36528cc · 01/01/2027 · Quỹ thưởng toàn giải

- Pending 20270130000100_assistant_tour_funding.sql và rollback, VITE_ASSISTANT_TOUR_FUNDING mặc định tắt. Chủ CLB tra từ ngày và revision có đăng ký qua bot. Số toàn giải gồm mọi kênh, nhiều ngày, không cộng lần nữa vào KPI bot. Đối chiếu tổng với bản chốt đăng ký và từng đăng ký với Cashier hiện hành. Bản chốt lưu tổng, không lưu danh sách giao dịch. Mức bảo đảm tại lúc đọc chỉ dùng tạm tính. Không phân bổ bù sự kiện cho từng flight. Chưa đủ nguồn phí giữ lại và chi phí để tính biên đóng góp.
- 2/2 thứ tự migration, 10/10 Vitest mục tiêu, tsc assistant-owner, Vite không minify. PG17 và PostgREST14 cô lập theo catalog 44958496021, Auth và Telegram mô phỏng. Hai CLB TEST, 3 người, 4 lượt, 468.000 thu gồm 400.000 quỹ, 48.000 rake, 20.000 dịch vụ. Thiếu bảo đảm trả null, 350.000 bù 0, 450.000 bù 50.000. Thêm 1 đồng sau chốt giữ lại kết quả. Chromium 390/820/1440 tra đủ 4 mã, từ chối sai chủ. Ảnh 390 có thông báo đăng nhập che mép trên. Hoàn tiền và nhánh sự kiện mới kiểm ở UI giả lập cho chức năng này.
- AI tắt kiểm luồng gốc trước/sau 257 migration, 70 bảng assistant khóa, rollback. D:/wt/vp-ai-deno-cache/continue-1230/evidence-5b36528cc.sha256 lưu chỉ mục 1.484 tệp build, log và ảnh. Nén tại chỗ 6.306 tệp pgdata TEST đã dừng, SHA-256 khớp. Chưa nghiệm thu đủ T001–T500, UAT thiết bị thật hoặc production. Chưa duyệt phát hành CRITICAL.

## VP-AI-07 · 1cd470052 và f57eb78f5 · 01/01/2027 · Chứng từ hoàn và bù sự kiện

- Pending 20270130000101_assistant_refund_proof.sql sau 100, rollback có kiểm mã băm. Chỉ đọc, yêu cầu người xác nhận và mốc hoàn từ lúc yêu cầu đến lúc chụp bản chốt. Thiếu mốc, quá muộn, quá sớm, thiếu người xác nhận hoặc đang yêu cầu đều giữ lại số tiền toàn giải. Không thay đổi Edge hoặc cờ. VITE_ASSISTANT_TOUR_FUNDING mặc định tắt.
- Catalog 44958496021, PG17, PostgREST14, Chromium 390/820/1440 cô lập, Auth và Telegram mô phỏng. Dữ liệu giả ghi sẵn hoàn 117.000 gồm 17.000 tiền mặt và 100.000 chuyển khoản. 5 đăng ký, 7 mã giao dịch, loại 1 lượt hoàn, còn 4 lượt và 400.000 góp quỹ. Hai vòng loại ở cả revision 1 và 2 trả về trạng thái sự kiện, không trả số bù riêng. Số bù chung 50.000 ở bản chốt toàn sự kiện. PostgREST khởi động lại một lần trước ca nhiều vòng. Không chuyển tiền hoặc gửi tin thật.
- 2/2 kiểm tra thứ tự SQL. Tắt AI trước/sau 258 migration, 70 bảng assistant khóa, rollback đạt. Dùng lại build 5b36528cc đã kiểm 1.484 mã băm. D:/wt/vp-ai-deno-cache/continue-1230/evidence-f57eb78f5.sha256 gồm 51 mục, có 42 ảnh và chỉ mục build. Hai DB TEST đã nén 6.306 tệp, SHA-256 khớp. Tại lúc lập chỉ mục, vp-ai-00-VkcvkN đã dừng, chờ nén khi PostgreSQL phiên khác dừng.
- Chưa đủ nguồn tính biên toàn giải. Chưa đủ UAT T001–T500, thiết bị thật hoặc production. Giữ cổng CRITICAL.

## VP-AI-07 · a15bf99d6 và 17cfd7160 · 01/01/2027 · Phí toàn giải và phần qua bot

- Pending 20270130000102_assistant_fee_revenue.sql sau 101 và rollback kiểm mã băm. Giữ VITE_ASSISTANT_TOUR_FUNDING mặc định tắt, không thay đổi Edge. Chủ CLB truy từ ngày và revision tới giải thường đã đóng đăng ký. Đối chiếu 3 kênh rake cùng phí dịch vụ theo get_club_finance_summary, không cộng quỹ, phí nền tảng hoặc lượt đã hoàn. Phần qua bot nằm trong tổng và yêu cầu báo giá, đúng người và liên kết hiệu lực lúc xác nhận. Chỉ chứng minh nguồn đăng ký, chưa đo doanh thu tăng thêm do AI.
- PostgreSQL 17, catalog 44958496021, PostgREST 14 cô lập, Auth và Telegram giả. Native Finance TEST và Owner cùng 68.000 ₫, trong đó 51.000 ₫ qua bot gồm lượt ngày trước, đăng ký mới và re-entry. Một lượt thủ công, một lượt hoàn tách 2 phương thức. Kiểm tra sau bù thiếu dữ liệu, 68.000, 18.000 và âm 32.000. Chưa trừ lương và chi phí trực tiếp, chưa cộng thu khác. Không coi đây là biên hay lợi nhuận.
- 17/17 Vitest mục tiêu, 2/2 thứ tự migration, tsc assistant-owner, Vite TEST không minify và không sourcemap. Chromium 390/820/1440 xem từng mã và giờ xác nhận. Tắt AI trước/sau 259 migration, 70 bảng khóa và rollback đạt. Chưa UAT T001–T500 trên thiết bị thật, chưa production. Giữ cổng CRITICAL.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-17cfd7160.sha256 có 31 mục, 18 ảnh và chỉ mục build 1.021 tệp. Nén 6.301 tệp của hai DB đã dừng, SHA-256 khớp. DB nhiều vòng ở lượt trước cũng đã nén 3.176 tệp, chỉ mục evidence-3e16788e0.sha256.

## VP-AI-07 · b845547bf và 691102f72 · 01/01/2027 · Giá vốn F&B chỉ ở cấp ngày

- Quyết định của chủ CLB cho báo cáo AI thay cho cách phân bổ trong EVENT_PNL.md. Món tặng và đơn bán dưới giá vốn chỉ theo dõi theo ngày của CLB, không phân bổ vào giải. Không cộng lại vào tổng giá vốn. Xét giá ban đầu và giá vốn đã ghi nhận của cả đơn, trừ phần hoàn vào ngày phát sinh, kể cả đơn kỳ trước.
- Pending 20270130000103_assistant_food_support.sql và rollback. Chỉ thêm bằng chứng cho bản báo cáo AI mới khi cùng chứng từ kho và sổ thu. Bản cũ không có nhóm này giữ nguyên. Không đổi Finance, kho, Edge, cờ hay đơn gốc. VINPOKER_FOOD_SUPPORT chỉ dành cho bộ dữ liệu TEST.
- 41/41 Vitest mục tiêu, tsc, Vite TEST không minify và không sourcemap, 2/2 kiểm thứ tự migration. PG17 catalog 44958496021, PostgREST14, Auth và Telegram mô phỏng. Giá vốn món tặng 7.000, đơn bán 45.000 có giá vốn 50.000 nên nhóm này có 57.000 ₫. Đối chiếu đơn đúng giá vốn, hoàn một phần kỳ trước, trùng và thiếu nguồn. Tắt AI trước/sau 260 migration, 70 bảng khóa, rollback đạt.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-691102f72.sha256 gồm 61 mục. Ảnh trước quyết định tại vp-owner-route-16eu93. Sau thay đổi dùng foodscope07-20270101231650, vp-owner-route-v6fRgT/food-support-{390,820,1440}.png trên Chromium. Đã nén 9.485 tệp pgdata TEST của 3 lượt đạt, SHA-256 khớp. Chưa đủ nguồn thu và chi phí liên ngày để công bố biên toàn giải. Chưa nghiệm thu đủ T001–T500, UAT thiết bị thật hoặc production. Giữ cổng CRITICAL.

## VP-AI-05 · 79989257f và 1931a234b · 01/01/2027 · Tìm lại hành trình cũ

- Trong chat riêng với bot khách, gửi /journeys, chạm nút xem hành trình cũ hơn rồi gửi lệnh đã sao chép. Mỗi trang tối đa 5 hành trình của liên kết hiện hành. RPC đọc L1 kiểm lại CLB, bot, chat, thời gian và mốc của trang trên server. Dừng journey_recent cũng dừng journey_older. Không cấp quyền ghi từ danh sách.
- Pending 20270130000104_assistant_journey_older.sql và rollback, Edge telegram-player-assistant, giữ cờ journey và các cổng CRITICAL. Không kích hoạt. 51 ca Deno đạt, 4 ca HTTP khác bị bỏ qua. Kiểm kiểu localJourney qua deno test --no-run. 2/2 thứ tự SQL và kiểm tra tắt AI trước/sau 261 migration, 70 bảng khóa, rollback và 67 hợp đồng RPC.
- Cần tạo tập TEST mới để đọc 40 hành trình cùng liên kết qua các trang sau thay đổi RPC. PG17 và PostgREST14 loopback, Telegram và các kênh thanh toán mô phỏng. T351–T390 có 8 trang qua các tiến trình bot riêng, 40 tra cứu và 80 callback sau khởi động lại. Kiểm tra mốc trùng, dòng mới, thu hồi, liên kết lại và không thay đổi tồn. Lỗi ngắt trước commit và mất phản hồi được dựng ở lớp SQL, chưa thử mạng khách thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-1931a234b.sha256 và older05-matrix.csv. Giữ bằng chứng gốc, thêm trang và dòng log cho từng mã. Đã nén 4.275 tệp pgdata TEST, SHA-256 khớp. 500 mã có tham chiếu, 500 chưa xác minh UAT. Chưa phát hành.

## VP-AI-05 · 8335acb317522a1f1cb1cd9c0470c93b479c9b0d · 01/01/2027 · Quay lại danh sách mới nhất

- Trong chat riêng, khi xem trang cũ hoặc mốc đã hết hiệu lực, gửi /journeys để lấy danh sách mới nhất. Trang cuối rỗng chỉ báo hết hành trình cũ hơn. Không tự gửi lệnh, không hiện mã mốc cũ. Sáu ngôn ngữ, chỉ ghi lượt tra cứu khi có kết quả và Telegram xác nhận tin riêng với cờ KPI đang bật.
- Deno cache khóa theo dự án, recent_test.ts và customerMain_test.ts, --allow-net=127.0.0.1 sau thay đổi booking.ts. Ca mới lỗi thiếu hướng dẫn trước sửa. Sau sửa đạt 46/46 gồm bốn ca HTTP nội bộ từng bỏ qua, Telegram và RPC mô phỏng. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-8335acb31.sha256. Không tạo DB hay build. Giữ bằng chứng PostgreSQL trước đó cho logic truy vấn không đổi.
- Edge telegram-player-assistant chưa triển khai. Không thêm migration hoặc cờ. Chưa UAT và chưa phát hành.

## VP-AI-07 · b9b49917c87baefed28c353dddb8759591d22574 · 01/01/2027 · Làm tròn bản tin Telegram Owner

- Với 2.999 lượt có ghế và 1 lượt chờ trong 3.000 lượt đã thu đủ, hiển thị >99,9% và <0,1%. Giữ 0% và 100% cho tỷ lệ chính xác. Áp dụng cho các tỷ lệ tính từ số đếm trong bản tin. Bình quân dương làm tròn về 0 hiển thị <0,000001 USD, tách khỏi lượt miễn phí và số chờ đối soát. Không đổi số đo, mẫu số, tiền hoặc sổ cái.
- Deno dùng cache và lockfile dự án, ownerRuntime_test.ts. Hai ca mới thất bại trước sửa, 99/99 đạt sau sửa gồm cả bản tin rút gọn. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-b9b49917c.sha256. Telegram và RPC mô phỏng. Không tạo build hoặc DB, không thêm cờ hay migration.
- Phạm vi là bản tin Telegram, chưa đồng bộ cách làm tròn trên web. Edge telegram-player-assistant chưa triển khai. Chưa UAT hay phát hành.

## VP-AI-07 · 00365a8ec77b842d80d26763886c14b5bb87602e · 01/01/2027 · Tỷ lệ và chi phí trên web Owner

- Bản tin Telegram và web ngày, kỳ dùng chung ownerMetrics.ts. Trong Tổng hợp CSKH theo kỳ, chọn Từ thứ Hai. Với 2.999 yêu cầu xác nhận và một yêu cầu mở trên 3.000, hiển thị >99,9% và <0,1%. Một micro USD chia cho 3.000 yêu cầu hiện <0,000001 USD. Tổng không thay đổi. Mẫu số bằng 0, chi phí bằng 0 và chờ đối soát là các trường hợp riêng.
- Vitest ban đầu 3 ca mới lỗi tỷ lệ. Sau sửa 686 đạt, một kỳ vọng đổi đơn vị sai. 1.500 micro USD chia 3.000 làm tròn nửa lên thành 1 micro USD. Sửa riêng kỳ vọng và kiểm lại ca này đạt. Tổng 687 ca web có kết quả đạt qua hai lượt. TypeScript tsconfig.assistant-owner và 99 ca Deno ownerRuntime_test.ts đạt.
- Vite 5.4.19 build TEST 1798821892490 trong RAM, 958 đầu ra có SHA-256. Chromium với thành phần SnapshotCosts và OwnerSupportDayPeriod từ cùng source, CSS từ build, RPC giả lập, chặn kết nối mạng. Kiểm số tiền, tỷ lệ và chiều ngang ở 390/820/1440 px. Đây là kiểm thử thành phần, chưa nghiệm thu toàn tuyến hay thiết bị thật.
- Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-00365a8ec.sha256 gồm 17 tệp, lưu cả các lần lỗi khởi chạy trước khi nạp đúng Vite và Playwright. Không sinh pgdata hoặc thư mục bundle. Chưa UAT, chưa triển khai web hoặc Edge telegram-player-assistant. Không thêm cờ hoặc migration.

## VP-AI-01 · df5aaf858898c433e59b57027fdf168312293c40 · 01/01/2027 · Nhiều câu hỏi dịch vụ cùng dòng

- Trong chat riêng TEST, thử “Giá phòng, có món chay không và được chụp ảnh không?”. Khi từng ý khớp nguồn công khai đã duyệt, trả lời theo thứ tự phòng, món, nội quy. Giữ nguyên câu đã có nguồn khớp toàn bộ. Giới hạn tách danh sách 2–5 ý, không tách dấu phẩy giữa hai chữ số, không suy diễn lựa chọn giải. Không ghi đơn.
- 18 ca mới thất bại trước sửa. Deno cache dự án đạt 242 ca services, conversation, publicKnowledge và quality, thêm một ca riêng về tên ghép, giá, lựa chọn chờ và nguồn thiếu. Kiểm thử tích hợp node tests/assistant/run-local.mjs --service-http qua PostgreSQL 17 và PostgREST 14 cục bộ, Telegram giả lập, 72 ca chính, 114 biên nhận, 12 phiếu chờ. T026, T056, T086, T116, T146, T176 mỗi mã thêm một tin hỏi ba ý, kiểm nội dung và phiên bản ba nguồn, gửi lại cùng update không thêm tin. Không tăng tổng 500 mã.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-df5aaf858.sha256 gồm 7 tệp. list01-matrix.csv nối mã với dòng log và khóa sự kiện. Đã nén tại chỗ 1.208 tệp trong pgdata TEST vp-ai-00-a0Ocss sau khi dừng và lập chỉ mục, SHA-256 khớp. Không đổi migration hay cờ. Chưa triển khai Edge telegram-player-assistant, chưa UAT hoặc phát hành.

## VP-AI-01 · 87db53c72f2fc9ab6676dfbec229b8e618e9ccd9 · 01/01/2027 · Bàn giao khi một nguồn vừa bị rút

- Khi giá phòng bị rút giữa lúc chọn và đọc lại trước khi xếp hàng, chỉ giữ món và nội quy đúng phiên bản đã duyệt, đề nghị gặp lễ tân. Không hiện nút đánh giá đã giải quyết. Chỉ tách các câu trả lời độc lập khớp trực tiếp. Giữ cách xử lý nguyên nhóm cho model, lựa chọn giải và lịch thi đấu. Không đổi xử lý khi nguồn đổi sau khi đã xếp hàng.
- 7 ca mới thất bại trước sửa. Sau sửa 356 ca Deno đạt, kiểm tra kiểu localTopicSwitch.ts đạt. Có kiểm tra riêng khi nguồn đổi CLB, ngôn ngữ, quyền hiển thị, phiên bản và thời hạn. Node tests/assistant/run-local.mjs --service-http trên CLB A TEST, PostgreSQL 17 và PostgREST 14 cục bộ. Telegram và lần chọn đầu từ bản lưu trước khi rút mô phỏng, đọc lại thực qua PostgREST. 72 mã chính, 6 lượt hỏi gộp và 6 lượt rút giá giữa chừng. 126 biên nhận và 18 phiếu chờ. T030, T060, T090, T120, T150, T180 mỗi mã có một phiếu bổ sung gắn đúng lời mời và quyết định sau khi khách đồng ý, không nhân đôi khi gửi lại.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-87db53c72.sha256 và partial01-matrix.csv lưu mã, sự kiện, quyết định, dòng log và revision. Đã nén 1.209 tệp trong pgdata TEST vp-ai-00-sNNMEB sau khi dừng, SHA-256 khớp. Không thêm migration hay cờ. Chưa triển khai Edge telegram-player-assistant, chưa UAT hoặc phát hành.

## VP-AI-03 · 579d33e2641ed85fbfdd82dd883740b844213dfc · 02/01/2027 · Từ Concierge đến bản tin sáng

- node tests/assistant/run-local.mjs --service-http dùng PostgreSQL 17, PostgREST 14 và Deno cục bộ. Chạy lại do mở rộng đường kiểm tra sau bước khách đồng ý. CLB A TEST nhận 126 biên nhận, 72 tài khoản, 84 yêu cầu độc lập trong 72 mã chính cùng 12 lượt bổ sung. Kiểm từng nguồn của phiếu trong hộp thư nhân viên và không thấy phiếu này trong hộp thư CLB B. Không đưa tin nhắn cũ vào phiếu.
- Tạo phản hồi giả qua RPC, dịch thời gian bản ghi TEST để mô phỏng sáng hôm sau. Trong 12 phản hồi xác nhận, 6 câu một nguồn đủ điều kiện và 6 câu nhiều nguồn vẫn chưa phân loại theo migration 074. Phần trả lời thiếu giá phòng không nhận đánh giá đã giải quyết. 18 yêu cầu chuyển người và 54 yêu cầu còn mở phía AI. Không lấy số tin trả lời làm số việc giải quyết.
- Nhân viên nhận sáu phiếu rút giá và đóng ba. Ban đầu 18 phiếu chờ, lúc chốt còn 12 chờ mới, 3 đang xử lý, thêm một phiếu chờ từ trước. 69 yêu cầu mới xác định còn mở gồm 54 phía AI và 15 đã chuyển. Không cộng thêm 16 phiếu tồn. Kiểm lại bản 1, chạy lịch lần hai không tạo bản mới. Telegram giả lập nhận đúng một bản tin Owner và năm đường dẫn đúng nhóm, CLB, ngày và phiên bản. Chưa thử mở trên thiết bị thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-579d33e26.sha256 và svc03-matrix.csv ghi kỳ vọng theo mã, sự kiện, dòng log và revision. Đã nén 1.216 tệp pgdata TEST vp-ai-00-mUr6pp sau khi dừng, SHA-256 khớp. Chỉ thay bộ kiểm thử, không thêm migration, Edge hay cờ phát hành. Chưa UAT hoặc production.

## VP-AI-03 · ba6dce7beebec7caca8941d750738c3ead345be9 · 02/01/2027 · Xác nhận yêu cầu có nhiều nguồn

- Migration chờ duyệt 20270130000105 kèm rollback, chỉ cho bản chụp mới. Giữ quy tắc một nguồn cũ. Yêu cầu độc lập có 2–5 nguồn FAQ khác nhau cần biên nhận, lời mời phản hồi, phiên bản theo CLB và ngôn ngữ, xác nhận trong ngày, không chồng phản hồi hay chuyển nhân viên. Giữ nguồn lịch sử dù sau đó gỡ bài.
- PG17 + PostgREST14 cục bộ, Telegram giả lập, --service-http. 126 biên nhận, 72 tài khoản, 84 yêu cầu độc lập, 12 xác nhận (14,3%, gồm 6 có ba nguồn), 0 chưa phân loại, 54 mở phía AI, 18 chuyển nhân viên (15 mở). Tồn 16 gồm một phiếu cũ. Bốn liên kết theo revision, phát lại không gửi trùng. Loại nguồn trùng, sai phiên bản, thiếu lời mời, thiếu mã yêu cầu hoặc đến đúng biên kết thúc.
- --archived-off đạt trước và sau 262 migration, 67 hợp đồng RPC, 70 bảng AI bị khóa, kiểm tra hoàn tác. Hai pgdata TEST dừng và nén NTFS, khớp SHA-256. Không suy rộng sang môi trường thật.
- 2 kiểm tra thứ tự và hash SQL, 586 Vitest, TypeScript và Deno --no-run đạt. Vite chỉ build OwnerSupportDay và CSS trong bộ nhớ. Chromium giả lập RPC ở 390/820/1440 px đạt sau khi khai báo import.meta.env rỗng trong trình thử.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-ba6dce7be.sha256 gồm multi03-matrix.csv, log, chỉ mục DB và ảnh. T001–T500 chưa UAT. Chưa build toàn ứng dụng tại SHA này, chưa merge, apply, deploy, bật cờ hay chạy production.

## VP-AI-07 · 2e655c649f2d001da5c586f73dc3a0f99244441b · 02/01/2027 · F&B trong bản tin sáng

- Chờ duyệt 20270130000106_assistant_daily_food_counts.sql và rollback tương ứng. Dừng worker nhận việc trước khi đổi hoặc hoàn tác. Không đổi người nhận, lịch, khóa phát lại hay cờ kích hoạt.
- Số đơn thu hoặc hủy trong ngày của toàn CLB lấy từ foodSupport đã khớp sổ, giá vốn và đúng phiên bản V2. Tách đơn tặng khỏi đơn bán dưới giá vốn. Chỉ gửi số lượng của hai nhóm, không gán cho AI hoặc giải. Thiếu nguồn thì bỏ dòng, giữ báo cáo cũ. Chi tiết chi phí theo ngày nằm trên web.
- Deno ownerRuntime_test.ts 1 lỗi mới trước sửa, 100/100 đạt sau sửa, localTopicSwitch.ts kiểm kiểu đạt. Hai ca thứ tự và SHA SQL đạt.
- --archived-owner-margin với PostgreSQL 17 và PostgREST 14 cục bộ, Telegram giả lập. CLB 1 có 1 đơn tặng và 1 đơn dưới giá vốn, CLB 2 có 0 và 0. Hai worker đồng thời và thử lại chỉ gửi một lần mỗi CLB. Giữ hai biên nhận qua hoàn tác. Đạt kiểm tra phê duyệt khoản chi thuộc lương của chủ CLB, xung đột và truy vết.
- --archived-off kiểm tra luồng gốc trước và sau 263 migration khi khóa 70 bảng AI. Cả hai DB TEST đã dừng, nén NTFS và xác minh SHA-256. D:/wt/vp-ai-deno-cache/continue-1230/evidence-2e655c649.sha256. Chưa UAT T001–T500, chưa phát hành hay kích hoạt trên production.

## VP-AI-07 · 2a228c817a9eb0af420c5beaabf2a52e2b1d1677 · 02/01/2027 · Đối chiếu đơn F&B trên web

- Báo cáo Owner theo ngày hiển thị hai số đếm từ các mã đơn đã khớp với chứng từ và phiên bản. Mở danh sách để xem mã đơn, trạng thái ghi nhận hay hủy, giá vốn ban đầu, hoàn trong ngày và mã dòng. Không nhân đôi đơn thu và hủy cùng ngày, không phân bổ vào giải. Không đổi DB, Edge hay cờ.
- Vitest ban đầu thiếu số đếm trong 5 ca, sau đó thiếu mô tả riêng cho 3 ca tặng. OwnerSupportDay.test.tsx cuối cùng đạt 566/566, gồm dữ liệu trống, báo cáo cũ, hoàn toàn bộ, hoàn một phần và chứng từ sai. TypeScript tsconfig.assistant-owner.json đạt.
- Vite build riêng OwnerSupportDay và CSS trong bộ nhớ. Chromium cục bộ với dữ liệu giả ở 390/820/1440 px mở danh sách, kiểm tra 1 đơn tặng và 1 đơn hủy kỳ trước, hai mã dòng và không tràn ngang. Chưa kiểm trên thiết bị thực hoặc qua Telegram thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-2a228c817.sha256. Không tạo DB TEST hoặc dist mới. Chưa UAT T001–T500 hoặc phát hành production.

## VP-AI-03 · c631c4a5030c99047c0ef1594fb48f0fc090865e · 02/01/2027 · Từ nút phản hồi đến bản tin Owner

- --service-http dùng PostgreSQL 17 và PostgREST 14 cục bộ, Telegram giả lập, sáu ngôn ngữ, dữ liệu TEST. e5e189d77 xác nhận 30 phản hồi tại DB nhưng thiếu số lượt chấm trong bản tin. Chuỗi TEST cũ thiếu 125 và 127. Giữ lần chưa đạt vp-ai-00-uWaMTL. Bổ sung chuỗi phụ thuộc cho riêng bộ thử dịch vụ, gồm bảng fnb_orders TEST trống. Không đổi migration hay bot triển khai.
- Đọc callback từ nút đã gửi, phát lại đúng thao tác rồi chọn giá trị khác. Đối chiếu từng xác nhận ngôn ngữ và từng mã ở server. 12 đã giải quyết, 6 chưa giải quyết, 12 lượt chấm (6 điểm 5, 6 điểm 2). Bản tin 3,5/5, nút CSAT đúng revision, phát lại không gửi thêm. Kiểm tra từ chối phản hồi trên phiếu chuyển nhân viên vẫn dùng SQL.
- 72 tài khoản, 84 yêu cầu, 126 biên nhận, 12 xác nhận hợp lệ, 54 mở phía AI, 18 chuyển nhân viên. 69 yêu cầu mới còn mở và 16 phiếu tồn gồm 1 cũ. Chỉ mục acceptance-evidence.mjs nối 72 mã với 84 yêu cầu, trong đó 18 mã có dòng phản hồi. T026 và các bản dịch giữ cả câu hỏi hai nguồn và lần bổ sung ba nguồn. Đối chiếu với older05-matrix.csv, các cột cũ của 500 dòng không đổi.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c631c4a50.sha256 gồm log hai lần, tap03-matrix.csv, chỉ mục và kiểm chứng nén NTFS DB đã đạt. 500 mã chưa UAT. Chưa phát hành hay kích hoạt production.

## VP-AI-07 · f864ae32de8983ca9634cc99541381685c941545 · 02/01/2027 · Mẫu thủ công còn thiếu

- Báo cáo thời gian trong ngày hiển thị từng nhóm thiếu mẫu và số phiếu bị ảnh hưởng. Chọn nhóm trên báo cáo cập nhật để điền nghiệp vụ, ngôn ngữ và độ phức tạp. Chủ CLB nhập mã phiếu gốc, ngày, thời gian thực tế rồi kiểm tra trước khi xác nhận. Không tự điền thời lượng, không công bố tổng khi thiếu mẫu, không sửa bản tin lưu. Không thay đổi công thức, DB, Edge hay cờ.
- Hai ca mới thất bại trước sửa. 26/26 OwnerSupportDayWork và 25 ca liên quan được chọn trong OwnerSupportDay đạt với RPC mô phỏng, gồm từ chối xác nhận, thử lại cùng dữ liệu khi mất phản hồi, phân biệt nhóm và chỉ đọc trên bản tin. TypeScript tsconfig.assistant-owner.json đạt.
- Vite build riêng OwnerSupportDay và CSS trong bộ nhớ. Chromium cục bộ ở 390/820/1440 px với dữ liệu giả. Chọn nhóm xe tiếng Nhật phức tạp gồm hai phiếu, kiểm tra trường chứng từ trống, nhập dữ liệu TEST, đọc và hủy xác nhận. Không tràn ngang.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-f864ae32d.sha256. Không tạo DB TEST hay dist mới. Chưa UAT T001–T500, chưa kiểm trên thiết bị thực, chưa phát hành production.

## VP-AI-07 · 39a2468af93f8853171e96ae8f802e1546e669b9 · 02/01/2027 · Khoản ngoài lương của giải trong ngày

- CRITICAL chờ duyệt. Trình tự cần UI tương thích trước migration 20270130000107_assistant_outside_cost_groups.sql vì UI cũ kiểm tra nghiêm cấu trúc JSON. Cờ VITE_ASSISTANT_WAGE_REVIEW chỉ bật cho thử cục bộ. Rollback khôi phục RPC cũ trước khi lùi UI. Không đổi Edge hoặc cơ chế bỏ phiếu.
- Server phân loại các phiếu đã trả mà chủ CLB xác nhận ngoài lương, giữ khoản điều chỉnh có dấu, khớp tổng với cùng bản sổ và phân bổ lương. Khi bị giữ tổng, không xuất nhóm. Web đối chiếu mã, loại, số tiền và quyết định trước hiển thị. Không gán F&B ngày vào giải, không coi thiếu thu khác bằng 0, chưa công bố biên cả giải.
- --archived-owner-margin với PG17 và PostgREST14 cục bộ, Telegram mô phỏng. Lương 60.000 + khoản ngoài lương (60.000 − 1.000) + marketing 12.000 = 131.000 ₫. Kiểm tra quyết định trùng, đồng thời, nguồn đổi, tiền đã nằm trong lương, chi chưa trả, chi chung và giữ biên nhận sau rollback. --archived-off đạt trước và sau 264 migration TEST, 70 bảng AI khóa. Hai DB TEST đã dừng, nén NTFS và xác minh SHA-256.
- 2 kiểm tra thứ tự và hash SQL, 28 ca tour base review sau khi sửa, TypeScript và Vite riêng OwnerSupportDay đạt. Chromium tại 390/820/1440 px với RPC giả lập độc lập, 30.000 + (30.000 − 1.000) + 12.000 = 71.000 ₫, truy đến mã chứng từ điều chỉnh.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-39a2468af.sha256. Chưa UAT T001–T500, chưa phát hành production. Cần quyết định nguồn thu khác có mã giải và rà soát chi liên ngày.

## VP-AI-07 · 834a1afccb4dee3f1a782a03c5156c4eed68e4cc · 02/01/2027 · Đối chiếu các điều chỉnh qua nhiều ngày

- CRITICAL chờ duyệt migration đọc 20270130000108_assistant_tour_expense_family.sql trước UI, lùi UI trước khi gỡ RPC. Không đổi Edge, cờ, tổng ngày, quyết định của chủ CLB hay sổ gốc. Trên sổ chi của giải, tra chứng từ trước kỳ rồi chọn Đối chiếu mọi điều chỉnh cùng chứng từ gốc.
- --archived-owner-margin, PostgreSQL 17 TEST cục bộ. Kiểm tra trực tiếp RPC theo chủ CLB và revision. Sổ vật tư gồm gốc 85.000, điều chỉnh nhánh trước −7.000 và +2.000, nhánh trong ngày −3.000. Đã trả 77.000 ₫, chưa trả 1.500 ₫. Loại khoản 9.000 ₫ đúng giờ chốt, không cộng chồng vào sổ ngày. Từ chối sai quyền, sai phiên bản và lẫn loại chi. Gỡ RPC và giữ biên nhận V2 sau rollback. PostgreSQL và PostgREST trong luồng Owner dùng Telegram giả lập.
- --archived-off đạt trước và sau 265 migration, khóa 70 bảng AI. Hai DB TEST dừng, nén NTFS và xác minh SHA-256. Hai kiểm tra thứ tự và mã băm SQL đạt.
- Vitest tái hiện thiếu nút trước sửa. 58 ca liên quan đạt sau sửa, TypeScript và Vite riêng OwnerSupportDay đạt. Chromium cục bộ với RPC mô phỏng ở 390/820/1440 px kiểm 5 mã, tổng nhóm và tổng ngày sau khi sửa bộ chọn khớp chính xác dòng chưa trả. Chưa kiểm trên thiết bị thật.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-834a1afcc.sha256. Các nhóm cùng gốc có thể được tra từ nhiều phiếu. Không cộng chúng với nhau, không tự phân bổ vào lương hoặc suy ra biên cả giải. Chưa UAT T001–T500 hay kích hoạt production.

## VP-AI-03 · e41ac66c60e72293493d5743e26fe91fe0e5c9ea · 02/01/2027 · Tồn toàn CLB lúc 06:00

- CRITICAL chờ duyệt. Source 966496a1f, sửa nguồn FAQ giả ở e41ac66c6 sau khi fixture thiếu nguồn bị từ chối. Migration chờ 20270130000109_assistant_club_backlog.sql và ROLLBACK tương ứng. Edge telegram-player-assistant và web Owner. Giữ nguyên cờ và lịch sử, không suy ra tồn AI bằng 0 ở bản cũ.
- PostgreSQL 17 và PostgREST cục bộ, hai CLB TEST, Telegram mô phỏng. 72 tài khoản, 84 yêu cầu mới, 12 xác nhận giải quyết, 18 chuyển, 54 còn phía AI. 69 việc mới còn mở và 3 từ trước cho tổng 72 (56 AI, 16 nhân viên). Một việc cần kiểm tra riêng. Đã kiểm phiếu chuyển, CLB khác, phản hồi đúng cuối kỳ, 6 liên kết theo revision và gửi lại. 101 Deno, 6 Vitest chọn lọc, typecheck hai phía, 2 kiểm tra thứ tự và mã băm SQL. Vite riêng panel Owner trong RAM. Chromium RPC giả ở 390, 820 và 1440 px.
- Đợt 00 kiểm luồng gốc trước và sau 266 migration khi khóa 70 bảng AI, 67 hợp đồng RPC và rollback. Hai pgdata đạt được nén NTFS và đối chiếu SHA-256. Giữ nguyên lần lỗi. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-e41ac66c6.sha256. Cần đo tăng trưởng dữ liệu tồn dài ngày trước phát hành. Chưa UAT T001–T500, chưa triển khai production.

## VP-AI-03 · 55342d19e632a2dc55f8ebd41acaced8cec59148 · 02/01/2027 · Danh sách tồn theo bản tin đã chốt

- Mở từ Telegram theo đúng CLB, ngày và phiên bản. Cùng danh sách có mã phiếu nhân viên và mã yêu cầu AI kèm sự kiện. Tìm trong nhóm đang chọn, tối đa 20 dòng mỗi trang, tách riêng việc chưa rõ kể cả khi tồn bằng 0. Nhóm từ ngày trước là tập con của tổng tồn.
- Kiểm tra kiểu tsconfig.assistant-owner, Vite riêng panel Owner trong RAM và 19 ca Vitest liên quan đạt. Chromium cục bộ với RPC giả, 1.000 yêu cầu AI, 1 phiếu nhân viên và 1 yêu cầu cần kiểm tra riêng. Đã thử phân trang, lọc, tìm mã và kiểm tràn ngang ở 390, 820, 1440 px. Bằng chứng D:/wt/vp-ai-deno-cache/continue-1230/evidence-55342d19e.sha256.
- Chỉ đổi giao diện Owner và test. Kế thừa PostgreSQL, PostgREST từ e41ac66c6. Phân trang sau khi tải báo cáo, chưa đo chi phí lưu trữ và truyền dữ liệu dài ngày. Chưa UAT thiết bị thật hay phát hành. Giữ nguyên cổng CRITICAL.

## VP-AI-03 · 0abeb548f988c95f67c3f52504777f227b41331c · 02/01/2027 · Tài khoản VinPoker đã phục vụ

- CRITICAL chờ duyệt. Migration 20270130000110_assistant_guest_reach.sql và ROLLBACK tương ứng, Edge telegram-player-assistant và web Owner. Không thay cờ hoặc lịch sử. CSKH cần liên kết từ lúc xếp hàng đến khi Telegram nhận, tra cứu cần liên kết theo biên nhận. Đếm tài khoản VinPoker trong CLB, không suy ra số người thật. Tách tài khoản Telegram có lượt chưa ghép, không cộng hai nhóm. Không có bằng chứng tra cứu thì chỉ báo CSKH.
- PostgreSQL 17 và PostgREST cô lập, hai CLB TEST. Đối chiếu cùng tài khoản đổi Telegram từ CSKH sang tra cứu, không ghép hồi tố phản hồi trước khi liên kết. Bản tin mô phỏng với 72 tài khoản Telegram CSKH, 1 tài khoản VinPoker và 71 Telegram có lượt chưa ghép, kiểm 7 liên kết theo revision, 126 biên nhận và 6 ngôn ngữ. Không gửi thật.
- 102 Deno, 14 Vitest chọn lọc, 2 kiểm tra pin và thứ tự, typecheck, Vite panel Owner trong RAM, Chromium với RPC giả ở 390, 820, 1440 px. Đợt 00 kiểm nghiệp vụ gốc trước và sau 267 migration với 70 bảng AI khóa, 67 hợp đồng RPC và rollback. Nén NTFS hai pgdata đạt, đối chiếu SHA-256. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-0abeb548f.sha256. Chưa UAT T001–T500 hoặc phát hành.

## VP-AI-03 · bafb52c4f43e77a76a37333e5c5ae98aed22a5bf · 02/01/2027 · Truy nguồn thời gian ngay trong bản tin

- Mục Xem cách tính và mã phiếu dùng chính assistant_effort_receipt đã đối chiếu theo CLB, ngày, revision và mã phiếu. Đọc mẫu và thời gian từng phiếu tại lúc lập bản tin, không mở trình nhập. Tổng thủ công chỉ tính phiếu gốc. Trừ xử lý và sửa lại cả phiếu tiếp nối. Thiếu số đo thì chỉ rõ nhóm cần bổ sung.
- 53 Vitest chọn lọc, typecheck tsconfig.assistant-owner và build Vite riêng panel trong RAM đạt. Chromium cô lập, RPC giả tại 390, 820 và 1440 px. Hai phiếu dùng chung một mẫu, 100 − 130 − 30 = −60 giây. Chỉ khi chọn tính lại riêng mới đọc assistant_work_report. Kết quả mới +30 giây không đổi số −60 giây của bản tin. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-bafb52c4f.sha256.
- Đã cập nhật kịch bản owner-route.local.cjs và kiểm cú pháp, chưa chạy toàn tuyến ứng dụng ở revision này. Không đổi DB, Edge, quyền hay cờ. Kế thừa kiểm tra AI tắt từ 0abeb548f. Chưa UAT trên thiết bị thật, chưa phát hành.

## VP-AI-03 · 0004a9bff3d50e9976b3bc5c48dd0ea9830f294b · 02/01/2027 · Đường dẫn bản tin trên ứng dụng đã build

- Source player 80db6cb19edbffbab5070236cb0a4d26dea9f7ca. Vite production với index.html, không sourcemap, VITE_ASSISTANT_OWNER=true và API loopback chỉ trong TEST. Phiên đầu bỏ sót cấu hình TEST nên không tải được. Dựng lại với envDir trống, xác nhận API và cờ có trong bundle. 403 tệp được nén một lần trong route03b-player.gz (4.780.086 byte), đối chiếu SHA-256 toàn gói và từng phần khi đọc. Không ghi dist hoặc tạo DB.
- VINPOKER_TEST_SHORTCUTS=morning node tests/assistant/owner-route.local.cjs <player-test-dir> hoặc truyền Map tài nguyên trong RAM như route03b-run.cjs. Chromium 390/820/1440 px, Auth và RPC mô phỏng, mọi yêu cầu ngoài fixture bị chặn. 23 dòng PASS, gồm 6 lần đăng nhập từ liên kết guests và club-open đến đúng CLB/ngày/bản 2, kiểm nguồn, focus, nhóm riêng, không tràn ngang. Hai ca chưa xác nhận và khác CLB không đọc dữ liệu CSKH. Đường dẫn chính kiểm SLA, chi phí và xóa dữ liệu hiển thị khi mất quyền.
- Bản tin dùng đúng assistant_effort_receipt, mẫu 100 giây trừ 100 giây xử lý và 20 giây sửa lại. Chỉ sau khi người dùng chọn tính lại mới đọc assistant_work_report. Mẫu mới 150 giây cho +30 giây, bản tin vẫn −20 giây. Ảnh vp-owner-route-kRhQlC, chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-0004a9bff.sha256. Không thay đổi ứng dụng, DB hay Edge. Chưa UAT thực tế, chưa phát hành.

## VP-AI-03 · 4bd1d406ac7915a3fb7e0dbcb02054c90e680ec9 · 02/01/2027 · Đối chiếu bản tin với dữ liệu TEST đã chốt

- 4e7ae96bc nối --service-http với VINPOKER_TEST_SHORTCUTS=service-morning, VINPOKER_OWNER_BUILD trỏ đến player TEST (thư mục hoặc Map V8 nén gzip, kiểm VINPOKER_OWNER_BUILD_SHA256 khi dùng gói). Đường dẫn từ đúng nút Telegram mô phỏng. Đăng nhập mô phỏng, đọc assistant_support_version qua PostgREST cục bộ, so toàn bộ phản hồi với bản lưu PG17. Hai CLB TEST, 126 biên nhận, sáu ngôn ngữ.
- Đã so từng nhóm phản hồi của 1 tài khoản VinPoker và 71 tài khoản Telegram có lượt chưa ghép. Kiểm đủ bốn trang cho 56 yêu cầu AI và 16 phiếu nhân viên, lọc 3 việc từ trước và 1 yêu cầu cần kiểm tra riêng. Báo cáo và biên nhận gửi bất biến sau sáu lần mở ở 390, 820, 1440 px.
- Ảnh vp-owner-route-vtKhPH cho thấy thanh dưới đè lên danh sách 390 px. Hai ca Vitest tái hiện vị trí cuộn, sau sửa 41 ca chọn lọc và typecheck đạt. Vite player mới có 403 tệp nén trong scroll03-player.gz. Kiểm lại luồng tích hợp vì đã đổi cách cuộn ở cả hai nơi. Kiểm dòng cuối của danh sách bằng elementFromPoint, ảnh vp-owner-route-x0AYKJ. Hai DB đạt đã nén NTFS sau khi dừng, đối chiếu SHA-256. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-4bd1d406a.sha256. Không đổi migration, Edge, cờ hay quyền. Chưa UAT thật hoặc phát hành.

## VP-AI-04 · c20c053a9dbbe08ed885296bb186d739d75f25e8 · 02/01/2027 · Mất hai phản hồi liên tiếp

- Khi xác nhận và tra cứu tự động đều gặp lỗi, bot gửi riêng cảnh báo có nút chỉ đọc gắn với báo giá. Giữ nguyên tin gốc để tránh ghi đè biên nhận khi khách bấm đồng thời. Không đổi quy tắc khi tắt tra cứu hoặc khi server trả về dữ liệu không hợp lệ.
- Deno 4/4 sau khi tái hiện lỗi, gồm sáu ngôn ngữ. PostgreSQL 17 và PostgREST cục bộ, Telegram mô phỏng. Thử mất hai phản hồi thành công khi xác nhận lại báo giá đã ghi. Sau khởi động lại, cả đăng ký mới và re-entry đạt khi chờ thu, đủ tiền chờ ghế, hoàn tiền, thu hồi và đổi liên kết. So sánh bản ghi Cashier, vé, lượt vào giải, báo giá và rake. Không ghi KPI cho lần tự tra. Kiểm thử nút khôi phục tắt đo KPI, nút trên báo giá đo riêng.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-c20c053a9.sha256 gồm dual04-register-20270102020410.log, dual04-reentry-20270102020501.log, chỉ mục DB và log nén. Hai lần thử trước lỗi do bộ mô phỏng chặn cả bước giữ lượt trả lời, giữ nguyên bằng chứng. Không đổi migration hay cấu hình. Chưa UAT, chưa triển khai Edge, chưa phát hành.

## VP-AI-04 · ac3f860cfd0ca7437fc6bd32324d0e27a00125f6 · 02/01/2027 · KPI khi tra cứu lại

- Bổ sung kiểm thử phần chưa đo ở c20c053a9. PostgreSQL 17 và PostgREST cô lập, Telegram mô phỏng, dữ liệu giả. Chạy riêng --register-http và --reentry-http. Mỗi luồng có ba lượt tra từ báo giá và ba lượt từ nút khôi phục sau khi mất hai phản hồi. Đối chiếu toàn bộ ID biên nhận với privateLookups.ticket và một tài khoản theo liên kết gốc trong bản chụp Owner.
- Khi gửi lại cùng update với message_id mới lúc đã trả tiền, giữ nguyên ID biên nhận và message_id đầu tiên. Không cộng lượt tự tra, tra sau thu hồi hay liên kết lại. Các lần tra không thay đổi bản ghi Cashier, lượt vào giải, báo giá hoặc rake. Không quy đổi lượt tra thành đơn, việc đã xong hay thời gian tiết kiệm.
- Bằng chứng D:/wt/vp-ai-deno-cache/continue-1230/evidence-ac3f860cf.sha256 gồm kpi04-register-20270102020745.log, kpi04-reentry-20270102020901.log, chỉ mục và log nén tại chỗ. Chỉ đổi bộ thử. Chưa xác minh kênh thật, UAT hoặc production.

## VP-AI-05 · b412455969cb4478d2867a3bb6daad5c74de3d85 · 02/01/2027 · Khôi phục gói đặt thành công một phần

- Sau lỗi phản hồi xác nhận hoặc hủy, đọc trạng thái đúng một lần theo hành trình, CLB, bot và chat cũ. Kiểm tra lại báo giá hiển thị và các cờ trước khi dùng kết quả. Nếu chưa có kết quả, báo giá đổi hoặc mất kết nối lần nữa, giữ hướng dẫn kiểm tra /bundle. Không tự gửi lại lệnh ghi.
- Deno bundle_test.ts tái hiện thiếu lần đọc rồi đạt, gồm mất phản hồi hủy, re-entry, phòng đã đặt, F&B cần kiểm tra, đọc lỗi, chưa ghi nhận, đổi bàn và tắt thành phần. Kiểm tra kiểu localFood.ts và cú pháp http-fixture.mjs đạt.
- --trip-loss-http với PostgreSQL 17 và PostgREST cô lập, Telegram mô phỏng. Bỏ phản hồi sau khi server ghi, kiểm tra ngay biên nhận từng phần trước khi bấm lại. Một lệnh xác nhận, không thêm KPI tra cứu. Một đăng ký, hai đêm giữ nguyên, xe thay thế một chỗ. Đọc lại hai biên nhận sau khởi động và kiểm tra ba lượt tra ổn định.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b41245596.sha256 gồm auto05-trip-loss-20270102021233.log và chỉ mục nén DB TEST. Chưa thử nhà cung ứng thật hoặc UAT. Chưa triển khai dịch vụ, không thay migration, cờ hoặc production.

## VP-AI-05 · 0d326b0bc263d46eee427e2e8641174618a195ca · 02/01/2027 · Tra cứu phòng và xe sau khi mất hai phản hồi

- Nếu lệnh xác nhận hoặc hủy báo giá riêng bị lỗi và lần đọc kế tiếp không cho kết quả xác minh được, gửi cảnh báo riêng có nút chỉ đọc và lệnh /journey. Tra cứu lại dùng liên kết hiện tại, đọc lại trước mỗi trang và chỉ ghi KPI khi gửi xong biên nhận có đơn. Không mở nút ghi cho báo giá còn chờ.
- Deno booking_test.ts tái hiện thiếu cảnh báo rồi đạt với sáu ngôn ngữ, gỡ liên kết, báo giá còn chờ, biên nhận từng phần. Kiểm tra kiểu localFood.ts và cú pháp http-fixture.mjs đạt.
- --trip-loss-http trên PostgreSQL 17, PostgREST cô lập và Telegram mô phỏng. Bỏ phản hồi xác nhận xe thay thế và phản hồi tra cứu tự động khi cả hai đã trả về xác nhận 95 VND. Sau khởi động lại, bấm nút trên tin cũ, đối chiếu mã đơn. Gửi lại update 978 với message_id khác vẫn giữ biên nhận 778. Không cộng lần tự tra. Một đăng ký, hai đêm và một chỗ xe thay thế.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-0d326b0bc.sha256 gồm check05-trip-loss-20270102021556.log và chỉ mục DB TEST đã nén. Chưa thử kênh thật, UAT hay production. Không đổi cờ hoặc migration.

## VP-AI-05 · 52d94425db47dc574f3a8a366894558d39576ecc · 02/01/2027 · Tra đơn F&B sau mất phản hồi

- Khi không đọc được trạng thái sau xác nhận, gửi riêng lời nhắc kèm nút kiểm tra món. Tin nhắc không hiện mã đơn, ghế hoặc số tiền. Dùng truy vấn hiện có theo liên kết hiện hành, không phát lại lệnh ghi. Nếu máy chủ trả null thì giữ nguyên phản hồi không kèm nút.
- Deno menu_test.ts tái hiện thiếu nút rồi đạt 9/9 gồm sáu ngôn ngữ. Kiểm kiểu localFood.ts và cú pháp hai bộ thử Node đạt. --food-flow-http trên PostgreSQL 17, PostgREST, Telegram mô phỏng đạt 30 mã T271–T300. Lần đầu thiếu bảng biên nhận trong bộ thử. Đã nạp các migration có sẵn cho DB giả và giữ nguyên DB lần lỗi.
- Trên đơn hai món 40.000 VND đã ghi, mô phỏng mất phản hồi xác nhận lại và tra tự động. Nút trên tin cũ tra đúng đơn chờ thu, đã thanh toán sau chuyển ghế và đã giao. Ẩn vị trí khi phải xác minh. Phát lại cùng update không tăng lượt. Sau thu hồi không hiện đơn, bản chụp Owner còn ba biên nhận tra cứu theo tài khoản gốc.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-52d94425d.sha256 gồm meal05-food-flow-20270102022005.log và chỉ mục DB đạt đã nén. Không thay migration hay cờ. Chưa UAT, chưa gửi thật, chưa phát hành.

## VP-AI-06 · 45871cb83629a9b4891647c48cefb8d63a0421bc · 02/01/2027 · Đối chiếu ca đêm với lịch riêng

- /shifts hiển thị ngày, năm và độ lệch GMT ở cả hai đầu ca theo múi giờ CLB. Từ chối hiển thị lịch nếu thời điểm thiếu thông tin múi giờ. Deno tái hiện hai mốc 01:30 trùng giờ khi đổi giờ mùa hè, sửa kỳ vọng thứ tự giờ và ngày theo vi-VN, ownerRuntime_test và ownerService_test đạt 109/109. Kiểm kiểu localOwnerHttp và cú pháp hai bộ chạy Node đạt.
- --staff-http trên PostgreSQL 17, PostgREST và Deno cô lập. Dùng RPC đề xuất, duyệt, công bố của trợ lý trên dữ liệu giả, mô phỏng hai hàm gốc save_shift_run và publish_shift_run cùng Telegram. Bản 4 ca đêm 21:00–03:00 chưa hiện khi là nháp hay đã duyệt. Sau công bố đối chiếu mã đề xuất, lần công bố, phân công và lịch riêng của dealer. Lệnh 34 sau khởi động lại không gửi trùng. Lệnh 35 khi dealer ngừng hoạt động không trả lịch hay ghi lượt đọc. Nhật ký đọc không chứng minh người nhận đã xem.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-45871cb83.sha256 gồm staff06-staff-20270102022522.log và chỉ mục DB TEST đã nén. Chưa UAT kênh nội bộ và Approval Center thực tế. Không thay migration, cờ hay production.

## VP-AI-07 · e6b05f91a808e330068f6ccc300b761ed58bc757 · 02/01/2027 · Việc cần kiểm tra riêng lúc 06:00

- Nút Telegram và tóm tắt web mở bộ lọc riêng trên cùng danh sách và đúng revision. Không gửi nút tồn bằng 0 khi chỉ có việc chưa xác minh. Mở từ tóm tắt đặt lại trang và từ khóa, chuyển bộ lọc trong danh sách giữ từ khóa. Không cộng các việc này vào tổng tồn.
- Tái hiện thiếu nút và mất nhóm sau đăng nhập. Deno Owner 104/104, Vitest 65 ca chọn lọc, TypeScript Owner và localTopicSwitch đạt. Build Vite player TEST nén 403 tệp, review07b-player.gz có SHA-256 và chỉ mục. Lần đầu 820 px dòng cuối ngoài màn hình khi chuyển bộ lọc, ảnh vp-owner-route-SqHC6q. Sửa cuộn, giữ nguyên tiêu chí và kiểm tra lại.
- --service-http với PostgreSQL 17, PostgREST cục bộ, Telegram và đăng nhập mô phỏng. 84 yêu cầu mới, 69 còn mở trong nhóm này. Tổng tồn 72 gồm 56 phía AI, 16 phía nhân viên. Một việc cần kiểm tra riêng. Chromium 390, 820, 1440 px kiểm ba liên kết khách, tổng tồn và kiểm tra riêng sau đăng nhập. Đối chiếu từng mã và toàn bộ bản chụp, 9 lượt đọc không đổi báo cáo hay biên nhận.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e6b05f91a.sha256 gồm ảnh vp-owner-route-2eL4hc, review07b-service-20270102023703.log, chỉ mục DB đạt đã nén. Giữ nguyên DB lần lỗi. Chưa UAT trên thiết bị thật, chưa phát hành. Không thay migration, cờ hay quyền. Biên toàn giải còn thiếu nguồn thu khác và chi phí liên ngày.

## VP-AI-07 · 6115de6f2725be3fcb580133fa37051b4177cafd · 02/01/2027 · Chứng từ đổi kỳ khi tra cứu

- Owner đối chiếu mã chứng từ của cả nhánh điều chỉnh với sổ ngày. Khi bản đọc sau đặt cùng mã vào kỳ trước, ẩn tổng nhóm, giữ sổ ngày và cho phép đọc lại. Không ghi tiền, phân bổ lương hay đổi quyết định của chủ CLB.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-6115de6f2.sha256, nhóm period07. Vitest ban đầu tái hiện lỗi và selector trùng khi cùng số tiền xuất hiện trong hai phần. Sau sửa, 15/15 ca nhóm chứng từ đạt. TypeScript tsconfig.assistant-owner và Vite riêng OwnerSupportDay trong RAM đạt. Chromium với RPC giả ở 390, 820 và 1440 px chặn sai kỳ rồi đọc lại khớp, giữ tổng ngày và không tràn ngang.
- Kế thừa SQL 108, không đổi RPC, migration, cờ hoặc kênh. Chưa UAT hay phát hành. Không tạo thêm pgdata.

## VP-AI-07 · fe5b4913e4e2ced0c5e75540ca6f07088b39e433 · 02/01/2027 · Mẫu thủ công dùng chung trong bản tin sáng

- Theo SQL 20270129000095, 20270130000060 và 20270130000084, một mẫu thuộc một nhóm và thời gian đo là giây nguyên. Với hai mẫu, chỉ nhóm chung có thể có trung vị lẻ nửa giây. Phiếu tiếp nối chỉ trừ thời gian xử lý và sửa lại. Nếu tổng mâu thuẫn, bot báo cần đối soát và ẩn nút chỉ số thời gian.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-fe5b4913e.sha256. Lần đầu thiếu quyền môi trường của thư viện. Deno cached-only frozen với quyền môi trường, Telegram giả. Hai ca đỏ trước sửa, 105/105 đạt sau sửa. Sau đó thêm và chạy riêng 1 ca sinh 448 tổ hợp hợp lệ cho 1–6 phiếu, đạt. Gói median07-regression.json.gz đã giải nén đối chiếu từng byte.
- Chưa kiểm UAT, không thay DB, lịch gửi, cờ hoặc production. Không suy diễn tính đúng của từng mẫu gốc từ tổng hợp.

## VP-AI-07 · e11195237080a746f6a5d45377823bd0f320ecae · 02/01/2027 · Mở lại trong 7 ngày

- Nút Telegram mở đúng nhóm reopen-7 của phiếu nhân viên đã đủ 168 giờ quan sát. Tách phiếu gốc, tiếp nối và thiếu theo dõi. Vẫn mở được khi tử số bằng 0 hoặc chỉ có phiếu thiếu theo dõi. Không tạo nút khi không có nguồn hoặc số liệu mâu thuẫn.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-e11195237.sha256. Deno cached-only và Vitest tái hiện thiếu nút, mất đường dẫn và chưa tự mở. Sau sửa 106/106 Deno, bổ sung kiểm tra cửa sổ rỗng và chạy riêng ca 7 ngày đạt. Vitest 69 ca liên quan, TypeScript Owner và Vite player đạt. Build gzip 4.780.420 byte đã giải nén kiểm 403 SHA-256.
- VINPOKER_TEST_SHORTCUTS=reopen-7 trong owner-route.local.cjs. Chromium 390/820/1440 đăng nhập mô phỏng, chỉ đọc assistant_support_version đúng CLB, ngày, bản 2. Kiểm 1/2, một phiếu thiếu theo dõi, focus, dòng cuối và tràn ngang. Ảnh vp-owner-route-CkJa7z. Bot và web thử riêng, RPC giả, không tạo DB. Chưa UAT, chưa gửi thật, không đổi migration, cờ hay production.

## VP-AI-07 · 8ae88195a9254acbc7c7e73d83dbc60972e86810 · 02/01/2027 · Đối chiếu phiếu mở lại trên PostgreSQL

- VINPOKER_TEST_SHORTCUTS=service-morning, run-local.mjs --service-http. Phụ thuộc mới gồm SQL 140, 141, cột mô phỏng closed_for_relink, lịch sử đóng và xác nhận tiếp nối trên PostgreSQL 17. Lần fe0a116e0 thiếu offer_key và support_outcome cho xác nhận giả, DB từ chối. Đã sửa dữ liệu thử và giữ nguyên ràng buộc. Giữ nguyên lần lỗi.
- Ở đầu ngày nghiệp vụ, hai liên kết đủ 168 giờ và một thiếu 1 micro giây. Snapshot chứa đúng ba mã gốc và một mã tiếp nối, tỷ lệ 1/2. Sáu ngôn ngữ, 126 biên nhận và 18 phiếu chuyển nhân viên. Bot tạo đúng đường dẫn theo revision. Dùng lại player nén e11195237 đã kiểm mã băm và không đổi nguồn web. Mỗi màn 390/820/1440 mở bốn nhóm khách, tồn, kiểm tra riêng, mở lại. Sau 12 lần đọc assistant_support_version qua PostgREST, báo cáo và biên nhận gửi giữ nguyên.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-8ae88195a.sha256 gồm observe07-service-20270102030000.log, ảnh vp-owner-route-7pN1JA và chỉ mục DB TEST đã dừng, nén NTFS và đối chiếu 1.246 tệp. Telegram và đăng nhập mô phỏng. Không thay migration, cờ, production hay UAT.

## VP-AI-00 · b29a895edc35b8a6bb99773fd808a71a6bec30b6 · 02/01/2027 · Sổ T001–T500 nén trực tiếp

- Đối chiếu ngoại tuyến 79 tệp theo SHA-256. node tests/assistant/acceptance-checks.local.mjs với kho D:/wt/vp-ai-deno-cache đạt 43/43. Bao gồm thay đổi bản sao trong bộ nhớ để kiểm sai ngôn ngữ, trùng màn, thiếu trạng thái sau khởi động lại, nhầm webhook với RPC và sai số tài khoản.
- Giữ 63 cột cũ của cả 500 mã so với tap03-matrix.csv. Bổ sung 146 dòng riêng cho 116 mã và 43 dòng dùng chung trong bốn log, không nhân số ca. 72 mã dịch vụ tại 8ae88195a, T196–T209 tại ac3f860cf, T271–T300 tại 52d94425d. Đây là revision từng lần chạy. Mã dùng chung của bot đã đổi sau các lần đăng ký và F&B. Không tính là chạy lại trên HEAD.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-b29a895ed.sha256 gồm pins00-matrix.csv.gz (25.394 byte), pins00-verified.json và log. Đã giải nén trong RAM và so từng dòng riêng với mã gốc. Cả 500 mã chưa xác minh UAT. Không mở DB, gửi tin, đổi cờ hoặc phát hành.

## VP-AI-05 · 8ec237d9a53deaac534dc7ac3c953fb901602e3b · 02/01/2027 · Mất phản hồi khi tra lại đơn món

- Nút kiểm tra và /food giữ thao tác chỉ đọc cho đúng báo giá khi mất mạng, quá hạn 5 giây, HTTP 408, 429 hoặc 5xx. Không tự gửi lại lệnh ghi. Không ghi nhận thành công khi chưa có biên nhận. Dữ liệu hủy báo giá kèm chi tiết đơn trái hợp đồng không còn được mô tả là chưa tạo đơn.
- Deno 6 ca tái hiện, 38/38 đạt sau sửa. Deno check --frozen --no-remote localFood.ts đạt sau khi bỏ tham số --cached-only không hỗ trợ bởi check. --food-flow-http trên PostgreSQL 17 và PostgREST cục bộ với Telegram và bếp mô phỏng. T271–T300 đạt. T277 mất thêm phản hồi khi bấm nút, chỉ gọi status, giữ đơn và không có biên nhận tra cứu. Sau khởi động lại đối chiếu ba lượt thành công với cùng tài khoản kể cả sau gỡ liên kết.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-8ec237d9a.sha256 có retry05-food-flow-20270102031058.log, chỉ mục DB TEST nén tại chỗ và retry05-matrix.csv.gz. Bộ đối chiếu 43/43. Đã giải nén và đối chiếu 30 dòng F&B với log mới. Không thay DB, cờ hoặc triển khai Edge trên môi trường đích. Chưa UAT.

## VP-AI-04 · 22995b3bbb0d1395b69069fbf6c3fb54b233c2ec · 02/01/2027 · Tra cứu lại đăng ký sau lỗi liên tiếp

- Khi được phép đọc vé, lỗi tạm thời ở lần kiểm tra tiếp theo vẫn có nút chỉ đọc đúng báo giá và đúng loại đăng ký. Giới hạn chờ đọc 5 giây. Sau mất phản hồi Cashier, nếu đọc được trạng thái chưa ghi nhận hoặc dữ liệu không khớp, trả hướng dẫn riêng, không yêu cầu Telegram phát lại xác nhận. Giữ đường xử lý cũ khi tắt tra cứu vé.
- Deno registration_test.ts tái hiện hai ca lỗi, lần sửa đầu bị trùng khai báo locale, sau sửa đạt 4/4 gồm hai luồng sáu ngôn ngữ. Kiểm tra kiểu localRegistration.ts đạt. --register-http và --reentry-http trên PostgreSQL 17, PostgREST cục bộ với Telegram giả. Sau mất thêm phản hồi chỉ đọc quote_ticket một lần. Đối chiếu đăng ký, lượt chơi, báo giá, sổ Cashier, yêu cầu hoàn tiền và lượt miễn phí. Không thêm biên nhận cho lần đọc lỗi. Mỗi luồng có 3 lượt thành công từ báo giá và 3 từ khôi phục, một tài khoản gốc sau phát lại và liên kết lại.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-22995b3bb.sha256 gồm hai log tích hợp, hai chỉ mục DB đã nén NTFS và again04read-matrix.csv.gz. Kiểm tra sổ 43/43, giải nén và đối chiếu T196–T209. Không đổi migration, cờ hay production. Chưa UAT.

## VP-AI-05 · 8b17ad87a9372ed5f58b563104d91bd13a94180d · 02/01/2027 · Tra lại gói sau khi mất cả hai phản hồi

- Bot gửi nút kiểm tra hành trình riêng khi thao tác ghi đã được thử nhưng chưa lấy được kết quả. Nút chỉ đọc, không xác nhận hay hủy gói còn chờ. Đối chiếu đúng gói, kiểm tra lại cờ, chỉ ghi KPI sau khi trả thành công kết quả xác nhận hoặc thành công một phần.
- Deno bundle_test.ts ban đầu thiếu nút, tiếp đó sửa fixture để tách mất mạng khỏi ngừng liên kết. Hai bộ bundle_test.ts và booking_test.ts đạt, nhãn sáu ngôn ngữ, kiểm kiểu localFood.ts đạt. VINPOKER_TEST_SHORTCUTS=bundle-read với --trip-loss-http trên PostgreSQL 17 và PostgREST cục bộ, Telegram mô phỏng. Đăng ký và phòng thành công, xe hết chỗ. Sau khởi động lại tra đúng mã đăng ký và hai đơn, phát lại giữ một biên nhận. Đặt xe thay thế giữ nguyên gói, tổng giữ chỗ 3 gồm hai đêm và một xe.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-8b17ad87a.sha256 gồm bunread05-trip-20270102032046.log, chỉ mục nén DB TEST 1.240 tệp và bunread05-matrix.csv.gz. Đối chiếu 43/43, kiểm theo nội dung thực tế dòng 7–10 cho T237, T238, T240 sau khi giả định dòng 2–5 sai. Đây là bằng chứng bổ sung. Chưa UAT, không thay migration, cờ hay production.

## VP-AI-05 · d3c5b5bb5bce56c7027b2ee9919c83c289c3e22e · 02/01/2027 · Khôi phục xe sau ba lần mất phản hồi

- Deno booking_test.ts tái hiện thiếu nút, sau sửa đạt sáu ngôn ngữ, đơn chờ, thu hồi và HTTP 403. Khi tra thủ công gặp lỗi mạng, tin nhắn riêng giữ nút chỉ đọc, ẩn mã trong phần chữ. Đã kiểm kiểu localFood.ts với --frozen sau khi bỏ tham số --cached-only không được deno check hỗ trợ.
- VINPOKER_TEST_SHORTCUTS=bundle-read và --trip-loss-http trên PostgreSQL 17, PostgREST TEST, Telegram mô phỏng. Mất phản hồi xác nhận xe, tra tự động và tra thủ công. Khởi động lại và bấm nút trả đúng đơn xe 95 VND giả lập. Phát lại giữ một biên nhận 978/778, không đổi số chỗ.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-d3c5b5bb5.sha256, rideagain05-trip-20270102032543.log L8–11, rideagain05-matrix.csv.gz. Đã nén pgdata đã dừng và đối chiếu 1.241 tệp. 43 kiểm tra sổ đạt, bổ sung T237/T238/T240, 500 ca chưa UAT. Không đổi migration hay cờ, chưa triển khai Edge hoặc production.

## VP-AI-07 · 5b113aa4df26b431aa63f5d7bebd991f0608f864 · 02/01/2027 · Xem lương khi không có phiếu đã trả

- Trên Owner mở lượt qua bot, sổ chi theo giải, đối chiếu lương cơ bản rồi chọn Xem chi phí lương của giải. Dùng quyền và cờ VITE_ASSISTANT_WAGE_REVIEW hiện có. Không gửi quyết định khi không có phiếu đã trả. Không chấp nhận tổng nếu thiếu sổ chi. Chưa tính biên toàn giải.
- Vitest ban đầu thiếu nút, phản hồi mô phỏng chưa dùng ảnh hưởng các ca sau. Đã chuyển việc đặt phản hồi sau bước tìm nút, chờ lời gọi bất đồng bộ. 28 ca cũ đạt, sau đó 4 ca mới đạt (phiếu chưa trả, thiếu chi phí, sổ trống và tổng thiếu căn cứ). tsc tsconfig.assistant-owner.json --noEmit đạt. Vite build OwnerSupportDay trong bộ nhớ, 108 module. Chromium với RPC mô phỏng 390/820/1440 px, 30.000 ₫ đứng bàn, loại 30.000 ₫ giờ chờ và 5.000 ₫ chưa trả. Chưa thử nhánh mới qua PostgreSQL, thiết bị thật hoặc UAT.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5b113aa4d.sha256. Không phát hành, không đổi migration, Edge hay bật cờ ngoài TEST.

## VP-AI-07 · 97c34374002bbd13d73388082767fa2bf3eca809 · 02/01/2027 · Cùng giải trước và sau phiếu chưa trả

- Chạy node tests/assistant/run-local.mjs --archived-owner-margin trên PostgreSQL 17 và PostgREST TEST cục bộ với hai CLB, Telegram mô phỏng. Tách bước dựng dữ liệu để kiểm tra tám lượt đọc trước các quyết định của chủ CLB. Cùng mã đăng ký TESTMARGIN, giải, ngày và revision 1. Sổ trống giữ tổng null. Thêm phiếu chưa trả 60.000 ₫ thì tổng đối chiếu là 60.000 ₫ đứng bàn, loại 60.001 ₫ ngoài bàn và phiếu chưa trả. Không tự ghi quyết định. Kiểm tra đồng thời, phân loại phiếu sau điều chỉnh và hoàn tác giữ cả hai biên nhận V2 đạt.
- 7c92d5ce6e41bad587507f24f731ef88f318b12e · node tests/assistant/wage-read.local.cjs <wage-reads.json.gz> <CSS của Owner>. Phát lại phản hồi PostgREST trên Chromium cách ly, kiểm bốn lời gọi theo thứ tự và đối số, từng mã lương, phân công, phiên bàn và phiếu chi. Hai trạng thái ở 390, 820 và 1440 px đạt. Không phải Auth thật, kết nối trực tiếp từ trình duyệt, thiết bị thật hay UAT.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-97c343740.sha256 gồm vp-ai-00-BCphLL/wage-reads.json.gz, CSS của 5b113aa4d, log và ảnh. Nén NTFS sau khi dừng cụm, đối chiếu SHA-256 3.120 tệp. Không thay đổi source production, migration, Edge hoặc cờ. Chưa công bố biên toàn giải.

## VP-AI-00, VP-AI-07 · eab315e2851d11b31dd61d3fde4bc6d4ca64bf5e · 02/01/2027 · Lương đứng bàn qua các ngày

- CRITICAL chưa duyệt. Migration chờ 20270130000111_assistant_tour_base_days.sql thêm assistant_tour_base_days chỉ đọc. Kiểm tra catalog cục bộ và thứ tự 268 bản TEST đạt 2/2. Chưa kiểm catalog đích. Phải tắt VITE_ASSISTANT_TOUR_BASE_DAYS trước rollback 111. Không đổi Edge, không kích hoạt cờ hay ghi sổ nghiệp vụ.
- PostgreSQL 17, PostgREST TEST, Telegram mô phỏng, --archived-owner-margin. Đối chiếu bản được chọn và bản mới nhất của các ngày trước có phân công. Thiếu bản trước không trả tổng. Sai chủ, CLB, revision bị từ chối. Cùng phân công 30 phút + 60 phút qua mốc 06:00 là 30.000 + 60.000 ₫, giữ 90.001 ₫ ngoài bàn ở ngày, bảo toàn lương cơ bản 180.001 ₫. Gỡ RPC và giữ hai biên nhận V2. Chưa gồm tăng ca, bán thời gian, thu khác hay toàn bộ chi trực tiếp. Không suy ra biên giải.
- --archived-off đạt cả trước và sau 268 migration với 70 bảng AI khóa, log crossbase07-native-20270102034255.log. Lượt nhầm --archived-owner-off chạy bộ mặc định Cashier, crossbase07-off-20270102034200.log không dùng làm bằng chứng tắt AI. Cả ba DB giả đã dừng, nén NTFS, đối chiếu 3.121 + 1.184 + 3.128 tệp. Chỉ mục D:/wt/vp-ai-deno-cache/continue-1230/evidence-eab315e28.sha256.
- UI 667098de98fd09bd28f0302c42d46c3c2b40bf61. Mở lượt đăng ký qua bot trong báo cáo ngày rồi chọn Đối chiếu lương đứng bàn qua các ngày. Kiểm tra trước sửa thiếu nút, sau sửa Vitest 10/10, tsc tsconfig.assistant-owner.json và Vite OwnerSupportDay trong RAM đạt. Chạy node tests/assistant/wage-read.local.cjs <wage-reads.json.gz> <CSS> <tour-base-days.json.gz> phát lại dữ liệu của vp-ai-00-NrOzul. Chromium 390/820/1440 px ở hai trạng thái sổ chi, kiểm từng ngày, mã lương, kỳ, phiên bàn và phân công. Chưa UAT, thiết bị và Auth thật hoặc production.

## VP-AI-00, VP-AI-07 · e3fa17362ce7ce29e95a91af41300cb3b0c3ac3c · 02/01/2027 · Lương dealer toàn thời gian và bán thời gian

- CRITICAL chưa duyệt. Migration chờ 20270130000112_assistant_tour_dealer_days.sql sau 111 thêm assistant_tour_dealer_days chỉ đọc. 2/2 kiểm tra thứ tự, collision cục bộ và mã băm. Chưa kiểm catalog đích. VITE_ASSISTANT_TOUR_DEALER_DAYS mặc định tắt, cần cả VITE_ASSISTANT_TOUR_BASE_DAYS để hiện. Tắt cờ mới trước rollback 112, không đổi Edge.
- --archived-owner-margin trên PostgreSQL 17 TEST. Cùng một phân công qua hai ngày 30.000 + 60.000 ₫, một phiếu 71.000 ₫ qua hai phiên bàn trả tổng 161.000 ₫. Loại 90.001 ₫ ngoài bàn. Thiếu phiếu, thiếu một phút hoặc trùng giờ đều giữ lại tổng. Kiểm chủ CLB, lặp lại, hoàn tác giữ biên nhận V2. PostgREST kiểm riêng trường hợp chỉ có lương cơ bản. Telegram mô phỏng.
- Chỉ cộng phiếu đủ căn cứ trong ngày có liên kết giải với bản tin. Chưa phân bổ phiếu bán thời gian qua mốc ngày, chưa gồm tăng ca hay điều chỉnh lương tháng. Không tự đối trừ phiếu chi. Không công bố biên toàn giải.
- --archived-off kiểm nghiệp vụ gốc trước và sau 269 migration TEST khi 70 bảng AI bị khóa. Nén NTFS sau khi dừng hai cụm, xác minh 3.122 + 3.128 tệp. D:/wt/vp-ai-deno-cache/continue-1230/evidence-e3fa17362.sha256.
- UI 616a276d76a5e2611327f8e0a4be73a1ee781ada. Trước sửa thiếu lời gọi mới. Vitest 19/19, tsc tsconfig.assistant-owner.json và Vite OwnerSupportDay trong RAM đạt. Chạy node tests/assistant/wage-read.local.cjs <wage-reads.json.gz> <CSS> <mixed-wages.json.gz> phát lại bản tin PostgREST và dữ liệu SQL TEST từ vp-ai-00-QeoTrc ở 390/820/1440 px. Mở giải qua bot, đối chiếu lương đứng bàn qua các ngày, mở từng bản để xem mã phiếu và phiên bàn. Chưa UAT, thiết bị thật hay production.

## VP-AI-00, VP-AI-07 · 53a57ccbb9ef9fb8b4353e9c4ac497f3d6230628 · 02/01/2027 · Phiếu dealer qua 06:00

- CRITICAL chưa duyệt. Migration chờ 20270130000113_assistant_overnight_pt.sql sau 112 thay phần đọc assistant_tour_dealer_days, giữ nguyên sổ ngày, không chỉnh chứng từ. Giữ nguyên phiếu theo ngày thanh toán có đăng ký bot đúng giải và bản tin đúng phạm vi. Chỉ nhận khi các cửa sổ ngày đã lưu phủ liên tục ca làm, đủ bằng chứng về phiên bàn, không chồng giờ và không trùng kỳ lương. Chưa xử lý phiếu trả muộn vào ngày không có phân công hoặc không có liên kết giải. Không tính biên toàn giải.
- Kiểm thứ tự, mã băm và thân hàm khôi phục 3/3. --archived-owner-margin, PostgreSQL 17 TEST. Cùng kịch bản ca ban ngày và 05:30–06:30 qua hai phiên, 90.000 + 71.000 = 161.000 ₫, loại 90.001 ₫ ngoài bàn. Kiểm thiếu một phút, trùng ca, sai chủ, sổ ngày không nhận thêm phiếu qua đêm. Rollback 113 trả lại hành vi 112, giữ hai biên nhận V2. PostgREST kiểm riêng lương cơ bản, Telegram mô phỏng.
- f6a5cde0939f07d1da38d0551dacc73deeb6980c · node tests/assistant/wage-read.local.cjs <wage-reads.json.gz> <CSS> <overnight-wages.json.gz hoặc mixed-wages.json.gz>. Phát lại bản tin PostgREST và dữ liệu SQL TEST từ vp-ai-00-BBqDwW. Chromium 390/820/1440 px kiểm giờ 06:30 và 15:00 theo Etc/GMT+10, đúng một phiếu theo ngày và bản, mã phân công và phiên bàn. Dùng lại CSS 616a276d7. Chưa UAT, chưa kiểm thiết bị thật, catalog đích hoặc production.
- --archived-off trước và sau 270 migration TEST, 70 bảng AI khóa. Nén NTFS hai DB sau dừng, đối chiếu 3.121 + 3.128 tệp. D:/wt/vp-ai-deno-cache/continue-1230/evidence-53a57ccbb.sha256. Không bật cờ hoặc triển khai Edge. Tắt VITE_ASSISTANT_TOUR_DEALER_DAYS trước hoàn tác.

## VP-AI-00, VP-AI-07 · 69944a2a504e595ace7b0272e01e967f6a500be0 · 02/01/2027 · Trả phiếu sau ngày đứng bàn

- CRITICAL chưa duyệt. Migration chờ 20270130000114_assistant_delayed_pt.sql sau 113 đổi phần đọc assistant_tour_dealer_days. Chỉ dùng ngày thanh toán có bản tin liên kết đúng giải, CLB, không chồng kỳ, đến hết bản đã chọn. Không tạo ca giả, không đổi sổ ngày, không nhận phiếu thiếu liên kết. Không thay đổi Edge hoặc bật cờ. Tắt VITE_ASSISTANT_TOUR_DEALER_DAYS trước rollback 114.
- Kiểm tra danh mục cục bộ, thứ tự, mã băm và hoàn tác 4/4. PostgreSQL 17 TEST --archived-owner-margin nhận 71.000 ₫ lúc 06:30 hôm sau, loại 70.000 ₫ đúng mốc kết thúc. Đọc lại giữ nguyên, hoàn tác khôi phục 113 rồi 112, giữ hai biên nhận V2. PostgREST kiểm riêng lương cơ bản, Telegram mô phỏng. --archived-off trước và sau 271 migration với 70 bảng AI khóa đạt.
- b929c09c3902abf10c297af257796fc6dcc486ab · node tests/assistant/wage-read.local.cjs <wage-reads.json.gz> <CSS> <delayed-wages.json.gz>. Chromium 390/820/1440 px phát lại bản tin và kết quả SQL TEST đã lưu của vp-ai-00-O4hjhM. Kiểm đúng ngày trả, mã phiên, phân công và phiếu, không tính lại ngày trước. Dùng lại CSS 616a276d7. Chưa UAT, chưa kiểm thiết bị thật, catalog đích hoặc production. Không công bố biên toàn giải.
- Nén NTFS hai DB TEST sau dừng, đối chiếu 3.124 + 3.128 tệp. D:/wt/vp-ai-deno-cache/continue-1230/evidence-69944a2a5.sha256.

## VP-AI-07 · 0d82e1dbbe9e2431cca1fc7ca172037e988ad9f8 · 02/01/2027 · Telegram Owner

- Khi bản tin vượt 4.096 ký tự, giữ tổng tài khoản và tồn toàn CLB đã đối soát, hiển thị riêng số cần kiểm tra. Thiếu tồn AI thì giữ trạng thái phiếu nhân viên. Các phân tích chi tiết chỉ hiện khi còn chỗ.
- Windows Deno 2.8.0 --cached-only --frozen --allow-env, ownerRuntime_test.ts. Tái hiện mất tổng tồn, sau sửa đạt 106/106. Mở rộng riêng ca tin dài đạt cả bốn tổ hợp có/thiếu tồn AI và có/thiếu số liệu tài chính bổ sung. Kiểm tra cảnh báo, hạn, liên kết đúng phiên bản và một lần gửi mô phỏng. Không tạo DB, không gửi thật, chưa UAT T001–T500 hoặc phát hành. Giữ cổng Edge.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-0d82e1dbb.sha256 và brief07a-results.zip (đối chiếu SHA-256 từng log).

## VP-AI-07 · fd83f9dde0c5157ff2d9c4917d7faccda52dfb72 · 02/01/2027 · Khảo sát trong bản tin ngắn

- Khi còn chỗ sau cảnh báo và chi phí, hiển thị cùng một dòng số lời mời đã gửi trong ngày, số và tỷ lệ xác nhận đã giải quyết, số và tỷ lệ chấm sao trước 06:00. Không lấy tổng phản hồi của ngày làm tử số. Không suy đoán tỷ lệ khi mẫu số thiếu hoặc bằng 0.
- Windows Deno 2.8.0 --allow-env --cached-only --frozen, ownerRuntime_test.ts. Tái hiện thiếu tỷ lệ, sau sửa 106/106 đạt với Telegram mô phỏng. Kiểm thêm ca tin dài với mẫu số 0, âm và thiếu. Liên quan cách trình bày T395–T397, chưa kiểm lại dữ liệu PostgreSQL và chưa UAT. Không đổi DB, không gửi thật, chưa triển khai Edge.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-fd83f9dde.sha256 và survey07b-results.zip (đối chiếu SHA-256 từng log).

## VP-AI-07 · 662259c0081fee6bd943b124f1dce25e6f4dda0c · 02/01/2027 · Đối chiếu lời mời

- Nút Lời mời đánh giá giữ CLB, ngày, phiên bản và mở danh sách lời mời sau đăng nhập. CSAT mở theo ngày chấm. Giữ riêng biên nhận chưa xác minh. Không đổi DB hoặc cờ triển khai.
- Windows Deno 2.8.0 ownerRuntime_test.ts 107/107, Vitest 3.2.4 33/33 ca chọn, tsc tsconfig.assistant-owner.json đạt, Vite player 403 tệp nén trực tiếp. Telegram mô phỏng. Chromium 390/820/1440, Auth và RPC mô phỏng từ owner-windows.json PG17 TEST đã đối chiếu SHA. Mỗi lượt chỉ đọc một phiên bản. Chưa UAT trên thiết bị thật.
- a75a2592e đo tiêu đề hiển thị và tiêu điểm thay cho mép trên khối, 15 lượt đạt. Bổ sung vào 15 mã đã có (T395,397,398 và các nhóm tương ứng đến T430). 43 kiểm chứng chỉ mục đạt. 500 mã chưa xác minh UAT. Kiểm riêng ảnh sau khi hết thông báo đăng nhập, đủ 15 tiêu đề và danh sách, không cộng thêm ca.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-662259c00.sha256, invite07c-results.zip, invite07c-matrix.csv.gz, invite07c-player.gz và vp-owner-route-qd1z5I. Còn cổng duyệt Edge và phát hành.

## VP-AI-07 · f2385aa7de507a9c753eed4b10df9109b2aed74a · 02/01/2027 · Đối chiếu số khách và tồn AI

- Bot tách biên nhận tra cứu trùng tài khoản khỏi phản hồi CSKH có thể chứng minh khách mới. Không cộng tài khoản chưa ghép. Báo cần đối soát nếu số việc còn mở mới vượt tổng tồn AI. Web đối chiếu ID, nguồn, trạng thái và ngày phát sinh giữa yêu cầu mới và tồn AI. Khi dữ liệu mâu thuẫn vẫn đọc được phiếu nhân viên.
- Windows Deno 2.8.0 ownerRuntime_test.ts 110/110, Vitest 3.2.4 30/30 ca chọn, tsc tsconfig.assistant-owner.json đạt, Vite player 403 tệp nén trực tiếp. Chromium 390/820/1440 kiểm tra dữ liệu khớp và mâu thuẫn. Telegram, Auth và RPC mô phỏng. Không tạo DB hoặc gửi tin thật, chưa UAT hoặc triển khai.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-f2385aa7d.sha256, guest07d-results.zip và guest07d-player.gz. Giữ cổng duyệt Edge và phát hành.

## VP-AI-07 · df77bf09677de5b525f5732233c6d90939ddb52c · 02/01/2027 · Đánh giá muộn từ webhook đến Owner

- --service-http trên hai CLB TEST. Thêm migration 20270129000155 đã có vào kịch bản TEST và một lượt chấm 1 sao trên lời mời cũ. SQL kiểm từng mã của 24 lời mời, 12 xác nhận, 6 phản hồi chưa giải quyết, 6 chưa trả lời và 12 lượt chấm. CSAT theo ngày nhận 13 lượt, 3,31/5. Bản tin giữ riêng 69 yêu cầu mới còn mở và 72 việc tồn gồm 3 việc cũ. Gửi lại không trùng.
- Windows PG17, PostgREST14 cục bộ, Deno 2.8.0, Telegram và đăng nhập mô phỏng. Tái sử dụng player f2385aa7d sau kiểm SHA. Chromium 390/820/1440, mỗi cỡ mở 6 liên kết từ bản tin gồm khách, tồn, kiểm tra riêng, mở lại 7 ngày, lời mời và CSAT. 18 lượt đọc đúng bản 1, so mã với SQL, báo cáo và biên nhận không đổi.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-df77bf096.sha256, cohort07f-results.zip, vp-owner-route-0xabEN, cohort07f-matrix.csv.gz. Cập nhật 72 mã, kiểm 43/43 và đọc ngược từng dòng, 21 dòng chung không tính thêm ca. PG TEST vp-ai-00-EWqYH0 đã dừng và nén NTFS, SHA-256 khớp 1.564 tệp. Chưa UAT 500 ca. Không đổi DB đích, Edge hoặc cờ thật.

## VP-AI-04 · 0e6b61d1c3f6600a7244edbea32d57721ee05310 · 02/01/2027 · Tra lại từ biên nhận khôi phục

- Windows, Deno 25/25, kiểm kiểu localRegistration. PG17 và PostgREST14 cô lập, hai CLB giả, Telegram và thanh toán mô phỏng. --register-http và --reentry-http kiểm lại do thay đổi nút sau khôi phục. Dùng biên nhận lúc còn chờ để xem tiền sau thanh toán và ghế sau hoàn tiền. Không trả lại dữ liệu vé sau thu hồi và liên kết lại. Cashier, lượt đăng ký và rake giữ nguyên khi tra cứu.
- Mỗi luồng có 8 lượt từ một tài khoản trong báo cáo Owner gồm 3 từ báo giá, 3 từ khôi phục và 2 từ biên nhận. Đối chiếu 43/43, đọc lại qseat04g-matrix.csv.gz với 14 mã T196–T209 có thêm nguồn. Năm dòng chung mỗi luồng không tính thành ca mới. Chưa UAT 500 ca.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-0e6b61d1c.sha256 và qseat04g-results.zip. DB TEST vp-ai-00-Bs3TZd và vp-ai-00-3Jq1OV đã dừng, nén NTFS và so SHA-256 trước sau 1.496 và 1.495 tệp. Chưa triển khai Edge, không thêm migration, không đổi cờ hoặc chạm production.

## VP-AI-04 · 5caeccbb90bded976acf062ea71e61228424e257 · 02/01/2027 · Tra cứu từ biên nhận xác nhận và tin thay thế

- c766bba81 thay nút xác nhận bằng hai nút tra tiền và ghế trên tin cập nhật. Nếu mất báo giá chỉ gửi lại lệnh có hai nút sau khi kiểm tra liên kết và đúng mã vé. Tắt tra cứu, thu hồi hoặc liên kết lại không trả nút cho vé cũ. Deno 15/15 gồm đăng ký, phòng, gói và F&B. Lần tích hợp 045639 đọc nhầm biến báo giá trong fixture, giữ DB lỗi vp-ai-00-75mUGQ, tách biến ở 5caeccbb9 và kiểm kiểu lại.
- Windows, PG17 và PostgREST14 TEST, Telegram và thanh toán giả. --register-http và --reentry-http đọc từ ba dạng biên nhận lúc chờ sau thu, hoàn, thu hồi và liên kết lại. Đối chiếu Cashier, rake, 12 lượt hợp lệ của một tài khoản mỗi luồng (3 báo giá, 3 khôi phục, 2 mỗi loại biên nhận), không ghi lượt cho tin thay thế tự động.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-5caeccbb9.sha256 và edt04h-results.zip. PG TEST vp-ai-00-Yqdjb3 và vp-ai-00-W1Ukjb đã dừng, nén NTFS, SHA-256 khớp 1.495 tệp mỗi DB. 43/43 kiểm bằng chứng, đọc lại edt04h-matrix.csv.gz với T196–T209, 13 dòng chung từng luồng không tăng số mã. Chưa UAT 500 ca. Không thêm migration hoặc thay đổi production.

## VP-AI-00 và VP-AI-07 · 4c8a126d6d2793176f3d19ea0b6813f2de6ac9f9 · 02/01/2027 · Thời gian theo nhóm phiếu trong bản tin sáng

- Pending 20270130000115_assistant_effort_by_source.sql và ROLLBACK tương ứng. Kiểm tra thân hàm trước khi thay, giữ quyền gọi hiện có. Ghép các mã trong bằng chứng của lần gửi với đúng CLB, bot, ngày, revision và danh sách phiếu. Loại phiếu đóng do liên kết lại, không cộng lần hai mức thủ công cho phiếu tiếp nối. Tách mức ước tính của nhóm AI được xác minh và nhóm nhân viên, không coi là thu nhập hoặc lợi nhuận. Không xuất mã phiếu lên Telegram. Giữ tương thích bản cũ và ẩn tổng khi số tách không khớp.
- Deno ownerRuntime_test.ts 111/111 với Telegram và RPC mô phỏng, kiểm riêng nhãn hai nhóm, nửa giây, số âm, 0 và dữ liệu mâu thuẫn. Node release-order.test.mjs 4/4. PostgreSQL 17 TEST trên catalog lưu 44958496021, --archived-reminder kiểm assistant_owner_claim trả 95,5 giây tiết kiệm ở nhóm AI và 21,5 giây tốn thêm ở nhóm nhân viên, tổng 74. Ca ba phiếu nhân viên gồm hai tiếp nối tốn thêm 20 giây. Kiểm quyền hàm nội bộ, nhận một lần và hoàn tác. Hai lớp được kiểm riêng, chưa gửi bản tin qua Telegram thật.
- --archived-off đối chiếu nghiệp vụ gốc trước và sau 272 migration khi khóa 70 bảng AI, 67 RPC, kiểm chuyển ghế, thu tiền, re-entry, ca qua đêm, hai CLB và khôi phục định nghĩa, chủ sở hữu, quyền khi hoàn tác. Không kích hoạt lịch. Không tăng số mã T001–T500, chưa UAT.
- D:/wt/vp-ai-deno-cache/continue-1230/evidence-4c8a126d6.sha256 và net07g-results.zip. Đã dừng hai DB TEST vp-ai-00-1UVLKN và vp-ai-00-RhEpKf, nén NTFS và so SHA-256 4.268 và 4.279 tệp. Chưa áp dụng DB, triển khai Edge, bật cờ, merge hoặc thử production. Cần duyệt riêng bản phát hành CRITICAL.
