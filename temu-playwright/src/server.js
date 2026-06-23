/**
 * @file server.js
 * @description HTTP 控制面板 API：开始 / 暂停 / 取消 / SSE 日志
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('./config');
const { createControl } = require('./control');
const { getPublicDir } = require('./paths');

const PORT = parseInt(process.env.PORT, 10) || 3456;
const PUBLIC_DIR = getPublicDir();
let currentControl = null;
let runningPromise = null;
let taskAbortController = null;

function buildConfig(body = {}) {
  const base = parseArgs(['node', 'script']);
  return {
    ...base,
    connectLocal: body.connectLocal !== false,
    autoLaunchChrome: body.autoLaunchChrome !== false,
    attachOnly: false,
    dryRun: !!body.dryRun,
    keepBrowserOnError: body.keepBrowserOnError !== false,
    keepBrowserOpen: body.keepBrowserOpen !== false,
    verifyComplete: body.verifyComplete !== false,
    screenshots: false,
    sourceMode: body.sourceMode || base.sourceMode,
    targetMode: body.targetMode || base.targetMode,
    targetStock: parseInt(body.targetStock, 10) || base.targetStock,
    saleStatus: body.saleStatus || base.saleStatus,
    delay: parseInt(body.delay, 10) || base.delay,
    maxPages: parseInt(body.maxPages, 10) || base.maxPages,
  };
}
function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('body too large'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

function reconcileTaskState() {
  if (!currentControl) return;

  const busy = ['running', 'paused', 'stopping'].includes(currentControl.status);
  if (busy && !runningPromise) {
    currentControl.markError(new Error('任务异常中断，已自动重置'));
  }
}

function getPublicSnapshot() {
  reconcileTaskState();
  if (!currentControl) {
    return { status: 'idle', logs: [], canCancel: false, canStart: true };
  }
  const snap = currentControl.getSnapshot();
  const busy = ['running', 'paused', 'stopping'].includes(snap.status);
  return {
    ...snap,
    canCancel: busy,
    canStart: !busy,
    canPause: snap.status === 'running',
    canResume: snap.status === 'paused',
  };
}

async function resetTaskState(reason = '任务已强制重置') {
  if (currentControl) {
    currentControl.cancelled = true;
    currentControl.paused = false;
    currentControl.emitLog(reason, 'warn');
    currentControl.markCancelled();
  }
  taskAbortController?.abort();
  await runningPromise?.catch(() => {});
  runningPromise = null;
  taskAbortController = null;
}

function serveStatic(req, res) {
  let filePath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const abs = path.join(PUBLIC_DIR, filePath);

  if (!abs.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }

  fs.readFile(abs, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    const ext = path.extname(abs);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
    };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');
  res.write(`data: ${JSON.stringify({ kind: 'snapshot', data: getPublicSnapshot() })}\n\n`);

  const onEvent = (event) => {
    try {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch (_) {
      /* client gone */
    }
  };

  const ctrl = currentControl;
  const unsub = ctrl ? ctrl.subscribe(onEvent) : null;
  const heartbeat = setInterval(() => {
    reconcileTaskState();
    try {
      res.write(': ping\n\n');
    } catch (_) {
      clearInterval(heartbeat);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    if (unsub) unsub();
  });
}

async function handleStart(req, res) {
  let body = {};
  try {
    body = await readBody(req);
  } catch (e) {
    sendJson(res, 400, { error: e.message });
    return;
  }

  reconcileTaskState();
  const snap = getPublicSnapshot();

  if (!snap.canStart) {
    if (body.force) {
      await resetTaskState('正在强制停止上一个任务...');
      await new Promise((r) => setTimeout(r, 300));
    } else {
      sendJson(res, 409, {
        error: '已有任务在运行，请先点「取消」或「强制停止」',
        ...getPublicSnapshot(),
      });
      return;
    }
  }

  const config = buildConfig(body);
  currentControl = createControl();
  const ctrl = currentControl;
  taskAbortController = new AbortController();

  const { runTask } = require('./runner');
  runningPromise = runTask(config, ctrl, taskAbortController.signal)
    .catch(() => {})
    .finally(() => {
      runningPromise = null;
      taskAbortController = null;
    });

  sendJson(res, 200, { ok: true, ...getPublicSnapshot() });
}

async function handleReset(res) {
  await resetTaskState('用户强制停止任务');
  sendJson(res, 200, { ok: true, ...getPublicSnapshot() });
}

function handleControlAction(action, res) {
  reconcileTaskState();
  if (!currentControl) {
    sendJson(res, 400, { error: '没有运行中的任务', ...getPublicSnapshot() });
    return;
  }
  const ok = currentControl[action]();
  if (action === 'cancel' && ok) {
    taskAbortController?.abort();
  }
  sendJson(res, ok ? 200 : 400, { ok, ...getPublicSnapshot() });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = req.url.split('?')[0];

  try {
    if (req.method === 'GET' && url === '/api/events') {
      handleEvents(req, res);
      return;
    }
    if (req.method === 'GET' && url === '/api/status') {
      sendJson(res, 200, getPublicSnapshot());
      return;
    }
    if (req.method === 'POST' && url === '/api/start') {
      await handleStart(req, res);
      return;
    }
    if (req.method === 'POST' && url === '/api/reset') {
      await handleReset(res);
      return;
    }
    if (req.method === 'POST' && url === '/api/pause') {
      handleControlAction('pause', res);
      return;
    }
    if (req.method === 'POST' && url === '/api/resume') {
      handleControlAction('resume', res);
      return;
    }
    if (req.method === 'POST' && url === '/api/cancel') {
      handleControlAction('cancel', res);
      return;
    }
    if (req.method === 'GET') {
      serveStatic(req, res);
      return;
    }
    sendJson(res, 405, { error: 'method not allowed' });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
});

let serverInstance = null;

function getPort() {
  return PORT;
}

function startServer() {
  if (serverInstance) {
    return Promise.resolve(serverInstance);
  }
  return new Promise((resolve, reject) => {
    serverInstance = server;
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => {
      console.log(`Temu 自动化控制台: http://127.0.0.1:${PORT}`);
      resolve(serverInstance);
    });
  });
}

if (require.main === module) {
  startServer().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

module.exports = { startServer, getPort, getPublicSnapshot };
