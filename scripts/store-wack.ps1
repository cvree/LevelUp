# Runs Microsoft's Windows App Certification Kit (WACK) on the Store package, the same checks Partner Center runs
# during certification, so a failure shows up in CI instead of days later in a rejection email.
# Prints each test with its result, writes the full report to release/wack-report.xml, and fails when certification
# would: overall FAIL or a required test failing. Optional checks (e.g. Blocked executables, which flags reg.exe that
# game detection reads the registry with) become warnings.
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
$blocking = @()
foreach ($t in $x.SelectNodes('//TEST')) {
  $name = $t.NAME
  $result = ($t.SelectSingleNode('RESULT')).InnerText.Trim()
  # Some tests are optional for desktop (full-trust) apps: WACK reports them but they don't fail certification.
  $optionalNode = $t.SelectSingleNode('OPTIONAL')
  $optional = ($t.OPTIONAL -eq 'TRUE') -or ($optionalNode -and $optionalNode.InnerText.Trim() -eq 'TRUE')
  Write-Host ("{0,-8} {1}{2}" -f $result, $name, $(if ($optional) { ' (optional)' } else { '' }))
  if ($result -eq 'FAIL') {
    foreach ($m in $t.SelectNodes('.//MESSAGE')) {
      $text = if ($m.TEXT) { $m.TEXT } else { $m.InnerText.Trim() }
      if ($text) { Write-Host "         $text" }
    }
    if ($optional) { Write-Host "::warning::WACK optional check '$name' flagged something (doesn't block certification)." }
    else { $blocking += $name }
  }
}
Write-Host "WACK overall: $overall"
# Partner Center goes by the overall result; a non-optional FAIL always makes it FAIL too.
if ($overall -ne 'PASS' -or $blocking.Count -gt 0) { throw "WACK failed: overall $overall; $($blocking -join ', ')" }
