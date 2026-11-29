# PT verified receipt total — local evidence

Mode: CRITICAL, local financial display; Draft only. Stacked on PR #1827
(`a9f9684409de39663d508bd7a3ed436576df0760`). No new migration, financial writer,
feature flag or production action in this packet.

## Reproduction and behavior

The finalized PT journey in #1827 recorded 700,000 VND and showed its paid
statement correctly, while the header “Đã trả (phiên này)” stayed at zero.
Only the legacy direct payment updated that header.

The header now says “Đã xác minh chi (lượt này)”. It sums server-verified payment
receipts observed in the current actor/session/club view, once per payment UUID.
An already-paid receipt read on entering the view counts too. This is not a
period cashflow total or evidence of a new transfer. With no verified receipt,
show an em dash and “Chưa có biên nhận chi được xác minh”.

The statement control reports a receipt only after existing identity/hash/
coverage checks, or the existing pay helper's authoritative readback. Inactive
statements do not contribute. Legacy direct responses must contain a valid UUID
and nonnegative integer amount. Changing actor/session/club creates a new view
incarnation; stale callbacks and continuations after unmount are ignored.
No client calculation decides what the server pays.

## Verification

- Original regression: 3 failing cases against the previous implementation.
- Final focused run: 52 tests passed across DealerPtWageTab (20),
  PtStatementControl (15), ptStatementPayment (17). Targeted ESLint passed.
- Tests cover lost-response readback, duplicate paid reads, session replacement,
  A → B → A, validated/incomplete legacy responses, late response after unmount,
  and paid pointers on voided/replaced statements.
- Independent read-only source audit passed, including the unmount guard.
- Two fresh synthetic fixtures ran the actual Main/AuthProvider/Cashier app
  through native GoTrue/PostgREST and captured-schema Postgres 17 on local 5548.
  Browser actions used CUA; no RPC stubs or external payment provider.

### Socket closed after commit

Fixture prefix `9a9b159d`; statement `e69306e0-7a4d-48d7-85e2-5fff2404f90e`;
payment `8f0c5f78-f3b5-4987-83e2-22ff881c3417`.
The private loopback proxy consumed a successful native payment response then
destroyed its downstream socket once. Two successful payment RPC requests were
observed, with only one database payment for 700,000 VND. The source helper has
one write call; the transport layer that repeated the request was not identified,
and per-attempt key equality was not captured in this run. Do not claim that the
application catch branch or a single HTTP attempt was proven by this fixture.

Cashier showed 700,000 VND, one verified receipt and zero outstanding. Refresh
and full reload retained the same receipt and did not produce 1,400,000 VND.
The employee app showed bank payment 700,000 VND and balance zero; a separately
authenticated native SQL call to get_my_pt_wage returned that same payment UUID.
The employee screen itself does not display the UUID.

### HTTP error after commit

Fresh fixture prefix `dc238cfd`; statement `c04a8e6c-ccb7-46f2-af26-c06bc7473f76`;
payment `58dec310-c796-428c-b9fb-2a7d67259bf5`.
The private proxy consumed the successful native response, then returned a
synthetic HTTP 503 once. Exactly one payment RPC attempt was recorded with key
`c2998e18-3213-4c50-88ba-9f736b683847`. The application read back the paid statement;
Cashier showed 700,000 VND, one receipt, zero outstanding. Refresh did not change
the total. Database payment count was one and sum 700,000 VND.

In both fixtures FT payroll/payment/adjustment history and PT attendance were
unchanged; club B had no payment. Operators logged out through the actual SDK UI;
owned API/UI services and the exact local PG cluster were stopped.

Evidence: `D:/Quy-trinh-hud-scale-evidence/payroll-pt-verified-receipts-20261130/`.
Earlier failed IPC/process runs are retained; final tests passed after stopping
the owned UI runtime and serializing checks. Local full typecheck/build are not
claimed by this packet; the actual UI bundle compiled and ran. Existing registry
CI already selects all changed source/test paths, full typecheck/build and mock
browser checks; exact-head CI status must be attached separately.

## Release boundary and remaining work

LOCAL E2E COMPLETE for these two receipt-total journeys only, NOT_LIVE.
This does not complete E05/E10, performance workloads, different-method retry,
all concurrency cases, or hosted/production acceptance. Source depends on the
reviewed but unmerged #1827 chain. Keep its DB-first compatibility gate.
Rollback this frontend change to restore the old display without changing or
removing saved receipts. Do not reverse a valid financial record to fix a label.
