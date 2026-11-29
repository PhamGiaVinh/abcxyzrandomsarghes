# E05 — Current club authority on payroll screens and exported files

CRITICAL continuation of Goal 0–6/E01–E10. Base: Draft #1823,
`7a35ec30e99d4659fd928557b5484cd693ba5175`. That pending backend packet and
R02's storage prerequisite remain independently owner-gated for production.

## Acceptance

- Current server authority, rather than cached global Auth flags, determines
  payroll read access per club: owner, cashier, accountant, or super admin.
- Only current owner/super admin sees approve/reject/lock. Only canonical
  owner/cashier/super admin sees prepare/mark-paid. Reconciliation additionally
  requires an actor other than the payer. Accountant submit/save stays usable.
- A two-second settled-read poll remains active during editing/export/payment.
  Unchanged authority keeps state. Changed financial authority retires the old
  workspace, including pending callbacks and dialogs. Unrelated Floor/Media
  changes do not retire payroll drafts. B remains usable after A withdrawal.
- Actor/session changes hide old authority on the first render. Failed/hung
  reads clear the workspace, abort at ten seconds and offer explicit retry.
- XLSX checks fresh authority and actor/session transport identity before its
  synchronous download. PDF checks after asynchronous rendering, immediately
  before delivery; its print fallback uses the same gate. Denial never becomes
  an unguarded `window.print()` fallback. Late preview callbacks are fenced.
- Existing saved-state verification blocks all rows/actions while a new
  club/period is loading. Existing salary values, calculations, save intents,
  mutations, backend/RLS and feature flags remain unchanged.

## Verification checkpoint

Local evidence directory:
`D:/Quy-trinh-hud-scale-evidence/payroll-ui-authority-20261130/`.

`review-buttons-red-final.log` demonstrates two failures before the UI fix:
cashier and accountant both saw owner review controls. The final focused run
`focused-current-73.log` passes all 73 cases across component, authority-hook and
PDF delivery suites (one worker; local CLI timeout20s, CI defaults unchanged).
`selector-red.log` reproduces the open club menu disappearing on a background
refresh. Club/month menus now pause data refresh while open; current-authority
polling remains independent. An already-started refresh is not cancelled.
Lint delta is PASS: component12 baseline/current12; PDF0/0, and new source lint
passes. Read-only independent source audit is PASS, including selector delta.
A source auditor's
proposed held-B export gap was withdrawn after inspecting the existing early
saved-state render gate; it was not a confirmed production leak.

The final packet must bind current source hashes to final focused tests,
standard full-project `tsc -b`, Vite build, lint delta and an actual local UI
run with native GoTrue/PostgREST/PG. No mock test alone proves user-visible
delivery. Local full typecheck was explicitly stopped after Windows error1450
(system resource exhaustion); this is not a typecheck PASS. Continue remaining
checks serially and preserve the resource-failure evidence.

The isolated UI runner creates unique synthetic fixtures and keeps credentials
out of artifacts. Browser session bootstrap stores its synthetic native session
in the normal SDK cache after a real native password grant;
it does not claim password-login UI coverage. CUA controls the browser. No
external payment, Telegram or production service is provided by the runtime.

Native runtime `runtime-52caaba0` compiled actual Main/AuthProvider and current
source. CUA observed owner A's saved25 shifts/200h/5M with review controls, then
accountant B's saved2M without approve/reject controls. The club menu remained
open across tool calls. One initial workspace reset remains unexplained.
Excel download observation timed out while the native proxy recorded fetch
failure and REST loopback health timed out. Revocation query launch timed out;
subsequent read-only verification confirms original roles unchanged. No retry
of that mutation was attempted. Final payroll hash matches the original;
payments0, adjustments0. Actual logout removed payroll and displayed login.
Owned UI/Auth/REST stopped; native socket inventory confirms listeners gone.
This is PARTIAL local evidence, not LOCAL_E2E_COMPLETE, hosted or p95 evidence.

## Release and rollback

No production merge/apply/deploy or critical flag permission is inferred. This
UI needs its qualified backend contract; retain the dependency on #1823. Revert
this UI packet if needed while retaining safe backend boundaries and immutable
money/history. Full E05, hosted rollout and performance remain separate gates.
