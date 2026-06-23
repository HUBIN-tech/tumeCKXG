# Temu 发货模式批量自动化

将 Temu 卖家后台中「合作对接仓发货」的商品批量改为「卖家自发货」，并设置当前库存。

## 功能

- 筛选：发货模式 = 合作对接仓发货 → 查询 → 在售中
- 逐行修改：卖家自发货 + 当前库存 5000
- 二次确认弹窗自动处理
- 全部改完后自动退出
- 独立桌面控制面板：开始 / 暂停 / 取消 / 实时日志

## 快速开始（推荐：桌面面板）

### 最终用户

1. 解压 `dist/TemuAuto-win64.zip`
2. Chrome 登录 [Temu 卖家后台](https://agentseller.temu.com)，打开 **商品列表 · 全球**
3. 双击 `TemuAuto/TemuAuto.exe`
4. 在面板点 **开始**

### 开发者打包

```bat
npm install
双击 打包.bat
```

产物：`dist/TemuAuto-win64.zip`（内含整个 `TemuAuto` 文件夹）

### 开发调试

```bat
npm install
npm run panel      # Electron 控制面板
npm run cli        # 命令行无界面（同 开始.bat）
npm run ui         # 仅 HTTP 服务 http://127.0.0.1:3456
```

## 前置条件

| 项目 | 说明 |
|------|------|
| 浏览器 | 已安装 Google Chrome |
| 登录 | Chrome 中已登录 Temu 卖家后台 |
| 页面 | 建议先打开「商品管理 → 商品列表 · 全球」 |
| 环境 | 分发包无需 Python / Node.js |

> 脚本通过 CDP 连接本地 Chrome，**不会关闭**你正在使用的浏览器。

## 项目结构

```
temu-playwright/
├── src/
│   ├── electron-main.js   # Electron 入口，打开独立控制面板
│   ├── server.js          # HTTP API + SSE 日志
│   ├── runner.js          # 任务编排：连 Chrome → 跑 automation
│   ├── automation.js      # 核心业务：筛选 + 逐行修改
│   ├── helpers.js         # DOM / beast-core 组件操作
│   ├── browser.js         # Chrome CDP 会话
│   ├── control.js         # 暂停/取消/状态机
│   ├── config.js          # 默认配置与命令行参数
│   ├── paths.js           # 开发/打包路径解析
│   ├── playwright-loader.js
│   ├── navigation.js      # 菜单 API 导航
│   ├── run-state.js       # CLI PID / 取消标志
│   ├── cli-run.js         # 命令行入口
│   └── cli-cancel.js      # 取消 CLI 任务
├── public/
│   └── index.html         # 控制面板 UI
├── scripts/
│   ├── build-dist.ps1     # Electron 打包
│   └── sync-chrome-profile.ps1
├── 开始.bat               # CLI 一键运行
├── 取消.bat               # 取消 CLI 任务
└── 打包.bat               # 生成分发包
```

## 默认配置

| 参数 | 默认值 |
|------|--------|
| 筛选发货模式 | 合作对接仓发货 |
| 目标发货模式 | 卖家自发货 |
| 目标库存 | 5000 |
| 商品状态 | 在售中 |
| 行间隔 | 500ms（跳过 150ms / 成功 200ms） |

命令行覆盖：`npm run cli -- --stock 3000 --dry-run`

## 日志

| 路径 | 说明 |
|------|------|
| `.run/run.log` | CLI 运行日志 |
| `.run/error.log` | 错误详情 |
| 控制面板 | 实时 SSE 日志 |

## 常见问题

**筛选时报 scrollIntoView 超时**  
先手动展开筛选区，确认在商品列表 · 全球页面，用最新版 zip。

**面板打不开**  
整个 `TemuAuto` 文件夹需一起复制，不要只拷 exe。

**Chrome 未连接**  
保持 Chrome 打开并已登录；脚本会自动尝试 CDP 或启动专用 Chrome。

## 技术栈

- [playwright-core](https://playwright.dev/) — 浏览器自动化（CDP 连接本地 Chrome）
- [Electron](https://www.electronjs.org/) — 独立桌面控制面板
- Node.js HTTP + SSE — 面板与后端通信

## License

MIT
