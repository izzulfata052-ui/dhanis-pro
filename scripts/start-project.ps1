<#
.SYNOPSIS
    Starts the local Dhanis Pro frontend static preview server cleanly (idempotent).
.DESCRIPTION
    Launches a lightweight Node.js static HTTP server on 127.0.0.1:4173 scoped to the project root
    without modifying Windows services or XAMPP configuration.
#>
[CmdletBinding()]
param(
    [int]$Port = 4173
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $ProjectRoot 'logs'
$PidFile = Join-Path $LogDir 'dev-server.pid'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

$existing = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
if ($existing) {
    $proc = Get-Process -Id $existing.OwningProcess -ErrorAction SilentlyContinue
    Write-Host "Port $Port is already active (PID $($existing.OwningProcess) - $($proc.ProcessName))." -ForegroundColor Yellow
    Write-Host "URL: http://127.0.0.1:$Port/"
    exit 0
}

$serverScript = Join-Path $LogDir 'local-static-server.mjs'
$serverCode = @"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
const port = Number(process.argv[3] || 4173);
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(root)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(filePath).pipe(res);
});
server.listen(port, '127.0.0.1', () => {
  console.log('Dhanis Pro server listening on http://127.0.0.1:' + port + '/');
});
"@
Set-Content -Path $serverScript -Value $serverCode -Encoding UTF8

$proc = Start-Process -FilePath 'node' -ArgumentList @("`"$serverScript`"", "`"$ProjectRoot`"", "$Port") -WindowStyle Hidden -PassThru
Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII
Start-Sleep -Milliseconds 600

$check = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
if ($check) {
    Write-Host "Dhanis Pro frontend started (PID $($proc.Id)) at http://127.0.0.1:$Port/" -ForegroundColor Green
    Write-Host "Note: Start Apache & MySQL separately via XAMPP Control Panel if backend/phpMyAdmin is needed."
} else {
    Write-Error "Failed to verify listener on 127.0.0.1:$Port."
    exit 1
}
