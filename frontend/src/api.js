/**
 * API client - wraps all backend calls.
 * Automatically injects Telegram initData as auth header.
 */

const BASE = '/api';

function getInitData() {
  if (typeof window !== 'undefined' && window.Telegram?.WebApp?.initData) {
    return window.Telegram.WebApp.initData;
  }

  const params = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search)
    : new URLSearchParams();
  const devUser = params.get('devUser') || '999999';
  const devName = params.get('devName') || 'Dev';
  const devUsername = params.get('devUsername') || `dev${devUser}`;

  return `dev_mode=1&user=${encodeURIComponent(JSON.stringify({
    id: Number(devUser),
    first_name: devName,
    username: devUsername,
  }))}&auth_date=9999999999&hash=devhash`;
}

let rejectedSession;
let expeditionCache;
const pending = new Map();

export const sessionExpired = () => rejectedSession != null && rejectedSession === getInitData();

function request(method, path, body, signal) {
  const session = getInitData();
  if (rejectedSession === session) return Promise.reject({ status: 401, message: 'Reopen Peeper from Telegram to continue.' });
  if (rejectedSession) rejectedSession = undefined;
  const share = !signal && (method === 'GET' || path === '/auth/login');
  const key = method + ':' + path;
  const active = pending.get(key);
  if (share && active?.session === session) return active.promise;
  if (!share && method !== 'GET' && !path.endsWith('ticket')) pending.clear();

  const controller = !signal && share ? new AbortController() : null;
  const timer = controller && setTimeout(() => controller.abort(), 15000);
  const promise = (async () => {
    const resp = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': session },
      body: body ? JSON.stringify(body) : undefined,
      signal: signal || controller?.signal,
    });
    if (resp.status === 401 && session === getInitData() && rejectedSession !== session) {
      rejectedSession = session;
      expeditionCache = undefined;
      pending.clear();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('peeper:expired'));
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw { status: resp.status, message: data.error || 'Unknown error', data };
    return data;
  })().finally(() => {
    if (timer) clearTimeout(timer);
    if (pending.get(key)?.promise === promise) pending.delete(key);
  });
  if (share) pending.set(key, { session, promise });
  return promise;
}

const get = (path) => request('GET', path);
const post = (path, body) => request('POST', path, body);

export const login = () => post('/auth/login');

async function frontierRequest(method, path, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await request(method, `/frontier${path}`, body, controller.signal);
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError || error.status >= 500)
      throw { status: error.status, message: 'Connection interrupted. Your progress is saved; try again.' };
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
export const frontierTravel = to => frontierRequest('POST','/travel',{to});
export const frontierState = () => frontierRequest('GET','/state');
export const frontierEvent = () => frontierRequest('GET','/event');
export const updatesTicket = () => frontierRequest('POST','/updates-ticket', {});
export const frontierTicket = () => frontierRequest('POST','/ticket', {});
export const frontierStartJob = (kind, requestId) => frontierRequest('POST','/jobs', {kind,requestId});
export const frontierJob = id => frontierRequest('GET',`/jobs/${encodeURIComponent(id)}`);
export const frontierJobAction = (id, payload) => frontierRequest('POST',`/jobs/${encodeURIComponent(id)}/action`, payload);
export const frontierCancelJob = id => frontierRequest('POST',`/jobs/${encodeURIComponent(id)}/cancel`, {});
export const frontierCreateMission = (kind,role,requestId,load='cart') => frontierRequest('POST','/missions', {kind,role,requestId,load});
export const frontierMission = id => frontierRequest('GET',`/missions/${encodeURIComponent(id)}`);
export const frontierMissionAction = (id,action,payload={}) => frontierRequest('POST',`/missions/${encodeURIComponent(id)}/${encodeURIComponent(action)}`,payload);

