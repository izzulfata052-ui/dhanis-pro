<#
.SYNOPSIS
    Stops the Dhanis Pro local frontend dev server started by start-project.ps1.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $ProjectRoot 'logs\dev-server.pid'

if (-not (Test-Path $PidFile)) {
    Write-Host "No logs\dev-server.pid found. Nothing started by start-project.ps1 is tracked."
    exit 0
}

$rawPid = (Get-Content $PidFile -Raw).Trim()
if ($rawPid -match '^\d+$') {
    $targetPid = [int]$rawPid
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -eq 'node') {
        Stop-Process -Id $targetPid
        Write-Host "Stopped Dhanis Pro Node dev server (PID $targetPid)." -ForegroundColor Green
    } else {
        Write-Host "Tracked PID $targetPid is no longer running as node."
    }
}
Remove-Item $PidFile -ErrorAction SilentlyContinue
