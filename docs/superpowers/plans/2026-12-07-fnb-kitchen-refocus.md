# V06 — retire cached kitchen scope when returning to the screen

CRITICAL Draft preparation; no production permission inferred. Preserve the complete Goal0–6/E01–E10/V01–V16 acceptance scope and existing qualified journeys.

## Reproduction

Owned EZ clone contains one new paid order created by a genuine cashier. The genuine kitchen browser displays it. The owner revokes kitchen membership through the existing RPC. The same kitchen JWT is immediately denied by the shipment RPC, but a window focus event leaves the cached club, customer ticket and action buttons on screen. `browser-ez-runtime.json` retains this native browser failure. No successful shipment or duplicate payment occurred.

## Change

`useFnbClubs` accepts an explicit `revalidateOnReturn` option, enabled only by `FnbKitchenDisplay`. Window focus and visible-tab return run the existing caller-bound scope read. The ordinary loading/error state retires old scope while awaiting verification. Empty scope removes the old ticket and controls. Failed scope reads show the existing unverified error instead of cached documents. Effect cleanup removes both listeners; existing cancelled-request fencing remains authoritative.

The option is off for other consumers so returning to a counter window does not remount a draft cart. No new DB, RPC, RLS, actor permission, subscription, price or stock rule is introduced. Compensation is a source revert of this UI read behavior; preserve all operational history.

## Verification and continuation

Two new hook tests failed before the change: focus did not trigger another scope read, and visibility return did not expose a failed refresh. Relevant hook/read-scope/queue tests, focused TypeScript and lint must pass on the final source. CI runs these tests and the focused TypeScript config.

Build the final source and reuse the same committed EZ order without recreating or paying it. In its owned fixture only, restore the existing kitchen facet through the owner RPC to recreate authorized viewing, then revoke through the same RPC and focus the actual browser. Verify the no-assignment state, absence of old ticket/actions, unchanged order/stock and no shipment request. Record exact source/build hashes, failures and cleanup. An explicit focus event is a scoped browser-return qualification, not OS visibility certification or Realtime latency.

Live background revocation without focus, actual Realtime, preparation edits/waste, physical paper/refunds, cross-day/full-day reconciliation, final approved release and owner UAT remain open.
