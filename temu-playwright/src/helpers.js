/**
 * @file helpers.js
 * @description DOM 工具与 Temu beast-core 组件操作（筛选、下拉、编辑弹层、导航）
 */
/** @typedef {import('playwright').Page} Page */
/** @typedef {import('playwright').Locator} Locator */

function log(msg, type = 'info') {
  try {
    const { getControl } = require('./control');
    const ctrl = getControl();
    if (ctrl) {
      ctrl.emitLog(msg, type);
      return;
    }
  } catch (_) {
    /* fallback */
  }
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const prefix = { info: 'ℹ', success: '✔', warn: '⚠', error: '✖' }[type] || 'ℹ';
  console.log(`[${time}] ${prefix} ${msg}`);
}

async function sleep(ms) {
  try {
    const { getControl } = require('./control');
    const ctrl = getControl();
    if (ctrl) return ctrl.interruptibleSleep(ms);
  } catch (_) {
    /* fallback */
  }
  return new Promise((r) => setTimeout(r, ms));
}

async function checkControl() {
  try {
    const { isCancelRequested, clearCancelFlag } = require('./run-state');
    if (isCancelRequested()) {
      clearCancelFlag();
      const { CancelError } = require('./control');
      throw new CancelError();
    }
  } catch (e) {
    if (e.name === 'CancelError') throw e;
  }
  const { getControl } = require('./control');
  const ctrl = getControl();
  if (ctrl) await ctrl.check();
}

/**
 * 滚动元素到视口（DOM 滚动，避免 Playwright 可见性误判超时）
 * @param {import('playwright').Locator} locator
 */
