$ErrorActionPreference='Stop'
# After direct_block_v1.sql, disposable local PG17 only. Use caller's local PG environment.
if($env:PGDATABASE -ne 'test_dm_block' -or $env:PGHOST -ne '127.0.0.1'){throw 'local fixture required'}
$first=@'
BEGIN;
SET LOCAL test.actor='00000000-0000-0000-0000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_direct_block_v1(u(1),u(10),true,2);
SELECT pg_sleep(4);
COMMIT;
'@
$second=@'
SET ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000002';
DO $$ BEGIN
 BEGIN INSERT INTO direct_messages(chat_id,sender_id) VALUES(u(10),u(2)); RAISE EXCEPTION 'send after block'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
'@
function Start-BlockFixtureClient([string]$name,[string]$sql) {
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
function Wait-BlockFixtureState([string]$where) {
 for($i=0;$i -lt 45;$i++){
  if((psql.exe -XAtq -c "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND $where)") -eq 't'){return}
  Start-Sleep -Milliseconds 20
 }
 throw 'expected overlapping sessions'
}
$writer=Start-BlockFixtureClient 'dm_block_first' $first
Wait-BlockFixtureState "application_name='dm_block_first' AND wait_event='PgSleep'"
$retry=Start-BlockFixtureClient 'dm_block_second' $second
Wait-BlockFixtureState "application_name='dm_block_second' AND wait_event_type='Lock'"
foreach($client in @($writer,$retry)){
 if(!$client.WaitForExit(10000) -or $client.ExitCode -ne 0){throw 'client error'}
}
if((psql.exe -XAtq -c "SELECT count(*) FROM direct_messages WHERE chat_id=u(10)") -ne '2'){throw 'send escaped block'}
Write-Output 'PASS waiting send refused after block commit'
