/**
 * DOM 操作与等待工具
 */
const TemuUtils = (() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const log = (msg, type = 'info') => {
    const prefix = '[Temu自动化]';
    const styles = {
      info: 'color:#1677ff',
      success: 'color:#52c41a',
      warn: 'color:#faad14',
      error: 'color:#ff4d4f',
    };
    console.log(`%c${prefix} ${msg}`, styles[type] || styles.info);
    window.dispatchEvent(
      new CustomEvent('temu-auto-log', { detail: { msg, type, time: Date.now() } })
    );
  };

  /** 通过文本查找可见元素 */
  function findByText(text, root = document, exact = false) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const matches = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const content = node.textContent?.trim() || '';
      const hit = exact ? content === text : content.includes(text);
      if (hit) {
        let el = node.parentElement;
        while (el && el !== root) {
          if (el.offsetParent !== null || el.getClientRects().length > 0) {
            matches.push(el);
            break;
          }
          el = el.parentElement;
        }
      }
    }
    return matches;
  }

  /** 点击包含指定文本的第一个可见元素 */
  async function clickByText(text, options = {}) {
    const { exact = false, timeout = 15000, retries = 3, tagFilter = null } = options;
    const start = Date.now();

    while (Date.now() - start < timeout) {
      let elements = findByText(text, document, exact);
      if (tagFilter) {
        elements = elements.filter((el) => el.tagName.toLowerCase() === tagFilter.toLowerCase());
      }
      elements = elements.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      if (elements.length > 0) {
        const target = elements[0];
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        await sleep(300);
        target.click();
        log(`已点击: ${text}`, 'success');
        return true;
      }
      await sleep(500);
    }

    if (retries > 0) {
      log(`未找到 "${text}"，重试中...`, 'warn');
      await sleep(1000);
      return clickByText(text, { ...options, retries: retries - 1, timeout: 5000 });
    }

    log(`找不到元素: ${text}`, 'error');
    return false;
  }

  /** 等待元素出现 */
  async function waitFor(selector, timeout = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const el = document.querySelector(selector);
      if (el) return el;
      await sleep(200);
    }
    return null;
  }

  /** Ant Design 下拉选择 */
  async function selectAntDropdown(labelText, optionText) {
    const labels = findByText(labelText, document, true);
    for (const label of labels) {
      const formItem = label.closest('.ant-form-item, [class*="form-item"], [class*="FormItem"]');
      if (!formItem) continue;

      const select = formItem.querySelector(
        '.ant-select, [class*="select"], [role="combobox"]'
      );
      if (!select) continue;

      select.click();
      await sleep(500);

      const options = document.querySelectorAll(
        '.ant-select-item-option, [class*="select-item"], [role="option"]'
      );
      for (const opt of options) {
        if (opt.textContent?.includes(optionText)) {
          opt.click();
          log(`已选择 ${labelText} -> ${optionText}`, 'success');
          await sleep(400);
          return true;
        }
      }
    }

    // 备用：直接点击页面上出现的选项
    const clicked = await clickByText(optionText, { timeout: 3000 });
    if (clicked) {
      log(`已选择(备用) ${labelText} -> ${optionText}`, 'success');
      return true;
    }

    log(`下拉选择失败: ${labelText} -> ${optionText}`, 'error');
    return false;
  }

  /** 填写输入框 */
  async function fillInput(selectorOrLabel, value) {
    let input = null;

    if (selectorOrLabel.startsWith('#') || selectorOrLabel.startsWith('.')) {
      input = document.querySelector(selectorOrLabel);
    } else {
      const labels = findByText(selectorOrLabel, document, true);
      for (const label of labels) {
        const formItem = label.closest('.ant-form-item, [class*="form-item"]');
        input = formItem?.querySelector('input, textarea') || label.parentElement?.querySelector('input');
        if (input) break;
      }
    }

    if (!input) {
      log(`找不到输入框: ${selectorOrLabel}`, 'error');
      return false;
    }

    input.focus();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(100);

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(input, String(value));
    } else {
      input.value = String(value);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    log(`已填写 ${selectorOrLabel}: ${value}`, 'success');
    return true;
  }

  /** 点击侧边栏菜单 */
  async function navigateMenu(...menuItems) {
    for (const item of menuItems) {
      const ok = await clickByText(item, { timeout: 10000 });
      if (!ok) return false;
      await sleep(800);
    }
    return true;
  }

  /** 展开筛选区域 */
  async function expandFilters() {
    const expandTexts = ['展开', '展开筛选', '更多筛选', '高级筛选'];
    for (const text of expandTexts) {
      const els = findByText(text, document);
      const expandBtn = els.find((el) => {
        const cls = el.className?.toString() || '';
        return (
          cls.includes('expand') ||
          cls.includes('collapse') ||
          el.tagName === 'BUTTON' ||
          el.tagName === 'A' ||
          el.getAttribute('role') === 'button'
        );
      });
      if (expandBtn) {
        expandBtn.click();
        log('已展开筛选区域', 'success');
        await sleep(600);
        return true;
      }
    }
    log('筛选区域可能已展开或未找到展开按钮', 'warn');
    return true;
  }

  /** 获取 mallid */
  function getMallId() {
    return (
      document.cookie.match(/mallid=(\d+)/)?.[1] ||
      localStorage.getItem('mallid') ||
      sessionStorage.getItem('mallid') ||
      ''
    );
  }

  /** 获取 anti-content（从页面请求头拦截缓存） */
  function getAntiContent() {
    return window.__TEMU_ANTI_CONTENT__ || '';
  }

  return {
    sleep,
    log,
    findByText,
    clickByText,
    waitFor,
    selectAntDropdown,
    fillInput,
    navigateMenu,
    expandFilters,
    getMallId,
    getAntiContent,
  };
})();

if (typeof window !== 'undefined') {
  window.TemuUtils = TemuUtils;
}
