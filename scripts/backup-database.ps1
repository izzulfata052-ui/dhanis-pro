param(
    [int]$RetentionDays = 14,
    [string]$Database = "dhanis_pro",
    [string]$DbUser = "root",
    [string]$DbHost = "127.0.0.1",
    [int]$DbPort = 3306
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BackupDir = Join-Path $ProjectRoot "backups"
$LogDir = Join-Path $ProjectRoot "logs"
$LogFile = Join-Path $LogDir "backup.log"
$MysqlDump = "C:\xampp\mysql\bin\mysqldump.exe"

New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

function Write-BackupLog([string]$Level, [string]$Message) {
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$ts] [$Level] $Message"
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
    Write-Output $line
}

if (-not (Test-Path $MysqlDump)) {
    Write-BackupLog "ERROR" "mysqldump.exe tidak ditemukan di $MysqlDump"
    exit 1
}

# Read optional DB_PASSWORD from .env without printing secrets
$DbPassword = ""
$EnvPath = Join-Path $ProjectRoot ".env"
if (Test-Path $EnvPath) {
    foreach ($line in Get-Content $EnvPath) {
        if ($line -match '^\s*DB_PASSWORD\s*=\s*(.*)\s*$') {
            $DbPassword = $Matches[1].Trim().Trim('"').Trim("'")
        } elseif ($line -match '^\s*DB_USERNAME\s*=\s*(.*)\s*$' -and -not $PSBoundParameters.ContainsKey("DbUser")) {
            $DbUser = $Matches[1].Trim().Trim('"').Trim("'")
        } elseif ($line -match '^\s*DB_DATABASE\s*=\s*(.*)\s*$' -and -not $PSBoundParameters.ContainsKey("Database")) {
            $Database = $Matches[1].Trim().Trim('"').Trim("'")
        }
    }
}

$Stamp = (Get-Date).ToString("yyyyMMdd_HHmmss")
$SqlPath = Join-Path $BackupDir "${Database}_${Stamp}.sql"
$ZipPath = Join-Path $BackupDir "${Database}_${Stamp}.zip"

$dumpArgs = @(
    "--host=$DbHost",
    "--port=$DbPort",
    "--user=$DbUser",
    "--single-transaction",
    "--routines",
    "--triggers",
    "--default-character-set=utf8mb4",
    "--result-file=$SqlPath",
    $Database
)
if ($DbPassword -ne "") {
    $dumpArgs = @("--password=$DbPassword") + $dumpArgs
}

Write-BackupLog "INFO" "Memulai backup database '$Database' ke $ZipPath"
$proc = Start-Process -FilePath $MysqlDump -ArgumentList $dumpArgs -NoNewWindow -Wait -PassThru
if ($proc.ExitCode -ne 0 -or -not (Test-Path $SqlPath) -or (Get-Item $SqlPath).Length -le 0) {
    Write-BackupLog "ERROR" "mysqldump gagal dengan exit code $($proc.ExitCode)"
    if (Test-Path $SqlPath) { Remove-Item $SqlPath -Force }
    exit 1
}

Compress-Archive -Path $SqlPath -DestinationPath $ZipPath -CompressionLevel Optimal -Force
Remove-Item $SqlPath -Force

$zipSizeKb = [Math]::Round((Get-Item $ZipPath).Length / 1KB, 2)
Write-BackupLog "INFO" "Backup selesai: $(Split-Path -Leaf $ZipPath) ($zipSizeKb KB)"

# Retention pruning
$cutoff = (Get-Date).AddDays(-[Math]::Abs($RetentionDays))
$pruned = 0
Get-ChildItem -Path $BackupDir -Filter "${Database}_*.zip" | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object {
    Remove-Item $_.FullName -Force
    $pruned++
}
if ($pruned -gt 0) {
    Write-BackupLog "INFO" "Retensi $RetentionDays hari: $pruned arsip lama dihapus."
}

Write-Output ""
Write-Output "Jadwal otomatis opsional (Windows Task Scheduler harian pukul 02:00):"
Write-Output "  schtasks /Create /SC DAILY /TN `"DhanisProDatabaseBackup`" /TR `"powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"`"$PSScriptRoot\backup-database.ps1`"`"`" /ST 02:00"
