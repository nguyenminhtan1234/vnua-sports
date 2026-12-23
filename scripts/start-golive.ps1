param(
    [switch]$SkipDocker
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$EnvFile = Join-Path $BackendDir ".env"
$EnvExample = Join-Path $BackendDir ".env.example"

Write-Host "== VNUA Sports Go-Live Starter ==" -ForegroundColor Cyan

# 1. Đảm bảo file backend/.env tồn tại
if (-not (Test-Path $EnvFile)) {
    Copy-Item $EnvExample $EnvFile
    Write-Host "[OK] Created backend/.env from backend/.env.example" -ForegroundColor Green
}

# 2. Khởi động DB/Redis qua Docker nếu khả dụng
if (-not $SkipDocker) {
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        Write-Host "[INFO] Starting Docker services (SQL Server & Redis)..." -ForegroundColor Yellow
        Push-Location $RepoRoot
        docker compose up -d
        Pop-Location
    } else {
        Write-Host "[WARN] Docker not found, skipping container startup." -ForegroundColor DarkYellow
    }
}

# 3. Cài đặt dependency backend nếu thiếu
if (-not (Test-Path (Join-Path $BackendDir "node_modules"))) {
    Write-Host "[INFO] Installing backend dependencies..." -ForegroundColor Yellow
    Push-Location $BackendDir
    npm install
    Pop-Location
}

# 4. Chạy server hợp nhất 1 cổng (Frontend + API)
Write-Host "[INFO] Starting VNUA Sports single-port server (Frontend + API)..." -ForegroundColor Green
Write-Host "[INFO] Run smoke test in another terminal: node scripts/smoke-test.mjs" -ForegroundColor Cyan
Push-Location $BackendDir
npm start
Pop-Location
