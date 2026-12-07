$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path "$Root\package.json")) {
    $Root = Split-Path -Parent $PSScriptRoot
}
Set-Location $Root
npm run tauri build
Write-Host "Windows bundle under $Root\src-tauri\target\release\bundle\ (or workspace target\)"