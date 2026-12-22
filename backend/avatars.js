'use strict';
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

function ensureAvatarSchema(db) {
  db.exec('CREATE TABLE IF NOT EXISTS avatar_cache (telegram_id TEXT PRIMARY KEY, file_path TEXT, checked_at INTEGER NOT NULL)');
  // Old rows contained a Bot API download URL. Public DTOs must only see our proxy.
  db.prepare("UPDATE users SET photo_url = '/api/auth/avatar/' || telegram_id, photo_updated_at = 0 WHERE photo_url LIKE '%api.telegram.org/%'").run();
}

const token = process.env.BOT_TOKEN;
function publicJson(_key, value) {
  if (typeof value !== 'string') return value;
  if (value.includes('api.telegram.org/') && /api\.telegram\.org\/(?:file\/)?bot/i.test(value)) return null;
  return token && token !== 'dev' && value.includes(token) ? null : value;
}

function createAvatars(db, token, request = globalThis.fetch) {
  const running = new Map();
  const cached = db.prepare('SELECT * FROM avatar_cache WHERE telegram_id=?');
  const save = db.transaction((id, file, now) => {
    db.prepare('INSERT OR REPLACE INTO avatar_cache VALUES (?, ?, ?)').run(id, file, now);
    db.prepare('UPDATE users SET photo_url=?, photo_updated_at=? WHERE telegram_id=?')
      .run(file ? '/api/auth/avatar/' + id : null, now, id);
  });
  async function resolve(id, force = false) {
    if (!token || token === 'dev') return null;
    const now = Math.floor(Date.now()/1000);
    const old = cached.get(id);
    if (!force && old && now - old.checked_at < (old.file_path ? 3300 : 300)) return old.file_path;
    if (running.has(id)) return running.get(id);
    const task = (async () => {
      const signal = AbortSignal.timeout(6000);
      async function telegram(method, params) {
        const response = await request('https://api.telegram.org/bot' + token + '/' + method, {
          method: 'POST', body: new URLSearchParams(params), signal, redirect: 'error',
        });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error('Photo service unavailable');
        return data.result;
      }
      const result = await telegram('getUserProfilePhotos', { user_id: id, limit: 1 });
      const file_id = result.photos?.[0]?.[0]?.file_id;
      const path = file_id ? (await telegram('getFile', { file_id })).file_path : null;
      if (file_id && !/^[\w/-]+\.[a-z0-9]+$/i.test(path)) throw new Error('Invalid photo path');
      save.immediate(id, path, now);
      return path;
    })();
    running.set(id, task);
    try { return await task; } finally { running.delete(id); }
  }
  async function refresh(req, res) {
    const id = String(req.telegramUser.id);
    try {
      const file = await resolve(id, true);
      res.json({ photo_url: file ? '/api/auth/avatar/' + id : null });
    } catch { res.status(502).json({ error: 'Photo service unavailable' }); }
  }
  async function avatar(req, res) {
    const id = req.params.telegramId;
    if (!db.prepare('SELECT 1 FROM users WHERE telegram_id=?').get(id)) return res.sendStatus(404);
    try {
      const path = await resolve(id);
      if (!path) return res.status(404).end();
      const photo = await request('https://api.telegram.org/file/bot' + token + '/' + path,
        { signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!photo.ok || !photo.body) {
        await photo.body?.cancel();
        if (photo.status === 404) db.prepare('DELETE FROM avatar_cache WHERE telegram_id=?').run(id);
        return res.status(photo.status === 404 ? 404 : 502).end();
      }
      res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'public, max-age=300');
      await pipeline(Readable.fromWeb(photo.body), res);
    } catch {
      if (!res.headersSent && !res.destroyed) res.status(502).end();
      else res.destroy();
    }
  }
  return { avatar, refresh };
}

module.exports = { createAvatars, ensureAvatarSchema, publicJson };
