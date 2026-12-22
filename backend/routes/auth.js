const express = require('express');
const router  = express.Router();
const { createAvatars } = require('../avatars');
const db      = require('../database');
const { validateTelegramInit } = require('../auth');
const { syncOwnedPeeper } = require('../peeperState');
const { getHomeSummary, getOwnedHomeItems, grantFreeHomeItems } = require('../homeState');
const { getPublicAppSettings } = require('../appSettings');
const { getEnergyDrinkState } = require('../energyDrinkState');
const { getFridgeState } = require('../fridgeState');
const { getFarmSummary } = require('../farmState');
const { getSupporterSummary } = require('../supportState');
const { getNextDirtyAt } = require('../dirtyCycle');
const { createSausageQuestService } = require('../sausageQuest/service');
const sausageQuest = createSausageQuestService(db);
const {
  getProfileAppearance,
  grantAdminTitleIfNeeded,
  syncProfileAchievementUnlocks,
} = require('../profileCustomization');

const photos = createAvatars(db, process.env.BOT_TOKEN);

/**
 * POST /api/auth/login
 */
router.post('/login', validateTelegramInit, (req, res) => {
  const tgUser = req.telegramUser;
  if (!tgUser || !tgUser.id) {
    return res.status(400).json({ error: 'No user data in init data' });
  }

  const telegramId = String(tgUser.id);
  const nowTs      = Math.floor(Date.now() / 1000);
  const resolvedUsername = tgUser.username ?? null;
  const resolvedFirstName = tgUser.first_name || 'Peeper Owner';
  db.prepare(`
    INSERT INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username, first_name=excluded.first_name
  `).run(telegramId, resolvedUsername, resolvedFirstName);

  const user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId);
  grantAdminTitleIfNeeded(user);
  const started = performance.now();
  syncProfileAchievementUnlocks(user.id);
  res.locals.achievementsMs = performance.now() - started;

  if (!db.prepare('SELECT id FROM peepers WHERE user_id = ?').get(user.id)) {
    db.prepare(`
      INSERT INTO peepers (user_id, last_fed, last_played, last_action_at, next_dirty_at)
      VALUES (?, ?, ?, 0, ?)
    `).run(user.id, nowTs - 6 * 3600, nowTs - 3 * 3600, getNextDirtyAt(nowTs));
  }

  db.transaction(() => {
    const freeItems = db.prepare("SELECT item_id FROM shop_items WHERE is_free = 1").all();
    const grant = db.prepare('INSERT OR IGNORE INTO owned_items (user_id, item_id) VALUES (?, ?)');
    for (const { item_id } of freeItems) {
      grant.run(user.id, item_id);
    }
    grantFreeHomeItems(user.id);
  })();

  const peeper     = syncOwnedPeeper(user.id, nowTs);
  const freshUser  = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId);
  const ownedItems = db.prepare('SELECT item_id FROM owned_items WHERE user_id = ?')
    .all(user.id).map(r => r.item_id);
  const ownedHomeItems = getOwnedHomeItems(user.id);

  res.json({
    user: {
      id:          freshUser.id,
      telegram_id: freshUser.telegram_id,
      username:    freshUser.username,
      first_name:  freshUser.first_name,
      photo_url:   freshUser.photo_url,
      coins:       freshUser.coins,
      supporter:   getSupporterSummary(freshUser),
      appearance:  getProfileAppearance(freshUser.id),
    },
    peeper,
    ownedItems,
    ownedHomeItems,
    homeSummary: getHomeSummary(user.id),
    farmSummary: getFarmSummary(user.id),
    sausageQuest: sausageQuest.getState(user.id, nowTs),
    casinoFreeSpins: Math.max(0, Math.floor(Number(freshUser.casino_free_spins) || 0)),
    energyDrink: getEnergyDrinkState(user.id, peeper, nowTs),
    fridge: getFridgeState(peeper, nowTs),
    ...getPublicAppSettings(),
  });
});

router.post('/refresh-photo', validateTelegramInit, photos.refresh);
router.get('/avatar/:telegramId', photos.avatar);

module.exports = router;
