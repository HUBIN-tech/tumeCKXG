/**
 * 拦截 fetch/XHR，捕获 anti-content 与商品相关 API
 */
(() => {
  const capturedApis = [];
  const MAX_CAPTURE = 200;

  function recordApi(url, method, body, response, headers) {
    if (!url.includes('agentseller.temu.com')) return;
    if (!url.includes('/api/')) return;

    const entry = {
      url,
      method,
      body: typeof body === 'string' ? body : JSON.stringify(body),
      response,
      headers: { ...headers },
      time: Date.now(),
    };

    capturedApis.unshift(entry);
    if (capturedApis.length > MAX_CAPTURE) capturedApis.pop();

    window.dispatchEvent(new CustomEvent('temu-api-captured', { detail: entry }));

    // 持久化商品相关 API
    const productKeywords = ['goods', 'product', 'sku', 'ship', 'stock', 'inventory', 'menu'];
    const isRelevant = productKeywords.some((k) => url.toLowerCase().includes(k));
    if (isRelevant) {
      chrome.storage?.local?.get(['capturedProductApis'], (result) => {
        const list = result.capturedProductApis || [];
        list.unshift(entry);
        chrome.storage?.local?.set({ capturedProductApis: list.slice(0, 50) });
      });
    }
  }

  // 拦截 fetch
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const [input, init = {}] = args;
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || 'GET').toUpperCase();
    const headers = init.headers || {};

    if (headers['anti-content']) {
      window.__TEMU_ANTI_CONTENT__ = headers['anti-content'];
    }

    const response = await origFetch.apply(this, args);

    try {
      const clone = response.clone();
      const text = await clone.text();
      let parsed = text;
      try {
        parsed = JSON.parse(text);
      } catch (_) {
        /* keep text */
      }
      recordApi(url, method, init.body, parsed, headers);
    } catch (_) {
      /* ignore */
    }

    return response;
  };

  // 拦截 XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._temuUrl = url;
    this._temuMethod = method;
    this._temuHeaders = {};
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    this._temuHeaders = this._temuHeaders || {};
    this._temuHeaders[name] = value;
    if (name.toLowerCase() === 'anti-content') {
      window.__TEMU_ANTI_CONTENT__ = value;
    }
    return origSetHeader.call(this, name, value);
  };

  XMLHttpRequest.prototype.send = function (body) {
    this.addEventListener('load', function () {
      let parsed = this.responseText;
      try {
        parsed = JSON.parse(this.responseText);
      } catch (_) {
        /* keep text */
      }
      recordApi(this._temuUrl, this._temuMethod, body, parsed, this._temuHeaders || {});
    });
    return origSend.call(this, body);
  };

  window.TemuApiCapture = {
    getCaptured: () => [...capturedApis],
    clear: () => {
      capturedApis.length = 0;
    },
  };
})();
