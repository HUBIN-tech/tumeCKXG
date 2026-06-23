# Temu 发货模式自动化 - 打包为独立桌面面板 (Electron)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist"
$AppDir = Join-Path $Dist "TemuAuto"

Write-Host "========================================"
Write-Host "  Build Temu Auto Desktop App"
Write-Host "========================================"

Set-Location $Root

Write-Host "[1/3] npm install..."
npm install --no-fund --no-audit

Write-Host "[2/3] electron-builder..."
$env:ELECTRON_BUILDER_CACHE = Join-Path $Root ".cache\electron-builder"
npx electron-builder --win dir

Write-Host "[3/3] prepare distribution folder..."
if (Test-Path $AppDir) { Remove-Item $AppDir -Recurse -Force }
Move-Item (Join-Path $Dist "win-unpacked") $AppDir
Remove-Item (Join-Path $Dist "builder-debug.yml") -Force -ErrorAction SilentlyContinue

$readme = @"
Temu 发货模式自动化 - 使用说明
================================

【启动】
  双击 TemuAuto\TemuAuto.exe
  会打开独立控制面板窗口（不是浏览器网页）

【使用前】
  1. 电脑已安装 Google Chrome
  2. Chrome 中登录 Temu 卖家后台 (agentseller.temu.com)
  3. 建议先打开「商品列表」页面

【面板功能】
  开始 / 暂停 / 继续 / 取消 / 强制停止 / 实时日志

【日志】
  TemuAuto\.run\error.log

【注意】
  - 无需安装 Python / Node.js
  - 整个 TemuAuto 文件夹需一起复制到其他电脑
  - 不会关闭您正在使用的 Chrome
"@
Set-Content -Path (Join-Path $Dist "README.txt") -Value $readme -Encoding UTF8

$zipPath = Join-Path $Dist "TemuAuto-win64.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $AppDir, (Join-Path $Dist "README.txt") -DestinationPath $zipPath -Force

Write-Host ""
Write-Host "Done."
Write-Host "  App folder: $AppDir\TemuAuto.exe"
Write-Host "  Zip:        $zipPath"
