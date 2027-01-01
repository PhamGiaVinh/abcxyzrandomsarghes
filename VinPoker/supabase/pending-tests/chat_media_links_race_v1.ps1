$ErrorActionPreference='Stop'
# Run after chat_media_links_v1.sql on a disposable local PostgreSQL instance.
if($env:PGDATABASE -ne 'test_media_links' -or $env:PGHOST -ne '127.0.0.1'){throw 'local fixture required'}
$start=[Diagnostics.ProcessStartInfo]::new('psql.exe','-XAtq -v ON_ERROR_STOP=1')
$start.UseShellExecute=$false
$start.CreateNoWindow=$true
$start.RedirectStandardInput=$true
$start.RedirectStandardOutput=$true
$writer=[Diagnostics.Process]::Start($start)
$reader=@'
SET ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000002';
SELECT count(*) FROM storage.objects WHERE name=path('dm',10,'pending.png');
'@
try {
 $writer.StandardInput.WriteLine(@'
BEGIN;
INSERT INTO direct_messages VALUES (u(10),u(1),'image','private-chat:v1:'||path('dm',10,'pending.png'));
SELECT 'ready';
'@)
 $line=$writer.StandardOutput.ReadLineAsync()
 if(!$line.Wait(6000) -or $line.Result -ne 'ready'){throw 'writer not ready'}
 foreach($attempt in 1..2){
  if(($reader | psql.exe -XAtq -v ON_ERROR_STOP=1) -ne '0' -or $LASTEXITCODE){throw 'uncommitted object visible'}
 }
 $writer.StandardInput.WriteLine('COMMIT;')
 $writer.StandardInput.Close()
 if(!$writer.WaitForExit(8000) -or $writer.ExitCode){throw 'commit failed'}
 if(($reader | psql.exe -XAtq -v ON_ERROR_STOP=1) -ne '1' -or $LASTEXITCODE){throw 'committed object missing'}
 Write-Output 'PASS two read attempts hidden until message commit'
} finally {
 if(!$writer.HasExited){$writer.StandardInput.Close();[void]$writer.WaitForExit(5000)}
 $writer.Dispose()
}
