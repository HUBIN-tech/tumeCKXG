# 从本地 Chrome 同步登录态（默认不关闭 Chrome）
param([switch]$ForceKill, [switch]$Light)

$ErrorActionPreference = "Continue"

$srcRoot = "$env:LOCALAPPDATA\Google\Chrome\User Data"
$srcProfile = Join-Path $srcRoot "Default"
$dstRoot = Join-Path $PSScriptRoot "..\chrome-profile"
$dstProfile = Join-Path $dstRoot "Default"
$dstCookies = Join-Path $dstProfile "Cookies"
$chromeRunning = Get-Process chrome -ErrorAction SilentlyContinue

if ($Light -or (-not $ForceKill)) {
    if ($chromeRunning) {
        Write-Host "[OK] Chrome is running - will NOT close it"
        New-Item -ItemType Directory -Force -Path $dstProfile | Out-Null
        $files = @("Cookies", "Login Data", "Preferences", "Secure Preferences", "Web Data")
        foreach ($name in $files) {
            $src = Join-Path $srcProfile $name
            $dst = Join-Path $dstProfile $name
            if (Test-Path $src) {
                try {
                    Copy-Item $src $dst -Force -ErrorAction Stop
                    Write-Host "[OK] copied $name"
                } catch {
                    Write-Host "[SKIP] $name locked, using existing copy"
                }
            }
        }
        $localState = Join-Path $srcRoot "Local State"
        if (Test-Path $localState) {
            try { Copy-Item $localState (Join-Path $dstRoot "Local State") -Force } catch {}
        }
        Write-Host "[OK] login sync done (light mode)"
        exit 0
    }
}

if ($ForceKill -and $chromeRunning) {
    Write-Host "Closing Chrome for full sync..."
    Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
}

if (-not (Test-Path $srcProfile)) {
    Write-Error "Chrome profile not found: $srcProfile"
}

New-Item -ItemType Directory -Force -Path $dstProfile | Out-Null

$files = @(
    @{ Src = Join-Path $srcRoot "Local State"; Dst = Join-Path $dstRoot "Local State" },
    @{ Src = Join-Path $srcProfile "Cookies"; Dst = Join-Path $dstProfile "Cookies" },
    @{ Src = Join-Path $srcProfile "Login Data"; Dst = Join-Path $dstProfile "Login Data" },
    @{ Src = Join-Path $srcProfile "Web Data"; Dst = Join-Path $dstProfile "Web Data" },
    @{ Src = Join-Path $srcProfile "Preferences"; Dst = Join-Path $dstProfile "Preferences" },
    @{ Src = Join-Path $srcProfile "Secure Preferences"; Dst = Join-Path $dstProfile "Secure Preferences" }
)

foreach ($f in $files) {
    if (Test-Path $f.Src) {
        Copy-Item $f.Src $f.Dst -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "[OK] full sync done: $dstRoot"
