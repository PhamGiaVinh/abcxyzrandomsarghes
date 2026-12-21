# V06 PT421 C offline review

From this directory run `node --test review.test.cjs` and
`node review.cjs --from-git [new-local-review.json]`. All 21 artifacts can be
verified from a checkout at HEAD. Keep optional output outside Git.
To compare an archived original, replace `--from-git` with the path to
`ee-bank284-source-order.sql`. Its archived digest remains in `externalTEST`.

The TEST transaction takes the bank function from the 304 rollback source,
wraps the 284 patch and restores the forward 304 function. The template
preserves the original mixed line endings in the reconstructed function via
SQL and retains the original catalog checks. The three inputs and final bytes
are pinned. This reproduces a disposable database fixture only. The archived
harness checked its database and parent before running it. Those checks are
outside the fixture. Never execute this transaction on a hosted database.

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
