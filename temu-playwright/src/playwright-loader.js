/**
 * @file playwright-loader.js
 * @description 加载 playwright-core（打包后从 resources 目录加载）
 */
const fs = require('fs');
const path = require('path');
const { resolveAppPath, getResourcePath, isElectronPackaged } = require('./paths');

function getExternalPlaywrightPath() {
  const candidates = [
    getResourcePath('playwright-core'),
    resolveAppPath('node_modules', 'playwright-core'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return null;
}

function loadPlaywrightCore() {
  if (isElectronPackaged()) {
    const external = getExternalPlaywrightPath();
    if (external) return require(external);
  }
  return require('playwright-core');
}

module.exports = { loadPlaywrightCore };
