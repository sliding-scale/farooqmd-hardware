$ErrorActionPreference = "Continue"
$root = Split-Path $PSScriptRoot -Parent
$dashboard = Join-Path $root "dashboard"
$local = Join-Path $root "local"
$dist = Join-Path $dashboard "dist"
$url = "http://127.0.0.1:4173"
$logDir = Join-Path $PSScriptRoot "logs"

function Write-Log([string]$message) {
  if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir | Out-Null
  }
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $message
  Add-Content -Path (Join-Path $logDir "start-shop.log") -Value $line
}

function Show-Notice([string]$message, [int]$seconds = 0, [int]$icon = 48) {
  $shell = New-Object -ComObject WScript.Shell
  $shell.Popup($message, $seconds, "FarooqMD Hardware", $icon) | Out-Null
}

function Test-Listening([int]$port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $client.Connect("127.0.0.1", $port)
    return $true
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Wait-Listening([int]$port, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Listening $port) {
      return $true
    }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Start-Hidden([string]$workingDirectory, [string]$command, [string]$logName) {
  $log = Join-Path $logDir $logName
  Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "$command >> `"$log`" 2>&1" `
    -WorkingDirectory $workingDirectory `
    -WindowStyle Hidden
}

if ((Test-Listening 4173) -and (Test-Listening 4180)) {
  Write-Log "Already running. Opening the browser."
  Start-Process $url
  exit 0
}

if (-not (Get-Command npx -ErrorAction SilentlyContinue)) {
  Write-Log "npx was not found on PATH."
  Show-Notice "Node.js is not available in this shortcut. Install Node.js, then double-click FarooqMD Hardware again."
  exit 1
}

if (-not (Test-Path $dist)) {
  Write-Log "dashboard/dist is missing. Running npm run build."
  Show-Notice "Building the dashboard. This can take a minute." 2 64
  if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir | Out-Null
  }
  $buildLog = Join-Path $logDir "build.log"
  $build = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm run build >> `"$buildLog`" 2>&1" `
    -WorkingDirectory $dashboard `
    -WindowStyle Hidden `
    -PassThru `
    -Wait
  if ($build.ExitCode -ne 0 -or -not (Test-Path $dist)) {
    Write-Log "Build failed with exit code $($build.ExitCode)."
    Show-Notice "The dashboard build failed. See scripts\logs\build.log."
    exit 1
  }
  Write-Log "Build finished."
}

if (-not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir | Out-Null
}

$localModules = Join-Path $local "node_modules"
if (-not (Test-Path $localModules)) {
  Write-Log "Installing the local database."
  $installLog = Join-Path $logDir "database-install.log"
  $install = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm install >> `"$installLog`" 2>&1" `
    -WorkingDirectory $local `
    -WindowStyle Hidden `
    -PassThru `
    -Wait
  if ($install.ExitCode -ne 0) {
    Write-Log "Local database install failed with exit code $($install.ExitCode)."
    Show-Notice "The shop database could not be installed. See scripts\logs\database-install.log."
    exit 1
  }
}

if (-not (Test-Listening 4180)) {
  Write-Log "Starting the shop database."
  Start-Hidden $root "node local\server.mjs" "database.log"
}

if (-not (Test-Listening 4173)) {
  Write-Log "Starting the dashboard."
  Start-Hidden $dashboard "npx vite preview --host 127.0.0.1 --port 4173 --strictPort" "preview.log"
}

$dashboardReady = Wait-Listening 4173 90
$databaseReady = Wait-Listening 4180 90

if ($dashboardReady) {
  Write-Log "Opening $url. Database listening: $databaseReady"
  Start-Process $url
  if (-not $databaseReady) {
    Show-Notice "The page opened, but the shop database did not start. See scripts\logs\database.log."
  }
  exit 0
}

Write-Log "Dashboard did not start within 90 seconds."
Show-Notice "FarooqMD Hardware did not start. See scripts\logs\start-shop.log."
exit 1
