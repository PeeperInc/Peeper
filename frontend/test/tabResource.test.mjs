import assert from 'node:assert/strict';
import test from 'node:test';
import { resource } from '../src/utils/tabResource.mjs';

test('warmup, pointer down and mount share one request, including an empty result', async () => {
  let calls = 0;
  let time = 0;
  const list = resource(async () => { calls++; return []; }, 1000, () => time);
  assert.equal(list.peek(), undefined);
  const warmup = list.load();
  assert.equal(list.load(), warmup);
  assert.equal(list.load(), warmup);
  await warmup;
  assert.deepEqual(list.peek(), []);
  time = 999;
  await list.load();
  assert.equal(calls, 1);
  time = 1000;
  assert.equal(list.peek(), undefined);
  await list.load();
  assert.equal(calls, 2);
});

test('a failed warmup can be retried and does not affect a second session', async () => {
  let fail = true;
  const first = resource(async () => {
    if (fail) throw new Error('offline');
    return [1];
  }, 60000);
  const second = resource(async () => [2], 60000);
  await assert.rejects(first.load(), /offline/);
  assert.equal(first.peek(), undefined);
  fail = false;
  assert.deepEqual(await first.load(), [1]);
  assert.equal(second.peek(), undefined);
  assert.deepEqual(await second.load(), [2]);
  assert.deepEqual(first.peek(), [1]);
});