export const getGameState = () => get('/game/state');
async function sausageQuestRequest(operation, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const result = await request('POST', `/game/sausage-quest/${operation}`, payload, controller.signal);
    if (!Number.isInteger(result.sausageQuest?.dayKey) || !Number.isFinite(result.coins)) {
      throw new Error('Incomplete reward response. Please retry.');
    }
    return result;
  } finally {
    clearTimeout(timeout);
  }
}
export const startSausageQuestLevel = (payload) => sausageQuestRequest('start', payload);
export const finishSausageQuestLevel = (payload) => sausageQuestRequest('finish', payload);
export const getCasinoState = () => get('/game/casino/state');
export const spinCasino = () => post('/game/casino/spin', {});
export const getBlackjackLobbies = () => get('/blackjack/lobbies');
export const createBlackjackLobby = (visibility) => post('/blackjack/lobbies', { visibility });
export const joinBlackjackLobby = (lobbyId) => post('/blackjack/lobbies/join', { lobbyId });
export const joinBlackjackLobbyByCode = (payload) => post('/blackjack/lobbies/join-by-code', payload);
export const inviteBlackjackPlayer = (lobbyId, targetUserId) => post(`/blackjack/lobbies/${lobbyId}/invite`, { targetUserId });
export const joinBlackjackInvite = (token) => post('/blackjack/invites/join', { token });
export const leaveBlackjackLobby = (lobbyId) => post(`/blackjack/lobbies/${lobbyId}/leave`, {});
export const getBlackjackLobbyState = (lobbyId) => get(`/blackjack/lobbies/${lobbyId}/state`);
export const placeBlackjackBet = (lobbyId) => post(`/blackjack/lobbies/${lobbyId}/bet`, {});
export const actBlackjack = (lobbyId, action) => post(`/blackjack/lobbies/${lobbyId}/action`, { action });
export const arenaJoinQueue = () => post('/arena/queue', {});
export const arenaLeaveQueue = () => request('DELETE', '/arena/queue');
export const arenaQueueStatus = () => get('/arena/queue/status');
export const arenaPublicQueueStatus = () => get('/arena/queue/public-status');
export const arenaCurrent = () => get('/arena/current');
export const arenaLeaderboard = () => get('/arena/leaderboard');
export const arenaCreateRoom = () => post('/arena/create', {});
export const arenaJoinRoom = (code) => post('/arena/join', { code });
export const arenaJoinInvite = (token) => post('/arena/invites/join', { token });
export const arenaGetState = (matchId) => get(`/arena/state/${matchId}`);
export const arenaChoose = (matchId, attack, defense) => post(`/arena/choose/${matchId}`, { attack, defense });
export const arenaForfeit = (matchId) => post(`/arena/forfeit/${matchId}`, {});
export const arenaInvitePlayer = (matchId, targetUserId) => post(`/arena/matches/${matchId}/invite`, { targetUserId });
export const feedPeeper = (foodType) => post('/game/feed', { foodType });
export const playPeeper = ({ gameId, coinsEarned, gameWon }) => post('/game/play', { gameId, coinsEarned, gameWon });
export const removePeeperPoop = () => post('/game/cleanup/poop', {});
export const completePeeperCleaning = () => post('/game/cleanup/complete', {});
export const revivePeeper = () => post('/game/revive');
export const updateOutfit = (slots) => post('/game/outfit', slots);

export const getFarmState = () => get('/farm/state');
export const buyFarm = () => post('/farm/buy', {});
export const buildFarmSlot = (slotIndex, type, options = {}) => post(`/farm/slots/${slotIndex}/build`, {
  type,
  rebuild: Boolean(options.rebuild),
});
export const plantFarmCrop = (slotIndex, cropType) => post(`/farm/slots/${slotIndex}/plant`, { cropType });
export const waterFarmSlot = (slotIndex) => post(`/farm/slots/${slotIndex}/water`, {});
export const harvestFarmSlot = (slotIndex) => post(`/farm/slots/${slotIndex}/harvest`, {});
export const buyFarmAnimal = (slotIndex, animalType) => post(`/farm/slots/${slotIndex}/buy-animal`, { animalType });
export const feedFarmAnimal = (slotIndex, method = 'coins') => post(`/farm/slots/${slotIndex}/feed-animal`, { method });
export const collectFarmAnimal = (slotIndex) => post(`/farm/slots/${slotIndex}/collect-animal`, {});
export const sellFarmInventory = (productId, quantity = 1) => post('/farm/inventory/sell', { productId, quantity });
export const stockFarmFridge = (recipeType) => post('/farm/inventory/stock-fridge', { recipeType });
export const triggerFarmFamilyBigFeast = () => post('/farm/inventory/family-big-feast', {});

export const getSupportStarsOptions = () => get('/support/stars/options');
export const createSupportStarsInvoice = (amount) => post('/support/stars/invoice', { amount });

