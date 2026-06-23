/**
 * Temu 商品列表自动化：筛选合作对接仓发货 -> 改为卖家自发货 + 库存1000
 */
const TemuAutomation = (() => {
  const {
    sleep,
    log,
    clickByText,
    selectAntDropdown,
    fillInput,
    navigateMenu,
    expandFilters,
    findByText,
    getMallId,
  } = TemuUtils;

  let running = false;
  let shouldStop = false;

  const CONFIG = {
    sourceShippingMode: '合作对接仓发货',
    targetShippingMode: '卖家自发货',
    targetStock: 1000,
    saleStatus: '在售中',
    delayBetweenProducts: 1500,
    delayAfterQuery: 2000,
  };

  function stop() {
    shouldStop = true;
    log('收到停止指令', 'warn');
  }

  function isRunning() {
    return running;
  }

  /** 步骤1: 导航到商品列表 */
  async function goToProductList() {
    log('导航: 商品管理 -> 商品列表');
    const currentUrl = location.href;
    if (currentUrl.includes('goods/list') || currentUrl.includes('product/list')) {
      log('已在商品列表页', 'success');
      return true;
    }

    // 尝试侧边栏导航
    const menuOk = await navigateMenu('商品管理', '商品列表');
    if (menuOk) {
      await sleep(1500);
      return true;
    }

    // 备用：直接跳转常见路径
    const paths = [
      '/goods/list',
      '/product/list',
      '/main/goods/list',
      '/seller/goods/list',
    ];
    for (const p of paths) {
      try {
        history.pushState({}, '', p);
        window.dispatchEvent(new PopStateEvent('popstate'));
        await sleep(2000);
        if (document.body.textContent.includes('商品列表')) {
          log('通过路由跳转成功', 'success');
          return true;
        }
      } catch (_) {
        /* continue */
      }
    }

    log('请手动进入「商品管理 -> 商品列表」后重新运行', 'warn');
    return false;
  }

  /** 步骤2: 设置筛选条件并查询 */
  async function applyFilters(config = CONFIG) {
    log('展开筛选条件...');
    await expandFilters();
    await sleep(500);

    log(`设置发货模式: ${config.sourceShippingMode}`);
    await selectAntDropdown('发货模式', config.sourceShippingMode);
    await sleep(400);

    // 部分页面发货模式是独立筛选项
    const shippingLabels = findByText('发货模式', document);
    for (const label of shippingLabels) {
      const parent = label.closest('.ant-form-item, [class*="filter"], tr, div');
      const select = parent?.querySelector('.ant-select');
      if (select) {
        select.click();
        await sleep(400);
        await clickByText(config.sourceShippingMode, { timeout: 3000 });
        break;
      }
    }

    log('点击查询...');
    await clickByText('查询', { exact: true, timeout: 5000 });
    await sleep(config.delayAfterQuery);

    log(`切换到状态: ${config.saleStatus}`);
    await clickByText(config.saleStatus, { timeout: 8000 });
    await sleep(1000);

    return true;
  }

  /** 查找商品行 */
  function findProductRows() {
    const selectors = [
      '.ant-table-tbody tr.ant-table-row',
      '.ant-table-tbody tr[data-row-key]',
      'table tbody tr',
      '[class*="goods-list"] [class*="row"]',
      '[class*="product-list"] tr',
    ];

    for (const sel of selectors) {
      const rows = [...document.querySelectorAll(sel)].filter((r) => {
        const text = r.textContent || '';
        return text.length > 20 && !text.includes('暂无数据');
      });
      if (rows.length > 0) return rows;
    }
    return [];
  }

  /** 在单行内修改发货模式 */
  async function changeShippingModeInRow(row, targetMode) {
    const modeCell = [...row.querySelectorAll('td, [class*="cell"]')].find((cell) =>
      cell.textContent?.includes('发货') || cell.textContent?.includes('自发货') || cell.textContent?.includes('对接仓')
    );

    const scope = modeCell || row;

    // 查找行内下拉或编辑按钮
    const select = scope.querySelector('.ant-select, select, [role="combobox"]');
    if (select) {
      select.click();
      await sleep(400);
      return clickByText(targetMode, { timeout: 3000 });
    }

    // 查找"修改"/"编辑"链接
    const editLinks = findByText('修改', scope).concat(findByText('编辑', scope));
    if (editLinks.length > 0) {
      editLinks[0].click();
      await sleep(800);
      await selectAntDropdown('发货模式', targetMode);
      return true;
    }

    // 整行操作列
    const opCell = row.querySelector('[class*="operation"], td:last-child') || row.lastElementChild;
    const opBtn = opCell?.querySelector('a, button, span[class*="link"]');
    if (opBtn) {
      opBtn.click();
      await sleep(600);
      const menuItems = document.querySelectorAll('.ant-dropdown-menu-item, [class*="menu-item"]');
      for (const item of menuItems) {
        if (item.textContent?.includes('发货') || item.textContent?.includes('库存')) {
          item.click();
          await sleep(800);
          break;
        }
      }
      await selectAntDropdown('发货模式', targetMode);
      return true;
    }

    return false;
  }

  /** 在弹窗/行内设置库存 */
  async function setStockInModal(stock) {
    await sleep(500);

    const stockLabels = ['库存', '可售库存', '库存数量', 'stock'];
    for (const label of stockLabels) {
      const ok = await fillInput(label, stock);
      if (ok) break;
    }

    // 确认提交
    const confirmTexts = ['确定', '确认', '提交', '保存'];
    for (const text of confirmTexts) {
      const els = findByText(text, document);
      const btn = els.find(
        (el) =>
          el.tagName === 'BUTTON' ||
          el.className?.toString().includes('primary') ||
          el.className?.toString().includes('confirm')
      );
      if (btn) {
        btn.click();
        log(`已提交，库存=${stock}`, 'success');
        await sleep(800);
        return true;
      }
    }

    log('未找到确认按钮', 'warn');
    return false;
  }

  /** 处理单个商品行 */
  async function processRow(row, index, config) {
    log(`处理第 ${index + 1} 个商品...`);

    row.scrollIntoView({ block: 'center' });
    await sleep(300);

    const modeChanged = await changeShippingModeInRow(row, config.targetShippingMode);
    if (!modeChanged) {
      log(`第 ${index + 1} 个商品: 未能修改发货模式，尝试弹窗方式`, 'warn');
      // 双击行或点击发货模式文字
      const modeText = findByText('合作对接', row)[0] || findByText('对接仓', row)[0];
      if (modeText) {
        modeText.click();
        await sleep(600);
        await clickByText(config.targetShippingMode, { timeout: 3000 });
      }
    }

    await sleep(500);
    await setStockInModal(config.targetStock);

    // 关闭可能残留的弹窗
    const closeBtns = document.querySelectorAll('.ant-modal-close, [aria-label="Close"]');
    closeBtns.forEach((b) => b.click());
    await sleep(300);

    return true;
  }

  /** 尝试 API 批量更新 */
  async function tryApiBatchUpdate(config) {
    const mallid = getMallId();
    if (!mallid) {
      log('未获取到 mallid，跳过 API 模式', 'warn');
      return false;
    }

    return new Promise((resolve) => {
      chrome.storage.local.get(['capturedProductApis', 'apiEndpoints'], async (result) => {
        const endpoints = result.apiEndpoints || {};
        const listUrl = endpoints.listUrl;
        const updateUrl = endpoints.updateUrl;

        if (!listUrl || !updateUrl) {
          log('API 端点未配置，使用 UI 自动化模式', 'info');
          resolve(false);
          return;
        }

        try {
          log('尝试 API 批量更新...');
          const listResp = await fetch(listUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              mallid,
              'anti-content': window.__TEMU_ANTI_CONTENT__ || '',
            },
            credentials: 'include',
            body: JSON.stringify({
              page: 1,
              pageSize: 100,
              shippingMode: 2, // 合作对接仓，具体值需从捕获的请求中确认
              saleStatus: 1, // 在售中
            }),
          });

          const listData = await listResp.json();
          const products = listData?.result?.list || listData?.data?.list || [];

          if (!products.length) {
            log('API 未返回商品，回退 UI 模式', 'warn');
            resolve(false);
            return;
          }

          log(`API 找到 ${products.length} 个商品`);
          for (const p of products) {
            if (shouldStop) break;
            await fetch(updateUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                mallid,
                'anti-content': window.__TEMU_ANTI_CONTENT__ || '',
              },
              credentials: 'include',
              body: JSON.stringify({
                goodsId: p.goodsId || p.id,
                shippingMode: 1, // 卖家自发货
                stock: config.targetStock,
              }),
            });
            await sleep(500);
          }

          log('API 批量更新完成', 'success');
          resolve(true);
        } catch (e) {
          log(`API 更新失败: ${e.message}，回退 UI 模式`, 'warn');
          resolve(false);
        }
      });
    });
  }

  /** 主流程 */
  async function run(userConfig = {}) {
    if (running) {
      log('任务已在运行中', 'warn');
      return { success: false, message: '任务已在运行' };
    }

    running = true;
    shouldStop = false;
    const config = { ...CONFIG, ...userConfig };
    const stats = { processed: 0, failed: 0, total: 0 };

    try {
      log('========== 开始自动化任务 ==========');

      const navigated = await goToProductList();
      if (!navigated && shouldStop) throw new Error('用户停止');

      // 优先尝试 API
      const apiDone = await tryApiBatchUpdate(config);
      if (apiDone) {
        return { success: true, message: 'API 批量更新完成', stats };
      }

      await applyFilters(config);
      if (shouldStop) throw new Error('用户停止');

      let page = 1;
      while (!shouldStop) {
        const rows = findProductRows();
        stats.total += rows.length;

        if (rows.length === 0) {
          log('当前页无商品数据', 'warn');
          break;
        }

        log(`第 ${page} 页，共 ${rows.length} 个商品`);

        for (let i = 0; i < rows.length; i++) {
          if (shouldStop) break;
          try {
            await processRow(rows[i], i, config);
            stats.processed++;
          } catch (e) {
            stats.failed++;
            log(`第 ${i + 1} 个商品处理失败: ${e.message}`, 'error');
          }
          await sleep(config.delayBetweenProducts);
        }

        // 下一页
        const nextBtn = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)');
        if (nextBtn && !shouldStop) {
          nextBtn.click();
          await sleep(config.delayAfterQuery);
          page++;
        } else {
          break;
        }
      }

      log(`========== 任务完成: 成功 ${stats.processed}, 失败 ${stats.failed} ==========`, 'success');
      return { success: true, message: '任务完成', stats };
    } catch (e) {
      log(`任务异常: ${e.message}`, 'error');
      return { success: false, message: e.message, stats };
    } finally {
      running = false;
    }
  }

  return { run, stop, isRunning, CONFIG };
})();

if (typeof window !== 'undefined') {
  window.TemuAutomation = TemuAutomation;
}
