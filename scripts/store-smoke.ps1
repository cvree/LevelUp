# CI smoke test for the Microsoft Store package: installs the unsigned test build, checks the manifest Windows
# registered (startup task, camera, no extra capabilities), starts LevelUp through its package identity the way the
# Start menu does, checks it keeps running from the package, then removes it.
param([Parameter(Mandatory = $true)][string]$Package)
$ErrorActionPreference = 'Stop'

Add-AppxPackage -Path $Package -AllowUnsigned
$pkg = Get-AppxPackage -Name 'LevelUp.CI'
if (-not $pkg) { throw 'The package did not install.' }
Write-Host "Installed $($pkg.PackageFullName)"
try {
  $m = (Get-AppxPackageManifest -Package $pkg.PackageFullName).Package
  $app = $m.Applications.Application
  if ($app.Id -ne 'LevelUp') { throw "Application Id is $($app.Id)" }
  $task = $app.Extensions.Extension | Where-Object { $_.Category -eq 'windows.startupTask' }
  if (-not $task) { throw 'No startup task: LevelUp would not start with Windows.' }
  if ($task.StartupTask.TaskId -ne 'LevelUpStartup' -or $task.StartupTask.Enabled -ne 'true') { throw 'Startup task is not LevelUpStartup/enabled.' }
  if ($task.Parameters -ne '--hidden') { throw "Startup task parameters are '$($task.Parameters)', expected --hidden." }
  $caps = @($m.Capabilities.ChildNodes | ForEach-Object { $_.Name }) | Sort-Object
  Write-Host "Capabilities: $($caps -join ', ')"
  if (($caps -join ',') -ne 'internetClient,runFullTrust,webcam') { throw 'Unexpected capabilities.' }

  Start-Process "shell:AppsFolder\$($pkg.PackageFamilyName)!LevelUp"
  Start-Sleep -Seconds 20
  $procs = @(Get-Process -Name 'LevelUp' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*\WindowsApps\*" })
  if ($procs.Count -eq 0) { throw 'LevelUp did not keep running from the package.' }
  Write-Host "Running from the package: $($procs[0].Path) ($($procs.Count) processes)"
} finally {
  Get-Process -Name 'LevelUp' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
  Remove-AppxPackage -Package $pkg.PackageFullName
}