export const buyPersonalHome = () => post('/home/buy');
export const getPersonalHomeState = () => get('/home/state');
export const getHomeCatalog = () => get('/home/catalog');
export const buyHomeItem = (itemId) => post('/home/buy-item', { itemId });
export const updateHomeLayout = (payload) => post('/home/layout', payload);
export const toggleBackDecor = (itemId, enabled) => post('/home/back-decor/toggle', { itemId, enabled });
export const reorderBackDecor = (itemIds) => post('/home/back-decor/reorder', { itemIds });
export const toggleForegroundItem = (itemId, enabled) => post('/home/foreground-items/toggle', { itemId, enabled });
export const reorderForegroundItems = (itemIds) => post('/home/foreground-items/reorder', { itemIds });
export const getVisitHome = (userId) => get(`/home/visit/${userId}`);
export const sendVisitHomePhoto = (userId) => post(`/home/visit/${userId}/photo`, {});

export const getShopItems = () => get('/shop/items');
export const buyItem = (itemId) => post('/shop/buy', { itemId });

export const getGiftCatalog = () => get('/gifts/catalog');
export const searchUsersForGift = (q) => get(`/gifts/search?q=${encodeURIComponent(q)}`);
export const sendGift = (recipientId, giftId, message = null, isPrivate = false) =>
  post('/gifts/send', { recipientId, giftId, message, isPrivate });
export const giftUnread = () => get('/gifts/unread');
export const getUserGifts = (userId) => get(`/gifts/received/${userId}`);
export const markGiftSeen = (giftId) => post(`/gifts/seen/${giftId}`, {});

export const getGlobalMessages = () => get('/chat/messages');
export const getGlobalUnread = () => get('/chat/unread');
export const markGlobalMessagesRead = () => post('/chat/read', {});
export const sendGlobalMessage = (message, replyToId = null) => post('/chat/message', { message, replyToId });
export const postFamilyInviteToGlobalChat = () => post('/chat/family-invite', {});
export const muteGlobalChatUser = (userId, duration) => post('/chat/mute', { userId, duration });

export const searchUsers = (q) => get(`/users/search?q=${encodeURIComponent(q)}`);
export const getUserProfile = (userId) => get(`/users/${userId}/profile`);
export const getLongevityBoard = () => get('/users/leaderboard/longevity');
export const getGiftsBoard = () => get('/users/leaderboard/gifts');

export const getProfileCustomizationCatalog = () => get('/profile-customization/catalog');
export const buyProfileCustomization = (itemId) => post('/profile-customization/buy', { itemId });
export const equipProfileCustomization = (type, itemId = null) => post('/profile-customization/equip', { type, itemId });

export const getItems = () => get('/items');

export const getMyFamily = () => get('/family/me');
export const createFamily = (name) => post('/family/create', { name });
export const joinFamily = (inviteCode) => post('/family/join', { inviteCode });
export const leaveFamily = () => post('/family/leave');
export const kickMember = (userId) => post('/family/kick', { userId });
export const renameFamily = (name) => post('/family/rename', { name });
export const transferFamilyOwnership = (userId) => post('/family/transfer', { userId });
export const feedFamilyMember = (targetUserId) => post('/family/feed', { targetUserId });
export const triggerFamilyBigFeast = () => post('/family/big-feast', {});
export const getFamilyMessages = () => get('/family/messages');
export const markFamilyMessagesRead = () => post('/family/messages/read', {});
export const sendFamilyMessage = (message) => post('/family/message', { message });
export const getFamilyUnread = () => get('/family/unread');
export const getFamilyLeaderboard = (limit = 10) => get(`/family/leaderboard?limit=${limit}`);
export const getFamilyProfile = (familyId) => get(`/family/${familyId}/profile`);
export const inviteFamilyMember = (targetUserId) => post('/family/invite', { targetUserId });
export const getPendingInvites = () => get('/family/invites/pending');

