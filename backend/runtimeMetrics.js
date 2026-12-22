const { monitorEventLoopDelay, createHistogram } = require('node:perf_hooks');

function createMetrics() {
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const histograms = new Map();
  function record(key, ms) {
    if (!histograms.has(key)) histograms.set(key, createHistogram());
    histograms.get(key).record(Math.max(1, Math.round(ms * 1e6)));
  }
  function summarize(h) {
    const ms = ns => +(ns / 1e6).toFixed(2);
    return { count: h.count, p50: ms(h.percentile(50)), p95: ms(h.percentile(95)),
      p99: ms(h.percentile(99)), max: ms(h.max) };
  }
  setInterval(() => {
    const summary = { loopDelay: summarize(lag) };
    for (const [key, h] of histograms) summary[key] = summarize(h);
    console.log('[metrics-ms]', JSON.stringify(summary));
    lag.reset();
    histograms.clear();
  }, 60000).unref();
  return (req, res, next) => {
    const start = performance.now();
    const label = { '/api/auth/login': 'login', '/api/health': 'health',
      '/api/expeditions/current': 'expedition', '/api/game/state': 'state' }[req.path] || 'other';
    res.once('finish', () => {
      const ms = performance.now() - start;
      record(label, ms);
      if (res.locals.achievementsMs != null) record('achievements', res.locals.achievementsMs);
      if (ms > 2000) console.warn('[slow]', label, res.statusCode, Math.round(ms));
    });
    next();
  };
}

module.exports = { createMetrics };
