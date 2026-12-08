<#
.SYNOPSIS
    Starts GrydFynd locally for demo/development with .env loaded and interactive simulated payments ready.
.DESCRIPTION
    1. Loads .env into the current PowerShell process environment.
    2. Ensures SPRING_PROFILES_ACTIVE=dev and defaults PAYMENT_SIMULATED_ENABLED=true when Cashfree is disabled.
    3. Ensures PostgreSQL 16 + PostGIS is reachable on DB_PORT (via Docker Compose if Docker is running, or WSL PostgreSQL).
    4. Builds backend JAR if missing and launches Backend (:8080) + Frontend (:3000) in separate windows.
#>
$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$envFile = Join-Path $RootDir ".env"
if (-not (Test-Path $envFile)) {
    Copy-Item (Join-Path $RootDir ".env.example") $envFile
    Write-Host "Created .env from .env.example. Set DB_PASSWORD and re-run if using Docker." -ForegroundColor Yellow
}

Get-Content $envFile | Where-Object { $_ -and -not $_.TrimStart().StartsWith("#") } | ForEach-Object {
    $parts = $_ -split "=", 2
    if ($parts.Count -eq 2) {
        [System.Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), "Process")
    }
}

if (-not $env:SPRING_PROFILES_ACTIVE) { $env:SPRING_PROFILES_ACTIVE = "dev" }
if ($env:PAYMENT_GATEWAY_ENABLED -ne "true" -and -not $env:PAYMENT_SIMULATED_ENABLED) {
    $env:PAYMENT_SIMULATED_ENABLED = "true"
}

$dbPort = if ($env:DB_PORT) { [int]$env:DB_PORT } else { 5433 }
$dbHost = if ($env:DB_HOST) { $env:DB_HOST } else { "localhost" }
$dbName = if ($env:DB_NAME) { $env:DB_NAME } else { "grydfynd" }
$dbUser = if ($env:DB_USERNAME) { $env:DB_USERNAME } else { "grydfynd_user" }

function Test-TcpPort([string]$TargetHost, [int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $ar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if ($ar.AsyncWaitHandle.WaitOne(1500, $false)) {
            $client.EndConnect($ar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

if (-not (Test-TcpPort $dbHost $dbPort)) {
    Write-Host "PostgreSQL not listening on ${dbHost}:${dbPort}. Checking Docker..." -ForegroundColor Cyan
    $dockerOk = $false
    try {
        docker info --format "{{.ServerVersion}}" *> $null
        if ($LASTEXITCODE -eq 0) { $dockerOk = $true }
    } catch {}

    if ($dockerOk) {
        docker compose --env-file .env -f infrastructure/docker-compose.yml up -d db
    } else {
        Write-Host "Docker not running; starting WSL Ubuntu PostgreSQL..." -ForegroundColor Yellow
        Start-Process wsl -ArgumentList "-d", "Ubuntu", "-u", "root", "--", "sleep", "14400" -WindowStyle Hidden
        wsl -d Ubuntu -u root -- service postgresql start
        $dbList = (wsl -d Ubuntu -u postgres -- psql -p $dbPort -lqt) -join "`n"
        if ($dbList -notmatch "(?m)^\s*$dbName\s*\|") {
            wsl -d Ubuntu -u postgres -- createdb -p $dbPort -O $dbUser $dbName
        }
        # If .env credentials fail against WSL, check the default local WSL password without modifying .env
        wsl -d Ubuntu -u root -- env PGPASSWORD="$($env:DB_PASSWORD)" psql -h 127.0.0.1 -p $dbPort -U $dbUser -d $dbName -c "SELECT 1;" *> $null
        if ($LASTEXITCODE -ne 0) {
            wsl -d Ubuntu -u root -- env PGPASSWORD="grydfynd_pass" psql -h 127.0.0.1 -p $dbPort -U $dbUser -d $dbName -c "SELECT 1;" *> $null
            if ($LASTEXITCODE -eq 0) {
                Write-Host "Using WSL local DB password for this session (Docker is not running)." -ForegroundColor Yellow
                $env:DB_PASSWORD = "grydfynd_pass"
            }
        }
    }
}

$jarPath = Join-Path $RootDir "backend\target\grydfynd-backend-0.0.1-SNAPSHOT.jar"
if (-not (Test-Path $jarPath)) {
    Write-Host "Backend JAR not found; building backend..." -ForegroundColor Cyan
    mvn -f (Join-Path $RootDir "backend\pom.xml") package -DskipTests
    if ($LASTEXITCODE -ne 0) { throw "Backend build failed." }
}

Write-Host "Launching GrydFynd Backend (profile=$($env:SPRING_PROFILES_ACTIVE), simulated=$($env:PAYMENT_SIMULATED_ENABLED), cashfree=$($env:PAYMENT_GATEWAY_ENABLED))..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RootDir'; java -jar '$jarPath'"

Write-Host "Launching GrydFynd Frontend (http://localhost:3000)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RootDir\frontend'; npm run dev"
