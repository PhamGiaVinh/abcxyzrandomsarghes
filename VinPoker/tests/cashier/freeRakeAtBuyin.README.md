# Free-rake settlement acceptance (V04, still open)

`freeRakeAtBuyin.native.mjs` exports a regression for the isolated native harness.
It is intentionally RED against the current registration core: an unpaid pending
registration consumes one quota slot before any buy-in movement exists. Do not
change its expectation to preserve the old policy, run it against production,
or treat the handler unit tests as proof that this defect is fixed.

The harness must provide a new synthetic tournament, real local Auth identities,
server-role RPC transport and an independent SQL observer. Evidence is retained
under `v04-free-rake-buyin` in the current Goal acceptance evidence directory.

The accompanying Edge change only validates service-fee reads before the legacy
quota writer. Its 12 handler tests and Deno check do not qualify payment-time
allocation, concurrency, Edge authentication or final-schema compatibility.

The transition for already quoted unpaid registrations requires an owner decision:
preserve the quoted waiver with reserved capacity, or obtain customer confirmation
before repricing. Existing quoted prices and history must remain unchanged until
that decision. Remaining acceptance includes successful-payment allocation,
18/20 and 19/20 races, duplicate/retry/failed/partial payment behavior, legacy
quote transition, 100 simultaneous registrations and app notification delivery.

This is CRITICAL source preparation. No production migration, Edge deployment,
notification, feature activation or release approval is included.
