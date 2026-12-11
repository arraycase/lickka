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
    $p = Start-Process -FilePath "node" -ArgumentList "`"$tsx`" src/cli.ts worker" -WorkingDirectory $root `
      -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $logs "worker.out.tmp") -RedirectStandardError (Join-Path $logs "worker.err.tmp")
    $null = $p.Handle   # without this, ExitCode is empty once the process ends
    # Copy the worker's output into the log as it comes.
    $outPos = 0; $errPos = 0
    while (-not $p.HasExited) {
      Start-Sleep -Seconds 2
      foreach ($pair in @(@("worker.out.tmp", [ref]$outPos), @("worker.err.tmp", [ref]$errPos))) {
        $f = Join-Path $logs $pair[0]
        if (Test-Path $f) {
          $lines = @(Get-Content $f -Encoding utf8 -ErrorAction SilentlyContinue)
          if ($lines.Count -gt $pair[1].Value) {
            Add-Content -Path $log -Value $lines[$pair[1].Value..($lines.Count - 1)] -Encoding utf8
            $pair[1].Value = $lines.Count
          }
        }
      }
    }
    foreach ($pair in @(@("worker.out.tmp", $outPos), @("worker.err.tmp", $errPos))) {
      $f = Join-Path $logs $pair[0]
      $lines = @(Get-Content $f -Encoding utf8 -ErrorAction SilentlyContinue)
      if ($lines.Count -gt $pair[1]) { Add-Content -Path $log -Value $lines[$pair[1]..($lines.Count - 1)] -Encoding utf8 }
    }
    Write-Log "worker exited with code $($p.ExitCode)"
    if ($p.ExitCode -eq 0 -or (Test-Path $stopFile)) { break }   # stopped on purpose
    Write-Log "restarting in 15 seconds"
    Start-Sleep -Seconds 15
  }
} finally {
  Remove-Item $pidFile, $stopFile -Force -ErrorAction SilentlyContinue
  Write-Log "service stopped"
}
