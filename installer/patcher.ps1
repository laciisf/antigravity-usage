param(
  [ValidateSet('Install', 'Uninstall')]
  [string]$Action = 'Install',
  [string]$InstallDir = '',
  [switch]$DryRun,
  [switch]$NoClosePrompt
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-AntigravityDir {
  param([string]$ExplicitDir)
  if ($ExplicitDir -and (Test-Path (Join-Path $ExplicitDir 'Antigravity.exe'))) {
    return (Resolve-Path $ExplicitDir).Path
  }
  $proc = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc -and $proc.Path -and (Test-Path $proc.Path)) {
    return Split-Path -Parent $proc.Path
  }
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\antigravity'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity'),
    (Join-Path $env:ProgramFiles 'Antigravity'),
    (Join-Path $env:ProgramFiles 'Google\Antigravity')
  )
  foreach ($c in $candidates) {
    if (Test-Path (Join-Path $c 'Antigravity.exe')) {
      return $c
    }
  }
  return $null
}

function Stop-AntigravityIfRunning {
  $procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
  if (-not $procs) { return }
  if ($DryRun) {
    Write-Host '[DryRun] Antigravity is running (skipped closing in DryRun mode).' -ForegroundColor Yellow
    return
  }
  if (-not $NoClosePrompt) {
    Write-Host 'Antigravity is currently running and must be closed before patching.' -ForegroundColor Yellow
    $ans = Read-Host 'Close Antigravity now? (Y/n)'
    if ($ans -and $ans.Trim().ToLower() -eq 'n') {
      throw 'Cancelled: please close Antigravity and run the installer again.'
    }
  }
  Write-Host 'Closing Antigravity...' -ForegroundColor Cyan
  $procs | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

$appDir = Find-AntigravityDir -ExplicitDir $InstallDir
if (-not $appDir) {
  Write-Host 'Could not locate Google Antigravity installation directory.' -ForegroundColor Red
  Write-Host 'Usage: .\patcher.ps1 -Action Install -InstallDir "C:\path\to\antigravity"' -ForegroundColor Yellow
  exit 1
}

$resourcesDir = Join-Path $appDir 'resources'
$asarPath = Join-Path $resourcesDir 'app.asar'
$bakPath = Join-Path $resourcesDir 'app.asar.bak'
$destBundle = Join-Path $resourcesDir 'antigravity-usage.bundle.js'
$exePath = Join-Path $appDir 'Antigravity.exe'

if (-not (Test-Path $asarPath)) {
  Write-Host "Error: not found: $asarPath" -ForegroundColor Red
  exit 1
}

Write-Host "Antigravity directory: $appDir" -ForegroundColor Cyan

if ($Action -eq 'Uninstall') {
  Stop-AntigravityIfRunning
  if ($DryRun) {
    Write-Host "[DryRun] Restore $bakPath -> $asarPath and remove $destBundle" -ForegroundColor Yellow
    exit 0
  }
  if (Test-Path $bakPath) {
    Copy-Item -Path $bakPath -Destination $asarPath -Force
    Remove-Item -Path $bakPath -Force
    Write-Host 'Original app.asar restored from app.asar.bak.' -ForegroundColor Green
  } else {
    Write-Host 'Notice: app.asar.bak not found (may already be uninstalled).' -ForegroundColor Yellow
  }
  if (Test-Path $destBundle) {
    Remove-Item -Path $destBundle -Force
    Write-Host 'Removed antigravity-usage.bundle.js.' -ForegroundColor Green
  }
  Write-Host 'Uninstall complete!' -ForegroundColor Green
  exit 0
}

$srcBundle = Join-Path $ScriptDir 'antigravity-usage.bundle.js'
if (-not (Test-Path $srcBundle)) {
  $srcBundle = Join-Path (Split-Path -Parent $ScriptDir) 'dist\antigravity-usage.bundle.js'
}
$patchScript = Join-Path $ScriptDir 'patch-asar.js'

if (-not (Test-Path $srcBundle)) {
  Write-Host "Error: bundle not found: $srcBundle" -ForegroundColor Red
  exit 1
}
if (-not (Test-Path $patchScript)) {
  Write-Host "Error: patch script not found: $patchScript" -ForegroundColor Red
  exit 1
}

Stop-AntigravityIfRunning

$createdBak = $false
if (-not $DryRun) {
  if (-not (Test-Path $bakPath)) {
    Copy-Item -Path $asarPath -Destination $bakPath -Force
    $createdBak = $true
    Write-Host 'Original app.asar backed up to app.asar.bak.' -ForegroundColor Green
  } else {
    Write-Host 'Existing app.asar.bak preserved (not overwritten).' -ForegroundColor DarkGray
  }
}

$sourceAsar = if (Test-Path $bakPath) { $bakPath } else { $asarPath }
$patchArgs = @($patchScript, $sourceAsar, $asarPath)
if ($DryRun) { $patchArgs += '--dry-run' }

$prevRunAsNode = $env:ELECTRON_RUN_AS_NODE
$prevNoAsar = $env:ELECTRON_NO_ASAR
try {
  $env:ELECTRON_RUN_AS_NODE = '1'
  $env:ELECTRON_NO_ASAR = '1'
  $quotedArgs = ($patchArgs | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }) -join ' '
  $p = Start-Process -FilePath $exePath -ArgumentList $quotedArgs -Wait -PassThru -NoNewWindow
  if ($p.ExitCode -ne 0) {
    if ($createdBak -and (Test-Path $bakPath)) { Remove-Item -Path $bakPath -Force -ErrorAction SilentlyContinue }
    throw "ASAR patching failed (exit code: $($p.ExitCode))"
  }
} finally {
  $env:ELECTRON_RUN_AS_NODE = $prevRunAsNode
  $env:ELECTRON_NO_ASAR = $prevNoAsar
}

if (-not $DryRun) {
  Copy-Item -Path $srcBundle -Destination $destBundle -Force
  Write-Host 'Antigravity Usage Monitor installed successfully!' -ForegroundColor Green
  Write-Host 'Launch Antigravity, open View Usage, and click the blue More button.' -ForegroundColor Cyan
}
