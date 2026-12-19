$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
node setup.js
if ($LASTEXITCODE -ne 0) { throw "Local setup failed." }
docker compose up --build --detach
if ($LASTEXITCODE -ne 0) { throw "Check Docker Desktop and run docker compose logs." }
Write-Host "Open http://localhost:8080 when the API is ready. Your local login is in .env."
