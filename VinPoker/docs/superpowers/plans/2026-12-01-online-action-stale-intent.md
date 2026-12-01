# Online action stale-intent fence and lost-response readback

CRITICAL BUILD, solo writer; parent frozen Draft1845/c5a743. Existing owner-approved full Goal6 requires late actions not to change a later hand state and lost ACK to resolve the same receipt. No new chip/payout/game rules. Graph index absent; read real source with rg. No production GO.

Reproduction: actual Deno2.8.0 handler+GoTrue+PostgREST+nativePG TEST. Initial eventseq2, then call/check/check → seq7; same actor's delayed allin still legal and accepted HTTP200, publichand changed. e09-deno-runtime/http-stale-repro-v2.json exit1. Existing expectedSeq is an unused OPTIONAL event hint, not a state-version counter. Earlier fold case only refused for action_not_legal, NOT proof of a revision fence.

Design: require expectedStateVersion and expectedActorId on new submit_action contract. Capture the displayed authoritative state version in the hook action closure; reject changed table/identity/hand generations. Existing native op_submit_action CAS remains authoritative; never rebase an old intent onto a new revision after race_lost. Actor expectation never authorizes, JWT+native seat ownership do.

Use caller-bound existing own-RLS SELECT on immutable online_poker_actions receipt (same actor/hand/canonical action/expected previous version) before evaluating engine and after native persistence. Colliding key/payload/actor fails closed. Replayed receipt returns original stateVersion without inventing a current private view. Add named read-only get_action_receipt to resolve uncertain HTTP response once with SAME key and metadata; no second write on recovery. Existing RPC/table/grants unchanged; no migration required. Do not reinterpret expectedSeq as stateVersion.

- [ ] RED/GREEN body/client/hook/actual Edge coverage, scope/session stale callbacks.
- [ ] Actual Deno HTTP fresh stale-valid-intent refused; duplicate concurrent requests and lost ACK same receipt, key conflict/foreign actor/disabled readback; conserved chip totals and original business records. Preserve all failures/data.
- [ ] Actual UI journey/researchOFF unchanged as applicable; focused tests, full tsc-b, build, lint, Deno check, read-only audit; Draft child1845 and exact-head live checks.

Deployment boundary: coordinated frontend+Edge contract required; old submit clients missing revision metadata fail400. Existing source RUNTIME_LIVE=true is unchanged; production DB flag has not been reverified. Only isolated TEST gate is temporarily enabled and restored OFF. No DB/Edge/frontend production apply/deploy/flag/merge. Rollback coordinated frontend+Edge source; preserve receipt history. Lease/runner/session fencing, table migration, full tournament/Satellite/H4H/tickets/load remain separate mandatory goal work.