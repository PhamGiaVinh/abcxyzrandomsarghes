-- After 009. Rollback: revoke classify, drop the inbox wrapper, restore
-- assistant_inbox_before_categories and authenticated grant. Keep audit rows.
BEGIN;
CREATE TABLE public.assistant_case_categories(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 ticket uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 assignment bigint NOT NULL REFERENCES public.assistant_case_events(id),
 actor uuid NOT NULL, category text NOT NULL CHECK(category IN ('support','complaint')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_case_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_case_categories FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_case_category_latest ON public.assistant_case_categories(ticket,id DESC);

-- A classification applies to the ticket. Editing it requires a current
-- assignment, even if the same staff member takes the ticket again.
CREATE FUNCTION public.assistant_case_category(p_case uuid,p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('category',last_choice.category,'categoryRevision',
   CASE WHEN a.action='take' AND a.actor=p_actor THEN a.id::text||':'||coalesce(last_choice.id::text,'0') END)
 FROM (SELECT 1) seed
 LEFT JOIN LATERAL (SELECT actor,id,action FROM public.assistant_case_events
   WHERE case_id=p_case ORDER BY id DESC LIMIT 1) a ON true
 LEFT JOIN LATERAL (SELECT id,category FROM public.assistant_case_categories
   WHERE ticket=p_case ORDER BY id DESC LIMIT 1) last_choice ON true
$$;
REVOKE ALL ON FUNCTION public.assistant_case_category(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_inbox(uuid) RENAME TO assistant_inbox_before_categories;
REVOKE ALL ON FUNCTION public.assistant_inbox_before_categories(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_inbox(p_club uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(CASE WHEN item->>'mine'='true' AND item->>'state'='assigned'
   THEN item||public.assistant_case_category((item->>'id')::uuid,auth.uid())
   ELSE item END ORDER BY ord),'[]'::jsonb)
 FROM jsonb_array_elements(public.assistant_inbox_before_categories(p_club)) WITH ORDINALITY AS t(item,ord)
$$;

CREATE FUNCTION public.assistant_classify_case(p_club uuid,p_case uuid,p_category text,p_expected text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_choice jsonb; actor_id uuid:=auth.uid();
BEGIN
 IF p_category IS NULL OR p_category NOT IN ('support','complaint') OR p_expected IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.assistant_support_cases
 WHERE id=p_case AND club_id=p_club AND state='assigned' AND assigned_to=actor_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM public.assistant_check_agent(p_club);
 current_choice:=public.assistant_case_category(p_case,actor_id);
 IF current_choice->>'categoryRevision' IS DISTINCT FROM p_expected THEN RETURN false; END IF;
 IF current_choice->>'category' IS DISTINCT FROM p_category THEN
   INSERT INTO public.assistant_case_categories(ticket,assignment,actor,category)
   VALUES(p_case,split_part(p_expected,':',1)::bigint,actor_id,p_category);
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_classify_case(uuid,uuid,text,text),public.assistant_inbox(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_classify_case(uuid,uuid,text,text),public.assistant_inbox(uuid)
 TO authenticated;
COMMIT;
