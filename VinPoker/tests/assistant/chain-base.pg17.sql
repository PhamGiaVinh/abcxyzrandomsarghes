-- Minimal dependencies on a fresh disposable PG17 cluster. Never run on a linked project.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::integer/10000<>17
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_cron','pg_net'))
 THEN RAISE EXCEPTION 'disposable loopback only'; END IF;
END $$;
\i supabase/pending-tests/cashier_tour_disposable_baseline.sql
\i supabase/migrations/20270115000003_cashier_tour_money_v1.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
ALTER TABLE public.tournament_entries ADD COLUMN checked_in_at timestamptz;
\if :{?vp_disposable_cron}
CREATE EXTENSION pg_cron;
\else
-- Record requests without dispatching anything.
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobid bigint GENERATED ALWAYS AS IDENTITY, jobname text UNIQUE,
 schedule text, command text, database text, username text, active boolean);
CREATE FUNCTION cron.schedule_in_database(text,text,text,text,text,boolean) RETURNS bigint
 LANGUAGE sql AS $$
 INSERT INTO cron.job(jobname,schedule,command,database,username,active)
 VALUES($1,$2,$3,$4,coalesce($5,current_user),$6) RETURNING jobid
$$;
\endif
ALTER TABLE public.tournaments ADD COLUMN deleted_at timestamptz;
CREATE TABLE public.table_sessions (
  id uuid PRIMARY KEY, game_table_id uuid REFERENCES public.game_tables,
  tournament_id uuid REFERENCES public.tournaments, club_id uuid REFERENCES public.clubs,
  closed_at timestamptz
);
ALTER TABLE public.tournament_tables ADD COLUMN game_table_id uuid REFERENCES public.game_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions;
ALTER TABLE public.tournament_seats ADD COLUMN tournament_table_id uuid REFERENCES public.tournament_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.seat_assignment_history ADD COLUMN created_at timestamptz DEFAULT now();
CREATE TABLE public.fnb_settings(club_id uuid PRIMARY KEY,guest_order_enabled boolean);
CREATE TABLE public.fnb_table_qr_tokens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid,table_ref uuid,
 token text,is_active boolean DEFAULT true,revoked_at timestamptz);
