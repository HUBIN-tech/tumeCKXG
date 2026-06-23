/**
 * @file browser.js
 * @description Chrome 会话管理：CDP 连接本地 Chrome 或启动自动化专用 Chrome
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadPlaywrightCore } = require('./playwright-loader');
const { chromium } = loadPlaywrightCore();
const { log, sleep } = require('./helpers');
const { getChromeProfileDir, getScriptsDir } = require('./paths');

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
].filter(Boolean);

const CDP_SCAN_START = 9222;
const CDP_SCAN_END = 9230;
const AUTOMATION_CDP_PORT = 9223;

function findChrome() {
  for (const p of CHROME_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function getAutomationUserDataDir() {
  return getChromeProfileDir();
}

function isChromeRunning() {
  try {
    if (process.platform === 'win32') {
      const out = execSync('tasklist /FI "IMAGENAME eq chrome.exe" /NH', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      return /chrome\.exe/i.test(out);
    }
    execSync('pgrep -x chrome 2>/dev/null || pgrep -x "Google Chrome" 2>/dev/null', {
      stdio: 'ignore',
    });
    return true;
  } catch (_) {
    return false;
  }
}

function killChrome() {
  log('关闭已有 Chrome 进程...', 'warn');
  try {
    if (process.platform === 'win32') {
      execSync('taskkill /F /IM chrome.exe /T', { stdio: 'ignore' });
    } else {
      execSync('pkill -f chrome || true', { stdio: 'ignore' });
    }
  } catch (_) {
    /* not running */
  }
}

function parseDebugPortsFromProcesses() {
  const ports = new Set();
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"name=\'chrome.exe\'\\" | ForEach-Object { $_.CommandLine }"',
        { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }
      );
      for (const m of out.matchAll(/--remote-debugging-port=(\d+)/g)) {
        ports.add(parseInt(m[1], 10));
      }
    } else {
      const out = execSync('ps ax -o args= 2>/dev/null || true', { encoding: 'utf8' });
      for (const m of out.matchAll(/--remote-debugging-port=(\d+)/g)) {
        ports.add(parseInt(m[1], 10));
      }
    }
  } catch (_) {
    /* ignore */
  }
  return [...ports];
}

function getDebugPortsToScan(config) {
  const ports = new Set(parseDebugPortsFromProcesses());
  if (config.cdpPort) ports.add(config.cdpPort);
  for (let p = CDP_SCAN_START; p <= CDP_SCAN_END; p++) ports.add(p);
  return [...ports].sort((a, b) => a - b);
}

function isTemuSellerUrl(url) {
  return (
    url &&
    url.includes('agentseller.temu.com') &&
    !url.includes('login') &&
    !url.includes('passport')
  );
}

function rankTemuUrl(url) {
  if (!url || !url.includes('agentseller.temu.com')) return -1;
  if (url.includes('/auth/authentication')) return 5;
  if (url.includes('/goods/list')) return 100;
  if (url.includes('login') || url.includes('passport')) return 10;
  return 50;
}

async function fetchCdpTabs(port) {
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (_) {
    return null;
  }
}

async function waitForCdp(port, timeoutMs = 5000) {
  const url = `http://127.0.0.1:${port}/json/version`;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (resp.ok) return true;
    } catch (_) {
      /* retry */
    }
    await sleep(400);
  }
  return false;
}

/**
 * 扫描本地 Chrome 调试端口，查找已打开的 Temu 卖家后台页面
 */
async function discoverExistingTemuTab(config) {
  const ports = getDebugPortsToScan(config);
  let best = null;

  for (const port of ports) {
    const tabs = await fetchCdpTabs(port);
    if (!tabs) continue;

    for (const tab of tabs) {
      if (tab.type !== 'page') continue;
      const score = rankTemuUrl(tab.url);
      if (score < 0) continue;
      if (!best || score > best.score) {
        best = { port, tab, score, url: tab.url };
      }
    }
  }

  return best;
}

