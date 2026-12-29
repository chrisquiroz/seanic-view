<#
.SYNOPSIS
  Starts Seanic View in production mode on Windows (safe for paths containing spaces).

.PARAMETER KeepAlive
  Automatically restarts the server after 5 seconds if it exits unexpectedly,
  appending clean UTF-8 stdout/stderr to data\server.log (ideal for Windows Task Scheduler 24/7 runs).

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
if (-not $env:NODE_OPTIONS) {
  $env:NODE_OPTIONS = '--max-old-space-size=4096'
} elseif ($env:NODE_OPTIONS -notmatch '--max-old-space-size=') {
  $env:NODE_OPTIONS = "$($env:NODE_OPTIONS) --max-old-space-size=4096"
}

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
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Append-Utf8LogLine {
  param([string]$Text)
  try {
    [System.IO.File]::AppendAllText($LogFile, "$Text`r`n", $Utf8NoBom)
  } catch {
    # Never terminate the supervisor loop if log file is momentarily contended
  }
}

if ($KeepAlive) {
  $env:SEANIC_STDIO_LOGGED = '1'
  Write-Host "[seanic-view] Starting in 24/7 KeepAlive mode on port $($env:PORT) (NODE_OPTIONS=$($env:NODE_OPTIONS)). Logs: $LogFile" -ForegroundColor Green
  while ($true) {
    $Stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Append-Utf8LogLine "[$Stamp] Starting Seanic View (NODE_OPTIONS=$($env:NODE_OPTIONS))..."

    $PrevErrPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      & node $ApiEntry 2>&1 | ForEach-Object {
        Append-Utf8LogLine ("$_")
      }
      $Code = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $PrevErrPref
    }

    $Stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Append-Utf8LogLine "[$Stamp] Server exited with code $Code. Restarting in 5s..."
    Start-Sleep -Seconds 5
  }
} else {
  Write-Host "[seanic-view] Starting on http://localhost:$($env:PORT) (NODE_OPTIONS=$($env:NODE_OPTIONS), Ctrl+C to stop)..." -ForegroundColor Green
  & node $ApiEntry
  exit $LASTEXITCODE
}
