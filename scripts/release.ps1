# Builds signed installers and latest.json. Asks for the key password, so it is
# never stored in a file or in your command history.
param([string]$Key = "$HOME\.tauri\asm8086.key")

if (-not (Test-Path $Key)) {
    Write-Error "No signing key at $Key (see README)."
    exit 1
}

$secure = Read-Host "Signing key password" -AsSecureString
$env:TAURI_SIGNING_PRIVATE_KEY = $Key
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
try {
    Push-Location (Join-Path $PSScriptRoot "..")
    npm run release:build
}
finally {
    Pop-Location
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
