BEGIN;
DO $$
DECLARE m public.assistant_reminders; cid uuid; evidence jsonb; cutoff timestamptz:=now()+interval '1 hour';
BEGIN
 SELECT * INTO STRICT m FROM public.assistant_reminders WHERE state='accepted';
 SELECT club_id INTO STRICT cid FROM public.assistant_links WHERE id=m.binding;
 UPDATE public.assistant_reminders SET finished_at=cutoff-interval '2 days' WHERE state='suppressed';
 INSERT INTO public.assistant_reminders(binding,registration,command,sent_at,starts_at,locale,enabled,state,claimed_at,finished_at)
 VALUES (m.binding,m.registration,90000001,now(),m.starts_at,'vi',true,'unknown',now(),cutoff),
 (m.binding,m.registration,90000002,now(),m.starts_at,'vi',true,'unknown',now(),now()),
 (m.binding,m.registration,90000003,now(),m.starts_at,'vi',true,'suppressed',NULL,cutoff-interval '1 day'),
 (m.binding,m.registration,90000004,now(),m.starts_at,'vi',true,'claimed',cutoff,NULL),
 (m.binding,m.registration,90000005,now(),m.starts_at,'vi',true,'sending',cutoff-interval '2 days',NULL);
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
 VALUES(cid,current_date,jsonb_build_object('start',cutoff-interval '1 day','endExclusive',cutoff,
 'timezone','Asia/Ho_Chi_Minh','revision',1,'reminderDelivery','discard'))
 RETURNING report->'reminderDelivery' INTO evidence;
 IF jsonb_array_length(evidence) IS DISTINCT FROM 5 OR
   (SELECT array_agg(x->>'state' ORDER BY x->>'state') FROM jsonb_array_elements(evidence) x)
   IS DISTINCT FROM ARRAY['accepted','pending','pending','suppressed','unknown']
   OR NOT evidence @> jsonb_build_array(jsonb_build_object('state','accepted','id',m.receipt_id))
   OR EXISTS(SELECT FROM jsonb_array_elements(evidence) x WHERE x-ARRAY['id','state','at']<>'{}'::jsonb)
   THEN RAISE EXCEPTION 'wrong reminder evidence %',evidence; END IF;
END $$;
ROLLBACK;
SELECT 'PASS scoped reminder evidence and cutoff';
