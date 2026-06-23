/**
 * @file control.js
 * @description 任务控制器：状态机、暂停/取消、日志广播
 */
class CancelError extends Error {
  constructor(message = '任务已取消') {
    super(message);
    this.name = 'CancelError';
  }
}

class TaskController {
  constructor() {
    this.reset();
    this.listeners = new Set();
    this.logHistory = [];
    this.maxLogs = 500;
  }

  reset() {
    this.status = 'idle';
    this.currentStep = '';
    this.paused = false;
    this.cancelled = false;
    this.pauseWaiters = [];
    this.stats = null;
    this.error = null;
    this.startedAt = null;
    this.endedAt = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  broadcast(event) {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch (_) {
        /* ignore */
      }
    }
  }

  emitLog(msg, type = 'info', step = '') {
    if (step) this.currentStep = step;
    const entry = {
      time: new Date().toISOString(),
      msg,
      type,
      step: step || this.currentStep,
    };
    this.logHistory.push(entry);
    if (this.logHistory.length > this.maxLogs) this.logHistory.shift();
    this.broadcast({ kind: 'log', data: entry });
    console.log(`[${entry.time.slice(11, 19)}] ${msg}`);
  }

  emitStatus() {
    this.broadcast({
      kind: 'status',
      data: {
        status: this.status,
        currentStep: this.currentStep,
        stats: this.stats,
        error: this.error,
        startedAt: this.startedAt,
        endedAt: this.endedAt,
      },
    });
  }

  setStatus(status) {
    this.status = status;
    this.emitStatus();
  }

  setStep(step) {
    this.currentStep = step;
    this.emitLog(step, 'info', step);
  }

  async check() {
    if (this.cancelled) throw new CancelError();
    while (this.paused) {
      if (this.cancelled) throw new CancelError();
      await new Promise((resolve) => this.pauseWaiters.push(resolve));
    }
    if (this.cancelled) throw new CancelError();
  }

  async interruptibleSleep(ms) {
    const chunk = 200;
    let elapsed = 0;
    while (elapsed < ms) {
      await this.check();
      const wait = Math.min(chunk, ms - elapsed);
      await new Promise((r) => setTimeout(r, wait));
      elapsed += wait;
    }
  }

  pause() {
    if (this.status !== 'running') return false;
    this.paused = true;
    this.setStatus('paused');
    this.emitLog('任务已暂停', 'warn');
    return true;
  }

  resume() {
    if (this.status !== 'paused') return false;
    this.paused = false;
    this.setStatus('running');
    this.emitLog('任务继续运行', 'info');
    const waiters = this.pauseWaiters.splice(0);
    waiters.forEach((r) => r());
    return true;
  }

  cancel() {
    if (!['running', 'paused', 'stopping'].includes(this.status)) return false;
    this.cancelled = true;
    this.paused = false;
    this.setStatus('stopping');
    this.emitLog('正在取消任务...', 'warn');
    const waiters = this.pauseWaiters.splice(0);
    waiters.forEach((r) => r());
    return true;
  }

  markRunning() {
    this.reset();
    this.status = 'running';
    this.startedAt = new Date().toISOString();
    this.emitStatus();
  }

  markDone(stats) {
    this.stats = stats;
    this.endedAt = new Date().toISOString();
    this.setStatus('stopped');
  }

  markError(err) {
    this.error = err?.message || String(err);
    this.endedAt = new Date().toISOString();
    this.setStatus('error');
  }

  markCancelled() {
    this.endedAt = new Date().toISOString();
    this.setStatus('cancelled');
  }

  getSnapshot() {
    return {
      status: this.status,
      currentStep: this.currentStep,
      stats: this.stats,
      error: this.error,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      logs: this.logHistory.slice(-100),
    };
  }
}

let activeControl = null;

function getControl() {
  return activeControl;
}

function setControl(ctrl) {
  activeControl = ctrl;
}

function createControl() {
  return new TaskController();
}

module.exports = {
  TaskController,
  CancelError,
  getControl,
  setControl,
  createControl,
};
