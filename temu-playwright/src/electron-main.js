/**
 * @file electron-main.js
 * @description Electron 入口：启动内置 HTTP 服务并打开独立控制面板窗口
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { getAppRoot } = require('./paths');
const { startServer, getPort } = require('./server');

let mainWindow = null;

async function createWindow() {
  process.chdir(getAppRoot());
  process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1';

  await startServer();
  const port = getPort();
  const url = `http://127.0.0.1:${port}`;

  mainWindow = new BrowserWindow({
    width: 1024,
    height: 760,
    minWidth: 860,
    minHeight: 620,
    title: 'Temu 发货模式自动化',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.loadURL(url);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(createWindow).catch((err) => {
    console.error('[启动失败]', err);
    app.quit();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
