<#
.SYNOPSIS
    Read-only local development environment audit for Dhanis Pro (Windows 11 + Antigravity + XAMPP).
.DESCRIPTION
    Checks OS, Antigravity, XAMPP, Apache, PHP, MariaDB, phpMyAdmin, Git, Node.js, Python, and TCP ports.
    Does not install software, change PATH, start/stop services, or print secrets.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Continue'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$XamppRoot = 'C:\xampp'

Write-Host "=== Dhanis Pro Environment Check ===" -ForegroundColor Cyan
Write-Host "Project Root : $ProjectRoot"

$os = Get-CimInstance Win32_OperatingSystem
$disk = Get-PSDrive C
Write-Host ("OS           : {0} ({1}, Build {2}, {3}) | Free C: {4} GB" -f $os.Caption, $os.Version, $os.BuildNumber, $os.OSArchitecture, [math]::Round($disk.Free / 1GB, 2))

function Test-CliTool {
    param([string]$Name, [string[]]$ToolArgs)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) {
        return [pscustomobject]@{ Component = $Name; Version = '-'; Path = 'Not in PATH'; Status = 'Missing' }
    }
    $ver = ''
    try { $ver = (& $cmd.Source @ToolArgs 2>$null | Select-Object -First 1) } catch {}
    return [pscustomobject]@{ Component = $Name; Version = ($ver -join ' ').Trim(); Path = $cmd.Source; Status = 'Ready' }
}

$results = @()
$results += Test-CliTool 'git' @('--version')
$results += Test-CliTool 'node' @('-v')
$results += Test-CliTool 'npm' @('-v')
$results += Test-CliTool 'python' @('--version')
$results += Test-CliTool 'pip' @('--version')
$results += Test-CliTool 'agy' @('--version')
$results += Test-CliTool 'php' @('-v')
$results += Test-CliTool 'composer' @('--version')

$httpd = Join-Path $XamppRoot 'apache\bin\httpd.exe'
$xphp = Join-Path $XamppRoot 'php\php.exe'
$mysqld = Join-Path $XamppRoot 'mysql\bin\mysqld.exe'

$results += [pscustomobject]@{
    Component = 'XAMPP Apache'
    Version   = if (Test-Path $httpd) { (& $httpd -v 2>$null | Select-Object -First 1) } else { '-' }
    Path      = $httpd
    Status    = if (Test-Path $httpd) { 'Installed' } else { 'Missing' }
}
$results += [pscustomobject]@{
    Component = 'XAMPP PHP'
    Version   = if (Test-Path $xphp) { (& $xphp -r "echo PHP_VERSION;" 2>$null) } else { '-' }
    Path      = $xphp
    Status    = if (Test-Path $xphp) { 'Installed' } else { 'Missing' }
}
$results += [pscustomobject]@{
    Component = 'XAMPP MariaDB'
    Version   = if (Test-Path $mysqld) { (& $mysqld --version 2>$null | Select-Object -First 1) } else { '-' }
    Path      = $mysqld
    Status    = if (Test-Path $mysqld) { 'Installed' } else { 'Missing' }
}

$results | Format-Table Component, Status, Version, Path -Wrap -AutoSize

Write-Host "=== Port Status ===" -ForegroundColor Cyan
$ports = @(80, 443, 3306, 3307, 3000, 4173, 5173, 8000)
$listeners = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue
foreach ($p in $ports) {
    $hit = $listeners | Where-Object { $_.LocalPort -eq $p } | Select-Object -First 1
    if ($hit) {
        $proc = Get-Process -Id $hit.OwningProcess -ErrorAction SilentlyContinue
        Write-Host ("Port {0,-4} : IN USE (PID {1} - {2})" -f $p, $hit.OwningProcess, $proc.ProcessName)
    } else {
        Write-Host ("Port {0,-4} : FREE" -f $p)
    }
}
