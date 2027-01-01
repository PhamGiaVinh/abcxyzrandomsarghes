# Booking images • review before activation

1. Compare actual migration ledger, participant policies (including delegated access), bucket privacy, immutable policies, all overlapping Storage policies, client grants and old clients against 200/207. Stop for drift. The local PG fixture substitutes participant RLS and does not test the Storage service.
2. Release compatible readers first. Pause old upload clients and retire write access for the old booking prefix after checking other bucket users. Rejecting legacy image messages alone cannot prevent older clients uploading unreferenced public bytes. Never change the shared bucket globally. Apply the reviewed migration only with approval. Verify with synthetic actors in two clubs including a revoked participant, duplicate retries, offline, closed chat and expired 60s signed links. Already issued links may last to expiry.
3. Inventory historical image messages in a restricted job by message, chat, sender and verified owned bucket path. Separate external links, missing bytes, duplicates and identity conflicts for manual review. Do not fetch arbitrary URLs. Record a protected reversible manifest, object length and SHA-256. No links or identifiers in public logs.
4. Copy verified bytes privately using new immutable names in small resumable batches. Check lengths and hashes, then conditionally replace only the unchanged reference for the same message, actor and chat. Preserve timestamps and history. Compare counts, actual render and role denial after each batch. Stop on discrepancies. Do not remove shared objects.
5. After independent signoff and recovery verification, retire only confirmed unshared legacy objects and verify old URLs no longer serve them. Inventory private uploads with failed message inserts separately, allow late acknowledgements and never delete automatically.
6. Rollback with writers paused. Keep a reader-capable client. The companion SQL preserves private reads when history exists. Avoid restoring public uploads. Reverse any history batches only from the protected verified manifest with separate approval.

## Offline verification before any reference change

Use an isolated read-only snapshot directory outside Git. Restrict it to the authorized migration operator. Use an independently reviewed manifest captured from the source before copying. Re-export each target from private Storage after copying. Never reuse the staging copy as proof of upload. Run `node <absolute-path-to>/verify-booking-media.mjs` with the snapshot as working directory. It uses local files only. A nonzero exit stops the entire batch.

- `manifest.json` is a JSON array with 1–50 records. Each record has lowercase UUID strings `club`, `chat`, `sender`, `message`, two distinct filenames `oldFile` and `newFile` with the same .png or .jpg suffix, an integer `bytes` (1 to 10485760), and a lowercase hex `sha256` of the original bytes. Both filenames use UUIDs except that the original public writer (57899193d) used 13-digit epoch milliseconds for oldFile. Never use timestamps for newFile.
- Export files under `chat-uploads/<sender>/<chat>/<oldFile>` and `chat-private-v1/<sender>/booking/<chat>/<newFile>`. No links. Keep paths, manifests, hashes and logs containing identifiers out of source control. Keep both the old and new mapping under restricted retention for recovery.
- Success reports only verified count and total bytes. This proves equality with the supplied manifest. It does not prove ownership, uniqueness outside the supplied set, access revocation, renderability or that the snapshot reflects current Storage. Recheck every binding against current records with writers paused. Stop on missing or mismatched owner metadata, including an ownerless administrative upload. Do not patch Storage metadata.
- Run `node --test verify-booking-media.test.mjs` from this directory for synthetic byte tests. The isolated PG17 fixture `booking_support_image_v1.sql` includes `booking_media_rehearsal.sql` to exercise conditional replacement, preserved history, retry, conflicts, support revocation and participant access, then roll back. It uses simulated Storage tables. Never execute these fixtures against a hosted project. Neither test authorizes production changes.

### Multiple batches from one snapshot

Keep the same two export trees in a single restricted snapshot. Instead of a root `manifest.json`, place one reviewed array per batch in `manifests/1.json`, `manifests/2.json` and so on with consecutive numbers and no other entries. Each manifest must be a regular file of at most 65536 bytes with a single link. Each array still contains 1–50 records.

Obtain both counts independently from the approved inventory. For two batches covering 51 messages, run the following command from the snapshot root.

```sh
node "/path/to/verify-booking-media.mjs" --batches 2 --messages 51
```

Run this once for the entire set before relinking. Stop on any failure. The command checks both counts and both copies of every file. It rejects duplicate message IDs, reused paths and conflicting club assignments for the same chat across batches. A failure in any batch suppresses all success totals. Separate single-batch runs cannot check these relationships. Matching totals alone cannot detect a substituted manifest. Keep the independent review and live binding checks above.
