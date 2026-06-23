/**
 * @file navigation.js
 * @description 通过菜单 API 导航到商品列表页
 */
const { log, sleep, waitForProductListPage } = require('./helpers');

/**
 * 从菜单 API 获取路由
 * @param {import('playwright').Page} page
 * @param {string} menuName
 */
async function getMenuRoute(page, menuName) {
  const data = await page.evaluate(async () => {
    const resp = await fetch('https://agentseller.temu.com/api/seller/auth/menu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ showGlobalMenu: true }),
    });
    return resp.json();
  });

  const menus = data?.result?.menuList || [];
  const item = menus.find((m) => m.menuName === menuName);
  return item?.menuRoute || '';
}

/**
 * 通过菜单 API 跳转到商品列表
 * @param {import('playwright').Page} page
 * @param {string} baseUrl
 */
async function navigateToProductListViaApi(page, baseUrl) {
  const route = await getMenuRoute(page, '商品列表');
  if (!route) {
    log('菜单 API 未返回商品列表路由', 'warn');
    return false;
  }

  const url = route.startsWith('http') ? route : `${baseUrl}${route}`;
  log(`菜单 API 导航: ${url}`);
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  });
  await sleep(3000);
  return true;
}

module.exports = { getMenuRoute, navigateToProductListViaApi };
