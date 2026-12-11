# Installs the HRM biometric connector as an automatic background task on THIS PC.
#  - Starts by itself when the PC turns on (no login, no black window, nobody runs anything).
#  - Checks every 5 minutes and restarts it if it ever stopped.
#  - Writes a log to connector\connector.log
# Run ONCE, as Administrator, from the connector folder:
#   powershell -ExecutionPolicy Bypass -File .\install-connector-autostart.ps1
# To remove it later:
#   powershell -ExecutionPolicy Bypass -File .\install-connector-autostart.ps1 -Uninstall
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$TaskName = 'HRM Biometric Connector'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host 'Please run PowerShell as Administrator (right-click > Run as administrator).' -ForegroundColor Red; exit 1 }

if ($Uninstall) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*index.cjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Write-Host "Removed '$TaskName'. The connector no longer starts automatically." -ForegroundColor Green
  exit 0
}

$dir = $PSScriptRoot
if (-not (Test-Path (Join-Path $dir 'index.cjs'))) { Write-Host "index.cjs not found in $dir. Put this script in the connector folder." -ForegroundColor Red; exit 1 }
if (-not (Test-Path (Join-Path $dir 'config.prod.json'))) { Write-Host "config.prod.json not found in $dir." -ForegroundColor Red; exit 1 }
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Host 'Node.js was not found. Install it from https://nodejs.org (LTS), then run this again.' -ForegroundColor Red; exit 1 }

# Stop any connector already running (e.g. an open black window), so only one talks to the device.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*index.cjs*' } | ForEach-Object {
  Write-Host "Stopping the connector that is already running (process $($_.ProcessId))..."
  Stop-Process -Id $_.ProcessId -Force
}

$log = Join-Path $dir 'connector.log'
$cmdArgs = "/c cd /d `"$dir`" && set HRM_CONFIG=config.prod.json&& `"$node`" index.cjs >> `"$log`" 2>&1"
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $cmdArgs -WorkingDirectory $dir
$atStartup = New-ScheduledTaskTrigger -AtStartup
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($atStartup, $watchdog) -Settings $settings -Principal $principal `
  -Description 'Sends biometric punches to the HRM automatically. Installed from the HRM connector folder.' | Out-Null
Start-ScheduledTask -TaskName $TaskName

# Keep the PC awake while plugged in, otherwise syncing pauses when it sleeps.
powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null

Start-Sleep -Seconds 8
Write-Host ''
Write-Host "Installed '$TaskName'. It now runs in the background and starts by itself when this PC turns on." -ForegroundColor Green
Write-Host "Log file: $log"
if (Test-Path $log) { Write-Host '--- last lines of the log ---'; Get-Content $log -Tail 8 }
