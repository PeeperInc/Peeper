import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
process.env.PEEPER_DB_PATH = ':memory:';
process.env.BOT_TOKEN = 'dummy-test-only';
const db = require('./database');
const { ensureAvatarSchema, createAvatars, publicJson } = require('./avatars');
const { applyDeath } = require('./peeperState');

test('legacy photos become proxy references, nested secrets never reach JSON', async () => {
  const old = 'https://api.telegram.org/file/botOLD-KEY/example.jpg';
  db.prepare('INSERT INTO users(telegram_id,photo_url) VALUES (?,?)').run('101', old);
  ensureAvatarSchema(db);
  assert.equal(db.prepare('SELECT photo_url FROM users WHERE telegram_id=?').get('101').photo_url, '/api/auth/avatar/101');
  assert.equal(JSON.stringify([{ photoUrl: old, nested: { sender_photo: process.env.BOT_TOKEN } }], publicJson),
    '[{"photoUrl":null,"nested":{"sender_photo":null}}]');
  let calls = 0;
  const photos = createAvatars(db, 'dummy', async () => {
    calls++;
    const result = calls === 1 ? { photos: [[{ file_id: 'photo' }]] } : { file_path: 'photos/one.jpg' };
    return Response.json({ ok: true, result });
  });
  const refresh = () => photos.refresh({ telegramUser: { id: 101 } },
    { json: result => assert.equal(result.photo_url, '/api/auth/avatar/101') });
  await Promise.all([refresh(), refresh()]);
  assert.equal(calls, 2);
  assert.equal(db.prepare('SELECT file_path FROM avatar_cache').get().file_path, 'photos/one.jpg');
});

test('last boss hit and recent actions have indexed lookups', () => {
  const source = readFileSync(new URL('./profileCustomization.js', import.meta.url), 'utf8');
  const sql = source.split('const bossFinalBlows = db.prepare(\x60')[1].split('\x60)')[0];
  const plan = db.prepare('EXPLAIN QUERY PLAN '+sql).all(1);
  assert.ok(plan.some(r => r.detail.includes('final_action USING COVERING INDEX idx_expedition_last_action')));
  assert.match(db.prepare('EXPLAIN QUERY PLAN SELECT * FROM family_expedition_actions WHERE expedition_id=? ORDER BY id DESC LIMIT 20').get(1).detail, /idx_expedition_recent/);
});

test('new feeding prevents a stale death, repeated death only charges once', () => {
  const now = Math.floor(Date.now()/1000);
  const uid = db.prepare("INSERT INTO users(telegram_id,coins) VALUES ('202',101)").run().lastInsertRowid;
  db.prepare('INSERT INTO peepers(user_id,last_fed,last_played) VALUES (?,?,?)').run(uid, now, now);
  const coins = () => db.prepare('SELECT coins FROM users WHERE id=?').get(uid).coins;
  applyDeath(uid, true);
  assert.equal(coins(), 101);
  db.prepare('UPDATE peepers SET last_fed=? WHERE user_id=?').run(now-50*3600,uid);
  applyDeath(uid, true);
  applyDeath(uid, true);
  assert.equal(coins(), 51);
});

test('delta snapshots isolate viewers, replace changed sections and recover from evictions', () => {
  const delta = require('./expeditions/deltas').createDeltas(2);
  const a = delta(1, '', { member: 1, cards: [1], map: [2] });
  const b = delta(2, a.version, { member: 2 });
  assert.deepEqual(b.snapshot, { member: 2 });
  const c = delta(1, a.version, { member: 1, map: [3] });
  assert.deepEqual(c.changes, { map: [3] });
  assert.deepEqual(c.removed, ['cards']);
  delta(3, '', {});
  assert.deepEqual(delta(2, b.version, { member: 2 }).snapshot, { member: 2 });
});

test('notification sweeps do not overlap and recover after errors', async () => {
  const { runOnce } = require('./notifier')._notificationInternals;
  let finish;
  const first = runOnce(() => new Promise(resolve => { finish = resolve; }));
  assert.equal(await runOnce(() => assert.fail()), false);
  finish();
  assert.equal(await first, true);
  await assert.rejects(runOnce(() => Promise.reject(new Error('offline'))));
  assert.equal(await runOnce(async () => {}), true);
});


test('async native compression preserves the exact PNG', async () => {
  const { createCanvas } = require('canvas');
  const { encodePng } = require('./homeRenderer');
  const canvas = createCanvas(120, 120);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#234821';
  ctx.fillRect(10, 10, 50, 50);
  assert.deepEqual(await encodePng(canvas), canvas.toBuffer('image/png'));
});