async function findFreeDebugPort(config) {
  const preferred = config.cdpPort || CDP_SCAN_START;
  for (let port = preferred; port <= CDP_SCAN_END; port++) {
    const tabs = await fetchCdpTabs(port);
    if (tabs === null) return port;
  }
  return preferred;
}

async function connectOverCdpPort(port, config) {
  const cdpUrl = config.cdpUrl || `http://127.0.0.1:${port}`;
  if (!(await waitForCdp(port, 5000))) return null;

  try {
    const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 15000 });
    log(`已通过 CDP 连接 Chrome (端口 ${port})，不会关闭您的标签页`, 'success');
    const temu = await getTemuPage(browser, config, { noNavigate: config.skipNavigation });
    return {
      type: 'cdp',
      browser,
      context: temu.context,
      page: temu.page,
      reusedExisting: temu.reusedExisting,
      close: async () => {
        /* 仅断开 Playwright，不关闭 Chrome */
        await browser.close().catch(() => {});
      },
    };
  } catch (e) {
    log(`CDP 连接失败 (端口 ${port}): ${e.message}`, 'warn');
    return null;
  }
}

async function tryConnectCdp(config) {
  const existing = await discoverExistingTemuTab(config);

  if (existing) {
    log(`检测到已打开的 Temu 页面: ${existing.url}`, 'success');
    const session = await connectOverCdpPort(existing.port, config);
    if (session) {
      session.reusedExisting = true;
      return session;
    }
  }

  const ports = getDebugPortsToScan(config);
  for (const port of ports) {
    const tabs = await fetchCdpTabs(port);
    if (!tabs) continue;
    const session = await connectOverCdpPort(port, config);
    if (session) return session;
  }

  return null;
}

function syncChromeProfile(force = false) {
  const script = path.join(getScriptsDir(), 'sync-chrome-profile.ps1');
  const args = force ? '-ForceKill' : '-Light';
  log('同步本地 Chrome 登录态（不关闭您的浏览器）...', 'info');
  try {
    execSync(`powershell -ExecutionPolicy Bypass -File "${script}" ${args}`, {
      stdio: 'inherit',
      timeout: 120000,
    });
  } catch (e) {
    log('登录态同步部分失败，将尝试使用已有配置', 'warn');
  }
}

function ensureProfileReady(config) {
  const userDataDir = config.chromeUserData || getAutomationUserDataDir();
  const cookiesFile = path.join(userDataDir, 'Default', 'Cookies');

  if (fs.existsSync(cookiesFile) && !config.syncProfile) {
    syncChromeProfile(false);
    return userDataDir;
  }

  log('首次运行，正在复制 Chrome 登录信息...', 'info');
  syncChromeProfile(!!config.syncProfile);
  return userDataDir;
}

async function launchOrConnectAutomationChrome(config) {
  const port = config.automationCdpPort || AUTOMATION_CDP_PORT;
  const tabs = await fetchCdpTabs(port);
  if (tabs) {
    const session = await connectOverCdpPort(port, { ...config, skipNavigation: false });
    if (session) {
      log('复用本机自动化 Chrome 窗口', 'success');
      session.type = 'automation';
      return session;
    }
  }
  return launchWithLocalProfile({ ...config, cdpPort: port });
}

/**
 * 使用同步后的 Chrome 配置启动（保留登录 Cookie）
 */
