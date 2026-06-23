/**
 * @file config.js
 * @description 命令行参数与默认配置
 */
const { getUserDataDir } = require('./paths');

function parseArgs(argv) {
  const args = {
    connectLocal: true,
    autoLaunchChrome: true,
    killChrome: false,
    syncProfile: false,
    cdpPort: 9222,
    cdpUrl: '',
    chromeUserData: '',
    chromeProfile: 'Default',
    loginOnly: false,
    dryRun: false,
    headless: false,
    cookies: '',
    userDataDir: getUserDataDir(),
    sourceMode: '合作对接仓发货',
    sourceModeAliases: ['合作对接仓发货', '对接合作仓发货'],
    targetMode: '卖家自发货',
    targetStock: 5000,
    saleStatus: '在售中',
    delay: 500,
    maxPages: 50,
    baseUrl: 'https://agentseller.temu.com',
    loginTimeout: 300000,
    manualNavTimeout: 180000,
    keepBrowserOnError: true,
    keepBrowserOpen: false,
    screenshots: false,
    attachOnly: false,
    skipNavigation: false,
    verifyComplete: true,
    automationCdpPort: 9223,
    help: false,
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];

    switch (arg) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--isolated':
        args.connectLocal = false;
        break;
      case '--no-auto-chrome':
        args.autoLaunchChrome = false;
        break;
      case '--kill-chrome':
        args.killChrome = true;
        break;
      case '--sync-profile':
        args.syncProfile = true;
        break;
      case '--cdp-port':
        args.cdpPort = parseInt(next, 10) || 9222;
        i++;
        break;
      case '--cdp-url':
        args.cdpUrl = next;
        i++;
        break;
      case '--login-only':
        args.loginOnly = true;
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--headless':
        args.headless = true;
        break;
      case '--cookies':
        args.cookies = next;
        i++;
        break;
      case '--source-mode':
        args.sourceMode = next;
        i++;
        break;
      case '--target-mode':
        args.targetMode = next;
        i++;
        break;
      case '--stock':
        args.targetStock = parseInt(next, 10) || 5000;
        i++;
        break;
      case '--status':
        args.saleStatus = next;
        i++;
        break;
      case '--delay':
        args.delay = parseInt(next, 10) || 500;
        i++;
        break;
      case '--max-pages':
        args.maxPages = parseInt(next, 10) || 50;
        i++;
        break;
      case '--attach-only':
        args.attachOnly = true;
        args.autoLaunchChrome = false;
        break;
      case '--skip-nav':
        args.skipNavigation = true;
        break;
      case '--no-verify-complete':
        args.verifyComplete = false;
        break;
      default:
        break;
    }
  }

  return args;
}

function printHelp() {
  console.log(`
Temu 发货模式批量自动化

推荐用法（独立桌面控制面板）:
  npm run panel          开发模式启动面板
  双击 打包.bat           生成分发包 dist/TemuAuto-win64.zip
  双击 dist/TemuAuto/TemuAuto.exe

命令行无界面运行:
  双击 开始.bat           或 npm run cli
  双击 取消.bat           取消 CLI 任务

前置条件:
  1. 安装 Google Chrome
  2. Chrome 登录 Temu 卖家后台 (agentseller.temu.com)
  3. 打开「商品管理 → 商品列表 · 全球」

选项:
  --dry-run           只筛选不修改
  --source-mode       筛选发货模式，默认: 合作对接仓发货
  --target-mode       目标模式，默认: 卖家自发货
  --stock <n>         目标库存，默认: 5000
  --status <text>     商品状态，默认: 在售中
  --delay <ms>        行间隔兜底，默认: 500
  --max-pages <n>     最大翻页，默认: 50
  --isolated          独立浏览器配置（不连本地 Chrome）
`);
}

module.exports = { parseArgs, printHelp };
