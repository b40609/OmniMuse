[CmdletBinding()]
param(
  [ValidateSet('status', 'plan', 'install', 'uninstall')]
  [string]$Action = 'status',
  [string]$TaskName = 'OmniMuseAutostart',
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'OmniMuse\resident\autostart'),
  [string]$EnvFile = (Join-Path $env:LOCALAPPDATA 'OmniMuse\resident\env.ps1'),
  [int]$LogonDelaySec = 20,
  [int]$WatchdogMinutes = 5,
  [switch]$NoWatchdog,
  [switch]$Json
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($TaskName -notmatch '^OmniMuse[A-Za-z0-9_-]{0,40}$') {
  throw 'TaskName must start with OmniMuse and contain only alphanumeric, underscore, or hyphen.'
}
if ($LogonDelaySec -lt 0 -or $LogonDelaySec -gt 300) {
  throw 'LogonDelaySec must be between 0 and 300.'
}
if ($WatchdogMinutes -lt 1 -or $WatchdogMinutes -gt 60) {
  throw 'WatchdogMinutes must be between 1 and 60.'
}

$sourceScript = Join-Path $PSScriptRoot 'ensure-resident.ps1'
$deployedScript = Join-Path $InstallDir 'ensure-resident.ps1'
$pwshCmd = Get-Command pwsh.exe -ErrorAction SilentlyContinue
$shellExe = if ($pwshCmd) { $pwshCmd.Source } else { (Get-Command powershell.exe).Source }
$userId = "$env:USERDOMAIN\$env:USERNAME"
$taskArguments = "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$deployedScript`" -EnvFile `"$EnvFile`""

function Build-TaskDefinition() {
  $actionObj = New-ScheduledTaskAction -Execute $shellExe -Argument $taskArguments
  $triggers = @()
  $logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $userId
  if ($LogonDelaySec -gt 0) {
    $logonTrigger.Delay = "PT${LogonDelaySec}S"
  }
  $triggers += $logonTrigger
  if (-not $NoWatchdog) {
    $startAt = (Get-Date).AddMinutes(1)
    $repeatTrigger = New-ScheduledTaskTrigger -Once -At $startAt `
      -RepetitionInterval (New-TimeSpan -Minutes $WatchdogMinutes) `
      -RepetitionDuration (New-TimeSpan -Days 3650)
    $triggers += $repeatTrigger
  }
  $principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 3) `
    -Compatibility Win8
  return @{
    Action = $actionObj
    Triggers = $triggers
    Principal = $principal
    Settings = $settings
  }
}

function Emit-Output([hashtable]$Payload) {
  if ($Json) {
    Write-Output ($Payload | ConvertTo-Json -Depth 6 -Compress)
  } else {
    Write-Output ($Payload | ConvertTo-Json -Depth 6)
  }
}

switch ($Action) {
  'status' {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    $info = if ($task) { Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue } else { $null }
    $logPath = Join-Path (Split-Path -Parent $EnvFile) 'autostart.jsonl'
    $recent = @()
    if (Test-Path -LiteralPath $logPath -PathType Leaf) {
      $recent = @(Get-Content -LiteralPath $logPath -Tail 5 | ForEach-Object {
        try { $_ | ConvertFrom-Json } catch { $_ }
      })
    }
    Emit-Output @{
      action = 'status'
      taskName = $TaskName
      installed = ($null -ne $task)
      state = if ($task) { "$($task.State)" } else { 'NotInstalled' }
      lastRunTime = if ($info) { $info.LastRunTime.ToString('o') } else { $null }
      lastTaskResult = if ($info) { $info.LastTaskResult } else { $null }
      nextRunTime = if ($info) { $info.NextRunTime.ToString('o') } else { $null }
      deployedScriptExists = (Test-Path -LiteralPath $deployedScript -PathType Leaf)
      recentLogs = $recent
    }
  }
  'plan' {
    $triggersSummary = @("AtLogOn (user=$userId, delay=PT${LogonDelaySec}S)")
    if (-not $NoWatchdog) {
      $triggersSummary += "Repetition every PT${WatchdogMinutes}M (watchdog self-heal)"
    }
    Emit-Output @{
      action = 'plan'
      taskName = $TaskName
      userId = $userId
      logonType = 'InteractiveToken (zero stored password)'
      runLevel = 'Limited'
      execute = $shellExe
      arguments = $taskArguments
      sourceScript = $sourceScript
      deployedScript = $deployedScript
      envFile = $EnvFile
      triggers = $triggersSummary
      settings = @{
        disallowStartIfOnBatteries = $false
        stopIfGoingOnBatteries = $false
        multipleInstancesPolicy = 'IgnoreNew'
        startWhenAvailable = $true
        executionTimeLimit = 'PT3M'
      }
      uninstallCommand = "pwsh -NoProfile -File `"$PSCommandPath`" -Action uninstall -TaskName `"$TaskName`""
    }
  }
  'install' {
    if (-not (Test-Path -LiteralPath $sourceScript -PathType Leaf)) {
      throw "Source script not found: $sourceScript"
    }
    if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) {
      throw "Resident env file not found: $EnvFile"
    }
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    Copy-Item -LiteralPath $sourceScript -Destination $deployedScript -Force
    $def = Build-TaskDefinition
    Register-ScheduledTask `
      -TaskName $TaskName `
      -Action $def.Action `
      -Trigger $def.Triggers `
      -Principal $def.Principal `
      -Settings $def.Settings `
      -Description 'OmniMuse P0.5 resident autostart & watchdog (Paperclip supervisor + WSL resident-wake.sh watch)' `
      -Force | Out-Null
    $installedTask = Get-ScheduledTask -TaskName $TaskName
    Emit-Output @{
      action = 'install'
      ok = $true
      taskName = $TaskName
      state = "$($installedTask.State)"
      deployedScript = $deployedScript
      watchdogEnabled = (-not $NoWatchdog)
      watchdogMinutes = if ($NoWatchdog) { $null } else { $WatchdogMinutes }
      uninstallCommand = "pwsh -NoProfile -File `"$PSCommandPath`" -Action uninstall -TaskName `"$TaskName`""
    }
  }
  'uninstall' {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($null -eq $task) {
      Emit-Output @{
        action = 'uninstall'
        ok = $true
        taskName = $TaskName
        result = 'already-absent'
      }
    } else {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
      Emit-Output @{
        action = 'uninstall'
        ok = $true
        taskName = $TaskName
        result = 'removed'
      }
    }
  }
}
