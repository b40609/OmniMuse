[CmdletBinding()]
param(
  [ValidateSet('ensure', 'start-paperclip')]
  [string]$Mode = 'ensure',
  [string]$EnvFile = (Join-Path $env:LOCALAPPDATA 'OmniMuse\resident\env.ps1'),
  [string]$ServiceFlags = '--serve,--tunnel,--allow-cleanup',
  [string]$WakeScript = '/var/lib/omnimuse/resident-wake.sh',
  [string]$WakeLockFile = '/var/lib/omnimuse/wake/watch.lock',
  [string]$WslUser = 'omnimuse',
  [int]$WaitTimeoutSec = 90,
  [string]$LogFile = '',
  [switch]$DryRun,
  [switch]$Json,
  [switch]$SkipWake
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-Sha256Prefix([string]$Text, [int]$Len = 16) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text.ToLowerInvariant())
    $hash = $sha.ComputeHash($bytes)
    return ([System.BitConverter]::ToString($hash).Replace('-', '').ToLowerInvariant()).Substring(0, $Len)
  } finally {
    $sha.Dispose()
  }
}

function Write-AutostartLog([string]$Path, [hashtable]$Record) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $dir = Split-Path -Parent $Path
  if ($dir -and -not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  if (Test-Path -LiteralPath $Path) {
    $info = Get-Item -LiteralPath $Path
    if ($info.Length -gt 1MB) {
      $rotated = "$Path.1"
      Move-Item -LiteralPath $Path -Destination $rotated -Force
    }
  }
  $line = ($Record | ConvertTo-Json -Depth 6 -Compress)
  Add-Content -LiteralPath $Path -Value $line -Encoding utf8
}

function Emit-Result([hashtable]$Result, [string]$ResolvedLog, [bool]$ShouldLog, [int]$ExitCode) {
  if ($ShouldLog -and -not [string]::IsNullOrWhiteSpace($ResolvedLog)) {
    try { Write-AutostartLog -Path $ResolvedLog -Record $Result } catch { }
  }
  if ($Json) {
    Write-Output ($Result | ConvertTo-Json -Depth 6 -Compress)
  } else {
    Write-Output ($Result | ConvertTo-Json -Depth 6)
  }
  exit $ExitCode
}

function Invoke-DetachedHidden([string]$CommandLine) {
  $startup = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -Property @{ ShowWindow = [uint16]0 } -ClientOnly
  $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
    CommandLine = $CommandLine
    ProcessStartupInformation = $startup
  }
  if ($res.ReturnValue -ne 0) {
    throw "Win32_Process.Create failed with ReturnValue=$($res.ReturnValue)"
  }
  return [int]$res.ProcessId
}

function Quote-Arg([string]$Value) {
  if ($Value -match '[\s"]') {
    return '"' + ($Value -replace '"', '\"') + '"'
  }
  return $Value
}

function Get-PaperclipStatus([string]$NodeExe, [string]$CliPath) {
  $out = & $NodeExe $CliPath status 2>$null
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($out -join ''))) {
    return $null
  }
  try {
    return (($out -join "`n") | ConvertFrom-Json)
  } catch {
    return $null
  }
}

function Test-WslReady() {
  & wsl.exe -e true 2>$null | Out-Null
  return ($LASTEXITCODE -eq 0)
}

function Get-WakePids([string]$User) {
  $out = & wsl.exe -e /sbin/runuser -u $User -- sh -lc "pgrep -u $User -f 'cli\.mjs watch --approved-wake' || true" 2>$null
  if ($LASTEXITCODE -ne 0) { return @() }
  $pids = @()
  foreach ($line in @($out)) {
    $trimmed = "$line".Trim()
    if ($trimmed -match '^\d+$') { $pids += [int]$trimmed }
  }
  return $pids
}