async function launchWithLocalProfile(config) {
  if (!findChrome()) {
    throw new Error('未找到 Google Chrome');
  }

  const chromeWasRunning = isChromeRunning();

  if (config.killChrome) {
    killChrome();
    await sleep(2000);
  } else if (chromeWasRunning) {
    log('检测到 Chrome 已在运行，不会关闭现有窗口', 'info');
  }

  const userDataDir = ensureProfileReady(config);
  const profile = config.chromeProfile || 'Default';
  const debugPort = config.cdpPort || (await findFreeDebugPort(config));

  log('使用同步后的 Chrome 配置启动', 'info');
  log(`User Data: ${userDataDir}`, 'info');
  log(`Profile: ${profile}`, 'info');
  log(`调试端口: ${debugPort}`, 'info');

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chrome',
    headless: false,
    timeout: 120000,
    args: [
      `--profile-directory=${profile}`,
      `--remote-debugging-port=${debugPort}`,
      '--remote-debugging-address=127.0.0.1',
      '--remote-allow-origins=*',
      '--disable-blink-features=AutomationControlled',
    ],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });

  log('Chrome 已启动（含本地登录 Cookie）', 'success');

  let page = pickBestPlaywrightPage(context.pages());
  if (!page) {
    page = context.pages()[0] || (await context.newPage());
  }

  if (!page.url().includes('agentseller.temu.com')) {
    log('打开 Temu 卖家后台...', 'info');
    await page.goto(config.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } else {
    log(`使用已有标签页: ${page.url()}`, 'success');
    await page.bringToFront().catch(() => {});
  }

  if (!page.url().includes('/goods/list')) {
    log('正在打开商品列表页...', 'info');
    await page.goto(`${config.baseUrl}/goods/list`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    }).catch(() => {});
    await sleep(2000);
  }

  return {
    type: 'automation',
    browser: null,
    context,
    page,
    reusedExisting: false,
    close: async () => context.close(),
  };
}

function pickBestPlaywrightPage(pages) {
  let best = null;
  let bestScore = -1;
  for (const p of pages) {
    const score = rankTemuUrl(p.url());
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore >= 0 ? best : null;
}

/**
 * 创建本地 Chrome 会话
 * 1. 优先连接本机已打开的 Chrome（含调试端口）
 * 2. 否则打开/复用同登录态的自动化 Chrome（不关闭您正在用的 Chrome）
 */
async function createLocalSession(config) {
  log('正在连接本机 Chrome...', 'info');

  const cdpSession = await tryConnectCdp(config);
  if (cdpSession) {
    log('已接管本机 Chrome 中的 Temu 页面', 'success');
    return cdpSession;
  }

  if (config.attachOnly) {
    throw new Error('无法连接 Chrome，请确认 Chrome 已打开且位于 Temu 卖家后台');
  }

  if (isChromeRunning()) {
    log('检测到 Chrome 已在运行，将使用同登录态的自动化窗口（不会关闭您的浏览器）', 'info');
  } else {
    log('正在启动本机 Chrome...', 'info');
  }

  return launchOrConnectAutomationChrome(config);
}

async function getTemuPage(browser, config, options = {}) {
  const contexts = browser.contexts();
  if (!contexts.length) {
    throw new Error('Chrome 无可用上下文');
  }

  let bestCtx = null;
  let bestPage = null;
  let bestScore = -1;

  for (const ctx of contexts) {
    for (const p of ctx.pages()) {
      const url = p.url();
      const score = rankTemuUrl(url);
      if (score > bestScore) {
        bestScore = score;
        bestCtx = ctx;
        bestPage = p;
      }
    }
  }

  if (bestPage && bestScore >= 50) {
    log(`复用已打开页面: ${bestPage.url()}`, 'success');
    await bestPage.bringToFront().catch(() => {});
    return { context: bestCtx, page: bestPage, browser, reusedExisting: true };
  }

  if (bestPage && bestScore >= 10) {
    log(`使用 Temu 页面: ${bestPage.url()}`, 'info');
    await bestPage.bringToFront().catch(() => {});
    return { context: bestCtx, page: bestPage, browser, reusedExisting: false };
  }

  if (options.noNavigate) {
    throw new Error('未找到 Temu 商品列表页，请先在 Chrome 中打开「商品管理 → 商品列表 · 全球」');
  }

  const context = contexts[0];
  const page = context.pages()[0] || (await context.newPage());
  log('打开 Temu 卖家后台...', 'info');
  await page.goto(config.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return { context, page, browser, reusedExisting: false };
}

module.exports = { createLocalSession };
