# Runs the capture worker and restarts it if it crashes. Started hidden by the
# "Lickka Worker" scheduled task (see worker-service.ps1); not meant to be run by hand.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $root "logs"
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs "worker.log"
$stopFile = Join-Path $logs "worker.stop"
$pidFile = Join-Path $logs "worker.pid"
$tsx = Join-Path $root "node_modules\tsx\dist\cli.mjs"

Set-Location $root
Set-Content -Path $pidFile -Value $PID -Encoding ascii
Remove-Item $stopFile -Force -ErrorAction SilentlyContinue
$env:WORKER_STOP_FILE = $stopFile

function Write-Log($msg) {
  Add-Content -Path $log -Value ("[{0}] [service] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg) -Encoding utf8
}

try {
  while ($true) {
    # Keep the log under ~10 MB: the previous one is kept as worker.old.log.
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 10MB) {
      Move-Item $log (Join-Path $logs "worker.old.log") -Force
    }
    # Pick up PATH changes (e.g. ffmpeg installed after the service started).
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
    Write-Log "starting worker"
    # The worker appends its output straight to the log (cmd does the redirect).
    $p = Start-Process -FilePath "cmd.exe" -ArgumentList "/d /c node `"$tsx`" src/cli.ts worker >> `"$log`" 2>&1" `
      -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $null = $p.Handle   # without this, ExitCode is empty once the process ends
    $p.WaitForExit()
    Write-Log "worker exited with code $($p.ExitCode)"
    if ($p.ExitCode -eq 0 -or (Test-Path $stopFile)) { break }   # stopped on purpose
    Write-Log "restarting in 15 seconds"
    Start-Sleep -Seconds 15
  }
} finally {
  Remove-Item $pidFile, $stopFile -Force -ErrorAction SilentlyContinue
  Write-Log "service stopped"
}