async function scrollIntoViewSafe(locator) {
  if (!(await locator.count())) return false;
  try {
    await locator.first().evaluate((node) => {
      let parent = node.parentElement;
      while (parent) {
        const style = getComputedStyle(parent);
        if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
          const rowRect = node.getBoundingClientRect();
          const parentRect = parent.getBoundingClientRect();
          parent.scrollTop += rowRect.top - parentRect.top - parent.clientHeight / 3;
        }
        parent = parent.parentElement;
      }
      node.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    await sleep(150);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * 将筛选区滚入视口（发货模式行常在折叠区内）
 * @param {Page} page
 */
async function ensureFilterAreaVisible(page) {
  await page.evaluate(() => {
    const fold = document.querySelector('[data-testid="twf-fold-btn"]');
    fold?.scrollIntoView({ block: 'start' });
    const labels = [...document.querySelectorAll('[class*="row_label"], [class*="label"]')];
    const label = labels.find((n) => (n.textContent || '').trim() === '发货模式');
    const row = label?.closest('div[class*="__row___"], div[class*="row___"]');
    if (!row) return;
    let parent = row.parentElement;
    while (parent) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
        const rowRect = row.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        parent.scrollTop += rowRect.top - parentRect.top - parent.clientHeight / 3;
      }
      parent = parent.parentElement;
    }
    row.scrollIntoView({ block: 'center' });
  });
  await sleep(250);
}

/**
 * 点击第一个可见的文本元素
 * @param {Page} page
 */
async function clickByText(page, text, options = {}) {
  const { exact = false, timeout = 15000 } = options;
  const locator = exact
    ? page.getByText(text, { exact: true })
    : page.getByText(text, { exact: false });

  const target = locator.first();
  await target.waitFor({ state: 'attached', timeout });
  await scrollIntoViewSafe(target);
  await target.click({ force: true, timeout });
  log(`已点击: ${text}`, 'success');
  return true;
}

/**
 * 关闭遮挡操作的弹窗（待办提醒、公告等）
 * @param {Page} page
 */
async function dismissBlockingModals(page) {
  for (let i = 0; i < 8; i++) {
    const visible = await page
      .locator('[data-testid="beast-core-modal"]:visible')
      .count()
      .catch(() => 0);
    if (!visible) return;

    const closed = await page.evaluate(() => {
      const modals = [...document.querySelectorAll('[data-testid="beast-core-modal"]')].filter(
        (el) => el.offsetParent !== null
      );
      if (!modals.length) return false;
      const modal = modals[modals.length - 1];
      const close =
        modal.querySelector('[data-testid="beast-core-icon-close"]') ||
        modal.querySelector('[class*="close"]');
      if (close) {
        close.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      }
      return false;
    });

    if (closed) {
      log('已关闭遮挡弹窗', 'info');
      await sleep(700);
      continue;
    }

    const xBtn = page
      .locator('[data-testid="beast-core-modal"]:visible [data-testid="beast-core-icon-close"]')
      .last();
    if (await xBtn.isVisible().catch(() => false)) {
      await xBtn.click({ force: true, timeout: 3000 }).catch(() => {});
      log('已关闭遮挡弹窗', 'info');
      await sleep(700);
      continue;
    }

    await page.keyboard.press('Escape');
    await sleep(400);
  }
}

/**
 * 展开筛选区域（beast-core: twf-fold-btn）
 * @param {Page} page
 */
async function expandFilters(page) {
  await dismissBlockingModals(page);

  const foldBtn = page.locator('[data-testid="twf-fold-btn"]');
  const shippingRow = findFormRowByLabel(page, '发货模式');
  const shippingVisible = await shippingRow.isVisible().catch(() => false);

  if (await foldBtn.count()) {
    const text = (await foldBtn.textContent()) || '';
    if (text.includes('展开') || !shippingVisible) {
      await dismissBlockingModals(page);
      await scrollIntoViewSafe(foldBtn);
      await foldBtn.click({ force: true });
      log('已展开筛选区域', 'success');
      await sleep(600);
      await ensureFilterAreaVisible(page);
      return true;
    }
    log('筛选区域已展开', 'info');
    return true;
  }

  const expandTexts = ['展开', '展开筛选', '更多筛选'];
  for (const text of expandTexts) {
    const btn = page.getByText(text, { exact: true });
    if (await btn.first().isVisible().catch(() => false)) {
      await btn.first().click();
      log('已展开筛选区域', 'success');
      await sleep(500);
      return true;
    }
  }
  log('未找到展开按钮，可能已展开', 'info');
  return true;
}

/**
 * 关闭已打开的下拉 portal
 * @param {Page} page
 */
async function closeOpenPortals(page) {
  for (let i = 0; i < 3; i++) {
    const open = await page
      .locator('[data-testid="beast-core-portal-main"], [data-testid="beast-core-portal"]')
      .last()
      .isVisible()
      .catch(() => false);
    if (!open) return;
    await page.keyboard.press('Escape');
    await sleep(300);
  }
}

/**
 * 按 label 精确查找表单行（避免 [class*="row"] 误匹配 row_label）
 * @param {Page|Locator} scope
 */
function findFormRowByLabel(scope, labelText) {
  return scope
    .locator('div[class*="__row___"], div[class*="row___"]')
    .filter({
      has: scope
        .locator('[class*="row_label"], [class*="label"]')
        .getByText(labelText, { exact: true }),
    })
    .first();
}

/**
 * 打开 beast-core 下拉框
 * @param {import('playwright').Locator} scope
 */
async function openBeastSelect(scope) {
  const triggers = [
    scope.locator('[data-testid="beast-core-select-header"]'),
    scope.locator('[data-testid="beast-core-select-htmlInput"]'),
    scope.locator('[data-testid="beast-core-icon-down"]'),
    scope.locator('[data-testid="beast-core-input-suffix"]'),
    scope.locator('[data-testid="beast-core-select"]'),
  ];
  for (const t of triggers) {
    const el = t.first();
    if (await el.count()) {
      await scrollIntoViewSafe(el);
      await el.click({ force: true, timeout: 5000 });
      return true;
    }
  }
  return false;
}

/**
 * DOM 直接点击 portal 选项（绕过 Playwright 可见性误判）
 */
async function clickPortalOptionByDom(page, texts) {
  const needles = [...texts].sort((a, b) => b.length - a.length);
  const picked = await page.evaluate((list) => {
    const norm = (s) => (s || '').replace(/\s+/g, '').trim();
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const roots = [
      ...document.querySelectorAll('[data-testid="beast-core-portal-main"]'),
      ...document.querySelectorAll('[data-testid="beast-core-portal"]'),
    ].filter(visible);
    const root = roots[roots.length - 1];
    if (!root) return null;

    const opts = [...root.querySelectorAll('li[role="option"]')];
    for (const needle of list) {
      const n = norm(needle);
      for (const opt of opts) {
        const t = norm(opt.textContent);
        if (!t) continue;
        if (t === n || t.includes(n)) {
          const target = opt.querySelector('span') || opt;
          target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          target.click();
          return (opt.textContent || '').trim();
        }
      }
    }
    return null;
  }, needles);

  if (picked) {
    await sleep(200);
    log(`已选择选项(DOM): ${picked}`, 'success');
    return true;
  }
  return false;
}

/**
 * 在 portal 下拉面板中选择选项（DOM: portal-main > ul[role=listbox] > li[role=option]）
 * @param {Page} page
 * @param {string[]} [aliases]
 */
async function selectBeastPortalOption(page, optionText, aliases = [], expectedOptions = []) {
  const texts = [...new Set([optionText, ...aliases].filter(Boolean))];
  await sleep(250);

  const panel = page.locator('[data-testid="beast-core-portal-main"]').last();
  const panelText = ((await panel.innerText().catch(() => '')) || '').replace(/\s+/g, '');

  const isWrongPanel =
    /SKC|SKU|SPU/.test(panelText) &&
    !/卖家自发货|合作对接|对接仓/.test(panelText);
  if (isWrongPanel) {
    await closeOpenPortals(page);
    throw new Error('误打开了其他下拉框（商品ID查询），已关闭');
  }

  if (expectedOptions.length) {
    const ok = expectedOptions.some((k) => panelText.includes(k.replace(/\s+/g, '')));
    if (panelText && !ok) {
      await closeOpenPortals(page);
      throw new Error(`下拉面板内容不符: ${panelText.slice(0, 40)}`);
    }
  }

  await page
    .locator('[data-testid="beast-core-portal-main"], [data-testid="beast-core-portal"]')
    .last()
    .waitFor({ state: 'attached', timeout: 10000 })
    .catch(() => {});

  const tryForceClick = async (locator, label) => {
    const el = locator.first();
    if (!(await el.count())) return false;
    try {
      await el.click({ force: true, timeout: 3000 });
      await sleep(200);
      log(`已选择选项: ${label}`, 'success');
      return true;
    } catch (_) {
      return false;
    }
  };

  for (const text of texts) {
    const candidates = [
      panel.locator(`li[role="option"] span:text-is("${text}")`),
      panel.locator(`li[role="option"]:has(span:text-is("${text}"))`),
      panel.locator('ul[role="listbox"] li[role="option"]').filter({ hasText: text }),
      panel.locator('li[role="option"]').filter({ hasText: text }),
      page.locator(`li[role="option"] span:text-is("${text}")`),
      page.getByRole('option', { name: text, exact: true }),
    ];
    for (const loc of candidates) {
      if (await tryForceClick(loc, text)) return true;
    }
  }

  if (await clickPortalOptionByDom(page, texts)) return true;

  const items = page.locator('li[role="option"]');
  const count = await items.count();
  for (let i = 0; i < count; i++) {
    const item = items.nth(i);
    const t = ((await item.textContent()) || '').replace(/\s+/g, '').trim();
    if (!t) continue;
    const matched = texts.some((tx) => {
      const n = tx.replace(/\s+/g, '');
      return t === n || t.includes(n);
    });
    if (matched) {
      await item.click({ force: true });
      await sleep(200);
      log(`已选择选项(遍历): ${t}`, 'success');
      return true;
    }
  }

  const visible = await panel.innerText().catch(() => '');
  throw new Error(
    `未找到下拉选项「${optionText}」${visible ? `，面板内容: ${visible.slice(0, 120)}` : ''}`
  );
}

/**
 * 选择「发货模式」筛选项（专用，避免误点商品ID下拉）
 */
async function selectShippingModeFilter(page, optionText, aliases = []) {
  await dismissBlockingModals(page);
  await closeOpenPortals(page);

  const row = findFormRowByLabel(page, '发货模式');
  if (!(await row.count())) {
    log('未找到「发货模式」筛选行', 'warn');
    return false;
  }

  await ensureFilterAreaVisible(page);
  await scrollIntoViewSafe(row);
  const selectBox = row.locator('[data-testid="beast-core-select"]').first();
  if (!(await selectBox.count())) {
    log('发货模式行内无下拉框', 'warn');
    return false;
  }

  log('定位到「发货模式」下拉框', 'info');

  if (!(await openBeastSelect(selectBox))) {
    return false;
  }
  await sleep(350);

  const expected = ['卖家自发货', '合作对接', '对接仓'];
  try {
    await selectBeastPortalOption(page, optionText, aliases, expected);
  } catch (e) {
    await closeOpenPortals(page);
    await openBeastSelect(selectBox);
    await sleep(350);
    await selectBeastPortalOption(page, optionText, aliases, expected);
  }

  log(`已选择发货模式: ${optionText}`, 'success');
  return true;
}

/**
 * 点击 beast-core 按钮
 * @param {Page} page
 */
async function clickBeastButton(page, text, scope = page) {
  await dismissBlockingModals(page);

  const locators = [
    scope.locator('[data-testid="beast-core-button"]').filter({ hasText: text }),
    scope.getByRole('button', { name: text }),
    scope.getByText(text, { exact: true }),
  ];

  for (const loc of locators) {
    const btn = loc.first();
    if (await btn.count()) {
      await scrollIntoViewSafe(btn);
      await btn.click({ force: true, timeout: 10000 });
      log(`已点击按钮: ${text}`, 'success');
      return true;
    }
  }

  throw new Error(`未找到按钮「${text}」，请确认已在商品列表页`);
}

/**
 * 点击状态 tab（在售中等）
 * @param {Page} page
 */
async function clickStatusTab(page, tabText) {
  const tab = page.locator('[data-testid="beast-core-tab-itemLabel"]').filter({
    hasText: new RegExp(`^${tabText}`),
  }).first();

  if (await tab.count()) {
    await scrollIntoViewSafe(tab);
    await tab.click({ force: true });
    log(`已切换 tab: ${tabText}`, 'success');
    await waitForListTableReady(page, 8000);
    return true;
  }

  await clickByText(page, tabText, { timeout: 8000 });
  await waitForListTableReady(page, 8000);
  return true;
}

/**
 * 填写 beast-core 数字输入框（库存）
 * @param {Page} page
 */
async function fillBeastInputNumber(page, value, scope = page) {
  const inputs = scope.locator('[data-testid="beast-core-inputNumber-htmlInput"]');
  const count = await inputs.count();
  if (count > 0) {
    for (let i = 0; i < count; i++) {
      const input = inputs.nth(i);
      await input.click({ force: true }).catch(() => {});
      await input.fill('');
      await input.fill(String(value));
    }
    log(`已填写库存: ${value}`, 'success');
    return true;
  }

  const pageInput = page.locator('[data-testid="beast-core-inputNumber-htmlInput"]').first();
  if (await pageInput.count()) {
    await pageInput.click({ force: true });
    await pageInput.fill(String(value));
    log(`已填写库存: ${value}`, 'success');
    return true;
  }
  return false;
}

/**
 * 获取发货模式编辑弹层（点击行内编辑图标后出现）
 * @param {Page} page
 */
function getDeliveryModeEditorPanel(page) {
  const portalMain = page
    .locator('[data-testid="beast-core-portal-main"]')
    .filter({ has: page.locator('#shippingMode, [class*="delivery-mode-render"]') })
    .last();
  return portalMain;
}

/**
 * 在编辑弹层中选择发货模式
 * @param {Page} page
 */
async function selectEditorShippingMode(page, targetMode) {
  await closeOpenPortals(page);
  await page.locator('#shippingMode, [id="shippingMode"]').waitFor({ state: 'visible', timeout: 10000 });

  const selectBox = page.locator('#shippingMode [data-testid="beast-core-select"]').first();
  if (!(await selectBox.count())) {
    const editor = getDeliveryModeEditorPanel(page);
    const fallback = editor.locator('[data-testid="beast-core-form-item"]').filter({ hasText: '发货模式' }).locator('[data-testid="beast-core-select"]').first();
    if (!(await fallback.count())) return false;
    await openBeastSelect(fallback);
  } else {
    await scrollIntoViewSafe(selectBox);
    await openBeastSelect(selectBox);
  }
  await sleep(350);
  await selectBeastPortalOption(page, targetMode, [targetMode], ['卖家自发货', '合作对接', '对接仓']);
  return true;
}

/**
 * 在编辑弹层表格中填写「当前库存」
 * @param {Page} page
 */
async function fillEditorCurrentStock(page, value) {
  const editor = getDeliveryModeEditorPanel(page);
  const scope = (await editor.count()) ? editor : page;

  if (await fillBeastInputNumber(page, value, scope)) return true;

  const headerRow = scope.locator('[data-testid="beast-core-table-header-tr"]');
  const headers = headerRow.locator('[data-testid="beast-core-table-th"]');
  const hCount = await headers.count();
  let stockCol = -1;
  for (let i = 0; i < hCount; i++) {
    const t = ((await headers.nth(i).textContent()) || '').trim();
    if (t.includes('当前库存')) {
      stockCol = i;
      break;
    }
  }

  if (stockCol < 0) {
    log('未找到「当前库存」列', 'warn');
    return false;
  }

  const bodyRows = scope.locator('[data-testid="beast-core-table-body-tr"]');
  const rCount = await bodyRows.count();
  for (let r = 0; r < rCount; r++) {
    const cell = bodyRows.nth(r).locator('[data-testid="beast-core-table-td"]').nth(stockCol);
    await cell.scrollIntoViewIfNeeded().catch(() => {});
    await cell.click({ force: true });
    await sleep(200);

    const inp = cell.locator('[data-testid="beast-core-inputNumber-htmlInput"], input[type="text"], input[type="number"]');
    if (await inp.count()) {
      await inp.first().fill(String(value));
    } else {
      await page.keyboard.press('Control+a');
      await page.keyboard.type(String(value));
    }
  }

  log(`已填写当前库存: ${value}`, 'success');
  return true;
}

/**
 * 在指定范围内点击 beast-core「确认」按钮（不要求 isVisible）
 * @param {Page} page
 * @param {Locator} scope
 */
async function clickBeastConfirmButton(page, scope, label = '确认') {
  const btn = scope.locator('[data-testid="beast-core-button"]').filter({ hasText: label }).first();
  if (await btn.count()) {
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.click({ force: true, timeout: 8000 });
    return true;
  }
  const btn2 = scope.getByRole('button', { name: label }).first();
  if (await btn2.count()) {
    await btn2.click({ force: true, timeout: 8000 });
    return true;
  }
  return false;
}

/**
 * 二次确认弹窗：「确认修改发货模式吗？」
 * DOM: body-module__modal > body-module__footer > beast-core-button(BTN_primary)「确认」
 * @param {Page} page
 */
function getShippingModeChangeDialog(page) {
  return page
    .locator('[class*="body-module__modal"]')
    .filter({
      has: page.locator('[class*="body-module__title"]').filter({ hasText: '确认修改发货模式' }),
    })
    .last();
}

/**
 * 等待发货模式修改处理完成（二次确认后约 10~30 秒）
 * @param {Page} page
 */
async function waitForShippingModeUpdate(page) {
  const changeModal = getShippingModeChangeDialog(page);
  await changeModal.waitFor({ state: 'hidden', timeout: 35000 }).catch(() => {});
  await page.locator('#shippingMode').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await sleep(400);
}

/**
 * 二次确认弹窗：「确认修改发货模式吗？」
 * @param {Page} page
 */
async function confirmShippingModeChangeDialog(page) {
  await sleep(300);

  const modal = getShippingModeChangeDialog(page);
  try {
    await modal.waitFor({ state: 'attached', timeout: 15000 });
  } catch {
    log('未出现二次确认弹窗', 'warn');
    return false;
  }

  const footer = modal.locator('[class*="body-module__footer"]').first();
  const scopes = [
    footer,
    modal,
    page.locator('[data-testid="beast-core-modal"]').last(),
    page.locator('[data-testid="beast-core-portal-main"]').last(),
  ];

  for (const scope of scopes) {
    if (!(await scope.count())) continue;
    const primaryBtn = scope
      .locator('[data-testid="beast-core-button"][class*="BTN_primary"]')
      .filter({ hasText: '确认' })
      .first();
    if (await primaryBtn.count()) {
      await primaryBtn.scrollIntoViewIfNeeded().catch(() => {});
      await primaryBtn.click({ force: true, timeout: 8000 });
      log('已点击二次确认: 确认', 'success');
      await waitForShippingModeUpdate(page);
      return true;
    }
    if (await clickBeastConfirmButton(page, scope)) {
      log('已点击二次确认: 确认', 'success');
      await waitForShippingModeUpdate(page);
      return true;
    }
  }

  const clicked = await page.evaluate(() => {
    const modals = [...document.querySelectorAll('[class*="body-module__modal"]')].filter((m) => {
      const title = m.querySelector('[class*="body-module__title"]');
      return title && (title.textContent || '').includes('确认修改发货模式');
    });
    const modal = modals[modals.length - 1];
    if (!modal) return false;
    const footer = modal.querySelector('[class*="body-module__footer"]');
    if (!footer) return false;
    const primary = footer.querySelector('[data-testid="beast-core-button"][class*="BTN_primary"]');
    if (primary && (primary.textContent || '').includes('确认')) {
      primary.click();
      return true;
    }
    for (const b of footer.querySelectorAll('[data-testid="beast-core-button"]')) {
      if ((b.textContent || '').includes('确认')) {
        b.click();
        return true;
      }
    }
    return false;
  });

  if (clicked) {
    log('已点击二次确认: 确认(DOM)', 'success');
    await waitForShippingModeUpdate(page);
    return true;
  }

  throw new Error('未找到二次确认弹窗的「确认」按钮');
}

/**
 * 确认发货模式编辑弹层（确认按钮在 portal-main 的 footer 内）
 * @param {Page} page
 */
async function confirmDeliveryModeEditor(page) {
  await sleep(150);

  const scopes = [
    page
      .locator('[data-testid="beast-core-portal-main"]')
      .filter({ has: page.locator('[class*="delivery-mode-render_footer"], #shippingMode') })
      .last(),
    page.locator('[class*="delivery-mode-render_footer"]').last(),
    page.locator('[data-testid="beast-core-portal-main"]').last(),
    page,
  ];

  let firstConfirmed = false;
  for (const scope of scopes) {
    if (await clickBeastConfirmButton(page, scope)) {
      log('已点击按钮: 确认', 'success');
      firstConfirmed = true;
      break;
    }
  }

  if (!firstConfirmed) {
    const clicked = await page.evaluate(() => {
      const footers = [...document.querySelectorAll('[class*="delivery-mode-render_footer"]')];
      const portals = [...document.querySelectorAll('[data-testid="beast-core-portal-main"]')].filter((p) =>
        p.querySelector('[class*="delivery-mode-render_footer"], #shippingMode'),
      );
      const roots = footers.length ? footers : portals;
      const root = roots[roots.length - 1];
      if (!root) return false;
      const searchRoot = root.matches?.('[class*="delivery-mode-render_footer"]')
        ? root
        : root.querySelector('[class*="delivery-mode-render_footer"]') || root;
      const buttons = searchRoot.querySelectorAll('[data-testid="beast-core-button"]');
      for (const b of buttons) {
        if ((b.textContent || '').includes('确认')) {
          b.click();
          return true;
        }
      }
      return false;
    });

    if (clicked) {
      log('已点击按钮: 确认(DOM)', 'success');
      firstConfirmed = true;
    }
  }

  if (!firstConfirmed) {
    throw new Error('未找到「确认」按钮');
  }

  await sleep(350);
  await confirmShippingModeChangeDialog(page);
  return true;
}

/**
 * 侧边栏导航（优先点击左侧菜单，避免误点页面正文）
 * @param {Page} page
 */
async function navigateMenu(page, ...items) {
  const sidebar = page.locator(
    '[class*="sidebar"], [class*="side-menu"], [class*="SideMenu"], [class*="layout-sider"], nav, aside'
  ).first();

  for (const item of items) {
    let clicked = false;

    if (await sidebar.count()) {
      const menuItem = sidebar.getByText(item, { exact: true }).first();
      if (await menuItem.isVisible().catch(() => false)) {
        await menuItem.click();
        clicked = true;
        log(`已点击菜单: ${item}`, 'success');
      }
    }

    if (!clicked) {
      await clickByText(page, item, { timeout: 20000 });
    }
    await sleep(1000);
  }
}

const AUTH_COOKIE_NAMES = ['AccessToken', 'isLogin', 'seller_temp', 'mallid', 'user_uin'];

/**
 * 检测是否已登录卖家后台
 * @param {Page} page
 */
async function isLoggedIn(page) {
  const url = page.url();
  const cookies = await page.context().cookies();
  const hasAuthCookie = cookies.some((c) => AUTH_COOKIE_NAMES.includes(c.name));

  const onSeller =
    url.includes('agentseller.temu.com') &&
    !url.includes('login') &&
    !url.includes('passport');

  if (hasAuthCookie && onSeller) return true;

  if (onSeller) {
    const body = (await page.textContent('body').catch(() => '')) || '';
    const dashboardHints = ['商品管理', '卖家中心', '首页', '订单管理', '店铺营销'];
    if (dashboardHints.some((hint) => body.includes(hint))) return true;
  }

  return false;
}

/**
 * 等待登录完成（Cookie + 页面内容 + API 响应 三重检测）
 * @param {Page} page
 */
async function waitForLogin(page, timeout = 300000) {
  log('等待登录...（请在浏览器中完成登录）');

  if (await isLoggedIn(page)) {
    log('已处于登录状态', 'success');
    return true;
  }

  return new Promise((resolve, reject) => {
    const start = Date.now();
    let settled = false;

    const done = (reason) => {
      if (settled) return;
      settled = true;
      page.context().off('response', onResponse);
      clearInterval(timer);
      log(`登录成功 (${reason})`, 'success');
      resolve(true);
    };

    const onResponse = (resp) => {
      const url = resp.url();
      if (
        url.includes('agentseller.temu.com/api/') &&
        resp.status() === 200 &&
        /menu|product|goods|robin|seller|auth/i.test(url)
      ) {
        done('API 响应');
      }
    };

    page.context().on('response', onResponse);

    const timer = setInterval(async () => {
      if (Date.now() - start >= timeout) {
        if (!settled) {
          settled = true;
          page.context().off('response', onResponse);
          clearInterval(timer);
          reject(new Error('登录超时，请重试'));
        }
        return;
      }

      if (await isLoggedIn(page)) {
        done('页面检测');
      }
    }, 1000);
  });
}

/**
 * 检测页面是否被权限/登录拦截
 * @param {Page} page
 */
async function getPageBlockReason(page) {
  const url = page.url();
  const body = (await page.textContent('body').catch(() => '')) || '';

  if (body.includes('暂无权限') || body.includes('该区暂无权限')) {
    return '当前页面无访问权限（请在 Chrome 中手动打开：商品管理 → 商品列表 · 全球）';
  }
  if (url.includes('/auth/authentication') || url.includes('login') || url.includes('passport')) {
    return '登录已失效，请重新登录';
  }
  return null;
}

/**
 * 是否已在可用的商品列表页
 * @param {Page} page
 */
async function isProductListPage(page) {
  if (await getPageBlockReason(page)) return false;

  const url = page.url();
  const queryBtn = page.locator('[data-testid="beast-core-button"]').filter({ hasText: '查询' }).first();
  const foldBtn = page.locator('[data-testid="twf-fold-btn"]').first();
  const hasQuery = await queryBtn.isVisible().catch(() => false);
  const hasFold = await foldBtn.isVisible().catch(() => false);

  if (url.includes('/goods/list') && (hasQuery || hasFold)) return true;
  if (hasQuery && (await page.getByText('发货模式').first().isVisible().catch(() => false))) return true;

  return false;
}

/**
 * 切换到全球站点 tab（商品列表常见）
 * @param {Page} page
 */
async function selectGlobalSiteTab(page) {
  const globalTab = page.locator('[data-testid="beast-core-tab-itemLabel"]').filter({ hasText: /^全球$/ }).first();
  const fallback = page.getByText('全球', { exact: true }).first();
  const target = (await globalTab.isVisible().catch(() => false)) ? globalTab : fallback;
  if (await target.isVisible().catch(() => false)) {
    await target.click();
    log('已切换到全球站点', 'info');
    await sleep(1500);
  }
}

/**
 * 等待进入商品列表页（自动导航失败时可手动打开）
 * @param {Page} page
 */
async function waitForProductListPage(page, timeout = 180000) {
  if (await isProductListPage(page)) {
    log('已在商品列表页', 'success');
    return true;
  }

  log('等待进入商品列表页...（请手动打开：商品管理 → 商品列表 · 全球）', 'warn');
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const block = await getPageBlockReason(page);
    if (block) log(block, 'warn');

    if (await isProductListPage(page)) {
      log('已进入商品列表页', 'success');
      await sleep(2000);
      return true;
    }
    await sleep(1500);
  }

  const block = await getPageBlockReason(page);
  if (block) throw new Error(block);
  throw new Error('未能进入商品列表页，请手动打开「商品管理 → 商品列表 · 全球」后重试');
}

