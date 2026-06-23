/**
 * @file runner.js
 * @description 任务编排：连接 Chrome → 检查登录 → 调用 automation
 */
const fs = require('fs');
const path = require('path');
const { loadPlaywrightCore } = require('./playwright-loader');
const { chromium } = loadPlaywrightCore();
const { waitForLogin, isLoggedIn, sleep, setScreenshotEnabled } = require('./helpers');
const { createLocalSession } = require('./browser');
const { runAutomation } = require('./automation');
const { CancelError, setControl } = require('./control');
const { writeErrorLog } = require('./run-state');async function createIsolatedContext(config) {
  const launchOpts = {
    channel: 'chrome',
    headless: config.headless,
    args: ['--disable-blink-features=AutomationControlled'],
  };

  if (!config.cookies) {
    fs.mkdirSync(config.userDataDir, { recursive: true });
    const context = await chromium.launchPersistentContext(config.userDataDir, {
      ...launchOpts,
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });
    const page = context.pages()[0] || (await context.newPage());
    return { context, page, browser: null, mode: 'isolated', close: () => context.close() };
  }

  const cookiesPath = path.resolve(config.cookies);
  if (!fs.existsSync(cookiesPath)) throw new Error(`Cookie 文件不存在: ${cookiesPath}`);

  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({
    storageState: cookiesPath,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const page = await context.newPage();
  return {
    context,
    page,
    browser,
    mode: 'isolated',
    close: async () => {
      await context.close();
      await browser.close();
    },
  };
}

/**
 * @param {object} config
 * @param {import('./control').TaskController} control
 */
async function runTask(config, control, abortSignal) {
  setControl(control);
  control.markRunning();
  control.setStep('初始化');
  setScreenshotEnabled(config.screenshots !== false);

  let session;
  let page;
  let mode = 'local';
  let keepBrowser = config.keepBrowserOpen || config.keepBrowserOnError !== false;

  try {
    await control.check();
    if (abortSignal?.aborted) throw new CancelError();

    if (config.connectLocal) {
      control.setStep('连接本地 Chrome');
      session = await createLocalSession(config);
      page = session.page;
      mode = session.type;

      if (session.reusedExisting) {
        control.emitLog('已复用本地 Chrome 中打开的 Temu 页面，无需重启浏览器', 'success');
      } else {
        control.emitLog(`会话模式: ${session.type === 'cdp' ? 'CDP' : '本地配置'}`, 'info');
      }
    } else {
      control.setStep('启动独立浏览器');
      session = await createIsolatedContext(config);
      page = session.page;
      mode = session.mode;
      await page.goto(config.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    }

    await control.check();
    control.setStep('检查登录状态');

    const loggedIn = await isLoggedIn(page);
    const onProductList = page.url().includes('/goods/list');

    if (mode === 'profile') {
      if (loggedIn) {
        control.emitLog('已使用本地 Chrome 登录配置', 'success');
      }
    } else if (mode === 'cdp') {
      if (loggedIn) {
        control.emitLog('已使用本地 Chrome 登录态', 'success');
        if (onProductList) {
          control.emitLog('当前已在商品列表页，将直接执行', 'success');
        }
      } else {
        control.emitLog('请在 Chrome 中登录 Temu 卖家后台...', 'warn');
        await waitForLogin(page, config.loginTimeout);
      }
    } else {
      if (!loggedIn || config.loginOnly) {
        await waitForLogin(page, config.loginTimeout);
        if (config.loginOnly) {
          control.emitLog('登录完成', 'success');
          control.markDone({ processed: 0, failed: 0, total: 0 });
          return { processed: 0, failed: 0, total: 0 };
        }
      } else {
        control.emitLog('检测到已登录', 'success');
      }
    }

    if (config.loginOnly) {
      control.markDone({ processed: 0, failed: 0, total: 0 });
      return { processed: 0, failed: 0, total: 0 };
    }

    await control.check();
    await sleep(1000);

    control.setStep('执行自动化');
    const runConfig = {
      ...config,
      skipNavigation:
        session.reusedExisting && page.url().includes('/goods/list'),
    };
    const stats = await runAutomation(page, runConfig);

    control.markDone(stats);
    if (stats.completed) {
      control.emitLog('店铺全部修改完成，任务结束', 'success');
    } else {
      control.emitLog(
        `任务完成: 修改 ${stats.modified}, 跳过 ${stats.skipped}, 失败 ${stats.failed}`,
        'success'
      );
    }
    return stats;
  } catch (e) {
    if (e instanceof CancelError) {
      control.markCancelled();
      control.emitLog('任务已取消', 'warn');
      throw e;
    }
    keepBrowser =
      keepBrowser ||
      config.keepBrowserOnError !== false ||
      mode === 'cdp' ||
      session?.type === 'automation' ||
      config.attachOnly;
    control.markError(e);
    control.emitLog(`运行失败: ${e.message}`, 'error');
    const errFile = writeErrorLog(e, control.currentStep || 'runTask');
    control.emitLog(`错误已写入: ${errFile}`, 'error');
    throw e;
  } finally {
    setControl(null);
    const shouldClose =
      session?.close && !keepBrowser && session.type !== 'cdp' && !config.attachOnly;
    if (shouldClose) {
      await session.close().catch(() => {});
      control.emitLog('已关闭自动化 Chrome 窗口', 'info');
    } else if (session?.type === 'cdp') {
      await session?.close?.().catch(() => {});
      control.emitLog('已断开连接（您的 Chrome 保持不变）', 'info');
    } else if (session?.type === 'automation' && keepBrowser) {
      control.emitLog('自动化 Chrome 窗口保持打开', 'info');
    } else if (keepBrowser && session) {
      control.emitLog('保留浏览器窗口', 'info');
    }
  }
}

module.exports = { runTask };
