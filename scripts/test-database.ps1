<#
.SYNOPSIS
    Safe database connectivity check for Dhanis Pro via XAMPP PHP PDO.
.DESCRIPTION
    Verifies MariaDB port 3306 availability and tests connection without hardcoding credentials
    or printing passwords. Reads DB_* settings from local .env if present, falling back to .env.example.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$XamppPhp = 'C:\xampp\php\php.exe'

if (-not (Test-Path $XamppPhp)) {
    Write-Error "XAMPP PHP not found at $XamppPhp"
    exit 1
}

$envFile = Join-Path $ProjectRoot '.env'
if (-not (Test-Path $envFile)) {
    $envFile = Join-Path $ProjectRoot '.env.example'
    Write-Warning "Using .env.example (no local .env file found yet)."
}

$cfg = @{}
Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
        $parts = $line -split '=', 2
        $cfg[$parts[0].Trim()] = $parts[1].Trim()
    }
}

$dbHost = if ($cfg['DB_HOST']) { $cfg['DB_HOST'] } else { '127.0.0.1' }
$dbPort = if ($cfg['DB_PORT']) { [int]$cfg['DB_PORT'] } else { 3306 }
$dbName = if ($cfg['DB_DATABASE']) { $cfg['DB_DATABASE'] } else { 'dhanis_pro' }
$dbUser = if ($cfg['DB_USERNAME']) { $cfg['DB_USERNAME'] } else { 'root' }
$dbPass = if ($cfg['DB_PASSWORD']) { $cfg['DB_PASSWORD'] } else { '' }

$listening = Get-NetTCPConnection -State Listen -LocalPort $dbPort -ErrorAction SilentlyContinue
if (-not $listening) {
    Write-Host "MariaDB/MySQL is NOT listening on ${dbHost}:${dbPort}." -ForegroundColor Yellow
    Write-Host "Action needed: Start 'MySQL' in XAMPP Control Panel (C:\xampp\xampp-control.exe), then re-run this script."
    exit 2
}

$env:DHANIS_TEST_HOST = $dbHost
$env:DHANIS_TEST_PORT = "$dbPort"
$env:DHANIS_TEST_DB   = $dbName
$env:DHANIS_TEST_USER = $dbUser
$env:DHANIS_TEST_PASS = $dbPass

try {
    $phpCode = @'
<?php
$host = getenv('DHANIS_TEST_HOST');
$port = getenv('DHANIS_TEST_PORT');
$db   = getenv('DHANIS_TEST_DB');
$user = getenv('DHANIS_TEST_USER');
$pass = getenv('DHANIS_TEST_PASS');
try {
    $pdo = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $ver = $pdo->query('SELECT VERSION()')->fetchColumn();
    $exists = (bool)$pdo->query('SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ' . $pdo->quote($db))->fetchColumn();
    $tableCount = 0;
    if ($exists) {
        $tableCount = (int)$pdo->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = " . $pdo->quote($db))->fetchColumn();
    }
    echo "DB_CONNECTED=OK\nSERVER_VERSION={$ver}\nTARGET_DB={$db}\nTARGET_DB_EXISTS=" . ($exists ? 'YES' : 'NO') . "\nTABLE_COUNT={$tableCount}\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'DB_CONNECTION_ERROR: ' . $e->getMessage() . "\n");
    exit(3);
}
'@
    $phpCode | & $XamppPhp
    exit $LASTEXITCODE
} finally {
    Remove-Item Env:DHANIS_TEST_HOST, Env:DHANIS_TEST_PORT, Env:DHANIS_TEST_DB, Env:DHANIS_TEST_USER, Env:DHANIS_TEST_PASS -ErrorAction SilentlyContinue
}
