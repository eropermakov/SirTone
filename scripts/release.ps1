# Publishes a prototype (FR-UPD-002/003, docs/07 §9.3, D-76): signed build -> GitHub prerelease ->
# the update channel's latest.json -> a copy of the installer on the owner's desktop.
# Installed copies check their own channel after 30 seconds, then every 30 minutes.
#
# Usage (clean tree, HEAD pushed for publication, version bumped in Cargo.toml/tauri.conf.json/package.json):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\release.ps1 -Proto 14 -Notes notes.md
# Add -BuildOnly to build and sign locally without pushing, tagging or touching update channels.
#
# The signing key lives outside the repository: D:\SirVault\SirTone-secrets\sirtone-updater.key
# (minisign, no password). Lose it and installed copies stop accepting updates — keep a copy (OWN-04).
param(
    [Parameter(Mandatory = $true)][int]$Proto,
    [Parameter(Mandatory = $true)][string]$Notes,
    [string]$KeyPath = 'D:\SirVault\SirTone-secrets\sirtone-updater.key',
    [string]$Repo = 'eropermakov/SirTone',
    # GitHub Actions (.github/workflows/release.yml): the key comes from the secret
    # TAURI_SIGNING_PRIVATE_KEY, no local toolchain setup, no desktop copy.
    [switch]$Ci,
    [switch]$BuildOnly,
    # Code signing (T6.7, OWN-05): the thumbprint of a code-signing certificate in the Windows
    # store (CurrentUser\My). Empty — unsigned, as before (SmartScreen may warn).
    [string]$CertThumbprint = '',
    # Beta candidates must never move installed stable copies to a test channel.
    [ValidateSet('beta', 'stable')][string]$Channel = 'beta'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot 'release-version.ps1')
if (-not $Ci) { . (Join-Path $PSScriptRoot 'dev-env.ps1') }

function Must($what) { if ($LASTEXITCODE -ne 0) { throw "FAILED: $what (exit $LASTEXITCODE)" } }

