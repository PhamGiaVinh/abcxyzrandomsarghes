# V08 — clock credential replacement

Baseline `origin/main` a084671739950250c706651f9b51b6dc50671597. The V08 syntax inventory at `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/v08-floor-tracker-tv-inventory/source-map.json` follows the Floor, Tracker, live Tracker and TV page imports. It records590 control callbacks across433 files,107 RPC callsites and51 Edge callsites. This includes conditional, hidden and alternate-feature branches. It is a source checklist, not a runtime button count or acceptance result. Same-owner endpoint associations are candidates only; trace each handler before testing it.

## Defect and correction

`ClockPanel` fenced reads and mutations by user ID, tournament and a local generation. Replacing credentials for the same account did not change that identity. A pending old read could still become the current clock, including its automatic-next-level behavior; a pending mutation could still report success or trigger an old-scope refresh. The parent list's separate refresh logic is not a reliable credential fence for this component's operations.

Use the existing `sessionReadEpoch(session)` in the component identity. The epoch is a local cache incarnation, not authorization. Bearer tokens are not placed in state keys, logs or evidence. Existing generation, request sequence, mutation identity and server revision checks remain in place. No new clock action, permission, endpoint, timer, automatic retry or server change is introduced.

## Regression and remaining runtime work

Two tests reproduce the missing same-account fence: replacing a session object during a held read, and replacing the token within the same session object during a held mutation. Both fail against baseline. After the correction, the current credential triggers its own read; an old expired snapshot cannot automatically advance a level, and an old mutation cannot toast success or issue a follow-up read. Existing actor/tournament A→B→A, duplicate-click, deadline and unknown-result checks remain unchanged.

The component tests model Auth and transport. They do not prove genuine GoTrue refresh, deployed Edge behavior, Floor→Tracker→TV synchronization or production. Next: in a fresh owned local TEST clone, log in through real Auth, hold the real clock read/mutation response, refresh the same session, verify old response retirement and current reads in the actual component/App, then follow the same tournament to the TV. Preserve server business/revision fingerprints and all failed attempts. Do not reuse denied old controllers or mutate production to obtain this evidence.

This is CRITICAL by its effect on clock mutations/session handling. Prepare source and Draft PR; no production merge/apply/Edge/flag action is authorized by this package. Roll back frontend to the exact prior revision if this package is later approved and released; no database rollback is needed. Keep full V08/V09 and Goal0–6/E01–E10 acceptance open.
