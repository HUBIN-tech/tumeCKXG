# 用本地 Chrome 真实配置启动（保留登录态），并开启远程调试端口
# 若 Chrome 已开启调试且已有 Temu 页面，则不会重启
$port = if ($env:CDP_PORT) { $env:CDP_PORT } else { "9222" }
$userData = "$env:LOCALAPPDATA\Google\Chrome\User Data"
$profile = if ($env:CHROME_PROFILE) { $env:CHROME_PROFILE } else { "Default" }

$chromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)

$chrome = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) {
    Write-Error "未找到 Google Chrome"
    exit 1
}

# 检查是否已有可连接的 Temu 页面
try {
    $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/list" -TimeoutSec 2
    $temu = $tabs | Where-Object {
        $_.type -eq 'page' -and
        $_.url -like '*agentseller.temu.com*' -and
        $_.url -notlike '*login*' -and
        $_.url -notlike '*passport*' -and
        $_.url -notlike '*/auth/authentication*'
    }
    if ($temu) {
        $best = $temu | Where-Object { $_.url -like '*/goods/list*' } | Select-Object -First 1
        if (-not $best) { $best = $temu | Select-Object -First 1 }
        Write-Host "Chrome 已开启调试端口且已有 Temu 页面，无需重启" -ForegroundColor Green
        Write-Host "  $($best.url)"
        Write-Host ""
        Write-Host "可直接运行: npm start  或  npm run ui"
        exit 0
    }
} catch {
    # CDP 不可用，继续启动
}

$running = Get-Process chrome -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "关闭已有 Chrome（以便开启调试端口）..." -ForegroundColor Yellow
    Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

Write-Host "启动 Chrome (CDP 端口 $port, 配置 $profile)..."
Start-Process -FilePath $chrome -ArgumentList @(
    "--remote-debugging-port=$port",
    "--remote-debugging-address=127.0.0.1",
    "--remote-allow-origins=*",
    "--user-data-dir=`"$userData`"",
    "--profile-directory=$profile",
    "--no-first-run",
    "--disable-features=DevToolsDebuggingRestrictions",
    "https://agentseller.temu.com/goods/list"
)

Write-Host ""
Write-Host "Chrome 已启动。确认已登录后运行:"
Write-Host "  npm start   或   npm run ui"
