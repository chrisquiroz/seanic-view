<#
.SYNOPSIS
  Starts Seanic View in production mode on Windows (safe for paths containing spaces).

.PARAMETER KeepAlive
  Automatically restarts the server after 5 seconds if it exits unexpectedly,
  appending stdout/stderr to data\server.log (ideal for Windows Task Scheduler 24/7 runs).

.PARAMETER Port
  Optional port override (defaults to 3456 or $env:PORT).
#>
param(
  [switch]$KeepAlive,
  [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RepoRoot

$env:NODE_ENV = 'production'
if ($Port -gt 0) {
  $env:PORT = "$Port"
} elseif (-not $env:PORT) {
  $env:PORT = '3456'
}

$ApiEntry = Join-Path $RepoRoot 'apps\api\dist\index.js'
$WebIndex = Join-Path $RepoRoot 'apps\web\dist\index.html'

if (-not (Test-Path -LiteralPath $ApiEntry) -or -not (Test-Path -LiteralPath $WebIndex)) {
  Write-Host '[seanic-view] Production build missing — running npm run build...' -ForegroundColor Cyan
  & npm run build
  if ($LASTEXITCODE -ne 0) {
    Write-Error 'Build failed. Fix any errors above and try again.'
    exit $LASTEXITCODE
  }
}

$DataDir = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $RepoRoot 'data' }
if (-not (Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}
$LogFile = Join-Path $DataDir 'server.log'

if ($KeepAlive) {
  Write-Host "[seanic-view] Starting in 24/7 KeepAlive mode on port $($env:PORT). Logs: $LogFile" -ForegroundColor Green
  while ($true) {
    $Stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Add-Content -LiteralPath $LogFile -Value "[$Stamp] Starting Seanic View..."
    & node $ApiEntry *>> $LogFile
    $Code = $LASTEXITCODE
    $Stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Add-Content -LiteralPath $LogFile -Value "[$Stamp] Server exited with code $Code. Restarting in 5s..."
    Start-Sleep -Seconds 5
  }
} else {
  Write-Host "[seanic-view] Starting on http://localhost:$($env:PORT) (Ctrl+C to stop)..." -ForegroundColor Green
  & node $ApiEntry
  exit $LASTEXITCODE
}
