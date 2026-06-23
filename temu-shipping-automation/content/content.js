/**
 * Content script 消息桥接
 */
(() => {
  const logs = [];
  const MAX_LOGS = 100;

  window.addEventListener('temu-auto-log', (e) => {
    logs.unshift(e.detail);
    if (logs.length > MAX_LOGS) logs.pop();
    chrome.runtime.sendMessage({ type: 'LOG', data: e.detail }).catch(() => {});
  });

  window.addEventListener('temu-api-captured', (e) => {
    chrome.runtime.sendMessage({ type: 'API_CAPTURED', data: e.detail }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      switch (msg.type) {
        case 'START_AUTOMATION': {
          const result = await TemuAutomation.run(msg.config || {});
          sendResponse(result);
          break;
        }
        case 'STOP_AUTOMATION': {
          TemuAutomation.stop();
          sendResponse({ success: true });
          break;
        }
        case 'GET_STATUS': {
          sendResponse({
            running: TemuAutomation.isRunning(),
            logs: logs.slice(0, 20),
            mallid: TemuUtils.getMallId(),
            url: location.href,
          });
          break;
        }
        case 'GET_CAPTURED_APIS': {
          sendResponse({
            apis: window.TemuApiCapture?.getCaptured() || [],
          });
          break;
        }
        case 'PING': {
          sendResponse({ ok: true, url: location.href });
          break;
        }
        default:
          sendResponse({ error: 'unknown message' });
      }
    })();
    return true;
  });

  console.log(
    '%c[Temu自动化] 插件已加载 - 点击扩展图标开始',
    'color:#1677ff;font-size:14px;font-weight:bold'
  );
})();