export async function getExpeditionCurrent() {
  const session = getInitData();
  const previous = expeditionCache?.session === session ? expeditionCache : null;
  const packet = await get('/expeditions/current?delta=1&version=' + (previous?.version || ''));
  if (!packet.version) return packet; // Legacy server during rollback.
  let snapshot = packet.snapshot;
  if (!snapshot) {
    if (!previous || !packet.changes || !Array.isArray(packet.removed)) {
      expeditionCache = undefined;
      return get('/expeditions/current');
    }
    snapshot = { ...previous.snapshot, ...packet.changes };
    for (const key of packet.removed) delete snapshot[key];
  }
  if (getInitData() === session && !sessionExpired()) expeditionCache = { session, version: packet.version, snapshot };
  return snapshot;
}
export const expeditionCardCommand = (expeditionId, operation, payload) =>
  post(`/expeditions/${expeditionId}/cards/${encodeURIComponent(operation)}`, payload);
export const getExpeditionBadge = () => get('/expeditions/badge');
export const startExpedition = (idempotencyKey) => post('/expeditions/start', { idempotencyKey });
export const prepareExpedition = (expeditionId, { role, provisionId = null, artifactIds = [], idempotencyKey }) =>
  post(`/expeditions/${expeditionId}/prepare`, { role, provisionId, artifactIds, idempotencyKey });
export const attemptExpeditionRoom = (
  expeditionId,
  roomKey,
  { actionId, mechanicChoice = null, selectedSupport = 0, useSharedBuff = false, idempotencyKey } = {},
) => post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/attempt`, {
  actionId,
  mechanicChoice,
  selectedSupport,
  useSharedBuff,
  idempotencyKey,
});
export const assistExpeditionRoom = (expeditionId, roomKey, idempotencyKey) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/assist`, { idempotencyKey });
export const chooseExpeditionScoutRoom = (expeditionId, roomKey, { choiceId, idempotencyKey } = {}) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/scout-choice`, { choiceId, idempotencyKey });
export const useExpeditionRoleAbility = (expeditionId, roomKey, idempotencyKey) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/role-ability`, { idempotencyKey });
export const useExpeditionProvision = (expeditionId, roomKey, idempotencyKey) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/provision/use`, { idempotencyKey });
export const useExpeditionArtifact = (expeditionId, roomKey, artifactId, idempotencyKey, { cardId, revision } = {}) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/artifacts/${encodeURIComponent(artifactId)}/use`, { idempotencyKey, cardId, revision });
export const startExpeditionMinigame = (expeditionId, roomKey, idempotencyKey) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/minigame/start`, { idempotencyKey });
export const finishExpeditionMinigame = (expeditionId, roomKey, attemptToken, { result, idempotencyKey } = {}) =>
  post(`/expeditions/${expeditionId}/rooms/${encodeURIComponent(roomKey)}/minigame/${encodeURIComponent(attemptToken)}/finish`, {
    result,
    idempotencyKey,
  });
export const equipFoundExpeditionArtifact = (expeditionId, { artifactId, slotIndex, idempotencyKey } = {}) =>
  post(`/expeditions/${expeditionId}/equip-found-artifact`, { artifactId, slotIndex, idempotencyKey });
export const finishExpedition = (expeditionId, idempotencyKey) =>
  post(`/expeditions/${expeditionId}/finish`, { idempotencyKey });
export const claimExpeditionReward = (rewardId) =>
  post(`/expeditions/rewards/${rewardId}/claim`, {});
export const acknowledgeExpeditionEvents = (eventIds, idempotencyKey) =>
  post('/expeditions/events/ack', { eventIds, idempotencyKey });
export const expeditionLog = (expeditionId) => get(`/expeditions/${expeditionId}/log`);
export const expeditionHistory = () => get('/expeditions/history');
export const expeditionArtifacts = () => get('/expeditions/artifacts');

export const frontierBossPrepare = (item,amount,requestId) => frontierRequest('POST','/boss/prepare',{item,amount,requestId});
export const frontierStartAssault = requestId => frontierRequest('POST','/boss/attacks',{requestId});
export const frontierAssault = id => frontierRequest('GET',`/boss/attacks/${encodeURIComponent(id)}`);
export const frontierAssaultAction = (id,payload) => frontierRequest('POST',`/boss/attacks/${encodeURIComponent(id)}/action`,payload);
export const frontierCancelAssault = id => frontierRequest('POST',`/boss/attacks/${encodeURIComponent(id)}/cancel`,{});
export const frontierBossCombat = () => frontierRequest('GET','/boss/combat');
export const frontierBossHit = (action,requestId,options={}) => frontierRequest('POST','/boss/combat/action',{action,requestId,...options});
