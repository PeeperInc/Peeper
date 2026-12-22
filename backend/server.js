require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const db = require('./database');
const { getTelegramWebhookSecret } = require('./telegramWebhookAuth');
const { startExpeditionIdempotencyRetention } = require('./expeditions/idempotencyRetention');

const app = express();
app.set('json replacer', require('./avatars').publicJson);
app.use(require('./runtimeMetrics').createMetrics());
const frontier = require('./frontier').createFrontier(require('./database'));

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json());
app.locals.invalidate = frontier.live.invalidate;
app.use((req, res, next) => {
  if (req.method === 'POST' || req.method === 'DELETE') {
    const topic = new Map([
      ['/api/arena/queue', 'arena'],
      ['/api/chat/message', 'global'],
      ['/api/chat/family-invite', 'global'],
    ]).get(req.path);
    if (topic) res.once('finish', () => {
      if (res.statusCode < 300) frontier.live.invalidate(topic);
    });
  }
  next();
});
app.use(cors({
  origin: [
    'https://peeper.frenzyradio.online',
    'http://localhost:5173',  // Vite dev server
    'http://127.0.0.1:5173',
    'http://localhost:3000',
  ],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Telegram-Init-Data'],
}));

// ── Routes ──────────────────────────────────────────────────────────────────
app.use('/api/auth',  require('./routes/auth'));
app.use('/api/game',  require('./routes/game'));
app.use('/api/shop',  require('./routes/shop'));
app.use('/api/gifts', require('./routes/gifts'));
app.use('/api/users', require('./routes/users'));
app.use('/api/admin',   require('./routes/admin'));
app.use('/api/chat',    require('./routes/globalChat'));
app.use('/api/webhook', require('./routes/webhook'));
app.use('/api/family',  require('./routes/familyManagement'));
app.use('/api/family',  require('./routes/family'));
app.use('/api/home',    require('./routes/home'));
app.use('/api/blackjack', require('./routes/blackjack'));
app.use('/api/arena', require('./routes/arena'));
app.use('/api/farm', require('./routes/farm'));
app.use('/api/support', require('./routes/support'));
app.use('/api/expeditions', require('./routes/expeditions'));
app.use('/api/profile-customization', require('./routes/profileCustomization'));
app.use('/api/frontier', frontier.router);

// Items catalog (no auth needed for the list itself)
const { CLOTHING_ITEMS, GIFT_ITEMS } = require('./items');
app.get('/api/items', (_req, res) => {
  res.json({ clothing: CLOTHING_ITEMS, gifts: GIFT_ITEMS });
});

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', ts: Date.now() });
});

// ── Error handler ───────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[api]', err.name, err.code || 'request_failed');
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 4000;
const httpServer = app.listen(PORT, process.env.PEEPER_BIND || '0.0.0.0', () => {
  console.log(`🐸 Peeper backend running on port ${PORT}`);
  console.log(`   NODE_ENV: ${process.env.NODE_ENV || 'development'}`);

  require('./notificationProcess').supervise(httpServer);

  // Idempotent minigame replays are only needed for short-lived client retries.
  // Prune them on startup and once per day so their large response payloads do
  // not grow the database without bounds.
  startExpeditionIdempotencyRetention(db);

  // Register Telegram webhook
  const token = process.env.BOT_TOKEN;
  if (token && token !== 'dev') {
    const webhookUrl = `https://peeper.frenzyradio.online/api/webhook`;
    const webhookSecret = getTelegramWebhookSecret(token);
    fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: ['message', 'callback_query', 'widget_query', 'inline_query', 'pre_checkout_query'],
      }),
    })
      .then(r => r.json())
      .then(d => console.log('[webhook] registered:', d.description || d.ok))
      .catch(e => console.warn('[webhook] registration failed:', e.message));
  }
});
frontier.live.attach(httpServer);
