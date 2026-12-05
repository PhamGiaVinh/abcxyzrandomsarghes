# V03 native card issuance contract

Pending source: `supabase/pending-migrations/20261206011500_member_card_issuance_v1.sql`.
This is unpromoted preparation. Its timestamp precedes the current migration catalog;
do not copy it into the active migration directory or apply remotely without the
controlled catalog/order/Auth-privilege/rollback and release checks.

`cardIssuance.native.mjs` exports `runCardIssuanceNative` for an owned disposable
PostgreSQL17 + actual GoTrue + PostgREST harness. Do not replace it with a mocked
RPC implementation or manufacture Auth sessions. Supply:

- `rpc(actor, name, args)`: actual signed SDK/Data API call returning `{status,data}`;
- `sql(text)`: independent administrator query on that exact loopback TEST DB;
- `auth(path, body, token)`: the actual local GoTrue endpoint;
- real Auth-issued `users.owner/cashier/foreign` objects with `id/token`;
- UUIDs `club/other/member`, with cashier assigned only to club, each club having
  its own owner, and the member having `TEST Original` / `CARD-NATIVE-TEST`;
- a second member in club with card `CARD-NATIVE-DUPLICATE`.

The harness must validate cluster identity and absence of external network jobs,
create a new DB, apply only the exact pending source to the isolated schema,
notify/reload PostgREST and observe the RPC in its authenticated OpenAPI catalog
before testing. A running REST process alone does not prove its schema cache is ready.
Retain the DB and sanitized proof, stop owned services, and never log passwords/tokens.

Tests exercise actual concurrent same-intent requests, changed-intent conflict,
read-only recovery, stale operator rejection, atomic name/card collision rollback,
owner history, actor/club/anonymous denial, snapshot-table client privileges,
membership removal and revoked exact Auth session across all four RPCs.
Logout is the final test because it revokes the cashier's real session.

## Consumer contract still to implement

`request_member_card_issuance_v1` atomically edits the exact club/member and appends
an immutable snapshot. Supply one durable request UUID for the whole attempt,
including retries after lost acknowledgment. Preserve the original expected name,
card and intent until outcome is known. Reusing that UUID with another intent is a
409 conflict. The server returns the canonical member snapshot and reissue code.

`get_member_card_issuance_v1` recovers only the current actor's request in the
authorized club; `list_member_card_issuances_v1` gives authorized club history,
newest first, at most50 rows. Later edits do not change older receipt snapshots.
`state=print_requested` records an accepted print request, not actual paper output.
This contract does not invalidate old physical cards or claim printer completion.

`cancel_member_card_issuance_v1(club,member,request)` shares the submission's
actor/request advisory lock. If nothing committed, it appends an immutable
`cancelled` outcome; a delayed submission cannot reopen it. If issuance committed
first, cancellation returns that exact print-request receipt, without undoing it.
Concurrent submission and cancellation converge on one receipt. The UI must
validate both variants and never print a cancelled receipt. A null recovery read
alone is not a cancellation and cannot justify a new request UUID.

The client journal protocol in `src/lib/memberCardIssuance.ts` keeps the original
intent and validates server identity. `CardIssuanceActions` acquires an
origin-wide Web Lock before persisting/sending/settling, pins the captured session
Authorization header, and discards obsolete callbacks. Only confirmed print
requests or confirmed cancellation may settle the pending journal. Unknown,
timeout, malformed and absent responses keep it pending. No bearer is stored.

CardReissueTab now uses this consumer and the server snapshot for printing;
the legacy best-effort audit/unaudited print fallback was removed. Its mounted
unit tests do not replace native browser, lost-ACK/reload and multi-tab testing
on this actual consumer. Do not report the feature complete or release it yet.
Recovery script revokes RPC access while retaining receipts and committed members;
disable the corresponding UI consumer first. Never delete snapshots to roll back.

## Read-only preflight and recovery qualification

Run `cardIssuance.preflight.sql` as the intended migration creator on the exact
target. Missing/changed columns, helpers or Auth access require investigation.
Existing candidate objects require drift/catalog review; never use `IF NOT EXISTS`
to hide them. Compatibility and an absent candidate are not release authorization.
The local catalog guard only checks source filename uniqueness; it does not verify
the live migration ledger, promotion order, independent review or recovery point.

The exact revoke-only recovery was tested on a new clone of the real multi-tab TEST
DB: all four authenticated RPC grants changed from true to false, actual role calls
failed with function-permission errors, and fingerprints of every member row,
issuance snapshot and function body remained identical. This is a permission
rollback, not restoration of previous member identities or a production backup.
