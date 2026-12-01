# Floor bust: recover a committed outcome after a lost acknowledgement

Mode: CRITICAL. Parent1849/e5cbb64bc15d9512a8ab725ec8c75ee4f6a7cd75.
This packet keeps the existing elimination, chip and payout rules. It does not
enable fast bust or change any live rollout flag. Production remains owner-gated.

## Reproduced behavior and intended outcome

Actual Main/Ops, genuine GoTrue sessions, PostgREST and official Realtime were used
on isolated TEST. A real `floor_bust_player_v3` commit succeeded and its response
was then replaced with503 by the local fault transport. The exact entry became
busted, its seat disappeared on both Floor screens, and `payout_applied=false`.
The initiating screen nevertheless reported failure. The failed receipt is retained.

After an uncertain transport result, the client now makes **one read-only lookup**
for that original request. It never resends the mutation or creates another UUID.
The reader checks current caller/club authority before looking up the caller's own
legacy bust receipt, and requires the exact original fingerprint, entry and session.
Only a matching saved server receipt permits the success message.

The client captures its intent before awaiting the writer. It also verifies the
initial success result, so another entry/session, a changed payout claim or wrong
revision cannot be acknowledged. The recovery read has an8-second deadline and
uses the actual SDK builder AbortSignal. An unavailable/missing/stalled receipt
leaves an explicit “chưa xác minh” result and does not repeat the writer.

## Packet and verification

- Two runtime files: the typed Floor adapter and its existing Floor screen caller.
- New caller-scoped STABLE/security-definer reader381, with empty search path,
  authenticated-only execute permission, body/metadata/ACL/configuration drift
  guards and idempotent replay. No table, writer, ledger, publication or saved
  business fact is changed by this migration.
- CLI scaffold20261201121415 was moved to unused forward381 after catalog380.
- SQL SHA256:1f3f61c43aa2177573fe8f68b6055b149b28a45ae28025926a19bf63ac60a99d.
- Public-client tests: original15 cases had13 RED failures, then15 GREEN. A stalled
  reader regression failed before its deadline was added; the final17 cases PASS.
- Native apply/replay, exact own receipt, foreign actor/club/employee denial,
  other Floor's separate receipt namespace, missing/changed request fingerprint,
  wrong session, current membership revocation and restored membership all PASS.
- Native replay of final SQL bytes preserves exact reader metadata, original writer
  definition and business facts. Unexpected ACL/configuration changes are rejected.
  Unexpected default function grants on an initial creation also roll back.
  Controlled DROP rollback was proved inside a rolled-back transaction.
- Final-source native green-v2: one actual write whose response becomes503, one
  successful read of its original saved receipt, correct success UI and peer seat
  removal, and exactly one saved mutation receipt. No payout or second writer.
- Final-source timeout-v1: the genuine upstream reader body is held12 seconds;
  the actual SDK request aborts and the UI displays uncertainty/unlocks after
  8748.8 ms. There is still one writer and one saved receipt.
- `two-consecutive-busts-v1` on final source: two distinct old rehearsal entries,
  two distinct request IDs, both native200 replies, exact server/peer seat removal,
  two fewer active seats, no readback request and no payout. Observed complete
  operator/peer checks took814/1263 ms; this is functional evidence, not200-sample p95.
- Final full `tsc -b` PASS; production Vite build66s PASS. A new duplicate message
  case warning was corrected; exact single-line removal is linked to the native
  source snapshot in `bust-source-dead-case-cleanup-link.json`. Recovery logic and
  both observed messages are unchanged. No lint errors or new warnings across
  the two runtime files and new test; one parent warning remains.
- Final139 related tests across4 files PASS; credential/catalog/control/static
  promotion checks PASS. Independent critical read-only review PASS for the
  first-lost-ACK/bounded-read scope. Exact-head CI remains pending.

Evidence directory:
`D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-379`.
Relevant artifacts: `bust-lost-ack-red-v1.json`, `bust-lost-ack-green-v2.json`,
`bust-readback-timeout-v1.json`, `bust-reader-native-qualification.json`,
`bust-reader-final-replay.json`, `bust-recovery-final-unit.json`.
Native runtime source LF hashes are embedded in both final runtime receipts.

## Limits and remaining whole-goal requirements

This qualifies the legacy path with fast bust OFF. It does not qualify fast bust
ON, cold reload after both the write acknowledgement and receipt lookup fail,
or the old writer's separate late-authority/old-session behavior. In particular,
the existing legacy writer checks its own saved receipt before current club
authority; this packet's new reader deliberately checks current authority first.
Native `bust-legacy-revoked-replay.json` confirms the old endpoint still returns
its saved receipt after revocation, while the new reader denies the same caller.
Only that existing request was replayed; role removal was rolled back and no
business fact changed. That pre-existing API behavior needs a separate fix before release.
No durable bust journal is claimed here. All such requirements stay on the full
Goal0–6/E01–E10 ledger; this packet does not mark E10 or production complete.

Only specific old rehearsal entries were used for bust probes. Original protected
financial facts remain unchanged;400 grade registrations still have zero entries,
and200 grade dealers remain unused. Recheck actual occupied-seat capacity before
adding any more fresh paid rehearsal inputs. No fixture reset or financial-history
deletion is permitted to manufacture performance samples.

## Release order and rollback

Production applicability remains UNVERIFIED. Review actual writer/reader metadata,
current ACL and schema/platform compatibility before requesting exact packet GO.
The coordinated release applies381 before the frontend recovery consumer.
Rollback first restores the previous qualified frontend. After verifying the exact
new function body/owner/ACL, the controlled schema rollback drops only
`public.get_floor_bust_receipt_v1(uuid,uuid,uuid,uuid,jsonb)`.
Saved entries, payouts and receipts are never rewritten during rollback.
No production merge, DB apply, frontend deploy or live-flag change has occurred.
