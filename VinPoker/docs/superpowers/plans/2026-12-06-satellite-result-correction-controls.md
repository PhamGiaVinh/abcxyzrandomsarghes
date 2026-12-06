# Satellite result correction controls implementation plan

Execute sequentially with Superpowers execution/verification workflow; one writer, no delegated writers.

Goal: TD proposes a corrected ranking for review; Cashier links the affected ticket's financial hold in the same tournament workspace. Locked results, original tickets and money history remain authoritative. This implements the correction part of E09; the full Goal0–6/E01–E10 plan remains open.

Architecture: reuse the existing 392 correction APIs with server actor/club/tournament fences matching 408. Return a minimized correction view without issuance codes. Mount inside existing result controls shared by Floor and Cashier. Retain request nonce and payload before sending; replay that exact request after lost acknowledgement. No client result replacement or automatic reissue.

- [x] Establish isolated writer based on 575dbb0; preserve Reception1888 and PT421 worktrees.
- [x] Qualify existing actual Auth/API correction and financial link (BE), including immutable financial/result fingerprints.
- [x] Generate a new migration using installed Supabase CLI; move to pending-migrations because its dependencies are accepted 392/397/408–413, not chronological timestamp order. Pin parents, reject collisions, restrict EXECUTE and preserve old APIs.
- [x] Apply only to a new owned clone BF. Test actual GoTrue Owner/Floor/Cashier, scope mismatches, anonymous denial, role restrictions and repeated requests without new money/holds.
- [x] Add scoped DTO validation, persistent request intent, exact response checks and correction UI using current tokens/components.
- [x] Verify targeted TypeScript, behavior tests, build and rendered desktop/mobile Ops flow against real Auth/PostgREST (BF/BG/BI; exact limits in validation checkpoint).
- [x] Test lost committed response/reload, stale role/scope and multi-tab request handling through actual UI (BG proposal; BK two tabs and financial link; BL correction-panel late role denial only).
- [x] Test guarded wrapper-only rollback on an isolated clone, preserving audit rows and original API existence/history (BF rollback; original mutation behavior covered separately by BE/BF).
- [ ] Review complete diff and dependencies; commit/push and open stacked Draft PR with test evidence and limitations.
- [ ] Prepare exact critical release package only after checks pass. Owner final approval required before merge/apply/deploy. Final420/421 lineage, broader E09 gaps and owner UAT remain separate requirements.

Files: pending migration plus guarded rollback; tournamentResultCorrection.ts (DTO/intent/proof), useTournamentResultCorrection.ts (lifecycle), TournamentResultCorrectionPanel.tsx (role workflow), existing TournamentResultControls.tsx (mount), focused tests and TypeScript config. No new dependencies, auth bypass, historical migration edits or production changes.

Acceptance: Floor/Owner can propose changed full unique ranks and a reason; Cashier cannot propose. Cashier/Owner can select affected ticket and explicitly link an existing hold or request a new one; Floor cannot link. Received-seat proposals remain held. Same intent retries once effectively; wrong actor/club/tournament, unexpected proof and inaccessible backend cannot clear pending work. No automatic reversal/reissue, no original result or money mutation. A local PASS does not prove production/final-source acceptance.
