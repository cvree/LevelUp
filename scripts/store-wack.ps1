# Runs Microsoft's Windows App Certification Kit (WACK) on the Store package, the same checks Partner Center runs
# during certification, so a failure shows up in CI instead of days later in a rejection email.
# Prints each test with its result, writes the full report to release/wack-report.xml, and fails on any FAIL.
param([Parameter(Mandatory = $true)][string]$Package)
$ErrorActionPreference = 'Stop'

$appcert = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\App Certification Kit\appcert.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $appcert) { Write-Host '::warning::Windows App Certification Kit is not installed on this runner; skipped.'; exit 0 }
$report = Join-Path (Resolve-Path 'release') 'wack-report.xml'
Remove-Item $report -ErrorAction SilentlyContinue
& $appcert.FullName reset | Out-Null
& $appcert.FullName test -appxpackagepath (Resolve-Path $Package) -reportoutputpath $report
if (-not (Test-Path $report)) { throw 'WACK wrote no report.' }

[xml]$x = Get-Content $report
$overall = $x.REPORT.OVERALL_RESULT
$failed = @()
foreach ($t in $x.SelectNodes('//TEST')) {
  $name = $t.NAME
  $result = $t.RESULT.'#cdata-section'
  if (-not $result) { $result = $t.RESULT.InnerText }
  Write-Host ("{0,-8} {1}" -f $result, $name)
  if ($result -eq 'FAIL') {
    $failed += $name
    foreach ($m in $t.SelectNodes('.//MESSAGE')) { Write-Host "         $($m.TEXT.'#cdata-section')$($m.InnerText)" }
  }
}
Write-Host "WACK overall: $overall"
if ($failed.Count -gt 0 -or $overall -eq 'FAIL') { throw "WACK failed: $($failed -join ', ')" }
