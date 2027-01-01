$ErrorActionPreference='Stop'
# After chat_reports_v1.sql, disposable local PG17 only. Use caller's local PG environment.
if($env:PGDATABASE -ne 'test_chat_reports' -or $env:PGHOST -ne '127.0.0.1'){throw 'local fixture required'}
$first=@'
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000001';
SELECT report_chat_message_v1(u(1),'dm',u(10),u(24),'privacy');
SELECT pg_sleep(4);
COMMIT;
'@
$second=@'
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000001';
SELECT report_chat_message_v1(u(1),'dm',u(10),u(24),'spam');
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
$writer=Start-ReportFixtureClient 'chat_report_first' $first
Wait-ReportFixtureState "application_name='chat_report_first' AND wait_event='PgSleep'"
$retry=Start-ReportFixtureClient 'chat_report_second' $second
Wait-ReportFixtureState "application_name='chat_report_second' AND wait_event_type='Lock'"
foreach($client in @($writer,$retry)){
 if(!$client.WaitForExit(10000) -or $client.ExitCode -ne 0){throw 'client error'}
}
if($writer.StandardOutput.ReadToEnd().Trim() -ne 'received' -or $retry.StandardOutput.ReadToEnd().Trim() -ne 'already_reported'){throw 'replay status'}
psql.exe -Xq -v ON_ERROR_STOP=1 -f "$PSScriptRoot/chat_reports_rollback_v1.sql"
if($LASTEXITCODE){throw 'rollback'}
