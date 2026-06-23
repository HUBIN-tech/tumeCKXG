const { requestCancel, isRunning, clearRunState } = require('./run-state');

if (!isRunning()) {
  clearRunState();
  console.log('当前没有运行中的自动化任务');
  process.exit(0);
}

requestCancel();
console.log('已发送取消信号，任务将在数秒内停止...');
