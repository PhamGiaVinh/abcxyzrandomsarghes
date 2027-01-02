-- Pending review. Apply only after catalog comparison and a verified backup.
-- Preserve personal salary policies, existing amount calculations, locks and history.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '25s';

-- Refuse to synthesize a missing baseline. Compare definitions and policies
-- to the reviewed target catalog before promoting out of pending-migrations.
DO $baseline$
BEGIN
  IF to_regprocedure('public.assert_payroll_actor(uuid)') IS NULL OR
     to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)') IS NULL OR
     pg_get_functiondef('public.assert_payroll_actor(uuid)'::regprocedure) NOT ILIKE '%cashier%' OR
     pg_get_functiondef('public._assert_dealer_payroll_statement_actor(uuid)'::regprocedure) NOT ILIKE '%cashier%' THEN
    RAISE EXCEPTION 'review updated payroll actor definitions before applying';
  END IF;
END;
$baseline$;

-- Called by definer functions and restrictive RLS. Never accept a client-supplied actor.
CREATE FUNCTION public.payroll_club_scope_v1(p_club_id uuid, p_read boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $scope$
  SELECT auth.uid() IS NOT NULL AND p_club_id IS NOT NULL AND (
    COALESCE(public.has_role(auth.uid(), 'super_admin'::public.app_role), false)
    OR EXISTS (SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=auth.uid())
    OR (p_read IS TRUE AND EXISTS (
      SELECT 1 FROM public.club_accountants a
      WHERE a.club_id=p_club_id AND a.user_id=auth.uid()
    ))
  )
$scope$;
REVOKE ALL ON FUNCTION public.payroll_club_scope_v1(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payroll_club_scope_v1(uuid,boolean) TO authenticated;

-- The existing accounting-only save/submit path uses _is_payroll_accountant
-- separately. Do not add accounting to the approval or settlement guard.
CREATE OR REPLACE FUNCTION public.assert_payroll_actor(p_club_id uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $actor$
BEGIN
  IF NOT public.payroll_club_scope_v1(p_club_id,false) THEN
    RAISE insufficient_privilege USING MESSAGE='payroll_club_forbidden';
  END IF;
  RETURN auth.uid();
END;
$actor$;
REVOKE ALL ON FUNCTION public.assert_payroll_actor(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._assert_dealer_payroll_statement_actor(p_club_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $actor$
BEGIN
  IF NOT public.payroll_club_scope_v1(p_club_id,false) THEN
    RAISE insufficient_privilege USING MESSAGE='PAYROLL_STATEMENT_FORBIDDEN';
  END IF;
  RETURN auth.uid();
END;
$actor$;
REVOKE ALL ON FUNCTION public._assert_dealer_payroll_statement_actor(uuid) FROM PUBLIC, anon, authenticated;

-- Replace only reviewed predicates. For direct PT payment both checks are
-- mandatory, including the check AFTER the policy/dealer or staff lock.
DO $patch$
DECLARE
  r record;
  body text;
  needle text;
  replacement text;
  target regprocedure;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.get_club_pt_wages(uuid)', 'p_club_id', 'v_uid', 1),
    ('public.get_club_staff_payroll(uuid,timestamptz,timestamptz)', 'p_club_id', 'v_uid', 1),
    ('public.pay_staff_pt_balance(uuid,text,text,text,text)', 'v_staff.club_id', 'v_actor', 2),
    ('public.pay_part_time_balance(uuid,text,text,text,text)', 'v_dealer.club_id', 'v_actor', 2)
  ) AS reviewed(signature, club_expr, actor, expected) LOOP
    target := r.signature::regprocedure;
    body := pg_get_functiondef(target);
    needle := format('or exists (select 1 from public.club_cashiers cc where cc.club_id = %s and cc.user_id = %s)',r.club_expr,r.actor);
    replacement := format('or public.payroll_club_scope_v1(%s, %s)',r.club_expr, CASE WHEN r.expected=1 THEN 'true' ELSE 'false' END);
    IF (length(body)-length(replace(body,needle,''))) / length(needle) <> r.expected THEN
      RAISE EXCEPTION 'payroll predicate drift %', target;
    END IF;
    body := replace(body,needle,replacement);
    -- Remove unscoped club_admin from the same reviewed guard, retaining
    -- super-admin recovery, owner access and accountant reads.
    body := replace(body,format('or public.has_role(%s, ''club_admin''::app_role)',r.actor),'');
    IF body ILIKE '%club_admin%' OR body ILIKE '%club_cashiers%' OR body ILIKE '%is_club_cashier%' THEN
      RAISE EXCEPTION 'unexpected payroll scope %',target;
    END IF;
    EXECUTE body;
  END LOOP;

  FOREACH target IN ARRAY ARRAY['public.get_dealer_payroll(uuid,date,date)'::regprocedure,
                              'public.get_shift_payroll_summary(uuid,date)'::regprocedure] LOOP
    body := pg_get_functiondef(target);
    needle := 'OR public.is_club_cashier(auth.uid(), p_club_id)';
    IF (length(body)-length(replace(body,needle,''))) / length(needle) <> 1 THEN
      RAISE EXCEPTION 'legacy read drift %',target;
    END IF;
    body := replace(body,'OR public.is_club_admin(auth.uid(), p_club_id)','');
    EXECUTE replace(body,needle,'OR public.payroll_club_scope_v1(p_club_id,true)');
  END LOOP;
END;
$patch$;

-- Only change the operator policies. Preserve separate employee self-service.
ALTER POLICY pt_wage_select_operator ON public.dealer_pt_wage_payments
 USING (public.payroll_club_scope_v1(club_id,true));
ALTER POLICY staff_pt_wage_select_operator ON public.staff_pt_wage_payments
 USING (public.payroll_club_scope_v1(club_id,true));
ALTER POLICY staff_salary_runs_select_operator ON public.staff_salary_runs
 USING (public.payroll_club_scope_v1(club_id,true));
ALTER POLICY staff_salary_periods_select_operator ON public.staff_salary_periods
 USING (public.payroll_club_scope_v1(club_id,true));

-- Extra restriction only. Retain existing period status and write conditions.
CREATE POLICY payroll_period_scope_v1 ON public.payroll_periods AS RESTRICTIVE
 FOR ALL TO authenticated USING (public.payroll_club_scope_v1(club_id,true));
CREATE POLICY payroll_row_scope_v1 ON public.dealer_payroll AS RESTRICTIVE
 FOR ALL TO authenticated USING (public.payroll_club_scope_v1(club_id,true));
CREATE POLICY payroll_adjustment_scope_v1 ON public.payroll_adjustments AS RESTRICTIVE
 FOR ALL TO authenticated USING (EXISTS (
   SELECT 1 FROM public.dealer_payroll d WHERE d.id=payroll_adjustments.payroll_id
   AND public.payroll_club_scope_v1(d.club_id,true)
 ));
CREATE POLICY payroll_payment_scope_v1 ON public.payment_records AS RESTRICTIVE
 FOR ALL TO authenticated USING (period_id IS NULL OR public.payroll_club_scope_v1(club_id,true));
COMMIT;
