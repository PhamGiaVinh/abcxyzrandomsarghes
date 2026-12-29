-- After 20261208022000_successful_buyin_paid_guards_v2 only.
-- Retain the row lock, actor checks and error clearing. An unchanged queue
-- entry should not fire the registration update triggers on every retry.
DO $patch$
DECLARE
  body text := replace(pg_get_functiondef('public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure), chr(13), '');
  prior text := $old$IF v_result->>'error' IN ('no_table_available','no_seat_available') THEN
    UPDATE public.tournament_registrations SET cashier_seating_error=NULL WHERE id=v_reg.id;$old$;
  revised text := left(prior, -1) || ' AND cashier_seating_error IS NOT NULL;';
BEGIN
  IF md5(replace(body, revised, prior)) <> '5328364026944a6d088c703a9c0b6fe3' OR strpos(body, revised) = 0 THEN
    RAISE EXCEPTION 'unexpected V04 paid seating definition';
  END IF;
  EXECUTE replace(body, revised, prior);
END
$patch$;
