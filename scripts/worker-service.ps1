# Runs the capture worker in the background as a per-user Windows scheduled task,
# "Lickka Worker": it starts when you log in, runs hidden and restarts if it crashes.
#
#   pnpm service:install     set it up (starts at login) and start it now
#   pnpm service:start       start it
#   pnpm service:stop        finish the current job, then stop (add -- -Force to stop at once)
#   pnpm service:status      is it running, and the last lines of its log
#   pnpm service:uninstall   stop it and remove it
#
# Its log is logs\worker.log. It needs no admin rights.
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet("install", "uninstall", "start", "stop", "status")]
  [string]$Action,
  [switch]$Force
)
$ErrorActionPreference = "Stop"
$TaskName = "Lickka Worker"
$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $root "logs"
$runner = Join-Path $PSScriptRoot "worker-runner.ps1"
$pidFile = Join-Path $logs "worker.pid"
$stopFile = Join-Path $logs "worker.stop"

function Get-RunnerProcess {
  if (-not (Test-Path $pidFile)) { return $null }
  $id = [int](Get-Content $pidFile -Raw).Trim()
  Get-Process -Id $id -ErrorAction SilentlyContinue
}

function Get-WorkerTree($runnerPid) {
  # The node worker (and its browsers) are children of the runner.
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$runnerPid" -ErrorAction SilentlyContinue
}

function Start-Worker {
  if (Get-RunnerProcess) { Write-Host "Already running."; return }
  Start-ScheduledTask -TaskName $TaskName
  for ($i = 0; $i -lt 20 -and -not (Get-RunnerProcess); $i++) { Start-Sleep -Milliseconds 500 }
  if (Get-RunnerProcess) { Write-Host "Started. Log: $logs\worker.log" } else { Write-Host "Asked Windows to start it; check: pnpm service:status" }
}

function Stop-Worker {
  $r = Get-RunnerProcess
  if (-not $r) { Write-Host "Not running."; return }
  if (-not $Force) {
    New-Item -ItemType File -Force $stopFile | Out-Null
    Write-Host "Stopping: the worker finishes the job it is on first (a website recording can take a few minutes)..."
    for ($i = 0; $i -lt 60 -and (Get-RunnerProcess); $i++) { Start-Sleep -Seconds 2 }
    if (-not (Get-RunnerProcess)) { Write-Host "Stopped."; return }
    Write-Host "Still finishing a job; it will stop by itself when done. To stop at once: pnpm service:stop -- -Force"
    return
  }
  # Immediate stop: end the runner and everything under it. An interrupted job is retried
  # automatically after 30 minutes.
  & taskkill.exe /PID $r.Id /T /F | Out-Null
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Remove-Item $pidFile, $stopFile -Force -ErrorAction SilentlyContinue
  Write-Host "Stopped (forced). Any interrupted job is retried after 30 minutes."
}

switch ($Action) {
  "install" {
    New-Item -ItemType Directory -Force $logs | Out-Null
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $taskAction = New-ScheduledTaskAction -Execute "powershell.exe" `
      -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`"" `
      -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
      -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $trigger -Settings $settings `
      -Principal $principal -Description "Lickka capture worker: captures and records websites added to the library. Log: $logs\worker.log" -Force | Out-Null
    Write-Host "Installed '$TaskName': it starts when you log in."
    Start-Worker
  }
  "uninstall" {
    $Force = $true
    Stop-Worker
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Removed '$TaskName'."
  }
  "start" { Start-Worker }
  "stop" { Stop-Worker }
  "status" {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $task) { Write-Host "Not installed. Run: pnpm service:install"; return }
    $r = Get-RunnerProcess
    if ($r) {
      $since = $r.StartTime.ToString("yyyy-MM-dd HH:mm")
      Write-Host "Running since $since (starts at login)."
    } else { Write-Host "Installed but stopped. Start it with: pnpm service:start" }
    $log = Join-Path $logs "worker.log"
    if (Test-Path $log) { Write-Host "`nLast lines of $log`:"; Get-Content $log -Tail 12 }
  }
}
