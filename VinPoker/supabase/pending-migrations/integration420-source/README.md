# Frozen finance420 source — NOT active or deploy-ready

These five files match the already qualified64-source manifest. They were absent
from integration commit742673a2d0c2f296390dfea99f676ce66e7d37ba:
354 and417–420. The other59 selected files remain at their tracked source paths.

Putting these files in the active directory was rejected by the unchanged local
migration catalog guard: `unexpected active migration outside Floor allowlist`.
They are retained here as **unpromoted source preparation**. The passing local
catalog with them here proves only that active source was not changed. It does
not authorize activation, live DB apply, promotion or a financial release.

The original qualified run proves SQL application and preservation of original
data at its frozen managed-capability scope; it does not prove financial runtime
authority, hosted parity or this new combined frontend/backend journey.

421 is deliberately excluded: it is separately frozen preparation with required
runtime authority evidence still open. Do not glob/apply this directory, amend
an old migration, change the catalog allowlist, or bypass a denied controller.
Promotion needs the normal reviewed version/name mapping and release procedure.

The original dirty worktree was only read and remains untouched. This separate
integration branch combines card issuance with the committed integration source
and the main frontend fixes. It is a Draft preparation target, not a production
deployment. See `manifest.json` for exact source paths and SHA256 identities.
