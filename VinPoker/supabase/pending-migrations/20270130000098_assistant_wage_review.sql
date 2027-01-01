-- Management classification only. No payroll, expense or settlement writes.
BEGIN;
CREATE TABLE public.assistant_wage_reviews(
 club_id uuid NOT NULL, business_day date NOT NULL, revision integer NOT NULL,
 tournament_id uuid NOT NULL, expense_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0), actor uuid NOT NULL,
 decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 in_salary boolean NOT NULL, basis text NOT NULL, receipt jsonb NOT NULL,
 PRIMARY KEY(club_id,business_day,revision,tournament_id,expense_id,version)
);
ALTER TABLE public.assistant_wage_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_wage_reviews FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_wage_review(p_club uuid,p_day date,p_revision integer,p_tour uuid,
 p_expense uuid DEFAULT NULL,p_in_salary boolean DEFAULT NULL,p_expected integer DEFAULT NULL,p_basis text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE journal jsonb; pay jsonb; fingerprint text; line jsonb; decisions jsonb;
 last_vote public.assistant_wage_reviews; owner uuid:=auth.uid();
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=owner AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF num_nonnulls(p_expense,p_in_salary,p_expected,p_basis) NOT IN (0,4) OR p_expected<0 THEN
   RAISE invalid_parameter_value;
 END IF;
 IF p_expense IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('assistant_wage_review:'||p_expense::text,0));
 END IF;
 -- Recheck ownership, the frozen bot registration and the live evidence on every call.
 journal:=public.assistant_tour_expense_groups(p_club,p_day,p_revision,p_tour);
 pay:=public.assistant_day_base_pay(p_club,p_day,p_revision);
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(owner,journal-'asOf',pay-'asOf')::text,'UTF8')),'hex');
 IF p_expense IS NOT NULL THEN
   IF p_basis IS DISTINCT FROM fingerprint THEN
     RAISE SQLSTATE 'PT409' USING MESSAGE='Review changed. Reload before deciding.';
   END IF;
   SELECT value INTO STRICT line FROM jsonb_array_elements(journal->'rows')
     WHERE value->>'id'=p_expense::text AND value->'paid'='true'::jsonb;
   SELECT * INTO last_vote FROM public.assistant_wage_reviews
     WHERE club_id=p_club AND business_day=p_day AND revision=p_revision
       AND tournament_id=p_tour AND expense_id=p_expense ORDER BY version DESC LIMIT 1;
   IF coalesce(last_vote.version,0)=p_expected THEN
     INSERT INTO public.assistant_wage_reviews
       (club_id,business_day,revision,tournament_id,expense_id,version,actor,in_salary,basis,receipt)
     VALUES(p_club,p_day,p_revision,p_tour,p_expense,p_expected+1,owner,p_in_salary,fingerprint,line);
   ELSIF NOT (last_vote.version=p_expected+1 AND last_vote.actor=owner
       AND last_vote.basis=fingerprint AND last_vote.in_salary=p_in_salary) OR last_vote.version IS NULL THEN
     RAISE SQLSTATE 'PT409' USING MESSAGE='Decision changed. Reload before deciding.';
   END IF;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('expense',expense_id,'version',version,
   'at',decided_at,'inSalary',CASE WHEN basis=fingerprint AND actor=owner THEN in_salary END)
   ORDER BY expense_id),'[]') INTO decisions
 FROM (SELECT DISTINCT ON(expense_id) * FROM public.assistant_wage_reviews
   WHERE club_id=p_club AND business_day=p_day AND revision=p_revision AND tournament_id=p_tour
   ORDER BY expense_id,version DESC) latest
 WHERE EXISTS(SELECT FROM jsonb_array_elements(journal->'rows') e
   WHERE e->>'id'=expense_id::text AND e->'paid'='true'::jsonb);
 RETURN jsonb_build_object('basis',fingerprint,'journal',journal,'pay',pay,'decisions',decisions);
END $$;
REVOKE ALL ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