/**
 * 确保当前在商品列表页，否则尝试重新导航
 * @param {Page} page
 * @param {object} config
 */
async function ensureProductListReady(page, config) {
  await dismissBlockingModals(page);

  if (await isProductListPage(page)) return true;

  const block = await getPageBlockReason(page);
  if (block) {
    log(`${block}，尝试重新导航...`, 'warn');
    await page.goto(`${config.baseUrl}/goods/list`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    }).catch(() => {});
    await selectGlobalSiteTab(page);
    await dismissBlockingModals(page);
    await sleep(2000);
  }

  if (await isProductListPage(page)) return true;

  const block2 = await getPageBlockReason(page);
  if (block2) throw new Error(block2);
  throw new Error('未在商品列表页，找不到筛选区和「查询」按钮');
}

/**
 * 等待商品列表表格加载完成（替代固定 sleep）
 * @param {Page} page
 */
async function waitForListTableReady(page, timeout = 10000) {
  const rows = page.locator('table tbody tr, [class*="table"] tbody tr');
  await rows.first().waitFor({ state: 'attached', timeout }).catch(() => {});
  await sleep(150);
}

/**
 * 获取有效商品行索引
 * @param {Page} page
 */
async function getProductRowIndices(page) {
  const selectors = [
    'table tbody tr',
    '[class*="table"] tbody tr',
  ];

  for (const sel of selectors) {
    const rows = page.locator(sel);
    const total = await rows.count();
    if (total === 0) continue;

    const indices = [];
    for (let i = 0; i < total; i++) {
      const text = (await rows.nth(i).textContent()) || '';
      if (text.length > 20 && !text.includes('暂无数据')) indices.push(i);
    }
    if (indices.length) return { indices, selector: sel };
  }
  return { indices: [], selector: 'table tbody tr' };
}