$conf = Get-Content (Join-Path $root 'apps\desktop\src-tauri\tauri.conf.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $conf.version
[void](ConvertTo-SirToneReleaseVersion $version)
$tag = "v$version-proto.$Proto"
Write-Host "release $tag"
$channelAsset = if ($Channel -eq 'stable') { 'update-channel' } else { 'update-channel-beta' }
$manifestName = if ($Channel -eq 'stable') { 'latest.json' } else { 'beta-latest.json' }
$channelEndpoint = "https://github.com/$Repo/releases/download/$channelAsset/$manifestName"

if (git -C $root status --porcelain) { throw 'working tree is not clean' }
$head = (git -C $root rev-parse HEAD).Trim()
if (-not $BuildOnly) {
    Assert-SirToneChannelAdvances $version $channelEndpoint
    git -C $root fetch -q origin; Must 'git fetch'
}
if (-not $Ci -and -not $BuildOnly) {
    $branch = (git -C $root rev-parse --abbrev-ref HEAD).Trim()
    if ($branch -eq 'HEAD') { throw 'local release must start from a branch' }
    if ((git -C $root rev-parse "origin/$branch").Trim() -ne $head) { throw 'HEAD is not pushed' }
}
if ($Ci) {
    if (-not $env:TAURI_SIGNING_PRIVATE_KEY) { throw 'secret TAURI_SIGNING_PRIVATE_KEY is not set' }
    $key = $env:TAURI_SIGNING_PRIVATE_KEY.Trim()
} else {
    if (-not (Test-Path $KeyPath)) { throw "signing key not found: $KeyPath" }
    $key = (Get-Content $KeyPath -Raw).Trim()
}

# 1. Signed build: the bundler writes SirTone_<v>_x64-setup.exe and its .sig.
$env:TAURI_SIGNING_PRIVATE_KEY = $key
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
$env:SIRTONE_RELEASE_CHANNEL = $Channel
$env:SIRTONE_BUILD_COMMIT = $head.Substring(0, 12)
$releaseConfig = [ordered]@{ plugins = [ordered]@{ updater = [ordered]@{ endpoints = @($channelEndpoint) } } }
if ($CertThumbprint) {
    $releaseConfig.bundle = [ordered]@{ windows = [ordered]@{
        certificateThumbprint = $CertThumbprint
        digestAlgorithm       = 'sha256'
        timestampUrl          = 'http://timestamp.digicert.com'
    } }
}
$releaseConfigFile = Join-Path $env:TEMP 'sirtone-release-config.json'
[IO.File]::WriteAllText($releaseConfigFile, ($releaseConfig | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
$buildArgs = @('--config', $releaseConfigFile)
$previousRustMinStack = $env:RUST_MIN_STACK
# Rust 1.99's release/LTO compiler workers can overflow their default Windows thread stack while
# compiling the application's large ML and WinRT dependency graph. This applies only to the build
# process; it does not change the shipped application's runtime stack.
$env:RUST_MIN_STACK = '33554432'
Push-Location (Join-Path $root 'apps\desktop')
try { pnpm tauri build @buildArgs; Must 'tauri build' } finally {
    Pop-Location
    if ($null -eq $previousRustMinStack) { Remove-Item Env:RUST_MIN_STACK -ErrorAction SilentlyContinue }
    else { $env:RUST_MIN_STACK = $previousRustMinStack }
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:SIRTONE_RELEASE_CHANNEL, Env:SIRTONE_BUILD_COMMIT -ErrorAction SilentlyContinue
}

# A public installer must not embed browser source maps: they expose TS/React sources and make
# the artifact materially larger. `vite.config.ts` disables them; keep this release-time guard
# so a future configuration change cannot silently ship them.
$dist = Join-Path $root 'apps\desktop\dist'
$sourceMaps = @(Get-ChildItem $dist -Recurse -File -Filter '*.map' -ErrorAction SilentlyContinue)
if ($sourceMaps.Count -ne 0) {
    throw "production source maps found: $($sourceMaps.FullName -join ', ')"
}

$bundle = Join-Path $root 'target\release\bundle\nsis'
$exe = Join-Path $bundle "SirTone_${version}_x64-setup.exe"
$sig = "$exe.sig"
foreach ($f in @($exe, $sig)) { if (-not (Test-Path $f)) { throw "missing artifact: $f" } }
$sha = (Get-FileHash $exe -Algorithm SHA256).Hash

if ($BuildOnly) {
    Write-Host "prepared $Channel candidate $version ($head)"
    Write-Host "installer: $exe"
    Write-Host "updater signature: $sig"
    Write-Host "sha256: $sha"
    return
}

# 1b. The portable zip (T6.4, D-115) from the same build.
$portableOut = Join-Path $root 'target\portable'
& (Join-Path $PSScriptRoot 'portable.ps1') -Out $portableOut
$portable = Join-Path $portableOut "SirTone-$version-portable.zip"
if (-not (Test-Path $portable)) { throw "missing artifact: $portable" }

# 2. The prerelease with the installer and its signature.
Assert-SirToneChannelAdvances $version $channelEndpoint
$notesText = (Get-Content $Notes -Raw -Encoding UTF8).TrimEnd() + "`n`nSHA-256: $sha`n"
$notesFile = Join-Path $env:TEMP "sirtone-notes-$tag.md"
[IO.File]::WriteAllText($notesFile, $notesText, [Text.UTF8Encoding]::new($false))
git -C $root tag $tag $head; Must 'git tag'
git -C $root push -q origin $tag; Must 'git push tag'
gh release create $tag $exe $sig $portable --repo $Repo --prerelease --title "Сиртон $version — прототип $Proto" --notes-file $notesFile --verify-tag
Must 'gh release create'

# 3. The update channel: beta and stable are independent, so beta never updates stable copies.
$url = "https://github.com/$Repo/releases/download/$tag/SirTone_${version}_x64-setup.exe"
$latest = [ordered]@{
    version   = $version
    notes     = (Get-Content $Notes -Raw -Encoding UTF8).Trim()
    pub_date  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    platforms = [ordered]@{
        'windows-x86_64' = [ordered]@{ signature = (Get-Content $sig -Raw).Trim(); url = $url }
    }
}
$latestFile = Join-Path $env:TEMP $manifestName
[IO.File]::WriteAllText($latestFile, ($latest | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
# cmd /c: Windows PowerShell 5.1 turns a native command's stderr into a terminating error.
cmd /c "gh release view $channelAsset --repo $Repo >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    $channelTitle = if ($Channel -eq 'stable') { 'Канал обновлений' } else { 'Beta-канал обновлений' }
    gh release create $channelAsset --repo $Repo --prerelease --title $channelTitle --notes "Служебный $Channel-канал: $manifestName для автообновления. Не удалять." --target $head
    Must 'gh release create update-channel'
}
gh release upload $channelAsset $latestFile --repo $Repo --clobber; Must "upload $manifestName"

# 4. A copy on the owner's desktop (a local release only).
if (-not $Ci) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    Copy-Item $exe (Join-Path $desktop "SirTone_$version-proto.${Proto}_x64-setup.exe") -Force
}

Write-Host "published $tag  sha256 $sha"
Write-Host "$Channel update channel -> $url"
