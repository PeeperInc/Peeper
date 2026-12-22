const Database = require('better-sqlite3');
const crypto = require('node:crypto');
const path = require('path');
const {
  HOME_FRIDGE_DECOR_ITEM_ID,
  HOME_STARTER_WALL_ITEM_ID,
} = require('./homeConstants');
const DEFAULT_ASSET_VERSION = '20260330-1';

const db = new Database(process.env.PEEPER_DB_PATH || path.join(__dirname, 'peeper.db'));

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// The API finishes migrations before spawning the notification child.
if (process.send && process.env.PEEPER_PROCESS === 'notifications') {
  module.exports = db;
  return;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id  TEXT    UNIQUE NOT NULL,
    username     TEXT,
    first_name   TEXT,
    photo_url        TEXT    DEFAULT NULL,
    photo_updated_at INTEGER DEFAULT 0,
    coins        INTEGER DEFAULT 50,
    created_at   INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS peepers (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT    DEFAULT 'Peeper',
    hp              REAL    DEFAULT 100,
    hunger          REAL    DEFAULT 100,
    fun             REAL    DEFAULT 100,
    alive           INTEGER DEFAULT 1,
    born_at         INTEGER DEFAULT (strftime('%s','now')),
    last_fed        INTEGER DEFAULT (strftime('%s','now')),
    last_played     INTEGER DEFAULT (strftime('%s','now')),
    last_action_at  INTEGER DEFAULT 0,
    fridge_owned    INTEGER NOT NULL DEFAULT 0,
    fridge_food_until INTEGER DEFAULT NULL,
    fridge_purchased_at INTEGER DEFAULT NULL,
    next_dirty_at   INTEGER DEFAULT NULL,
    -- tracks when both bars hit 0 for HP drain calculation
    critical_start  INTEGER DEFAULT NULL,
    -- tracks when HP regen started and from what value
    regen_start     INTEGER DEFAULT NULL,
    hp_at_regen     REAL    DEFAULT NULL,
    slot_head       TEXT    DEFAULT NULL,
    slot_body       TEXT    DEFAULT NULL,
    slot_hands      TEXT    DEFAULT NULL,
    slot_fren       TEXT    DEFAULT NULL,
    slot_face       TEXT    DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS gifts_received (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    sender_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    gift_id      TEXT    NOT NULL,
    gift_price   INTEGER NOT NULL DEFAULT 0,
    message      TEXT    DEFAULT NULL,
    is_private   INTEGER DEFAULT 0,
    sent_at      INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS owned_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
    item_id      TEXT    NOT NULL,
    purchased_at INTEGER DEFAULT (strftime('%s','now')),
    UNIQUE(user_id, item_id)
  );

  -- Admin-managed shop items (clothing & accessories)
  CREATE TABLE IF NOT EXISTS shop_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id    TEXT    UNIQUE NOT NULL,
    name       TEXT    NOT NULL,
    slot       TEXT    NOT NULL CHECK(slot IN ('head','body','hands','fren','face')),
    price      INTEGER NOT NULL DEFAULT 100,
    is_free    INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );

  -- Admin-managed gift items (animated webp)
  CREATE TABLE IF NOT EXISTS gift_catalog (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id    TEXT    UNIQUE NOT NULL,
    name       TEXT    NOT NULL,
    price      INTEGER NOT NULL DEFAULT 50,
    file_path  TEXT    DEFAULT NULL,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );

  -- Sprites uploaded via admin panel
  CREATE TABLE IF NOT EXISTS custom_sprites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id     TEXT    UNIQUE NOT NULL,
    file_path   TEXT    NOT NULL,
    uploaded_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS energy_drink_usage (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_key    INTEGER NOT NULL,
    used_count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, day_key)
  );

  CREATE TABLE IF NOT EXISTS support_donations (
    id                         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id                    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    telegram_payment_charge_id TEXT NOT NULL UNIQUE,
    provider_payment_charge_id TEXT DEFAULT '',
    stars_amount               INTEGER NOT NULL,
    payload                    TEXT DEFAULT '',
    created_at                 INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS personal_homes (
    user_id             INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    purchased_at        INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    wall_base_item_id   TEXT DEFAULT NULL,
    floor_base_item_id  TEXT DEFAULT NULL,
    floor_cover_item_id TEXT DEFAULT NULL,
    foreground_item_id  TEXT DEFAULT NULL,
    updated_at          INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS home_shop_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id    TEXT UNIQUE NOT NULL,
    name       TEXT NOT NULL,
    slot       TEXT NOT NULL CHECK(slot IN (
      'wall_base',
      'floor_base',
      'floor_cover',
      'back_decor',
      'foreground_item'
    )),
    price      INTEGER NOT NULL DEFAULT 100,
    is_free    INTEGER NOT NULL DEFAULT 0,
    is_active  INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS owned_home_items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id      TEXT NOT NULL,
    purchased_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    UNIQUE(user_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS home_back_decor_enabled (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id    TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    enabled_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS home_foreground_items_enabled (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id    TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    enabled_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS home_custom_sprites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id     TEXT UNIQUE NOT NULL,
    file_path   TEXT NOT NULL,
    uploaded_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS profile_customization_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id    TEXT UNIQUE NOT NULL,
    name       TEXT NOT NULL,
    type       TEXT NOT NULL CHECK(type IN ('frame', 'scene', 'title', 'name_style')),
    price      INTEGER NOT NULL DEFAULT 0,
    title_text TEXT DEFAULT NULL,
    file_path  TEXT DEFAULT NULL,
    name_color TEXT DEFAULT NULL,
    name_color_secondary TEXT DEFAULT NULL,
    name_glow_color TEXT DEFAULT NULL,
    name_glow_strength INTEGER NOT NULL DEFAULT 0,
    name_effect TEXT DEFAULT NULL,
    unlock_type TEXT DEFAULT NULL,
    unlock_value INTEGER NOT NULL DEFAULT 0,
    unlock_text TEXT DEFAULT NULL,
    is_active  INTEGER NOT NULL DEFAULT 1,
    is_system  INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS owned_profile_customizations (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id     TEXT NOT NULL REFERENCES profile_customization_items(item_id) ON DELETE CASCADE,
    acquired_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, item_id)
  );

  CREATE TABLE IF NOT EXISTS user_profile_customization (
    user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    frame_item_id TEXT DEFAULT NULL REFERENCES profile_customization_items(item_id) ON DELETE SET NULL,
    scene_item_id TEXT DEFAULT NULL REFERENCES profile_customization_items(item_id) ON DELETE SET NULL,
    title_item_id TEXT DEFAULT NULL REFERENCES profile_customization_items(item_id) ON DELETE SET NULL,
    name_style_item_id TEXT DEFAULT NULL REFERENCES profile_customization_items(item_id) ON DELETE SET NULL,
    updated_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS profile_achievement_stats (
    user_id                   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    farm_big_feasts_served    INTEGER NOT NULL DEFAULT 0,
    casino_jackpots_won       INTEGER NOT NULL DEFAULT 0,
    updated_at                INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  -- Add new columns to existing tables if upgrading
  -- (safe to run on fresh DB too — IF NOT EXISTS handles it)
  -- Notification deduplication with per-type cooldowns
  CREATE TABLE IF NOT EXISTS notifications_sent (
    user_id    INTEGER NOT NULL,
    type       TEXT    NOT NULL,
    sent_at    INTEGER DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, type)
  );

  CREATE TABLE IF NOT EXISTS user_notification_settings (
    user_id                  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    care_notifications       INTEGER NOT NULL DEFAULT 1,
    family_notifications     INTEGER NOT NULL DEFAULT 1,
    gift_notifications       INTEGER NOT NULL DEFAULT 1,
    jackpot_notifications    INTEGER NOT NULL DEFAULT 1,
    farm_notifications       INTEGER NOT NULL DEFAULT 1,
    farm_animal_notifications INTEGER NOT NULL DEFAULT 0,
    expedition_notifications INTEGER NOT NULL DEFAULT 1,
    frontier_notifications   INTEGER NOT NULL DEFAULT 1,
    updated_at               INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_gifts_recipient ON gifts_received(recipient_id);
  CREATE INDEX IF NOT EXISTS idx_gifts_sent_at   ON gifts_received(sent_at DESC);
  CREATE INDEX IF NOT EXISTS idx_owned_user      ON owned_items(user_id);
  CREATE INDEX IF NOT EXISTS idx_support_donations_user ON support_donations(user_id);
  CREATE INDEX IF NOT EXISTS idx_owned_home_user ON owned_home_items(user_id);
  CREATE INDEX IF NOT EXISTS idx_home_back_decor_order ON home_back_decor_enabled(user_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_home_foreground_items_order ON home_foreground_items_enabled(user_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_profile_customization_type ON profile_customization_items(type, is_active, created_at);
  CREATE INDEX IF NOT EXISTS idx_owned_profile_customizations_user ON owned_profile_customizations(user_id, acquired_at);
`);

// Safe column additions for existing databases (ALTER TABLE IF NOT EXISTS column doesn't exist)
const addColumnIfMissing = (table, column, definition) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) {
    try {
      db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    } catch (error) {
      if (!String(error?.message || '').toLowerCase().includes('duplicate column name')) {
        throw error;
      }
    }
  }
};

const getTableSql = (table) => {
  const row = db.prepare(`
    SELECT sql
    FROM sqlite_master
    WHERE type = 'table' AND name = ?
  `).get(table);
  return row?.sql || '';
};

const migrateShopItemsSlotConstraintIfNeeded = () => {
  const sql = getTableSql('shop_items');
  if (!sql || sql.includes("'fren'")) return;

  db.transaction(() => {
    db.exec(`
      ALTER TABLE shop_items RENAME TO shop_items_legacy_fren_migration;

      CREATE TABLE shop_items (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id    TEXT    UNIQUE NOT NULL,
        name       TEXT    NOT NULL,
        slot       TEXT    NOT NULL CHECK(slot IN ('head','body','hands','fren','face')),
        price      INTEGER NOT NULL DEFAULT 100,
        is_free    INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s','now'))
      );

      INSERT INTO shop_items (id, item_id, name, slot, price, is_free, created_at)
      SELECT id, item_id, name, slot, price, is_free, created_at
      FROM shop_items_legacy_fren_migration;

      DROP TABLE shop_items_legacy_fren_migration;
    `);
  })();
};

const migrateProfileCustomizationTypeConstraintIfNeeded = () => {
  const sql = getTableSql('profile_customization_items');
  if (!sql || sql.includes("'name_style'")) return;

  const foreignKeysEnabled = db.pragma('foreign_keys', { simple: true });
  db.pragma('foreign_keys = OFF');
  try {
    db.exec(`
      BEGIN IMMEDIATE;

      CREATE TABLE profile_customization_items_new (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id    TEXT UNIQUE NOT NULL,
        name       TEXT NOT NULL,
        type       TEXT NOT NULL CHECK(type IN ('frame', 'scene', 'title', 'name_style')),
        price      INTEGER NOT NULL DEFAULT 0,
        title_text TEXT DEFAULT NULL,
        file_path  TEXT DEFAULT NULL,
        name_color TEXT DEFAULT NULL,
        name_color_secondary TEXT DEFAULT NULL,
        name_glow_color TEXT DEFAULT NULL,
        name_glow_strength INTEGER NOT NULL DEFAULT 0,
        name_effect TEXT DEFAULT NULL,
        unlock_type TEXT DEFAULT NULL,
        unlock_value INTEGER NOT NULL DEFAULT 0,
        unlock_text TEXT DEFAULT NULL,
        is_active  INTEGER NOT NULL DEFAULT 1,
        is_system  INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      );

      INSERT INTO profile_customization_items_new (
        id, item_id, name, type, price, title_text, file_path,
        is_active, is_system, created_at
      )
      SELECT id, item_id, name, type, price, title_text, file_path,
             is_active, is_system, created_at
      FROM profile_customization_items;

      DROP TABLE profile_customization_items;
      ALTER TABLE profile_customization_items_new RENAME TO profile_customization_items;
      CREATE INDEX idx_profile_customization_type
        ON profile_customization_items(type, is_active, created_at);

      COMMIT;
    `);
  } catch (error) {
    if (db.inTransaction) db.exec('ROLLBACK');
    throw error;
  } finally {
    if (foreignKeysEnabled) db.pragma('foreign_keys = ON');
  }
};

addColumnIfMissing('users',   'photo_url',       'TEXT DEFAULT NULL');
addColumnIfMissing('users',   'photo_updated_at', 'INTEGER DEFAULT 0');
addColumnIfMissing('users',   'supporter_since', 'INTEGER DEFAULT NULL');
addColumnIfMissing('users',   'supporter_stars', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('users',   'casino_free_spins', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('user_notification_settings', 'farm_notifications', 'INTEGER NOT NULL DEFAULT 1');
addColumnIfMissing('user_notification_settings', 'farm_animal_notifications', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('user_notification_settings', 'expedition_notifications', 'INTEGER NOT NULL DEFAULT 1');
addColumnIfMissing('user_notification_settings', 'frontier_notifications', 'INTEGER NOT NULL DEFAULT 1');
addColumnIfMissing('peepers', 'critical_start','INTEGER DEFAULT NULL');
addColumnIfMissing('peepers', 'regen_start',   'INTEGER DEFAULT NULL');
addColumnIfMissing('peepers', 'hp_at_regen',   'REAL DEFAULT NULL');
addColumnIfMissing('peepers', 'hp_saved_at',   'INTEGER DEFAULT 0');
addColumnIfMissing('peepers', 'dirty_state',   "TEXT DEFAULT 'clean'");
addColumnIfMissing('peepers', 'dirty_cycle_key', 'INTEGER DEFAULT NULL');
addColumnIfMissing('peepers', 'next_dirty_at', 'INTEGER DEFAULT NULL');
addColumnIfMissing('peepers', 'slot_fren',     'TEXT DEFAULT NULL');
addColumnIfMissing('peepers', 'fridge_owned',  'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('peepers', 'fridge_food_until', 'INTEGER DEFAULT NULL');
addColumnIfMissing('peepers', 'fridge_purchased_at', 'INTEGER DEFAULT NULL');
migrateShopItemsSlotConstraintIfNeeded();
migrateProfileCustomizationTypeConstraintIfNeeded();
addColumnIfMissing('profile_customization_items', 'name_color', 'TEXT DEFAULT NULL');
addColumnIfMissing('profile_customization_items', 'name_color_secondary', 'TEXT DEFAULT NULL');
addColumnIfMissing('profile_customization_items', 'name_glow_color', 'TEXT DEFAULT NULL');
addColumnIfMissing('profile_customization_items', 'name_glow_strength', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('profile_customization_items', 'name_effect', 'TEXT DEFAULT NULL');
addColumnIfMissing('profile_customization_items', 'unlock_type', 'TEXT DEFAULT NULL');
addColumnIfMissing('profile_customization_items', 'unlock_value', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('profile_customization_items', 'unlock_text', 'TEXT DEFAULT NULL');
addColumnIfMissing('user_profile_customization', 'name_style_item_id', 'TEXT DEFAULT NULL REFERENCES profile_customization_items(item_id) ON DELETE SET NULL');

// Migrate existing alive peepers: set hp_saved_at=now so liveStats doesn't double-count
db.prepare(`
  UPDATE peepers SET hp_saved_at = strftime('%s','now')
  WHERE alive = 1 AND (hp_saved_at IS NULL OR hp_saved_at = 0)
`).run();
db.prepare(`
  UPDATE peepers
  SET dirty_state = 'clean'
  WHERE dirty_state IS NULL
     OR dirty_state NOT IN ('clean', 'poop', 'scrubbing')
`).run();
db.prepare(`
  UPDATE peepers
  SET next_dirty_at = CAST(strftime('%s','now') AS INTEGER) + 3600 + (abs(random()) % 82801)
  WHERE alive = 1
    AND COALESCE(dirty_state, 'clean') = 'clean'
    AND (next_dirty_at IS NULL OR next_dirty_at <= 0)
`).run();
addColumnIfMissing('gifts_received', 'message',    'TEXT DEFAULT NULL');
addColumnIfMissing('gifts_received', 'is_private', 'INTEGER DEFAULT 0');
addColumnIfMissing('gifts_received', 'is_seen',    'INTEGER DEFAULT 0');
addColumnIfMissing('home_shop_items', 'is_free',   'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('home_shop_items', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

// Foreground decor used to be a single column. Move existing selections into
// the ordered multi-layer table, then retire the legacy value permanently.
db.transaction(() => {
  db.prepare(`
    INSERT OR IGNORE INTO home_foreground_items_enabled (user_id, item_id, sort_order, enabled_at)
    SELECT user_id, foreground_item_id, 1, updated_at
    FROM personal_homes
    WHERE foreground_item_id IS NOT NULL AND foreground_item_id != ''
  `).run();
  db.prepare(`
    UPDATE personal_homes
    SET foreground_item_id = NULL
    WHERE foreground_item_id IS NOT NULL
  `).run();
})();


// ── Family invites ────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS family_invites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    family_id   INTEGER REFERENCES families(id) ON DELETE CASCADE,
    inviter_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    invitee_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    status      TEXT    DEFAULT 'pending',
    created_at  INTEGER DEFAULT (strftime('%s','now')),
    UNIQUE(family_id, invitee_id, status)
  );
  CREATE INDEX IF NOT EXISTS idx_family_invites_invitee ON family_invites(invitee_id, status);
`);

// ── Family system ─────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS families (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    founder_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    invite_code TEXT    UNIQUE NOT NULL,
    created_at  INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS family_members (
    family_id  INTEGER REFERENCES families(id) ON DELETE CASCADE,
    user_id    INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    joined_at  INTEGER DEFAULT (strftime('%s','now')),
    PRIMARY KEY (family_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS family_feeds (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    feeder_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    fed_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
    fed_at     INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS family_big_feasts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    family_id   INTEGER REFERENCES families(id) ON DELETE CASCADE,
    feaster_id  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    cost        INTEGER NOT NULL DEFAULT 100,
    used_at     INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS family_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    family_id  INTEGER REFERENCES families(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    message    TEXT NOT NULL,
    sent_at    INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS family_chat_reads (
    user_id               INTEGER REFERENCES users(id) ON DELETE CASCADE,
    family_id             INTEGER REFERENCES families(id) ON DELETE CASCADE,
    last_read_message_id  INTEGER,
    read_at               INTEGER DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, family_id)
  );

  CREATE INDEX IF NOT EXISTS idx_family_members_user ON family_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_family_feeds_feeder ON family_feeds(feeder_id);
  CREATE INDEX IF NOT EXISTS idx_family_big_feasts_feaster ON family_big_feasts(feaster_id, used_at DESC);
  CREATE INDEX IF NOT EXISTS idx_family_messages     ON family_messages(family_id, sent_at);
  CREATE INDEX IF NOT EXISTS idx_family_chat_reads_family_user ON family_chat_reads(family_id, user_id);
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS global_messages (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message       TEXT NOT NULL,
    message_type  TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'family_invite')),
    reply_to_id   INTEGER REFERENCES global_messages(id) ON DELETE SET NULL,
    family_id     INTEGER REFERENCES families(id) ON DELETE SET NULL,
    sent_at       INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS global_chat_mutes (
    user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    muted_by     INTEGER NOT NULL REFERENCES users(id),
    muted_until  INTEGER,
    created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS global_chat_reads (
    user_id               INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    last_read_message_id  INTEGER NOT NULL DEFAULT 0,
    read_at               INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_global_messages_sent ON global_messages(id DESC);
  CREATE INDEX IF NOT EXISTS idx_global_messages_user_sent ON global_messages(user_id, sent_at DESC);
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS family_expeditions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    theme_id TEXT NOT NULL,
    seed TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active','boss_defeated','finished')),
    map_json TEXT NOT NULL,
    shared_buffs_json TEXT NOT NULL DEFAULT '{}',
    started_by INTEGER NOT NULL REFERENCES users(id),
    started_at INTEGER NOT NULL,
    boss_defeated_at INTEGER,
    finished_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS family_expedition_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    room_key TEXT NOT NULL,
    room_type TEXT NOT NULL,
    state TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    progress_target INTEGER NOT NULL,
    support INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL DEFAULT '{}',
    unlocked_at INTEGER,
    cleared_at INTEGER,
    UNIQUE(expedition_id, room_key)
  );

  CREATE TABLE IF NOT EXISTS family_expedition_members (
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    ap INTEGER NOT NULL DEFAULT 3,
    ap_regen_day INTEGER NOT NULL,
    ap_regen_at INTEGER NOT NULL DEFAULT 0,
    hero_hp INTEGER NOT NULL DEFAULT 3,
    hero_recover_at INTEGER,
    role_ability_day INTEGER NOT NULL,
    role_ability_used INTEGER NOT NULL DEFAULT 0,
    role_charge INTEGER NOT NULL DEFAULT 1,
    role_charge_progress INTEGER NOT NULL DEFAULT 0,
    role_charge_ready_at INTEGER NOT NULL DEFAULT 0,
    room_coins_earned INTEGER NOT NULL DEFAULT 0,
    provision_id TEXT,
    provision_state_json TEXT NOT NULL DEFAULT '{}',
    loadout_json TEXT NOT NULL DEFAULT '[]',
    debuff_json TEXT NOT NULL DEFAULT '{}',
    contribution_ap INTEGER NOT NULL DEFAULT 0,
    contribution_progress INTEGER NOT NULL DEFAULT 0,
    prepared_at INTEGER NOT NULL,
    boss_reward_claimed_at INTEGER,
    PRIMARY KEY(expedition_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS family_expedition_room_effects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    effect_type TEXT NOT NULL,
    placed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    remaining_uses INTEGER NOT NULL DEFAULT 1,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    consumed_at INTEGER,
    FOREIGN KEY(room_id, expedition_id)
      REFERENCES family_expedition_rooms(id, expedition_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS family_expedition_minigame_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_token TEXT NOT NULL,
    expedition_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_type TEXT NOT NULL,
    seed TEXT NOT NULL,
    status TEXT NOT NULL,
    ap_spent INTEGER NOT NULL DEFAULT 0,
    retry_available INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    finished_at INTEGER,
    result_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY(room_id, expedition_id)
      REFERENCES family_expedition_rooms(id, expedition_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS family_expedition_minigame_idempotency (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL CHECK(
      length(idempotency_key) BETWEEN 1 AND 128 AND length(trim(idempotency_key)) > 0
    ),
    operation TEXT NOT NULL CHECK(operation IN ('start', 'finish')),
    attempt_id INTEGER NOT NULL REFERENCES family_expedition_minigame_attempts(id) ON DELETE CASCADE,
    intent_json TEXT NOT NULL,
    response_json TEXT,
    http_response_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, idempotency_key)
  );

  CREATE TABLE IF NOT EXISTS family_expedition_pending_rewards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    claimed_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS family_expedition_member_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    acknowledged_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS expedition_artifact_inventory (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    artifact_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    charges INTEGER NOT NULL DEFAULT 0,
    first_acquired_at INTEGER NOT NULL,
    last_acquired_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, artifact_id)
  );

  CREATE TABLE IF NOT EXISTS family_expedition_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key TEXT NOT NULL,
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES family_expedition_rooms(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action_type TEXT NOT NULL,
    stat TEXT,
    raw_roll INTEGER,
    modifier_json TEXT NOT NULL DEFAULT '{}',
    modified_roll INTEGER,
    progress_awarded INTEGER NOT NULL DEFAULT 0,
    loot_json TEXT NOT NULL DEFAULT '{}',
    narration_key TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(user_id, idempotency_key)
  );

  CREATE TABLE IF NOT EXISTS family_expedition_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL REFERENCES family_expeditions(id) ON DELETE CASCADE,
    family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    summary_json TEXT NOT NULL,
    finished_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_family_expeditions_family_status
    ON family_expeditions(family_id, status);
  CREATE INDEX IF NOT EXISTS idx_family_expedition_rooms_expedition
    ON family_expedition_rooms(expedition_id, state);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expedition_room_identity
    ON family_expedition_rooms(id, expedition_id);
  CREATE INDEX IF NOT EXISTS idx_expedition_last_action
    ON family_expedition_actions(room_id, action_type, id DESC);
  CREATE INDEX IF NOT EXISTS idx_expedition_recent
    ON family_expedition_actions(expedition_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_family_expedition_actions_chronology
    ON family_expedition_actions(expedition_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_family_expedition_history_family
    ON family_expedition_history(family_id, finished_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expedition_room_effect_active
    ON family_expedition_room_effects(expedition_id, room_id, effect_type)
    WHERE consumed_at IS NULL;
  CREATE INDEX IF NOT EXISTS idx_expedition_room_effect_room
    ON family_expedition_room_effects(room_id);
  CREATE INDEX IF NOT EXISTS idx_expedition_room_effect_placed_by
    ON family_expedition_room_effects(placed_by);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expedition_attempt_token
    ON family_expedition_minigame_attempts(attempt_token);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expedition_open_attempt
    ON family_expedition_minigame_attempts(expedition_id, room_id, user_id)
    WHERE status IN ('ready', 'active', 'retry');
  CREATE INDEX IF NOT EXISTS idx_expedition_attempt_room
    ON family_expedition_minigame_attempts(room_id);
  CREATE INDEX IF NOT EXISTS idx_expedition_attempt_user
    ON family_expedition_minigame_attempts(user_id);
  CREATE INDEX IF NOT EXISTS idx_expedition_minigame_idempotency_attempt
    ON family_expedition_minigame_idempotency(attempt_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expedition_pending_reward
    ON family_expedition_pending_rewards(expedition_id, user_id);
  CREATE INDEX IF NOT EXISTS idx_expedition_pending_reward_user
    ON family_expedition_pending_rewards(user_id, claimed_at);
  CREATE INDEX IF NOT EXISTS idx_expedition_member_events_expedition_user
    ON family_expedition_member_events(expedition_id, user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_expedition_member_events_user
    ON family_expedition_member_events(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_expedition_member_events_pending_user
    ON family_expedition_member_events(user_id, created_at)
    WHERE acknowledged_at IS NULL;
`);
db.exec('DROP INDEX IF EXISTS idx_expedition_artifacts_user');
require('./expeditions/cardSchema').installCardCombat(db);
addColumnIfMissing('family_expedition_members', 'ap_regen_at', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('family_expedition_members', 'hero_hp', 'INTEGER NOT NULL DEFAULT 3');
addColumnIfMissing('family_expedition_members', 'hero_recover_at', 'INTEGER');
addColumnIfMissing('family_expedition_members', 'role_charge', 'INTEGER NOT NULL DEFAULT 1');
addColumnIfMissing('family_expedition_members', 'role_charge_progress', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('family_expedition_members', 'role_charge_ready_at', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('family_expedition_members', 'room_coins_earned', 'INTEGER NOT NULL DEFAULT 0');

const CURATED_ARTIFACTS_BY_RARITY = Object.freeze({
  common: ['old_torch', 'bent_sword', 'chalk_rune', 'rabbit_foot', 'bone_die', 'wooden_shield', 'tiny_shovel', 'ration_box'],
  rare: ['rusty_lockpick', 'loaded_die', 'family_banner', 'rootcutters_axe', 'warding_nail', 'second_chance_coin', 'campfire_charm'],
  epic: ['phoenix_feather', 'hourglass_shard', 'last_stand_banner', 'emerald_heart', 'crooked_compass', 'mimic_tooth'],
  legendary: ['fates_broken_die', 'crown_of_twenty', 'root_kings_signet'],
});
const LEGACY_ARTIFACT_RARITY = Object.freeze(Object.fromEntries([
  ...['rusty_buckle', 'map_scrap', 'cracked_compass', 'grave_salt', 'copper_bell', 'worn_gloves', 'moss_amulet', 'candle_stub', 'lucky_button', 'crow_feather', 'empty_vial', 'rope_knot'].map(id => [id, 'common']),
  ...['clerics_bell', 'mirror_shard', 'silver_lantern', 'mapmakers_lens', 'goblin_coin', 'thornward_ring', 'echo_flute', 'mimic_whistle', 'scouts_monocle'].map(id => [id, 'rare']),
  ...['blackroot_key', 'moonlit_d20', 'witch_bottle', 'gravekeepers_crown', 'hungry_satchel', 'chain_of_favors'].map(id => [id, 'epic']),
  ...['eye_of_dungeon', 'endless_candle', 'door_without_key'].map(id => [id, 'legendary']),
]));
const CURATED_ARTIFACT_IDS = new Set(Object.values(CURATED_ARTIFACTS_BY_RARITY).flat());
const MAX_LEGACY_ARTIFACT_COPIES = 1_000_000;

function isExplicitZero(value) {
  return value === 0 || value === '0';
}

function normalizeLegacyArtifactCopies(quantity, charges) {
  if (isExplicitZero(quantity) && isExplicitZero(charges)) return 0;
  const numericQuantity = Number(quantity);
  const numericCharges = Number(charges);
  const positiveQuantity = Number.isFinite(numericQuantity) && numericQuantity > 0
    ? numericQuantity
    : 0;
  const chargedCopy = Number.isFinite(numericCharges) && numericCharges > 0 ? 1 : 0;
  return Math.min(
    MAX_LEGACY_ARTIFACT_COPIES,
    Math.max(1, Math.round(Math.max(positiveQuantity, chargedCopy))),
  );
}

function deterministicArtifactReplacement(userId, artifactId, rarity) {
  const candidates = CURATED_ARTIFACTS_BY_RARITY[rarity];
  const digest = crypto.createHash('sha256').update(`${userId}:${artifactId}`).digest();
  return candidates[digest.readUInt32BE(0) % candidates.length];
}

const migrateExpeditionArtifactCatalog = db.transaction(() => {
  const rows = db.prepare(`
    SELECT user_id, artifact_id, quantity, charges, first_acquired_at, last_acquired_at
    FROM expedition_artifact_inventory ORDER BY user_id, artifact_id
  `).all();
  const merge = db.prepare(`
    INSERT INTO expedition_artifact_inventory (
      user_id, artifact_id, quantity, charges, first_acquired_at, last_acquired_at
    ) VALUES (?, ?, ?, 0, ?, ?)
    ON CONFLICT(user_id, artifact_id) DO UPDATE SET
      quantity = quantity + excluded.quantity,
      charges = 0,
      first_acquired_at = MIN(first_acquired_at, excluded.first_acquired_at),
      last_acquired_at = MAX(last_acquired_at, excluded.last_acquired_at)
  `);
  const remove = db.prepare(`
    DELETE FROM expedition_artifact_inventory WHERE user_id = ? AND artifact_id = ?
  `);
  for (const row of rows.filter(item => CURATED_ARTIFACT_IDS.has(item.artifact_id))) {
    const copies = normalizeLegacyArtifactCopies(row.quantity, row.charges);
    if (copies <= 0) {
      remove.run(row.user_id, row.artifact_id);
      continue;
    }
    db.prepare(`
      UPDATE expedition_artifact_inventory SET quantity = ?, charges = 0
      WHERE user_id = ? AND artifact_id = ?
    `).run(copies, row.user_id, row.artifact_id);
  }
  for (const row of rows.filter(item => !CURATED_ARTIFACT_IDS.has(item.artifact_id))) {
    const copies = normalizeLegacyArtifactCopies(row.quantity, row.charges);
    if (copies <= 0) {
      remove.run(row.user_id, row.artifact_id);
      continue;
    }
    const rarity = LEGACY_ARTIFACT_RARITY[row.artifact_id];
    if (!rarity) continue;
    remove.run(row.user_id, row.artifact_id);
    merge.run(
      row.user_id,
      deterministicArtifactReplacement(row.user_id, row.artifact_id, rarity),
      copies,
      row.first_acquired_at,
      row.last_acquired_at,
    );
  }
  db.prepare(`
    INSERT OR REPLACE INTO app_settings (key, value, updated_at)
    VALUES ('expedition_artifact_catalog_v2', '1', strftime('%s','now'))
  `).run();
});
const expeditionArtifactCatalogMigrated = db.prepare(`
  SELECT 1 FROM app_settings WHERE key = 'expedition_artifact_catalog_v2'
`).get();
if (!expeditionArtifactCatalogMigrated) migrateExpeditionArtifactCatalog();

const migrateExpeditionMinigameIdempotency = db.transaction(() => {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO family_expedition_minigame_idempotency (
      user_id, idempotency_key, operation, attempt_id, intent_json,
      response_json, http_response_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const addRecord = (row, operation, key, intent, response, httpResponse) => {
    if (typeof key !== 'string' || key.trim().length === 0 || key.length > 128 || !intent) return;
    insert.run(
      row.user_id,
      key,
      operation,
      row.id,
      JSON.stringify(intent),
      response === undefined ? null : JSON.stringify(response),
      httpResponse === undefined ? null : JSON.stringify(httpResponse),
      row.started_at,
      row.finished_at || row.started_at,
    );
  };

  for (const row of db.prepare(`
    SELECT * FROM family_expedition_minigame_attempts ORDER BY id
  `).all()) {
    let metadata;
    try {
      metadata = JSON.parse(row.result_json || '{}');
    } catch {
      continue;
    }
    const fallbackAttempt = {
      attemptToken: row.attempt_token,
      gameType: row.game_type,
      seed: row.seed,
      startedAt: row.started_at,
      expiresAt: row.expires_at,
      retry: row.status === 'retry',
    };
    addRecord(
      row,
      'start',
      metadata.startIdempotencyKey,
      metadata.startIntent,
      metadata.startResponse || { attempt: fallbackAttempt },
      metadata.startHttpResponse,
    );
    for (const replay of metadata.startReplays || []) {
      addRecord(row, 'start', replay.idempotencyKey, replay.intent, replay.response, replay.httpResponse);
    }
    for (const finish of metadata.finishes || []) {
      addRecord(row, 'finish', finish.idempotencyKey, finish.intent, finish.response, finish.httpResponse);
    }
  }
  db.prepare(`
    INSERT OR REPLACE INTO app_settings (key, value, updated_at)
    VALUES ('expedition_minigame_idempotency_backfilled_v1', '1', strftime('%s','now'))
  `).run();
});
const expeditionIdempotencyBackfilled = db.prepare(`
  SELECT 1 FROM app_settings
  WHERE key = 'expedition_minigame_idempotency_backfilled_v1'
`).get();
if (!expeditionIdempotencyBackfilled) migrateExpeditionMinigameIdempotency();

db.exec(`
  CREATE TABLE IF NOT EXISTS blackjack_lobbies (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    visibility           TEXT NOT NULL CHECK(visibility IN ('open', 'closed')),
    join_code            TEXT UNIQUE,
    status               TEXT NOT NULL DEFAULT 'betting' CHECK(status IN ('betting', 'active', 'settlement')),
    created_by           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    current_round_id     INTEGER DEFAULT NULL,
    carry_pot            INTEGER NOT NULL DEFAULT 0,
    countdown_started_at INTEGER DEFAULT NULL,
    settlement_ends_at   INTEGER DEFAULT NULL,
    created_at           INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    updated_at           INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS blackjack_lobby_members (
    lobby_id    INTEGER NOT NULL REFERENCES blackjack_lobbies(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    seat_index  INTEGER NOT NULL,
    joined_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    last_seen_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (lobby_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS blackjack_lobby_bets (
    lobby_id     INTEGER NOT NULL REFERENCES blackjack_lobbies(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bet_amount   INTEGER NOT NULL,
    placed_at    INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (lobby_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS blackjack_lobby_invites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    lobby_id    INTEGER NOT NULL REFERENCES blackjack_lobbies(id) ON DELETE CASCADE,
    inviter_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token       TEXT NOT NULL UNIQUE,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'used', 'cancelled')),
    created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    used_at     INTEGER DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS blackjack_rounds (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    lobby_id          INTEGER NOT NULL REFERENCES blackjack_lobbies(id) ON DELETE CASCADE,
    mode              TEXT NOT NULL CHECK(mode IN ('dealer', 'pvp')),
    status            TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'settlement')),
    pot_total         INTEGER NOT NULL DEFAULT 0,
    carry_in          INTEGER NOT NULL DEFAULT 0,
    deck_json         TEXT NOT NULL,
    deck_position     INTEGER NOT NULL DEFAULT 0,
    dealer_cards_json TEXT DEFAULT NULL,
    current_turn_seat INTEGER DEFAULT NULL,
    turn_deadline_at  INTEGER DEFAULT NULL,
    started_at        INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    finished_at       INTEGER DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS blackjack_round_players (
    round_id      INTEGER NOT NULL REFERENCES blackjack_rounds(id) ON DELETE CASCADE,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seat_index    INTEGER NOT NULL,
    bet_amount    INTEGER NOT NULL DEFAULT 10,
    cards_json    TEXT NOT NULL,
    stood         INTEGER NOT NULL DEFAULT 0,
    bust          INTEGER NOT NULL DEFAULT 0,
    blackjack     INTEGER NOT NULL DEFAULT 0,
    final_total   INTEGER DEFAULT NULL,
    result        TEXT DEFAULT NULL,
    PRIMARY KEY (round_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_blackjack_lobbies_status ON blackjack_lobbies(status, visibility, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_blackjack_members_lobby ON blackjack_lobby_members(lobby_id, seat_index);
  CREATE INDEX IF NOT EXISTS idx_blackjack_bets_lobby ON blackjack_lobby_bets(lobby_id, placed_at);
  CREATE INDEX IF NOT EXISTS idx_blackjack_invites_lobby ON blackjack_lobby_invites(lobby_id, invitee_id, status);
  CREATE INDEX IF NOT EXISTS idx_blackjack_invites_token ON blackjack_lobby_invites(token);
  CREATE INDEX IF NOT EXISTS idx_blackjack_rounds_lobby ON blackjack_rounds(lobby_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_blackjack_round_players_round ON blackjack_round_players(round_id, seat_index);
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS arena_matches (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    status            TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'countdown', 'active', 'finished', 'cancelled')),
    visibility        TEXT NOT NULL DEFAULT 'open' CHECK(visibility IN ('open', 'private')),
    join_code         TEXT UNIQUE DEFAULT NULL,
    player1_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    player2_id        INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE CASCADE,
    stake             INTEGER NOT NULL DEFAULT 25,
    current_round     INTEGER NOT NULL DEFAULT 0,
    player1_hp        INTEGER NOT NULL DEFAULT 100,
    player2_hp        INTEGER NOT NULL DEFAULT 100,
    winner_id         INTEGER DEFAULT NULL REFERENCES users(id),
    result            TEXT DEFAULT NULL CHECK(result IN ('p1_win', 'p2_win', 'draw', 'forfeit', NULL)),
    round_deadline    INTEGER DEFAULT NULL,
    countdown_ends_at INTEGER DEFAULT NULL,
    created_at        INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    finished_at       INTEGER DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS arena_rounds (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id          INTEGER NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    round_number      INTEGER NOT NULL,
    p1_attack         TEXT DEFAULT NULL CHECK(p1_attack IN ('fire','water','earth','air', NULL)),
    p1_defense        TEXT DEFAULT NULL CHECK(p1_defense IN ('fire','water','earth','air', NULL)),
    p2_attack         TEXT DEFAULT NULL CHECK(p2_attack IN ('fire','water','earth','air', NULL)),
    p2_defense        TEXT DEFAULT NULL CHECK(p2_defense IN ('fire','water','earth','air', NULL)),
    p1_damage_dealt   INTEGER DEFAULT NULL,
    p2_damage_dealt   INTEGER DEFAULT NULL,
    p1_multiplier     REAL DEFAULT NULL,
    p2_multiplier     REAL DEFAULT NULL,
    p1_hp_after       INTEGER DEFAULT NULL,
    p2_hp_after       INTEGER DEFAULT NULL,
    resolved          INTEGER NOT NULL DEFAULT 0,
    created_at        INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    UNIQUE(match_id, round_number)
  );

  CREATE TABLE IF NOT EXISTS arena_queue (
    user_id   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    queued_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS arena_match_invites (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id    INTEGER NOT NULL REFERENCES arena_matches(id) ON DELETE CASCADE,
    inviter_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token       TEXT NOT NULL UNIQUE,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'cancelled')),
    created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    used_at     INTEGER DEFAULT NULL,
    UNIQUE(match_id, invitee_id)
  );

  CREATE INDEX IF NOT EXISTS idx_arena_matches_status ON arena_matches(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_arena_matches_players ON arena_matches(player1_id, player2_id, status);
  CREATE INDEX IF NOT EXISTS idx_arena_rounds_match ON arena_rounds(match_id, round_number);
  CREATE INDEX IF NOT EXISTS idx_arena_queue_time ON arena_queue(queued_at);
  CREATE INDEX IF NOT EXISTS idx_arena_invites_match ON arena_match_invites(match_id, invitee_id, status);
  CREATE INDEX IF NOT EXISTS idx_arena_invites_token ON arena_match_invites(token);
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS farms (
    user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    purchased_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS farm_slots (
    user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slot_index         INTEGER NOT NULL,
    slot_type          TEXT DEFAULT NULL CHECK(slot_type IN ('plot', 'pen', NULL)),
    crop_type          TEXT DEFAULT NULL,
    crop_result_product_id TEXT DEFAULT NULL,
    planted_at         INTEGER DEFAULT NULL,
    grow_seconds       INTEGER DEFAULT NULL,
    water_available_at INTEGER DEFAULT NULL,
    animal_type        TEXT DEFAULT NULL,
    animal_bought_at   INTEGER DEFAULT NULL,
    animal_ready_at    INTEGER DEFAULT NULL,
    animal_expires_at  INTEGER DEFAULT NULL,
    updated_at         INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, slot_index)
  );

  CREATE TABLE IF NOT EXISTS farm_inventory (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL,
    quantity   INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (user_id, product_id)
  );

  CREATE INDEX IF NOT EXISTS idx_farm_slots_user ON farm_slots(user_id, slot_index);
  CREATE INDEX IF NOT EXISTS idx_farm_inventory_user ON farm_inventory(user_id, product_id);
`);

addColumnIfMissing('farm_slots', 'crop_result_product_id', 'TEXT DEFAULT NULL');

db.prepare(`
  INSERT OR IGNORE INTO home_shop_items (item_id, name, slot, price, is_free, is_active)
  VALUES (?, 'Starter Home', 'wall_base', 0, 1, 1)
`).run(HOME_STARTER_WALL_ITEM_ID);

db.prepare(`
  INSERT OR IGNORE INTO app_settings (key, value)
  VALUES ('asset_version', ?)
`).run(DEFAULT_ASSET_VERSION);

db.prepare(`
  INSERT OR IGNORE INTO app_settings (key, value)
  VALUES ('casino_jackpot_pool', '0')
`).run();

db.prepare(`
  UPDATE home_shop_items
  SET is_active = 0
  WHERE item_id = ?
`).run(HOME_STARTER_WALL_ITEM_ID);

addColumnIfMissing('blackjack_lobby_members', 'last_seen_at', 'INTEGER NOT NULL DEFAULT 0');
db.prepare(`
  UPDATE blackjack_lobby_members
  SET last_seen_at = COALESCE(NULLIF(last_seen_at, 0), joined_at, strftime('%s','now'))
  WHERE last_seen_at IS NULL OR last_seen_at = 0
`).run();

db.prepare(`
  UPDATE personal_homes
  SET wall_base_item_id = NULL,
      updated_at = strftime('%s','now')
  WHERE wall_base_item_id = ?
`).run(HOME_STARTER_WALL_ITEM_ID);

db.prepare(`
  DELETE FROM owned_home_items
  WHERE item_id = ?
`).run(HOME_STARTER_WALL_ITEM_ID);

db.prepare(`
  INSERT OR IGNORE INTO owned_home_items (user_id, item_id)
  SELECT p.user_id, h.item_id
  FROM peepers p
  JOIN home_shop_items h ON h.item_id = ?
  WHERE p.fridge_owned = 1
`).run(HOME_FRIDGE_DECOR_ITEM_ID);

addColumnIfMissing('shop_items', 'is_free', 'INTEGER NOT NULL DEFAULT 0');
db.prepare(`
  INSERT OR IGNORE INTO home_custom_sprites (item_id, file_path)
  VALUES (?, '/sprites/basewall.png')
`).run(HOME_STARTER_WALL_ITEM_ID);

const {
  PROFILE_CATALOG_ITEMS,
  RETIRED_PROFILE_CATALOG_ITEM_IDS,
} = require('./profileCustomizationCatalog');
const insertProfileCatalogItem = db.prepare(`
  INSERT OR IGNORE INTO profile_customization_items (
    item_id, name, type, price, title_text, file_path,
    name_color, name_color_secondary, name_glow_color, name_glow_strength, name_effect,
    unlock_type, unlock_value, unlock_text, is_active, is_system
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
`);
const updateProfileCatalogAssetPath = db.prepare(`
  UPDATE profile_customization_items
  SET file_path = ?
  WHERE item_id = ? AND is_system = 0
`);
db.transaction(() => {
  const deleteRetiredProfileItem = db.prepare(`
    DELETE FROM profile_customization_items
    WHERE item_id = ? AND is_system = 0
  `);
  for (const itemId of RETIRED_PROFILE_CATALOG_ITEM_IDS) {
    deleteRetiredProfileItem.run(itemId);
  }
  for (const item of PROFILE_CATALOG_ITEMS) {
    insertProfileCatalogItem.run(
      item.itemId,
      item.name,
      item.type,
      item.price || 0,
      item.titleText || null,
      item.filePath || null,
      item.nameColor || null,
      item.nameColorSecondary || null,
      item.nameGlowColor || null,
      item.nameGlowStrength || 0,
      item.nameEffect || null,
      item.unlockType || null,
      item.unlockValue || 0,
      item.unlockText || null,
    );
    if (item.filePath) updateProfileCatalogAssetPath.run(item.filePath, item.itemId);
  }
})();

db.prepare(`
  UPDATE home_custom_sprites
  SET file_path = '/sprites/basewall.png'
  WHERE item_id = ?
`).run(HOME_STARTER_WALL_ITEM_ID);

db.prepare(`
  INSERT INTO profile_customization_items (
    item_id, name, type, price, title_text, file_path, is_active, is_system
  ) VALUES ('title_admin', 'Admin', 'title', 0, 'Admin', NULL, 0, 1)
  ON CONFLICT(item_id) DO UPDATE SET
    name = 'Admin',
    type = 'title',
    price = 0,
    title_text = 'Admin',
    file_path = NULL,
    is_active = 0,
    is_system = 1
`).run();

const { ADMIN_TELEGRAM_IDS } = require('./adminAccess');
const adminPlaceholders = ADMIN_TELEGRAM_IDS.map(() => '?').join(', ');
if (adminPlaceholders) {
  db.prepare(`
    INSERT OR IGNORE INTO owned_profile_customizations (user_id, item_id)
    SELECT id, 'title_admin'
    FROM users
    WHERE telegram_id IN (${adminPlaceholders})
  `).run(...ADMIN_TELEGRAM_IDS);
}

const expeditionRewardsBackfilled = db.prepare(`
  SELECT 1 FROM app_settings
  WHERE key = 'expedition_pending_rewards_backfilled_v1'
`).get();
if (!expeditionRewardsBackfilled) {
  const { backfillLegacyRewards } = require('./expeditions/rewards');
  db.transaction(() => {
    backfillLegacyRewards(db);
    db.prepare(`
      INSERT INTO app_settings (key, value)
      VALUES ('expedition_pending_rewards_backfilled_v1', '1')
    `).run();
  })();
}

require('./sausageQuest/schema').ensureSausageQuestSchema(db);

// ExpUpdate closes the old runs once, preserving earned reward caches and
// returning still-packed supplies before families can start card expeditions.
const cardRollout = require('./expeditions/cardRollout').finishLegacyExpeditionsForCardRollout(db);
if (cardRollout.closed > 0) {
  console.log(`[expeditions] ExpUpdate rollout closed ${cardRollout.closed} legacy expedition(s); ${cardRollout.rewards} reward cache(s) preserved`);
}

require('./avatars').ensureAvatarSchema(db);
module.exports = db;
