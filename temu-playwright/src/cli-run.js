/**
 * @file cli-run.js
 * @description 命令行无界面运行（供 开始.bat 调用）
 */
const fs = require('fs');
const { parseArgs, printHelp } = require('./config');
const { createControl } = require('./control');
const { runTask } = require('./runner');
const { isRunning, writePid, clearRunState, LOG_FILE, ensureRunDir, writeErrorLog } = require('./run-state');
const { setScreenshotEnabled } = require('./helpers');

async function main() {
  const config = parseArgs(process.argv);
  if (config.help) {
    printHelp();
    return;
  }

  if (isRunning()) {
    console.error('[ERROR] Task already running. Double-click cancel.bat first.');
    process.exitCode = 1;
    return;
  }

  ensureRunDir();
  clearRunState();
  writePid();

  const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
  logStream.write(`\n===== ${new Date().toISOString()} =====\n`);
  const tee = (fn, prefix = '') => (...args) => {
    const line = prefix + args.join(' ');
    fn(...args);
    logStream.write(line + '\n');
  };
  console.log = tee(console.log);
  console.error = tee(console.error, '[ERR] ');

  Object.assign(config, {
    attachOnly: false,
    autoLaunchChrome: true,
    keepBrowserOnError: true,
    keepBrowserOpen: true,
    verifyComplete: true,
    screenshots: false,
  });
  setScreenshotEnabled(false);

  const control = createControl();
  process.on('SIGINT', () => control.cancel());
  process.on('SIGTERM', () => control.cancel());

  try {
    console.log('========================================');
    console.log('  Temu Auto - CLI');
    console.log('========================================\n');

    const stats = await runTask(config, control);

    if (stats?.completed) {
      console.log('\n[OK] All products updated. Done.');
    } else {
      console.log(
        `\nDone: modified=${stats?.modified || 0} skipped=${stats?.skipped || 0} failed=${stats?.failed || 0}`
      );
    }
  } catch (e) {
    if (e.name === 'CancelError') {
      console.log('\n[CANCELLED]');
    } else {
      const errFile = writeErrorLog(e, 'cli-run');
      console.error('\n[FAILED]', e.message);
      console.error('[ERROR LOG]', errFile);
      process.exitCode = 1;
    }
  } finally {
    clearRunState();
    logStream.end();
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
