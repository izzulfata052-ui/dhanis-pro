<#
.SYNOPSIS
    Launches Antigravity IDE (multi-root workspace), FigCraft Desktop (port 7979),
    and the background realtime FigCraft auto-sync watcher idempotently as detached processes.
#>
[CmdletBinding()]
param(
    [int]$FigCraftPort = 7979
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $ProjectRoot 'logs'
$PidFile = Join-Path $LogDir 'figcraft-sync.pid'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

$WorkspaceFile = Join-Path $ProjectRoot 'dhanis-pro.code-workspace'
$FigCraftDoc = 'C:\Users\Acer\.gemini\antigravity\scratch\dhanis-pro-figcraft\dhanis-pro-mobile-prototype.figcraft'

function Start-DetachedProcess {
    param(
        [Parameter(Mandatory = $true)][string]$CommandLine,
        [Parameter(Mandatory = $true)][string]$WorkingDirectory
    )
    $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine      = $CommandLine
        CurrentDirectory = $WorkingDirectory
    }
    if ($res.ReturnValue -ne 0) {
        throw "Gagal meluncurkan proses terlepas (ReturnValue=$($res.ReturnValue)): $CommandLine"
    }
    return [int]$res.ProcessId
}

# 1. Locate & launch FigCraft Desktop on 127.0.0.1:7979
$FigCraftExe = @(
    $env:FIGCRAFT_APP_PATH,
    'C:\Program Files\FigCraft\figcraft.exe',
    'C:\Program Files\ArtCraft\FigCraft\figcraft.exe',
    "$env:LOCALAPPDATA\Programs\FigCraft\figcraft.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if (-not $FigCraftExe) {
    throw 'FigCraft Desktop (figcraft.exe) tidak ditemukan pada lokasi instalasi standar.'
}

$portActive = Get-NetTCPConnection -State Listen -LocalPort $FigCraftPort -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $portActive) {
    Write-Host "Membuka FigCraft Desktop (live control 127.0.0.1:$FigCraftPort)..." -ForegroundColor Cyan
    $fcPid = Start-DetachedProcess -CommandLine "`"$FigCraftExe`" --control $FigCraftPort `"$FigCraftDoc`"" -WorkingDirectory (Split-Path -Parent $FigCraftDoc)
    $deadline = (Get-Date).AddSeconds(12)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 300
        $portActive = Get-NetTCPConnection -State Listen -LocalPort $FigCraftPort -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($portActive) { break }
    }
    if ($portActive) {
        Write-Host "[OK] FigCraft Desktop aktif pada 127.0.0.1:$FigCraftPort (PID $($portActive.OwningProcess))." -ForegroundColor Green
    } else {
        Write-Warning "Port $FigCraftPort belum terbuka setelah 12 detik (PID $fcPid); watcher akan memakai headless fallback hingga port siap."
    }
} else {
    Write-Host "[OK] FigCraft Desktop sudah aktif pada 127.0.0.1:$FigCraftPort (PID $($portActive.OwningProcess))." -ForegroundColor Green
}

# 2. Launch Antigravity IDE on multi-root workspace
$IdeExe = @(
    $env:ANTIGRAVITY_IDE_EXE,
    'C:\Users\Acer\AppData\Local\Programs\Antigravity IDE\Antigravity IDE.exe',
    'C:\Users\Acer\AppData\Local\Programs\Antigravity IDE\bin\antigravity-ide.cmd'
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($IdeExe) {
    Write-Host "Membuka Antigravity IDE dengan workspace $WorkspaceFile..." -ForegroundColor Cyan
    $ideCmdLine = if ($IdeExe -like '*.cmd') {
        "cmd.exe /c `"$IdeExe`" `"$WorkspaceFile`""
    } else {
        "`"$IdeExe`" `"$WorkspaceFile`""
    }
    $idePid = Start-DetachedProcess -CommandLine $ideCmdLine -WorkingDirectory $ProjectRoot
    Write-Host "[OK] Antigravity IDE diluncurkan (PID $idePid)." -ForegroundColor Green
} else {
    Write-Warning 'Antigravity IDE binary tidak ditemukan di lokasi standar.'
}

# 3. Start background FigCraft realtime watcher (idempotent & outside shell job)
$alreadyRunning = $false
if (Test-Path $PidFile) {
    $rawPid = (Get-Content $PidFile -Raw).Trim()
    if ($rawPid -match '^\d+$') {
        $existingProc = Get-Process -Id ([int]$rawPid) -ErrorAction SilentlyContinue
        if ($existingProc -and $existingProc.ProcessName -match '^python') {
            $alreadyRunning = $true
            Write-Host "[OK] Watcher realtime FigCraft sudah berjalan (PID $rawPid)." -ForegroundColor Yellow
        }
    }
}

if (-not $alreadyRunning) {
    $syncScript = Join-Path $ProjectRoot 'scripts\figcraft-live-sync.py'
    $pythonwExe = (Get-Command pythonw -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
    if (-not $pythonwExe) {
        $pythonwExe = (Get-Command python -ErrorAction Stop).Source
    }
    $watcherPid = Start-DetachedProcess -CommandLine "`"$pythonwExe`" `"$syncScript`" --watch" -WorkingDirectory $ProjectRoot
    Set-Content -Path $PidFile -Value $watcherPid -Encoding ASCII
    Write-Host "[OK] Watcher realtime FigCraft aktif di latar belakang (PID $watcherPid)." -ForegroundColor Green
    Write-Host "Log sinkronisasi: $LogDir\figcraft-live-sync.log"
}
