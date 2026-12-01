# Roster388 — keep the active v7 reader out of short-query JIT

CRITICAL database performance candidate on1860. No production action is authorized. Source-only baseline preparation414aaae is preserved on its own branch and is not included here.

Arrival ON uses `get_floor_tournament_table_roster_v7(uuid)`. Migration380 configures only its nested v6 reader. The outer v7 query still compiles its short seat-identity projection under global JIT. With the actual53-table workload fixture, paired authenticated reads took842.886/534.029ms with JIT on and42.072/39.421ms off. Every result had the same payload hash `193f71023d4f6a4f4af14366fb578644`. Full v27 retains all latency, missing rows, aborted reads and missed slots; it is FAIL, not discarded or replaced.

Forward388 applies `SET jit TO off` to v7 only, after exact definition, owner, configuration and ACL checks. It asserts that every other pg_proc field remains identical. No function body, schema shape, business row, permission, global JIT setting, Edge or frontend source changes.

Evidence: `D:/Quy-trinh-hud-scale-evidence/e05-final-journey-20261130/staff-six-actor-387b`. `roster-v7-jit-readonly-v1.json` holds the paired before profile. `roster388-forward-qualification-v1.json` covers full apply/idempotent replay/unchanged metadata. `roster388-native-v2.json` verifies identical53-table payload for two Floors and owner, actual foreign-owner denial, and configuration drift refusal/rollback. Its earlier harness expected an empty foreign result; the actual protected reader correctly raises `actor_not_authorized`, retained as a harness assumption failure. Three authorized native reads after the setting were58–97ms, not200-sample or UI SLO qualification.

`sql/2026-12-02-roster388-rollback.sql` rehearses exact guarded RESET jit. Reapplying388 resumes the qualified setting. No business history is rewritten. Frontend checks are reused from f83/1860 because this candidate changes SQL/configuration and release documentation only. Catalog/control/static promotion and actual post-change workload results must be recorded before release.

The read-only two-page control diagnostic finds the prior committed second dealer on both actor and receiver. This does not qualify its earlier missing render under full load. The next rehearsal must use unused inputs and preserve the failed v27 cohort. The200/type workload, all required journeys, reviewed production release and web-role verification remain OPEN.
