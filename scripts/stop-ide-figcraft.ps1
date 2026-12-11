<#
.SYNOPSIS
    Stops the background realtime FigCraft watcher started by launch-ide-figcraft.ps1.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $ProjectRoot 'logs\figcraft-sync.pid'

if (-not (Test-Path $PidFile)) {
    Write-Host 'Tidak ada logs\figcraft-sync.pid. Watcher realtime tidak tercatat aktif.'
    exit 0
}

$rawPid = (Get-Content $PidFile -Raw).Trim()
if ($rawPid -match '^\d+$') {
    $targetPid = [int]$rawPid
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -match '^python') {
        Stop-Process -Id $targetPid
        Write-Host "Watcher realtime FigCraft dihentikan (PID $targetPid)." -ForegroundColor Green
    } else {
        Write-Host "PID $targetPid sudah tidak berjalan sebagai proses Python."
    }
}
Remove-Item $PidFile -ErrorAction SilentlyContinue
