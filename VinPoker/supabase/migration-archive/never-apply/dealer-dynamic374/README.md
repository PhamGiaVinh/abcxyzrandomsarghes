# Retired dealer374 candidate

These two files preserve the original dealer dynamic-inventory candidate and its
reverse helper byte for byte. They are excluded from executable migration catalogs.
Canonical version `20270128000374` belongs to `wage_minute_attribution_v1` in the
original qualified 354–420 chain. The dealer candidate accidentally reused it when
only the current checkout's catalog was considered.

The replacement is pending `20270128000422_dealer_dynamic_canonical_inventory_v2.sql`.
Its SQL from `BEGIN;` onward is identical to the retired forward file. The new
reverse helper likewise preserves the original guarded SQL. The shared advisory
key remains unchanged so both versions serialize edits to the same function.

The owned AB TEST database already has a dealer374 receipt and patched function.
Keep that receipt unchanged. It proves neither canonical wage374 nor forward422.
Forward422 deliberately rejects that already-patched body. Do not apply the
archived reverse helper, relabel a receipt, or silently adopt the postimage to
manufacture an apply result. Qualification probes reverse and restore only inside
transactions that roll back.

No production history was inspected or repaired by this retirement. See
`scripts/ops/dealer-dynamic-forward-source-v2.manifest.json` for exact source hashes
and remaining release gates.
