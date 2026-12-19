$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
function Confirm-WebScopeCommand {
    if ($LASTEXITCODE -ne 0) { throw "Command failed. See output above." }
}
npm.cmd ci
Confirm-WebScopeCommand
npm.cmd run build
Confirm-WebScopeCommand
npm.cmd test
Confirm-WebScopeCommand
npx.cmd playwright install chromium
Confirm-WebScopeCommand
docker compose -f compose.test.yaml up --wait --detach
Confirm-WebScopeCommand
try {
    $env:TEST_MONGO = "mongodb://127.0.0.1:27019/webscope_test?replicaSet=rs0"
    $env:TEST_REDIS = "redis://127.0.0.1:6389"
    npm.cmd run integration
    Confirm-WebScopeCommand
    $env:PROFILE = "mixed"
    $env:CYCLES = "3"
    npm.cmd run bench
    Confirm-WebScopeCommand
} finally {
    docker compose -f compose.test.yaml down --volumes
    Remove-Item Env:TEST_MONGO, Env:TEST_REDIS, Env:PROFILE, Env:CYCLES -ErrorAction SilentlyContinue
}
