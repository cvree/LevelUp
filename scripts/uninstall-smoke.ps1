# CI smoke test for the installer: installs LevelUp, starts it (this also proves the built app passes its own integrity
# check), pretends the FPS lock has capped Overwatch, uninstalls, and checks the player's own frame rate is back.
param([Parameter(Mandatory = $true)][string]$Installer)
$ErrorActionPreference = 'Stop'

Start-Process (Resolve-Path $Installer) -ArgumentList '/S' -Wait
$key = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object { $_.DisplayName -like 'LevelUp*' } | Select-Object -First 1
if (-not $key) { throw 'LevelUp is not in the installed apps list.' }
$uninstaller = [regex]::Match($key.UninstallString, '"([^"]+)"').Groups[1].Value
$dir = Split-Path $uninstaller
Write-Host "Installed in $dir"

Get-Process LevelUp -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process (Join-Path $dir 'LevelUp.exe')
Start-Sleep -Seconds 15
if (-not (Get-Process LevelUp -ErrorAction SilentlyContinue)) { throw 'The installed app did not keep running.' }
Get-Process LevelUp | Stop-Process -Force
Start-Sleep -Seconds 2

$settings = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Overwatch\Settings'
New-Item -ItemType Directory -Force $settings | Out-Null
$ini = Join-Path $settings 'Settings_v0.ini'
Set-Content $ini "[Render.13]`r`nFrameRateCap = `"20`"`r`nFullScreenRefresh = `"144`""
$state = Join-Path $env:APPDATA 'LevelUp\overwatch-lock.json'
Set-Content $state '{"version":1,"original":240,"unlocked":false}'

# _?= keeps the uninstaller in place, so -Wait really waits for it.
Start-Process $uninstaller -ArgumentList '/S', "_?=$dir" -Wait
$after = Get-Content $ini -Raw
Write-Host $after
if ($after -notmatch 'FrameRateCap = "240"') { throw 'Uninstalling left Overwatch capped.' }
if ($after -notmatch 'FullScreenRefresh = "144"') { throw 'Uninstalling changed another setting.' }
if (Test-Path $state) { throw 'The saved limit is still there.' }
if (Test-Path (Join-Path $dir 'LevelUp.exe')) { throw 'LevelUp is still installed.' }
Write-Host 'Uninstalling gave Overwatch its own limit back.'
