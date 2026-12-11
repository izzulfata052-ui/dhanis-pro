$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot "dist"
$PhpExe = "C:\xampp\php\php.exe"
$Stamp = (Get-Date).ToString("yyyyMMdd_HHmmss")
$StageDir = Join-Path $DistDir "stage_$Stamp"
$BundleZip = Join-Path $DistDir "dhanis-pro-production-$Stamp.zip"
$HashFile = Join-Path $DistDir "dhanis-pro-production-$Stamp.sha256"

Write-Output "=== [1/4] Production Preflight & Hygiene Audit ==="

# 1. Verify no hardcoded /dhanis-pro restriction in hasLocalPhpApi
$utilsJs = Get-Content (Join-Path $ProjectRoot "js\core\utils.js") -Raw
if ($utilsJs -match "pathname\.includes\('/dhanis-pro'\)") {
    throw "BLOCKER: js/core/utils.js hasLocalPhpApi() masih membatasi pathname '/dhanis-pro'."
}

# 2. Verify .env.production.example safety defaults
$prodEnv = Get-Content (Join-Path $ProjectRoot ".env.production.example") -Raw
if ($prodEnv -notmatch "APP_ENV=production" -or $prodEnv -notmatch "APP_DEBUG=false") {
    throw "BLOCKER: .env.production.example harus menetapkan APP_ENV=production dan APP_DEBUG=false."
}

# 3. Verify no secret leakage in tracked runtime files
$scanFiles = Get-ChildItem -Path (Join-Path $ProjectRoot "api"), (Join-Path $ProjectRoot "admin"), (Join-Path $ProjectRoot "js"), (Join-Path $ProjectRoot "styles"), (Join-Path $ProjectRoot "index.html") -Recurse -File
foreach ($sf in $scanFiles) {
    $raw = Get-Content $sf.FullName -Raw
    if ($raw -match "AIza[0-9A-Za-z_-]{20,}") {
        throw "BLOCKER: Potensi API key Google terdeteksi pada $($sf.FullName)"
    }
}

# 4. Syntax lint PHP & JS
Get-ChildItem -Path (Join-Path $ProjectRoot "api"), (Join-Path $ProjectRoot "scripts") -Filter *.php | ForEach-Object {
    & $PhpExe -l $_.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "PHP lint gagal pada $($_.FullName)" }
}
@((Join-Path $ProjectRoot "sw.js")) + (Get-ChildItem -Path (Join-Path $ProjectRoot "js"), (Join-Path $ProjectRoot "admin") -Recurse -Filter *.js | Select-Object -ExpandProperty FullName) | ForEach-Object {
    node --check $_
    if ($LASTEXITCODE -ne 0) { throw "JS syntax check gagal pada $_" }
}
Write-Output "[OK] Preflight & syntax lint lulus (0 blocker)."

Write-Output "`n=== [2/4] Staging Clean Production Bundle ==="
New-Item -ItemType Directory -Path $DistDir -Force | Out-Null
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Path $StageDir -Force | Out-Null

$TopFiles = @(
    "index.html",
    "404.html",
    ".htaccess",
    ".env.production.example",
    "manifest.webmanifest",
    "robots.txt",
    "sitemap.xml",
    "llms.txt",
    "sw.js",
    "DEPLOYMENT-PRODUCTION.md"
)
foreach ($tf in $TopFiles) {
    $src = Join-Path $ProjectRoot $tf
    if (-not (Test-Path $src)) { throw "File produksi wajib tidak ditemukan: $tf" }
    Copy-Item -Path $src -Destination (Join-Path $StageDir $tf) -Force
}

foreach ($dirName in @("admin", "api", "assets", "database", "js", "styles")) {
    Copy-Item -Path (Join-Path $ProjectRoot $dirName) -Destination (Join-Path $StageDir $dirName) -Recurse -Force
}

# Empty protected storage & runtime directories + CLI user seeder only
New-Item -ItemType Directory -Path (Join-Path $StageDir "storage\uploads\payments") -Force | Out-Null
Copy-Item -Path (Join-Path $ProjectRoot "storage\.htaccess") -Destination (Join-Path $StageDir "storage\.htaccess") -Force
Copy-Item -Path (Join-Path $ProjectRoot "storage\uploads\payments\.gitkeep") -Destination (Join-Path $StageDir "storage\uploads\payments\.gitkeep") -Force

New-Item -ItemType Directory -Path (Join-Path $StageDir "scripts") -Force | Out-Null
Copy-Item -Path (Join-Path $ProjectRoot "scripts\seed-auth-users.php") -Destination (Join-Path $StageDir "scripts\seed-auth-users.php") -Force
Copy-Item -Path (Join-Path $ProjectRoot "scripts\backup-database.ps1") -Destination (Join-Path $StageDir "scripts\backup-database.ps1") -Force

Write-Output "`n=== [3/4] Verify Excluded Development/Sensitive Artifacts ==="
$forbiddenInStage = @(".env", ".git", ".impeccable", "backups", "logs", "tests", "anti-slop", ".agents")
foreach ($fb in $forbiddenInStage) {
    if (Test-Path (Join-Path $StageDir $fb)) {
        throw "Keamanan bundle gagal: artefak terlarang ditemukan di staging ($fb)"
    }
}
$stageCount = (Get-ChildItem -Path $StageDir -Recurse -File).Count
Write-Output "[OK] $stageCount file siap produksi distage (0 file .env / .git / tests)."

Write-Output "`n=== [4/4] Compress & Compute SHA-256 ==="
if (Test-Path $BundleZip) { Remove-Item $BundleZip -Force }
Compress-Archive -Path (Join-Path $StageDir "*") -DestinationPath $BundleZip -CompressionLevel Optimal -Force
Remove-Item $StageDir -Recurse -Force

$hash = (Get-FileHash -Path $BundleZip -Algorithm SHA256).Hash
"$hash  $(Split-Path -Leaf $BundleZip)" | Set-Content -Path $HashFile -Encoding ASCII
$zipKb = [Math]::Round((Get-Item $BundleZip).Length / 1KB, 2)

Write-Output "Bundle Siap Upload : $BundleZip ($zipKb KB)"
Write-Output "SHA-256 Checksum   : $hash"
Write-Output "File Checksum      : $HashFile"
