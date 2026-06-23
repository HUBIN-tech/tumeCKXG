/**
 * @file automation.js
 * @description 核心业务流程：导航 → 筛选 → 逐行修改发货模式与库存
 */
const {
  log,
  sleep,
  clickBeastButton,
  clickStatusTab,
  confirmDeliveryModeEditor,
  selectEditorShippingMode,
  fillEditorCurrentStock,
  expandFilters,
  navigateMenu,
  waitForProductListPage,
  waitForListTableReady,
  ensureProductListReady,
  selectGlobalSiteTab,
  getProductRowIndices,
  screenshot,
  checkControl,
  dismissBlockingModals,
  closeOpenPortals,
  selectShippingModeFilter,
  isProductListPage,
  scrollIntoViewSafe,
  ensureFilterAreaVisible,
} = require('./helpers');const { navigateToProductListViaApi } = require('./navigation');
const { CancelError } = require('./control');

function setStep(step) {
  try {
    const { getControl } = require('./control');
    const ctrl = getControl();
    if (ctrl) ctrl.setStep(step);
  } catch (_) {
    /* ignore */
  }
}

async function goToProductList(page, config) {
  if (config.skipNavigation && (await isProductListPage(page))) {
    log('已在商品列表页，跳过导航（保留当前页面）', 'success');
    await dismissBlockingModals(page);
    return;
  }

  log('导航: 商品管理 -> 商品列表');

  const url = page.url();
  if (!url.includes('agentseller.temu.com')) {
    await page.goto(config.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2000);
  }

  try {
    await waitForProductListPage(page, 3000);
    return;
  } catch (_) {
    /* continue */
  }

  try {
    await navigateToProductListViaApi(page, config.baseUrl);
    await waitForProductListPage(page, 15000);
    return;
  } catch (_) {
    log('菜单 API 导航失败，尝试侧边栏', 'warn');
  }

  try {
    await navigateMenu(page, '商品管理', '商品列表');
    await sleep(2000);
    await waitForProductListPage(page, 10000);
    return;
  } catch (_) {
    log('侧边栏导航失败，尝试直接 URL', 'warn');
  }

  for (const p of ['/goods/list']) {
    await page.goto(`${config.baseUrl}${p}`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await selectGlobalSiteTab(page);
    await dismissBlockingModals(page);
    await sleep(3000);
    try {
      await waitForProductListPage(page, 8000);
      log(`通过 URL 进入: ${p}`, 'success');
      return;
    } catch (_) {
      /* next */
    }
  }

  await waitForProductListPage(page, config.manualNavTimeout || 180000);
  await dismissBlockingModals(page);
}

async function applyFilters(page, config) {
  log('设置筛选条件...');
  await ensureProductListReady(page, config);
  await dismissBlockingModals(page);
  await expandFilters(page);
  await ensureFilterAreaVisible(page);
  await sleep(200);
  await dismissBlockingModals(page);

  log(`发货模式: ${config.sourceMode}`);
  const modeAliases = config.sourceModeAliases || [];
  await closeOpenPortals(page);

  let modeSelected = await selectShippingModeFilter(page, config.sourceMode, modeAliases);
  if (!modeSelected) {
    for (const alias of modeAliases) {
      if (alias === config.sourceMode) continue;
      modeSelected = await selectShippingModeFilter(page, alias, modeAliases);
      if (modeSelected) break;
    }
  }
  if (!modeSelected) {
    throw new Error('未找到「发货模式」筛选行，请确认筛选区已展开');
  }
  await sleep(200);

  log('点击查询');
  await clickBeastButton(page, '查询');
  await waitForListTableReady(page);

  log(`切换状态: ${config.saleStatus}`);
  await clickStatusTab(page, config.saleStatus);
}

/**
 * 行内编辑发货模式：点击编辑图标 → 选卖家自发货 → 填库存 → 确认
 * @param {import('playwright').Page} page
 * @param {import('playwright').Locator} row
 * @param {object} config
 */
async function editRowShippingAndStock(page, row, config) {
  const deliveryCell = row.locator('[class*="delivery-mode-render"]').first();
  if (!(await deliveryCell.count())) {
    log('未找到发货模式单元格', 'warn');
    return false;
  }

  const modeText = ((await deliveryCell.locator('[class*="modeText"]').textContent()) || '').trim();
  const isWarehouseMode =
    modeText.includes('合作对接') ||
    modeText.includes('对接仓') ||
    modeText.includes('对接合作');

  if (!isWarehouseMode) {
    log(`当前模式「${modeText}」，非合作对接仓，跳过`, 'info');
    return null;
  }

  const editIcon = deliveryCell.locator('[data-testid="beast-core-icon-edit"]').first();
  await scrollIntoViewSafe(editIcon);
  await editIcon.click({ force: true });
  log('已点击发货模式编辑图标', 'success');

  try {
    await page.locator('#shippingMode, [id="shippingMode"]').waitFor({ state: 'visible', timeout: 10000 });
  } catch (_) {
    log('编辑弹层未打开', 'warn');
    return false;
  }

  const modeOk = await selectEditorShippingMode(page, config.targetMode);
  if (!modeOk) {
    log('未能选择卖家自发货', 'warn');
    await closeOpenPortals(page);
    return false;
  }
  log(`已选择发货模式: ${config.targetMode}`, 'success');
  await sleep(250);

  const stockOk = await fillEditorCurrentStock(page, config.targetStock);
  if (!stockOk) {
    log(`未能填写当前库存 ${config.targetStock}`, 'warn');
    return false;
  }
  await sleep(150);

  await confirmDeliveryModeEditor(page);
  return true;
}

async function processRow(page, row, index, config, stats) {
  log(`处理第 ${index + 1} 个商品...`);
  await scrollIntoViewSafe(row);
  await sleep(100);

  if (config.dryRun) {
    log(`[dry-run] 跳过修改第 ${index + 1} 个商品`, 'info');
    stats.skipped++;
    return 'skip';
  }

  const result = await editRowShippingAndStock(page, row, config);
  if (result === null) {
    stats.skipped++;
    return 'skip';
  }
  if (!result) {
    log(`第 ${index + 1} 个商品处理失败`, 'warn');
    await screenshot(page, `row-fail-${index + 1}`);
    return 'fail';
  }

  stats.modified++;
  log(`第 ${index + 1} 个商品已改为${config.targetMode}，库存${config.targetStock}`, 'success');
  return 'modified';
}

async function verifyShopComplete(page) {
  const { indices } = await getProductRowIndices(page);
  return indices.length === 0;
}

async function runAutomation(page, config) {
  const stats = {
    processed: 0,
    failed: 0,
    total: 0,
    modified: 0,
    skipped: 0,
    completed: false,
  };

  log('========== 开始自动化任务 ==========');
  await dismissBlockingModals(page);
  setStep('导航到商品列表');
  await goToProductList(page, config);
  setStep('设置筛选条件');
  await applyFilters(page, config);
  await screenshot(page, 'after-filter');

  setStep('处理商品列表');
  for (let pageNum = 1; pageNum <= config.maxPages; pageNum++) {
    await checkControl();
    const { indices, selector } = await getProductRowIndices(page);
    stats.total += indices.length;

    if (indices.length === 0) {
      log('筛选结果为空：店铺中「合作对接仓发货」商品已全部修改完成', 'success');
      stats.completed = true;
      break;
    }

    log(`第 ${pageNum} 页，共 ${indices.length} 个商品`);
    setStep(`处理第 ${pageNum} 页 (${indices.length} 个商品)`);

    for (let i = 0; i < indices.length; i++) {
      await checkControl();
      const row = page.locator(selector).nth(indices[i]);
      let rowStatus = 'fail';
      try {
        rowStatus = await processRow(page, row, i, config, stats);
        if (rowStatus !== 'fail') stats.processed++;
        else stats.failed++;
      } catch (e) {
        if (e instanceof CancelError) throw e;
        stats.failed++;
        log(`第 ${i + 1} 个商品失败: ${e.message}`, 'error');
        await screenshot(page, `error-p${pageNum}-r${i + 1}`);
      }
      const rowDelays = { skip: 150, modified: 200, fail: 300 };
      await sleep(rowDelays[rowStatus] ?? config.delay);
    }

    await checkControl();
    const nextBtn = page.locator('[class*="pagination"]').getByText('下一页').or(
      page.locator('[aria-label="下一页"], [class*="next"]')
    );
    if (await nextBtn.first().isVisible().catch(() => false)) {
      await nextBtn.first().click();
      await waitForListTableReady(page);
    } else {
      break;
    }
  }

  if (config.verifyComplete && !stats.completed) {
    setStep('复核是否全部完成');
    log('正在复核是否还有未修改商品...', 'info');
    await dismissBlockingModals(page);
    await clickBeastButton(page, '查询').catch(() => {});
    await waitForListTableReady(page);
    if (await verifyShopComplete(page)) {
      stats.completed = true;
      log('复核通过：店铺全部修改完成', 'success');
    }
  }

  if (stats.completed) {
    log('========== 店铺全部修改完成，脚本结束 ==========', 'success');
  } else {
    log(
      `========== 完成: 修改 ${stats.modified}, 跳过 ${stats.skipped}, 失败 ${stats.failed}, 共 ${stats.total} ==========`,
      'success'
    );
  }
  return stats;
}

module.exports = { runAutomation, goToProductList, applyFilters };
