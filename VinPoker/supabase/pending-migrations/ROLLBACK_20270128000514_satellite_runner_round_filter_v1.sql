-- Satellite hand-for-hand. A finished table must not consume a runner slot
-- while another table is still playing in the same round. Preserve lease checks.
BEGIN;
DO $jobs$
DECLARE
  target constant regprocedure := 'public.op_tournament_runner_jobs_v1(integer)'::regprocedure;
  original text := pg_get_functiondef(target);
  anchor constant text := $before$      AND NOT EXISTS (
        SELECT 1 FROM online_tournament_private.rounds_v1 r
        JOIN online_tournament_private.round_tables_v1 m
          ON m.tournament_id=r.tournament_id AND m.round_no=r.round_no
        WHERE r.tournament_id=tb.tournament_id AND r.state='open'
          AND m.online_table_id=tb.online_table_id AND m.state='complete'
      )
    ORDER BY tb.online_table_id LIMIT p_limit$before$;
  replacement constant text := $after$    ORDER BY tb.online_table_id LIMIT p_limit$after$;
BEGIN
  IF md5(original) <> '21c1e8f4bd90e9b22f0335bfb072b085'
     OR array_length(string_to_array(original,anchor),1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'satellite_runner_round_filter_parent_drift';
  END IF;
  EXECUTE replace(original,anchor,replacement);
  IF pg_get_functiondef(target) IS DISTINCT FROM replace(original,anchor,replacement) THEN
    RAISE EXCEPTION 'satellite_runner_round_filter_definition_drift';
  END IF;
END $jobs$;
COMMIT;
