/**
 * Background service worker
 */
const logs = [];

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'LOG') {
    logs.unshift({ ...msg.data, tabId: sender.tab?.id });
    if (logs.length > 200) logs.pop();
  }
  if (msg.type === 'API_CAPTURED') {
    analyzeCapturedApi(msg.data);
  }
  sendResponse({ ok: true });
  return false;
});

/** 从捕获的 API 中推断商品列表/更新端点 */
function analyzeCapturedApi(entry) {
  const url = entry.url || '';
  const body = entry.body || '';
  const resp = entry.response;

  chrome.storage.local.get(['apiEndpoints'], (result) => {
    const endpoints = result.apiEndpoints || {};

    // 商品列表
    if (
      (url.includes('goods') || url.includes('product')) &&
      (url.includes('list') || url.includes('query') || url.includes('page'))
    ) {
      if (body.includes('shipping') || body.includes('saleStatus') || resp?.result?.list) {
        endpoints.listUrl = url;
        endpoints.listSample = { body, response: resp };
      }
    }

    // 发货模式/库存更新
    if (
      url.includes('ship') ||
      url.includes('stock') ||
      url.includes('inventory') ||
      (body.includes('shippingMode') && !url.includes('list'))
    ) {
      endpoints.updateUrl = url;
      endpoints.updateSample = { body, response: resp };
    }

    if (Object.keys(endpoints).length) {
      chrome.storage.local.set({ apiEndpoints: endpoints });
    }
  });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id) {
    chrome.action.openPopup?.();
  }
});
