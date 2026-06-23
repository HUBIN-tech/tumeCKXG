/**
 * @file paths.js
 * @description 路径解析：开发环境 / Electron 打包后的资源与数据目录
 */
const fs = require('fs');
const path = require('path');

function isElectron() {
  return !!process.versions.electron;
}

function isElectronPackaged() {
  if (!isElectron()) return false;
  try {
    const { app } = require('electron');
    return !!app?.isPackaged;
  } catch {
    return false;
  }
}

/**
 * 应用根目录：开发时为项目根；打包后为 exe 所在目录（数据与日志写在这里）
 */
function getAppRoot() {
  if (isElectronPackaged()) {
    return path.dirname(process.execPath);
  }
  return path.join(__dirname, '..');
}

function resolveAppPath(...segments) {
  return path.join(getAppRoot(), ...segments);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getPublicDir() {
  const candidates = [];

  if (isElectron()) {
    try {
      const { app } = require('electron');
      candidates.push(path.join(app.getAppPath(), 'public'));
    } catch (_) {
      /* ignore */
    }
  }

  candidates.push(
    resolveAppPath('public'),
    path.join(__dirname, '..', 'public'),
  );

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return candidates[0];
}

function getRunDir() {
  return ensureDir(resolveAppPath('.run'));
}

function getChromeProfileDir() {
  return ensureDir(resolveAppPath('chrome-profile'));
}

function getUserDataDir() {
  return ensureDir(resolveAppPath('user-data'));
}

function getScriptsDir() {
  if (isElectronPackaged() && process.resourcesPath) {
    const bundled = path.join(process.resourcesPath, 'scripts');
    if (fs.existsSync(bundled)) return bundled;
  }
  return resolveAppPath('scripts');
}

function getResourcePath(...segments) {
  if (isElectronPackaged() && process.resourcesPath) {
    return path.join(process.resourcesPath, ...segments);
  }
  return resolveAppPath(...segments);
}

module.exports = {
  getAppRoot,
  resolveAppPath,
  ensureDir,
  getPublicDir,
  getRunDir,
  getChromeProfileDir,
  getUserDataDir,
  getScriptsDir,
  getResourcePath,
  isElectronPackaged,
};