let screenshotEnabled = true;

function setScreenshotEnabled(enabled) {
  screenshotEnabled = !!enabled;
}

/**
 * 截图便于调试（可通过 setScreenshotEnabled(false) 关闭）
 * @param {Page} page
 */
async function screenshot(page, name) {
  if (!screenshotEnabled) return;
  const fs = require('fs');
  const path = require('path');
  const { resolveAppPath } = require('./paths');
  const dir = resolveAppPath('screenshots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${Date.now()}.png`);
  await page.screenshot({ path: file, fullPage: true });
  log(`已截图: ${file}`, 'info');
}

module.exports = {
  log,
  sleep,
  checkControl,
  clickByText,
  selectBeastPortalOption,
  clickBeastButton,
  clickStatusTab,
  fillBeastInputNumber,
  confirmDeliveryModeEditor,
  selectEditorShippingMode,
  fillEditorCurrentStock,
  expandFilters,
  dismissBlockingModals,
  closeOpenPortals,
  findFormRowByLabel,
  selectShippingModeFilter,
  scrollIntoViewSafe,
  ensureFilterAreaVisible,
  navigateMenu,
  isLoggedIn,
  waitForLogin,
  waitForProductListPage,
  waitForListTableReady,
  ensureProductListReady,
  getPageBlockReason,
  isProductListPage,
  selectGlobalSiteTab,
  getProductRowIndices,
  screenshot,
  setScreenshotEnabled,
};
