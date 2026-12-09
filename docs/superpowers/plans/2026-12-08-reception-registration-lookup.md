# Reception registration lookup — V03

The current full App reproduces an accepted V04 registration at 23:11 UTC+7
for the following morning. Reception cannot find its VINQ reference; searching
the same name returns another, unlinked manual member. The accepted intent has
zero payments, registrations, entries, allocations and quota consumption.

Keep all original Goal 0–6/E01–E10/V01–V16 criteria. This is one missing V03
path, not a replacement acceptance plan. Native fixture and raw failure:
`v03-registration-20261208/bv-runtime.json` in the owner-local evidence root.

## Owner decision — 08 December

The owner clarified directly: a customer who has not paid belongs in a waiting
queue; only recorded payment puts them in the registered list. The new reader
will return an explicit server-derived `stage` (`waiting` or `registered`). V04
acceptance and partial deposits remain waiting until the existing funded commit.
Paid-but-awaiting-seat registrations remain registered. Membership is not a
payment marker, and this change creates no membership or entitlement.

## Lookup and queue work

1. Add a new pending, session/role/club-scoped read RPC
   `lookup_reception_registrations_v1(uuid,text)`. Reuse the current reception
   actor helper and endpoint HOLD boundary. Read accepted V04 intents and legacy
   registrations, derive player/tournament/club/reference identity on the server,
   and join existing members only by exact player UUID. Return separate waiting
   and paid stages using the existing server payment/commit facts. Never match a person by
   name, assign a card, create membership, take money, reserve quota or seat them.
2. Extend the existing ReceptionDesk search to validate both bounded envelopes.
   Show waiting and paid sections with reference, event, player name and source state separately
   from CLB member results. A failed source read is unavailable, not zero hits.
   Existing member/profile/handoff actions keep their exact member identity.
3. Test the reproduced name/reference gap, foreign/duplicate response rejection,
   actor/club changes, failure clearing, real Auth scopes and endpoint HOLD.
   Preserve all money and existing identity rows. Bind the current app source to
   typecheck/build and actual customer/reception screens.

## Required follow-through

The complete V03 path must also support later-shift handoff for the same app
customer. Do not silently create `club_members.player_user_id`: current RLS uses
that relation to grant Club Intel reads. The latest instruction resolves the
display boundary: unpaid waiting versus registered after payment. Implement
that boundary without creating an early membership relation. Pre-member handoff
still needs the registered source identity, not a made-up member UUID. No release
approval has been inferred.

The fresh owned database combines the qualified V04 selective67 source with the
unchanged reception12 package. It is not the final canonical64/420/421 stack.
Never replay BV registration/acceptance or overwrite its real timestamps. A
later actual-day read can reuse that source without manufacturing an overnight
timestamp. Full final integration, required CI, exact CRITICAL approval and
vinpoker.vercel.app screens/UAT remain open.

## Scoped verification — 09 December

15 desk tests pass, including waiting/paid separation, exact member identity,
foreign/duplicate responses and clearing data on lost authority. App typecheck
and serial local build pass. Only SQL request-time projection changed afterward;
all built TS/TSX source stays identical.

Owned BT actual GoTrue/App/Cashier/Reception: the original VINQ request accepted
at 23:11 on 08 December stays waiting with zero money, and after 10k partial
cash. Another 500k records the server-calculated 510k total with one registration,
one waived-rake quota and no seat or membership. Exact command read/retry leaves
one effect per payment. Endpoint HOLD denies the actual read and clears the old
customer from the desk. Six scoped runtime checks pass; these are synthetic cash
records in an isolated club, not physical cash/provider/production verification.

Visual inspection found the paid row had shown the commit time as request time.
The final reader preserves the original intent creation time. Its guarded local
replacement preserves all 1,504 business rows across 380 tables and every other
function. Eight final catalog/HOLD checks pass. A fresh read at 00:00:45 on
09 December finds that same request/customer/registration and original 23:11 time
in the paid section. Actual overnight read is now evidenced without backdating.
The synthetic Auth customer has no profile row, so the UI correctly shows the
missing-name state; actual name search for that customer is not qualified here.

Evidence: owner-local `v03-registration-20261208` contains original BV failure,
CM payment transition, CN data preservation, CP final guards, CQ actual next-day
read, typecheck/build and source bindings. CF/CL controller failures are retained:
wrong evidence filename, then attempting to open a shift before selecting a tour.
No source guard or cashier behavior was weakened to pass those checks.
