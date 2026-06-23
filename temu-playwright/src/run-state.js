/**
 * @file run-state.js
 * @description CLI 运行状态：PID、取消标志、错误日志文件
 */
const fs = require('fs');
const path = require('path');
const { getRunDir } = require('./paths');

const RUN_DIR = getRunDir();const PID_FILE = path.join(RUN_DIR, 'pid');
const CANCEL_FILE = path.join(RUN_DIR, 'cancel.flag');
const LOG_FILE = path.join(RUN_DIR, 'run.log');
const ERROR_LOG_FILE = path.join(RUN_DIR, 'error.log');

function ensureRunDir() {
  fs.mkdirSync(RUN_DIR, { recursive: true });
}

function writePid() {
  ensureRunDir();
  fs.writeFileSync(PID_FILE, String(process.pid));
}

function clearCancelFlag() {
  try {
    fs.unlinkSync(CANCEL_FILE);
  } catch (_) {
    /* ignore */
  }
}

function clearPid() {
  try {
    fs.unlinkSync(PID_FILE);
  } catch (_) {
    /* ignore */
  }
}

function clearRunState() {
  clearCancelFlag();
  clearPid();
}

function isCancelRequested() {
  return fs.existsSync(CANCEL_FILE);
}

function requestCancel() {
  ensureRunDir();
  fs.writeFileSync(CANCEL_FILE, String(Date.now()));
  if (fs.existsSync(PID_FILE)) {
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
    if (pid > 0) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch (_) {
        /* already stopped */
      }
    }
  }
  return true;
}

function isRunning() {
  if (!fs.existsSync(PID_FILE)) return false;
  const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    clearPid();
    return false;
  }
}

function writeErrorLog(err, context = '') {
  ensureRunDir();
  const time = new Date().toISOString();
  const lines = [
    `\n===== ${time} =====`,
    context ? `context: ${context}` : '',
    `message: ${err?.message || String(err)}`,
    err?.stack ? `stack:\n${err.stack}` : '',
    '',
  ].filter(Boolean);
  fs.appendFileSync(ERROR_LOG_FILE, lines.join('\n') + '\n');
  return ERROR_LOG_FILE;
}

module.exports = {
  RUN_DIR,
  LOG_FILE,
  ERROR_LOG_FILE,
  ensureRunDir,
  writePid,
  clearRunState,
  clearCancelFlag,
  isCancelRequested,
  requestCancel,
  isRunning,
  writeErrorLog,
};
