# V06 PT421 C offline review

From this directory run `node --test review.test.cjs` to verify the 20 Git inputs at HEAD.
Run `node review.cjs <path-to-ee-bank284-source-order.sql> [new-local-review.json]`
to include the isolated TEST fixture. Keep the optional output outside Git.
The fixture is a composite used by the TEST harness. Obtain it from the local
N2754 evidence owner and verify its SHA-256 against bundle.json. Never substitute
migration 284 or use the fixture on a hosted database.

The manifest covers the F&B segment starting at 228 on the prepared N2752
baseline. It excludes earlier PT421 C setup, synthetic orders and browser data.
The six transformed outputs match N2754 bytes. Digest replacements pin catalog
expectations for guest, quote, amendment and bank dependencies. The snapshot
assertion expects an explicit postgres-only ACL. No grant changes are generated
by these transformations.

This is an inventory for review, **not an apply sequence**. The last maintenance
hold from #2170 was tested separately after a committed line credit in N2755.
It revokes staff API access. Keep it separate from forward changes.
Offline verification does not validate a live catalog or authorize a release.