function Test-WakeLockHeld([string]$User, [string]$LockPath) {
  if ($LockPath -notmatch '^/[a-zA-Z0-9_./-]+$' -or $LockPath.Contains('..')) {
    throw 'Invalid WakeLockFile path'
  }
  & wsl.exe -e /sbin/runuser -u $User -- /usr/bin/flock -n $LockPath true 2>$null | Out-Null
  return ($LASTEXITCODE -ne 0)
}

# Validate paths before any side effects
if ([string]::IsNullOrWhiteSpace($EnvFile) -or -not [System.IO.Path]::IsPathRooted($EnvFile)) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'absolute-env-file-required'
  } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
}

if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'env-file-not-found'
  } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
}

if ($WslUser -notmatch '^[a-z_][a-z0-9_-]*$' -or $WslUser -eq 'root') {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'invalid-wsl-user'
  } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
}

if ($WakeScript -notmatch '^/[a-zA-Z0-9_./-]+$' -or $WakeScript.Contains('..')) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'invalid-wake-script'
  } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
}

$parsedFlags = @($ServiceFlags -split '[,\s]+' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
foreach ($f in $parsedFlags) {
  if ($f -notin @('--serve', '--tunnel', '--allow-cleanup', '--native-only')) {
    Emit-Result -Result @{
      at = [DateTimeOffset]::UtcNow.ToString('o')
      ok = $false
      mode = $Mode
      dryRun = [bool]$DryRun
      error = 'invalid-service-flag'
    } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
  }
}

# Load resident env (never echo env values)
$release = $null
. $EnvFile

$nativeOnly = ($parsedFlags -contains '--native-only') -or ($env:OMNIMUSE_NATIVE_ONLY -eq '1')
if ($nativeOnly -and ($parsedFlags -notcontains '--native-only')) {
  $parsedFlags += '--native-only'
}

$resolvedHome = $env:OMNIMUSE_HOME
if ([string]::IsNullOrWhiteSpace($resolvedHome) -or -not [System.IO.Path]::IsPathRooted($resolvedHome)) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'missing-omnimuse-home'
  } -ResolvedLog $LogFile -ShouldLog $false -ExitCode 2
}

$resolvedLog = if (-not [string]::IsNullOrWhiteSpace($LogFile)) {
  $LogFile
} else {
  Join-Path $resolvedHome 'autostart.jsonl'
}
$shouldLog = (-not $DryRun) -or (-not [string]::IsNullOrWhiteSpace($LogFile))

$cliPath = if (-not [string]::IsNullOrWhiteSpace($release)) {
  Join-Path $release '07-paperclip\service\cli.mjs'
} else {
  ''
}
if ([string]::IsNullOrWhiteSpace($cliPath) -or -not (Test-Path -LiteralPath $cliPath -PathType Leaf)) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'service-cli-not-found'
  } -ResolvedLog $resolvedLog -ShouldLog $shouldLog -ExitCode 2
}

$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $false
    mode = $Mode
    dryRun = [bool]$DryRun
    error = 'node-not-found'
  } -ResolvedLog $resolvedLog -ShouldLog $shouldLog -ExitCode 2
}
$nodeExe = $nodeCmd.Source

if ($Mode -eq 'start-paperclip') {
  # Detached helper invoked via Win32_Process.Create so node supervisor escapes Task Scheduler Job Object
  & $nodeExe $cliPath start @parsedFlags *> $null
  exit $LASTEXITCODE
}

