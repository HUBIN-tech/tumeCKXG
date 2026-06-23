const $ = (sel) => document.querySelector(sel);

const statusDot = $('#statusDot');
const statusText = $('#statusText');
const logPanel = $('#logPanel');
const btnStart = $('#btnStart');
const btnStop = $('#btnStop');
const btnClearLog = $('#btnClearLog');

let pollTimer = null;
const localLogs = [];

function addLog(msg, type = 'info') {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  localLogs.unshift({ msg, type, time });
  if (localLogs.length > 50) localLogs.pop();
  renderLogs();
}

function renderLogs() {
  if (localLogs.length === 0) {
    logPanel.innerHTML = '<div class="log-empty">暂无日志</div>';
    return;
  }
  logPanel.innerHTML = localLogs
    .map(
      (l) =>
        `<div class="log-item ${l.type}">[${l.time}] ${escapeHtml(l.msg)}</div>`
    )
    .join('');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function setStatus(state, text) {
  statusDot.className = `dot ${state}`;
  statusText.textContent = text;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToContent(type, data = {}) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('无法获取当前标签页');

  if (!tab.url?.includes('agentseller.temu.com')) {
    throw new Error('请先打开 agentseller.temu.com 卖家后台');
  }

  return chrome.tabs.sendMessage(tab.id, { type, ...data });
}

function getConfig() {
  return {
    sourceShippingMode: $('#sourceMode').value.trim(),
    targetShippingMode: $('#targetMode').value.trim(),
    targetStock: parseInt($('#targetStock').value, 10) || 1000,
    saleStatus: $('#saleStatus').value.trim(),
    delayBetweenProducts: parseInt($('#delay').value, 10) || 1500,
  };
}

async function checkPage() {
  try {
    const resp = await sendToContent('PING');
    if (resp?.ok) {
      setStatus('ready', `已连接 · ${new URL(resp.url).pathname}`);
      btnStart.disabled = false;
      return;
    }
  } catch (_) {
    /* content script may not be injected yet */
  }

  const tab = await getActiveTab();
  if (tab?.url?.includes('agentseller.temu.com')) {
    setStatus('error', '请刷新页面后重试');
    btnStart.disabled = true;

    // 尝试注入 content script
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: [
          'content/utils.js',
          'content/api-interceptor.js',
          'content/automation.js',
          'content/content.js',
        ],
      });
      addLog('已注入脚本，请再次点击开始', 'success');
      setStatus('ready', '脚本已注入，可以开始');
      btnStart.disabled = false;
    } catch (e) {
      addLog(`注入失败: ${e.message}`, 'error');
    }
  } else {
    setStatus('error', '请打开 Temu 卖家后台');
    btnStart.disabled = true;
  }
}

async function pollStatus() {
  try {
    const status = await sendToContent('GET_STATUS');
    if (status?.running) {
      setStatus('running', '自动化运行中...');
      btnStart.disabled = true;
      btnStop.disabled = false;
    } else {
      btnStart.disabled = false;
      btnStop.disabled = true;
    }

    if (status?.logs?.length) {
      status.logs.forEach((l) => addLog(l.msg, l.type));
    }
  } catch (_) {
    /* ignore */
  }
}

btnStart.addEventListener('click', async () => {
  const config = getConfig();
  addLog('启动自动化任务...', 'info');
  setStatus('running', '运行中...');
  btnStart.disabled = true;
  btnStop.disabled = false;

  try {
    const result = await sendToContent('START_AUTOMATION', { config });
    if (result?.success) {
      addLog(result.message || '任务完成', 'success');
      if (result.stats) {
        addLog(
          `统计: 处理 ${result.stats.processed}, 失败 ${result.stats.failed}`,
          'info'
        );
      }
    } else {
      addLog(result?.message || '任务失败', 'error');
    }
  } catch (e) {
    addLog(`错误: ${e.message}`, 'error');
  } finally {
    setStatus('ready', '就绪');
    btnStart.disabled = false;
    btnStop.disabled = true;
  }
});

btnStop.addEventListener('click', async () => {
  try {
    await sendToContent('STOP_AUTOMATION');
    addLog('已发送停止指令', 'warn');
  } catch (e) {
    addLog(`停止失败: ${e.message}`, 'error');
  }
  btnStop.disabled = true;
  btnStart.disabled = false;
  setStatus('ready', '已停止');
});

btnClearLog.addEventListener('click', () => {
  localLogs.length = 0;
  renderLogs();
});

// 监听 background 日志
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'LOG') {
    addLog(msg.data.msg, msg.data.type);
  }
});

document.addEventListener('DOMContentLoaded', () => {
  checkPage();
  pollTimer = setInterval(pollStatus, 2000);
});

window.addEventListener('unload', () => {
  if (pollTimer) clearInterval(pollTimer);
});
