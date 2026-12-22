-- Extend the disposable PT drawer fixture after its committed 50001 payment.
create schema private;
drop function public.is_club_cashier(uuid,uuid);
alter table clubs add primary key(id);
insert into clubs select club_id,md5('owner')::uuid from cashier_tour_settings;
insert into club_cashiers select club_id,auth.uid() from cashier_tour_settings;
create table auth.users(id uuid primary key);
insert into auth.users values(auth.uid());
alter table cashier_tour_settings add enabled boolean default true;
alter table tournaments add primary key(id), add event_id uuid, add phase text;
insert into tournaments(id,club_id) select md5('event')::uuid,club_id from cashier_tour_settings;
alter table tournament_registrations add primary key(id), add tournament_id uuid;
alter table cashier_refund_requests add id uuid primary key;
alter table bank_transactions add primary key(id);
create table tournament_prize_payments(id uuid primary key,club_id uuid,tournament_id uuid,paid_by uuid,
 prize_amount bigint,method text,status text);
create function private.is_verified_multi_day_payment_v1(tournament_prize_payments) returns boolean
 language sql as 'select false';
alter table cashier_buyin_movements add id uuid default gen_random_uuid(), add satellite_funding_phase text;
create table multi_day_qualification_rules_v1(event_id uuid);
create table tournament_events(id uuid primary key,club_id uuid);
