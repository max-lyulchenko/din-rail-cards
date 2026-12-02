# Starts the Home Assistant frontend demo with these cards, on Windows.
# Installs Node.js and pnpm first if they are missing, and the dependencies
# of both projects if their node_modules folder is missing.
#
# Run it every time you want to work on the demo:
#   powershell -ExecutionPolicy Bypass -File scripts\start-demo.ps1
# Options:
#   -Frontend <path>  the frontend checkout (default: ..\hass-frontend next to this project)
#   -Install          run the dependency installs even when node_modules exists
param(
    [string]$Frontend = (Join-Path (Split-Path $PSScriptRoot -Parent) '..\hass-frontend'),
    [switch]$Install
)

$ErrorActionPreference = 'Stop'

# The frontend build bundles modules twice when started from a lowercase
# drive letter (d:\), so use full paths with an uppercase drive letter.
function Resolve-UpperDrive($path) {
    $full = (Resolve-Path $path).ProviderPath
    if ($full -match '^[a-z]:') { $full = $full.Substring(0, 1).ToUpper() + $full.Substring(1) }
    return $full
}
$Cards = Resolve-UpperDrive (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path $Frontend)) { throw "Frontend checkout not found: $Frontend (pass -Frontend <path>)" }
$Frontend = Resolve-UpperDrive $Frontend

function Update-SessionPath {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
        [Environment]::GetEnvironmentVariable('Path', 'User') + ';' +
        "$env:APPDATA\npm"
}

function Write-Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }

# 1. Node.js
Update-SessionPath
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Step 'Node.js not found, installing Node.js LTS (accept the admin prompt)...'
    winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
    Update-SessionPath
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw 'Node.js install failed: node.exe is still not on the PATH'
    }
}
Write-Step "Node $(node --version)"

# 2. pnpm (the frontend uses it)
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    Write-Step 'pnpm not found, installing...'
    npm install -g pnpm
    Update-SessionPath
}
Write-Step "pnpm $(pnpm --version)"

# 3. Dependencies (only when missing, or with -Install)
if ($Install -or -not (Test-Path "$Frontend\node_modules\.bin\gulp.cmd")) {
    Write-Step 'Installing the frontend dependencies...'
    Push-Location $Frontend; try { pnpm install } finally { Pop-Location }
}
if ($Install -or -not (Test-Path "$Cards\node_modules")) {
    Write-Step 'Installing the card dependencies...'
    Push-Location $Cards; try { npm install } finally { Pop-Location }
}

# 4. Start both servers, each in its own window
Write-Step 'Starting the cards dev server (port 5050)...'
Start-Process powershell -WorkingDirectory $Cards -ArgumentList '-NoExit', '-Command',
    "`$host.UI.RawUI.WindowTitle='din-rail-cards'; Set-Location '$Cards'; npm run dev"

Write-Step 'Starting the frontend demo (port 8090)...'
Start-Process powershell -WorkingDirectory $Frontend -ArgumentList '-NoExit', '-Command',
    "`$host.UI.RawUI.WindowTitle='hass-frontend demo'; Set-Location '$Frontend'; node node_modules\gulp\bin\gulp.js develop-demo"

# 5. Open the browser once the demo answers
Write-Step 'Waiting for http://localhost:8090 (the first build takes a few minutes)...'
$deadline = (Get-Date).AddMinutes(15)
while ((Get-Date) -lt $deadline) {
    try {
        Invoke-WebRequest -Uri 'http://localhost:8090' -UseBasicParsing -TimeoutSec 3 | Out-Null
        Write-Step 'The demo is up, opening the browser.'
        Start-Process 'http://localhost:8090'
        exit 0
    } catch { Start-Sleep -Seconds 5 }
}
Write-Host 'The demo did not answer within 15 minutes. Check the "hass-frontend demo" window for errors.' -ForegroundColor Yellow
