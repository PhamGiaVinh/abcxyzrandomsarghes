-- Record requests without dispatching anything.
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobid bigint GENERATED ALWAYS AS IDENTITY, jobname text UNIQUE,
 schedule text, command text, database text, username text, active boolean);
CREATE FUNCTION cron.schedule_in_database(text,text,text,text,text,boolean) RETURNS bigint
 LANGUAGE sql AS $$
 INSERT INTO cron.job(jobname,schedule,command,database,username,active)
 VALUES($1,$2,$3,$4,coalesce($5,current_user),$6) RETURNING jobid
$$;