# Re-entrancy guard via per-EnvFile named Mutex
$mutexName = 'Local\OmniMuse-Autostart-' + (Get-Sha256Prefix -Text $EnvFile -Len 16)
$createdNew = $false
$mutex = [System.Threading.Mutex]::new($false, $mutexName, [ref]$createdNew)
$hasLock = $false
try {
  try {
    $hasLock = $mutex.WaitOne(0)
  } catch [System.Threading.AbandonedMutexException] {
    $hasLock = $true
  }
  if (-not $hasLock) {
    Emit-Result -Result @{
      at = [DateTimeOffset]::UtcNow.ToString('o')
      ok = $true
      action = 'skipped-mutex'
      dryRun = [bool]$DryRun
    } -ResolvedLog $resolvedLog -ShouldLog $shouldLog -ExitCode 0
  }

  $paperclipResult = @{ action = 'unknown'; running = $false; ready = $false; pid = $null }
  $wakeResult = @{ action = 'skipped'; running = $false; pids = @() }

  # 1) Paperclip supervisor check / start
  $status = Get-PaperclipStatus -NodeExe $nodeExe -CliPath $cliPath
  # Supervisor runs at another privilege level: observable, but never start a second one.
  $accessDenied = $null -ne $status -and $null -ne $status.PSObject.Properties['accessDenied'] -and $status.accessDenied -eq $true
  if ($null -ne $status -and $status.running -eq $true -and $status.ready -eq $true) {
    $paperclipResult = @{
      action = 'already-ready'
      running = $true
      ready = $true
      pid = $status.pid
    }
  } elseif ($null -ne $status -and $status.running -eq $true) {
    $paperclipResult = @{
      action = 'running-not-ready'
      running = $true
      ready = $false
      pid = $status.pid
    }
    if ($status.PSObject.Properties['serveAlert']) {
      $paperclipResult.alert = $status.serveAlert
      # The interactive logon task is hidden. Show a bounded warning once per failed instance.
      if (-not $DryRun -and $status.serveAlert -eq 'serve-recovery-failed') {
        try {
          $last = Get-Content -LiteralPath $resolvedLog -Tail 1 -ErrorAction Ignore | ConvertFrom-Json
          if (!$last -or !$last.PSObject.Properties['paperclip'] -or !$last.paperclip -or
              !$last.paperclip.PSObject.Properties['pid'] -or $last.paperclip.pid -ne $status.pid -or
              !$last.paperclip.PSObject.Properties['alert'] -or $last.paperclip.alert -ne $status.serveAlert) {
            $null = (New-Object -ComObject WScript.Shell).Popup('OmniMuse 無法恢復私網入口，已停止重試。請檢查 Tailscale Serve 18545。', 15, 'OmniMuse', 48)
          }
        } catch { } # The alert remains in the scheduled status log.
      }
    }
  } elseif ($DryRun) {
    $paperclipResult = @{
      action = 'would-start'
      running = $false
      ready = $false
      pid = $null
    }
  } else {
    if (-not $nativeOnly) {
      # Wait briefly for WSL at boot before starting legacy Paperclip
      $bootDeadline = [DateTimeOffset]::UtcNow.AddSeconds([Math]::Max(5, [Math]::Min($WaitTimeoutSec, 45)))
      while (-not (Test-WslReady) -and [DateTimeOffset]::UtcNow -lt $bootDeadline) {
        Start-Sleep -Seconds 2
      }
    }
    $pwshCmd = Get-Command pwsh.exe -ErrorAction SilentlyContinue
    $shellExe = if ($pwshCmd) { $pwshCmd.Source } else { (Get-Command powershell.exe).Source }
    $flagArg = ($parsedFlags -join ',')
    $cmdLine = "$(Quote-Arg $shellExe) -NoProfile -NonInteractive -WindowStyle Hidden -File $(Quote-Arg $PSCommandPath) -Mode start-paperclip -EnvFile $(Quote-Arg $EnvFile) -ServiceFlags $(Quote-Arg $flagArg)"
    $launcherPid = Invoke-DetachedHidden -CommandLine $cmdLine

    $deadline = [DateTimeOffset]::UtcNow.AddSeconds([Math]::Max(15, $WaitTimeoutSec))
    $latest = $null
    while ([DateTimeOffset]::UtcNow -lt $deadline) {
      Start-Sleep -Seconds 2
      $latest = Get-PaperclipStatus -NodeExe $nodeExe -CliPath $cliPath
      if ($null -ne $latest -and $latest.running -eq $true -and $latest.ready -eq $true) {
        break
      }
    }
    if ($null -ne $latest -and $latest.running -eq $true -and $latest.ready -eq $true) {
      $paperclipResult = @{
        action = 'started'
        running = $true
        ready = $true
        pid = $latest.pid
        launcherPid = $launcherPid
      }
    } else {
      $paperclipResult = @{
        action = 'start-timeout'
        running = [bool]($null -ne $latest -and $latest.running -eq $true)
        ready = $false
        pid = if ($null -ne $latest) { $latest.pid } else { $null }
        launcherPid = $launcherPid
      }
    }
  }

  if ($accessDenied) {
    $paperclipResult.accessDenied = $true
    # ready only covers what loopback can show. Record the rest so a silent Serve failure is traceable.
    if ($null -ne $status.PSObject.Properties['unverified']) { $paperclipResult.unverified = @($status.unverified) }
  }

  # 2) WSL resident-wake.sh watch check / start (retired in native-only mode)
  if ($nativeOnly) {
    $wakeResult = @{ action = 'skipped-native-only'; running = $false; pids = @() }
  } elseif ($SkipWake) {
    $wakeResult = @{ action = 'skipped-by-flag'; running = $false; pids = @() }
  } elseif (-not $paperclipResult.ready) {
    $wakeResult = @{ action = 'skipped-paperclip-not-ready'; running = $false; pids = @() }
  } else {
    $existingPids = @(Get-WakePids -User $WslUser)
    $lockHeld = $false
    if ($existingPids.Count -eq 0) {
      try { $lockHeld = Test-WakeLockHeld -User $WslUser -LockPath $WakeLockFile } catch { $lockHeld = $false }
    }
    if ($existingPids.Count -gt 0 -or $lockHeld) {
      $wakeResult = @{
        action = 'already-running'
        running = $true
        pids = $existingPids
        lockHeld = $lockHeld
      }
    } elseif ($DryRun) {
      $wakeResult = @{
        action = 'would-start'
        running = $false
        pids = @()
      }
    } else {
      $wslExe = (Get-Command wsl.exe).Source
      $wakeCmd = "$(Quote-Arg $wslExe) -e /sbin/runuser -u $WslUser -- /usr/bin/flock -n $WakeLockFile $WakeScript watch"
      $winHostPid = Invoke-DetachedHidden -CommandLine $wakeCmd
      $wakeDeadline = [DateTimeOffset]::UtcNow.AddSeconds(15)
      $afterPids = @()
      while ([DateTimeOffset]::UtcNow -lt $wakeDeadline) {
        Start-Sleep -Seconds 1
        $afterPids = @(Get-WakePids -User $WslUser)
        if ($afterPids.Count -gt 0) { break }
      }
      $wakeResult = @{
        action = if ($afterPids.Count -gt 0) { 'started' } else { 'start-unconfirmed' }
        running = ($afterPids.Count -gt 0)
        pids = $afterPids
        winHostPid = $winHostPid
      }
    }
  }

  $overallOk = (
    ($paperclipResult.action -in @('already-ready', 'started', 'would-start')) -and
    ($wakeResult.action -in @('already-running', 'started', 'would-start', 'skipped-by-flag', 'skipped-native-only'))
  )
  $exitCode = if ($overallOk) { 0 } else { 1 }
  Emit-Result -Result @{
    at = [DateTimeOffset]::UtcNow.ToString('o')
    ok = $overallOk
    dryRun = [bool]$DryRun
    paperclip = $paperclipResult
    wake = $wakeResult
  } -ResolvedLog $resolvedLog -ShouldLog $shouldLog -ExitCode $exitCode
} finally {
  if ($hasLock) {
    try { $mutex.ReleaseMutex() } catch { }
  }
  $mutex.Dispose()
}
