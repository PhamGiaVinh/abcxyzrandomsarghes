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
