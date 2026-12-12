# Current-source Owner Daily Digest candidate

CRITICAL / source preparation only. No production apply, Cron, push delivery or feature activation is authorized by this file.

The combined TEST catalog has the reviewed Cashier112 receipt/actor fence and355 declared-bank settlement patch, plus FNB304 cancellation snapshots. The old facts migration intentionally rejects these later writers. The new `20261212233500_owner_digest_current_source_facts_v1.sql` installs the exact existing internal read-only facts body under full current definition, owner, ACL, configuration and execution-posture checks. It reinstalls no writer and grants no client access.

Source reconciliation removes exactly the112 and355 insertions from the captured Cashier definition and reproduces the original `13580e9dadd30cce072c016ef0da6cda` definition digest. Current FNB cancellation body matches304. Its paid subtotal and cancellation timestamp remain the report's signed revenue events; changed stock/COGS accounting is outside that revenue metric.

On a fresh, isolated clone, in this order:

1. Apply the new current-source facts candidate.
2. Apply unchanged `20261207141000_owner_digest_signed_fnb_net_v1.sql` after its exact constraint/reader guards pass.
3. Apply unchanged `20261207190000_owner_digest_publication_v3.sql` after its source, authority and projection guards pass.

Never replay a step already committed to the selected database. The new facts function must match full-definition digest `383c9fc4bc2146570e530cfb488a6f1a` before step3 replaces it with the existing wrapper. Existing migration/source receipts remain intact; these isolated source tests are not a substitute for a promoted versioned release.

Verification uses the original publication core test and `tests/owner-digest-current-source-composition.sql` with `club_id` set to the owned TEST club. The latter reconciles existing paid orders by business day, owner read, retry and foreign denial inside a rolled-back transaction. Neither test is genuine Auth/HTTP or browser evidence. Record those layers separately, along with concurrency, cross-day cancellation and final web/revision checks.

Production requires the controlled apply runbook, reviewed exact catalog/SHA/package and owner release approval. Preserve a fresh recoverable backup and the previous source manifest. If installation fails, inspect the transaction and committed prefix before any next step. Recovery after reports exist must preserve immutable snapshots, generation runs and outbox history; disable the affected producer/consumers under the approved release plan and use a reviewed forward fix. Never delete reports, clamp negative revenue, restore old financial writers or rewrite receipts to make an older catalog pass.
