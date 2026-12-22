const { fork } = require('node:child_process');

function supervise(server) {
  const token = process.env.BOT_TOKEN;
  if (!token || token === 'dev') return;
  let child;
  let retry;
  let stopped = false;
  function launch() {
    child = fork(__filename, [], {
      env: { ...process.env, PEEPER_PROCESS: 'notifications' },
      execArgv: [],
    });
    let scheduled = false;
    function restart() {
      if (stopped || scheduled) return;
      scheduled = true;
      console.warn('[notifications] restarting in 15s');
      retry = setTimeout(launch, 15000);
    }
    child.once('exit', restart);
    child.once('error', err => {
      console.error('[notifications]', err.code);
      if (!child.pid) restart();
    });
  }
  server.once('close', () => {
    stopped = true;
    clearTimeout(retry);
    child?.kill();
  });
  launch();
}

if (require.main === module && process.send && process.env.PEEPER_PROCESS === 'notifications') {
  process.once('disconnect', () => process.exit(0));
  require('./notifier').start(process.env.BOT_TOKEN);
  process.send('ready');
}

module.exports = { supervise };
