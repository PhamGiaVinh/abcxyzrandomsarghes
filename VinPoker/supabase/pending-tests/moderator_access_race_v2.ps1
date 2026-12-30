$ErrorActionPreference='Stop'
# After moderator_access_v2.sql, disposable local PG17 only. Use caller's local PG environment.
if($env:PGDATABASE -ne 'test_chat_reports' -or $env:PGHOST -ne '127.0.0.1'){throw 'local fixture required'}
$first=@'
BEGIN;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
SELECT set_chat_moderator_v2(u(5),u(6),true,(moderator_access_v2(u(5),u(6))->>'revision')::uuid);
SELECT pg_sleep(4);
COMMIT;
'@
$second=@'
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 BEGIN PERFORM set_chat_moderator_v2(u(5),u(6),false,(moderator_access_v2(u(5),u(6))->>'revision')::uuid); RAISE EXCEPTION 'stale grant'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END $$;
'@
function Start-ReportFixtureClient([string]$name,[string]$sql) {
 $start=[Diagnostics.ProcessStartInfo]::new('psql.exe','-XAtq -v ON_ERROR_STOP=1')
 $start.UseShellExecute=$false
 $start.CreateNoWindow=$true
 $start.RedirectStandardInput=$true
 $start.RedirectStandardOutput=$true
 $start.EnvironmentVariables['PGAPPNAME']=$name
 $client=[Diagnostics.Process]::Start($start)
 $client.StandardInput.WriteLine($sql)
 $client.StandardInput.Close()
 return $client
}
function Wait-ReportFixtureState([string]$where) {
 for($i=0;$i -lt 45;$i++){
  if((psql.exe -XAtq -c "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND $where)") -eq 't'){return}
  Start-Sleep -Milliseconds 20
 }
 throw 'expected overlapping sessions'
}
$writer=Start-ReportFixtureClient 'moderation_first' $first
Wait-ReportFixtureState "application_name='moderation_first' AND wait_event='PgSleep'"
$retry=Start-ReportFixtureClient 'moderation_second' $second
Wait-ReportFixtureState "application_name='moderation_second' AND wait_event_type='Lock'"
foreach($client in @($writer,$retry)){
 if(!$client.WaitForExit(10000) -or $client.ExitCode -ne 0){throw 'client error'}
}
if((psql.exe -XAtq -c "SELECT count(*) FROM private.chat_moderators_v1 WHERE retired_at IS NULL") -ne '1'){throw 'unexpected revocation'}
Write-Output 'PASS concurrent grant rejects stale revocation'
