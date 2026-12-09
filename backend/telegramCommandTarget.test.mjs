import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildTargetLabel,
  parseCommandTarget,
  parseTelegramCommand,
} = require('./telegramCommandTarget.js');

test('parses clickable text_mention after command as telegram id', () => {
  const message = {
    text: '/visit Hanni',
    entities: [{
      type: 'text_mention',
      offset: 7,
      length: 5,
      user: { id: 6290708617, first_name: 'Hanni' },
    }],
  };

  assert.deepEqual(parseCommandTarget(message, '/visit'), {
    type: 'telegramId',
    telegramId: '6290708617',
    label: 'Hanni',
    source: 'text_mention',
  });
});

test('parses username mention after command', () => {
  const message = {
    text: '/together @friend_name',
    entities: [{
      type: 'mention',
      offset: 10,
      length: 12,
    }],
  };

  assert.deepEqual(parseCommandTarget(message, '/together'), {
    type: 'username',
    username: 'friend_name',
    label: '@friend_name',
    source: 'mention',
  });
});

test('uses reply author when command has no explicit target', () => {
  const message = {
    text: '/visit',
    reply_to_message: {
      from: { id: 179221945, first_name: 'Vivor' },
    },
  };

  assert.deepEqual(parseCommandTarget(message, '/visit'), {
    type: 'telegramId',
    telegramId: '179221945',
    label: 'Vivor',
    source: 'reply',
  });
});

test('ignores command bot mention and finds real target mention', () => {
  const command = '/visit@PeeperGame';
  const text = `${command} @friend_name`;
  const message = {
    text,
    entities: [{
      type: 'bot_command',
      offset: 0,
      length: command.length,
    }, {
      type: 'mention',
      offset: command.length + 1,
      length: 12,
    }],
  };

  assert.equal(parseCommandTarget(message, '/visit').username, 'friend_name');
});

test('group commands accept the current bot username and ignore commands for other bots', () => {
  assert.deepEqual(parseTelegramCommand('/myhome@PeeperGame', 'PeeperGame'), { name: '/myhome', args: '' });
  assert.deepEqual(parseTelegramCommand('/visit@peepergame @friend_name', 'PeeperGame'), { name: '/visit', args: '@friend_name' });
  assert.deepEqual(parseTelegramCommand('/myhome', 'PeeperGame'), { name: '/myhome', args: '' });
  assert.equal(parseTelegramCommand('/myhome@OtherBot', 'PeeperGame'), null);
});

test('webhook sends home and visit photos for targeted group commands', async (t) => {
  const token = 'local-webhook-test';
  process.env.BOT_TOKEN = token;
  process.env.PEEPER_BOT_USERNAME = 'PeeperGame';
  process.env.PEEPER_DB_PATH = ':memory:';
  const db = require('./database.js');
  const webhook = require('./routes/webhook.js');
  const { getTelegramWebhookSecret } = require('./telegramWebhookAuth.js');
  t.after(() => db.close());

  const createPlayer = db.prepare('INSERT INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)');
  const addPeeper = db.prepare('INSERT INTO peepers (user_id) VALUES (?)');
  const addHome = db.prepare('INSERT INTO personal_homes (user_id) VALUES (?)');
  for (const [id, username, name] of [[100, 'viewer', 'A & B'], [101, 'owner', 'C < D']]) {
    const user = createPlayer.run(String(id), username, name).lastInsertRowid;
    addPeeper.run(user);
    addHome.run(user);
  }

  const telegramCalls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    telegramCalls.push({ method: String(url).split('/').at(-1), body: options.body });
    return { ok: true };
  });
  const handleUpdate = webhook.stack[0].route.stack.at(-1).handle;
  const post = message => handleUpdate({
    get: () => getTelegramWebhookSecret(token),
    body: { message: { chat: { id: -100200, type: 'supergroup' }, from: { id: 100, username: 'viewer', first_name: 'A & B' }, ...message } },
  }, { sendStatus: status => assert.equal(status, 200) });

  await post({ text: '/myhome@PeeperGame' });
  const visit = '/visit@PeeperGame';
  await post({
    text: `${visit} @owner`,
    entities: [{ type: 'bot_command', offset: 0, length: visit.length }, { type: 'mention', offset: visit.length + 1, length: 6 }],
  });
  await post({ text: visit, reply_to_message: { from: { id: 101, first_name: 'C < D' } } });
  await post({ text: '/myhome@OtherBot' });
  await post({ text: visit });

  assert.deepEqual(telegramCalls.map(call => call.method), ['sendPhoto', 'sendPhoto', 'sendPhoto', 'sendMessage']);
  for (const { body } of telegramCalls.slice(0, 3)) {
    assert.equal(body.get('chat_id'), '-100200');
    assert.equal(body.get('photo').type, 'image/png');
    assert.equal(JSON.parse(body.get('reply_markup')).inline_keyboard[0][0].url, 'https://t.me/PeeperGame');
    assert.match(body.get('caption'), /A &amp; B/);
  }
  assert.match(telegramCalls[1].body.get('caption'), /visiting C &lt; D/);
  assert.match(JSON.parse(telegramCalls[3].body).text, /\/visit @username/);
  assert.doesNotMatch(JSON.parse(telegramCalls[3].body).text, /</);
});

test('does not resolve plain text names', () => {
  assert.equal(parseCommandTarget({ text: '/visit Hanni' }, '/visit'), null);
});

test('ignores bot text mentions and bot reply authors', () => {
  assert.equal(parseCommandTarget({
    text: '/visit Peeper',
    entities: [{
      type: 'text_mention',
      offset: 7,
      length: 6,
      user: { id: 12345, first_name: 'Peeper', is_bot: true },
    }],
  }, '/visit'), null);

  assert.equal(parseCommandTarget({
    text: '/visit',
    reply_to_message: {
      from: { id: 12345, first_name: 'Peeper', is_bot: true },
    },
  }, '/visit'), null);
});

test('formats target labels for errors', () => {
  assert.equal(buildTargetLabel({ type: 'username', username: 'friend_name' }), '@friend_name');
  assert.equal(buildTargetLabel({ type: 'telegramId', label: 'Hanni' }), 'Hanni');
  assert.equal(buildTargetLabel({ type: 'telegramId', telegramId: '6290708617' }), 'this player');
});