CREATE FUNCTION public.fnb_guest_lookup(text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('status','ok','private',$1,'items',jsonb_build_array(jsonb_build_object(
 'id','91000000-0000-4000-8000-000000000003','name','Tea','price_vnd',20000,'internal',true)))
$$;
-- Synthetic downstream guest writer. No archived migrations loaded.
CREATE TABLE public.fnb_menu_items(id uuid PRIMARY KEY,club_id uuid,name text,price_vnd bigint,is_active boolean);
CREATE TABLE public.fnb_orders(id uuid PRIMARY KEY,club_id uuid,client_request_id text UNIQUE,payment_method text,
 status text,table_ref uuid,qr_token_id uuid,guest_seat smallint,subtotal_vnd bigint);
CREATE TABLE public.fnb_order_items(order_id uuid,club_id uuid,menu_item_id uuid,name_snapshot text,qty integer,unit_price_snapshot bigint);
CREATE FUNCTION public.fnb_guest_create_order(text,smallint,text,text,jsonb,text,text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE oid uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.fnb_orders SELECT oid,club_id,$7,$6,'pending',table_ref,id,$2,40000
 FROM public.fnb_table_qr_tokens WHERE token=$1;
 INSERT INTO public.fnb_order_items SELECT oid,i.club_id,i.id,i.name,(l->>'qty')::int,i.price_vnd
 FROM public.fnb_menu_items i JOIN jsonb_array_elements($5) l ON i.id::text=l->>'menu_item_id';
 RETURN jsonb_build_object('status','ok','order_id',oid);
END $$;
CREATE FUNCTION public.is_club_owner(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT FROM public.clubs WHERE owner_id=$1 AND id=$2)
$$;
CREATE FUNCTION public.is_club_fnb(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
ALTER TABLE public.fnb_orders ADD COLUMN paid_at timestamptz, ADD COLUMN shipped_at timestamptz, ADD COLUMN cancelled_at timestamptz, ADD COLUMN is_comp boolean DEFAULT false, ADD COLUMN paid_by uuid, ADD COLUMN cancelled_by uuid,
 ADD COLUMN created_by uuid, ADD COLUMN created_at timestamptz, ADD COLUMN player_ref uuid;
CREATE TABLE public.fnb_order_events(id uuid DEFAULT gen_random_uuid(),order_id uuid,club_id uuid,
 action text,old_status text,new_status text,actor uuid);
-- Disposable stand-ins for the archived marketing schema and scheduler.
CREATE TABLE public.marketing_posts(id uuid PRIMARY KEY,club_id uuid,created_by uuid,source_kind text DEFAULT 'manual',
 source_ref jsonb,title text,body text,channels jsonb DEFAULT '["telegram"]',media_urls jsonb DEFAULT '[]',
 hashtags text[] DEFAULT '{}',utm jsonb,status text DEFAULT 'draft',updated_at timestamptz DEFAULT now(),
 scheduled_at timestamptz,claimed_at timestamptz,approved_at timestamptz,approved_by uuid,compliance_status text);
CREATE TABLE public.club_channel_integrations(club_id uuid,channel text,enabled boolean,target_ref text,updated_at timestamptz DEFAULT now());
CREATE FUNCTION public.marketing_schedule_post(p_post_id uuid,p_scheduled_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
 IF (SELECT body FROM public.marketing_posts WHERE id=p_post_id)='BLOCK' THEN RETURN '{"error":"blocked"}'; END IF;
 UPDATE public.marketing_posts SET status='scheduled',scheduled_at=p_scheduled_at,compliance_status='clean',
 updated_at=clock_timestamp() WHERE id=p_post_id;
 RETURN '{"status":"ok"}';
END $$;
CREATE TABLE public.club_marketers(club_id uuid,user_id uuid,PRIMARY KEY(club_id,user_id));
CREATE TABLE public.post_channel_status(post_id uuid,channel text,status text,sent_at timestamptz,external_message_id text);
ALTER TABLE public.post_channel_status ADD COLUMN club_id uuid;
CREATE TABLE public.dealers(id uuid PRIMARY KEY,club_id uuid,user_id uuid,status text,deleted_at timestamptz);
CREATE TABLE public.dealer_schedule_runs(id uuid PRIMARY KEY,club_id uuid,work_date date,status text,published_at timestamptz);
CREATE TABLE public.dealer_shift_assignments(id uuid PRIMARY KEY,club_id uuid,run_id uuid,dealer_id uuid,
 work_date date,scheduled_start_at timestamptz,scheduled_end_at timestamptz,status text);
ALTER TABLE public.dealers ADD COLUMN full_name text DEFAULT 'Test Dealer';
CREATE TABLE public.dealer_shift_templates(id uuid PRIMARY KEY, club_id uuid,label text,active boolean,
 scheduled_start_at timestamptz,scheduled_end_at timestamptz);
CREATE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_club_dealer_control(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT $1='91000000-0000-4000-8000-000000000003' AND $2='92000000-0000-4000-8000-000000000001'
$$;
-- Isolated manual schedule RPC contracts.
ALTER TABLE public.dealer_shift_assignments ADD COLUMN template_id uuid, ADD COLUMN role text;
CREATE FUNCTION public.save_shift_run(uuid,date,text,jsonb,jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.dealer_schedule_runs VALUES(r,$1,$2,'draft',NULL);
 INSERT INTO public.dealer_shift_assignments
 SELECT gen_random_uuid(),$1,r,x.dealer_id,$2,x.scheduled_start_at,
 x.scheduled_end_at+CASE WHEN current_setting('fixture.bad',true)='yes' THEN interval '1 minute' ELSE interval '0' END,
 'draft',x.template_id,x.role FROM jsonb_to_recordset($5)
 x(dealer_id uuid,template_id uuid,role text,scheduled_start_at timestamptz,scheduled_end_at timestamptz);
 RETURN jsonb_build_object('run_id',r,'outcome','saved','count',1);
END $$;
CREATE FUNCTION public.publish_shift_run(uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.dealer_schedule_runs SET status='published',published_at=now() WHERE id=$1;
 UPDATE public.dealer_shift_assignments SET status='published' WHERE run_id=$1;
 RETURN jsonb_build_object('run_id',$1,'outcome','published','count',1);
END $$;
