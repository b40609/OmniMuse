# The local entry point uses the same adapter and deployed WSL data as the SSH bridge.
[CmdletBinding()]
param(
    [Parameter(Mandatory,Position=0)][string]$Destination,
    [string]$Location,
    [string]$Finish,
    [ValidateSet('car','yellow')][string]$Mode = 'car',
    [ValidateSet('outing','quick','overnight')][string]$Scenario = 'outing',
    [switch]$Convenience,
    [switch]$Fuel
)
$ErrorActionPreference = 'Stop'
$eventData = @{mode=$Mode;destination=$Destination;scenario=$Scenario}
$stops = @()
if ($Convenience) { $stops += 'convenience' }
if ($Fuel) { $stops += 'fuel' }
if ($stops) { $eventData.stops = $stops }
if ($Location) { $eventData.location = $Location }
if ($Finish) { $eventData.finish = $Finish }
$root = '/mnt/c/osrm-tw/omi-parking-1213'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$eventData | ConvertTo-Json -Compress | wsl.exe -d Ubuntu-24.04 --exec env "OMI_PARKING_LOCAL=$root" python3 -B "$root/omi_gate.py"
exit $LASTEXITCODE
