$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PhpExe = "C:\xampp\php\php.exe"

Write-Output "=== [1/4] PHP Syntax Lint ==="
Get-ChildItem -Path (Join-Path $ProjectRoot "api"), (Join-Path $ProjectRoot "scripts") -Filter *.php | ForEach-Object {
    & $PhpExe -l $_.FullName
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Output "`n=== [2/4] JavaScript ES Modules & SW Syntax Check ==="
$jsFiles = @((Join-Path $ProjectRoot "sw.js")) +
    (Get-ChildItem -Path (Join-Path $ProjectRoot "js"), (Join-Path $ProjectRoot "admin") -Recurse -Filter *.js | Select-Object -ExpandProperty FullName)
foreach ($f in $jsFiles) {
    node --check $f
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Output "OK: $($f.Substring($ProjectRoot.Length + 1))"
}

Write-Output "`n=== [3/4] CSP, Security Headers, Contrast, WebP & Hygiene Checks ==="
node (Join-Path $PSScriptRoot "csp-and-assets.mjs")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "`n=== [4/4] Live MariaDB Operational API + RBAC + SSE + Rate Limit E2E ==="
node (Join-Path $PSScriptRoot "api-e2e.mjs")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "`n=== [5/5] Production Environment Readiness ==="
node --input-type=module -e "
import fs from 'node:fs';
const ht = fs.readFileSync('C:/Users/Acer/.gemini/antigravity/scratch/dhanis-pro-prototype/.htaccess', 'utf8');
if (!ht.includes('Strict-Transport-Security') || !ht.includes('X-Forwarded-Proto')) process.exit(1);
console.log('[PASS] .htaccess HTTPS redirect & conditional HSTS verified');
"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "`n=== ALL DHANIS PRO AUTOMATED CHECKS PASSED ==="
