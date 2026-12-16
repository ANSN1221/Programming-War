import {
  CHAT_MAX_LENGTH,
  CHAT_MAX_MESSAGES,
  IDENTITY_KEYS,
  MAX_PLAY,
  ROLE_KEYS,
  THINK_TIME,
  normalizeRole,
  randomCardKey,
  runBonuses,
} from '../game/constants.js';
import {
  applyCard,
  bitValue,
  bitsFromValue,
  buildPrevCardMap,
  buildResolveQueue,
  cardCost,
  cyclesLeft,
  drawCount,
  evaluateIdentityWinner,
  handCap,
  identityCamp,
  previewTargetId,
} from '../game/logic.js';
import { chooseAiPlays, normalizeAiLevel } from '../game/ai.js';

const RESOLVE_LEAD_MS = 450;
const REVEAL_MS = 1100;
const EFFECT_MS = 1750;
const ROUND_GAP_MS = 600;
const FLASH_MS = 620;
const AI_BASE_DELAY_MS = 550;
const AI_SEAT_STAGGER_MS = 400;
const AI_CARD_STAGGER_MS = 600;
const AI_JITTER_MS = 500;
// 身份局里人类出局后进入观战：每回合等机器人自动出牌约 1.4 秒就直接结算，不用干等整段思考时间
const SPECTATE_AUTO_RESOLVE_MS = 1400;

/*
 * 单机驱动：补齐机器人后由它负责发牌、倒计时、机器人决策、逐张结算与胜负判定。
 * 将来联网驱动实现同一套接口即可无缝替换：
 *   subscribe(listener) -> unsubscribe
 *   getSnapshot() -> 状态快照（只读视图数据，不含对手手牌内容）
 *   start() / restart() / destroy()
 *   selectCard(index) / insertCard() / recallCard(uid) / resolveNow()
 *   sendChat(text)：联网驱动把消息发给服务端并广播，其他玩家从快照 chat 里收到；单机驱动只追加到本地
 */
export function createLocalDriver({ seats, thinkTime = THINK_TIME, chat = [], rng = Math.random, aiLevel = 'normal', speed = 1, role = 'random', mods = null, affix = 'none' }) {
  const level = normalizeAiLevel(aiLevel);
  /* 结算播放倍速（1× / 2× / 3×）：只影响逐张结算的动画等待，不影响规划阶段倒计时 */
  let resolveSpeed = [1, 2, 3].includes(Number(speed)) ? Number(speed) : 1;
  function setSpeed(value) {
    resolveSpeed = [1, 2, 3].includes(Number(value)) ? Number(value) : 1;
  }
  function getSpeed() {
    return resolveSpeed;
  }
  const limit = Math.max(1, Math.floor(Number(thinkTime)) || THINK_TIME);
  const listeners = new Set();
  const timers = new Set();
  const pendingSleeps = new Map();

  let destroyed = false;
  let runToken = 0;
  let uidCounter = 0;
  let countdownId = null;
  let pendingAiTasks = [];

  let players = [];
  const occupants = seats.map(seat => ({
    kind: seat.kind,
    name: seat.name,
    avatar: seat.avatar,
  }));
  const roomSize = occupants.length;
  // 4 人房自动进入身份暗牌局（单机/联网一致）；2~3 人房是经典混战
  const mode = roomSize === 4 ? 'identity' : 'classic';
  const humanOccupant = occupants.find(occupant => occupant.kind === 'human') || {
    name: '你',
    avatar: '😎',
  };
  let mySeatId = 0;
  let chatMessages = chat.map((msg, index) => ({
    id: Number.isFinite(msg.id) ? msg.id : index + 1,
    seatId: msg.seatId ?? null,
    name: msg.name || humanOccupant.name,
    avatar: msg.avatar || humanOccupant.avatar,
    text: String(msg.text || '').slice(0, CHAT_MAX_LENGTH),
    time: msg.time || Date.now(),
  }));
  let chatIdCounter = chatMessages.reduce((max, msg) => Math.max(max, msg.id), 0);

  let phase = 'idle'; // idle | plan | resolve | over
  let round = 0;
  let timeLeft = 0;
  let timeLimit = limit;
  let firstSeatId = mySeatId;
  let selectedCardIndex = null;
  let currentExec = null;
  let lastEffect = null;
  let result = null;
  let roundNotice = null; // 回合开始时的提示（死循环判定结果等）
  let snapshot = null;

  /* ===== 快照与订阅 ===== */
  function buildSnapshot() {
    const me = players[mySeatId];
    return {
      roomSize,
      mode,
      mySeatId,
      phase,
      round,
      timeLeft,
      timeLimit,
      firstSeatId,
      players: players.map(p => ({
        seatId: p.seatId,
        name: p.name,
        avatar: p.avatar,
        kind: p.kind,
        role: p.role,
        identity: mode === 'identity' && (p.seatId === mySeatId || phase === 'over') ? p.identity : null,
        alive: p.alive,
        bits: [...p.bits],
        bonusCycles: p.bonusCycles || 0,
        bonusDraw: p.bonusDraw || 0,
        bonusHand: p.bonusHand || 0,
        discount2: Boolean(p.discount2),
        discount1: Boolean(p.discount1),
        cheatDeath: Boolean(p.cheatDeath),
        mirror: Boolean(p.mirror),
        skipOnce: Boolean(p.skipOnce),
        handCount: p.hand.length,
        playArea: p.playArea.map(item => ({ uid: item.uid, card: item.card })),
        flash: p.flash,
        hoarder: p.hoarder,
        shield: Boolean(p.shield),
        loop: Boolean(p.loop),
      })),
      myHand: me ? [...me.hand] : [],
      chat: chatMessages.map(msg => ({
        ...msg,
        seatId: msg.seatId === null ? mySeatId : msg.seatId,
      })),
      selectedCardIndex,
      previewQueue: buildResolveQueue(players, firstSeatId).map(item => ({ ...item })),
      currentExec: currentExec ? { ...currentExec } : null,
      lastEffect,
      roundNotice,
      result: result ? { ...result } : null,
    };
  }

  function publish() {
    if (destroyed) return;
    snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getSnapshot() {
    return snapshot;
  }

  /* ===== 计时器管理 ===== */
  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!destroyed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function wait(ms) {
    return new Promise(resolve => {
      if (destroyed) {
        resolve();
        return;
      }
      const id = setTimeout(() => {
        pendingSleeps.delete(id);
        resolve();
      }, ms);
      pendingSleeps.set(id, resolve);
    });
  }

  function stopCountdown() {
    if (countdownId !== null) {
      clearInterval(countdownId);
      timers.delete(countdownId);
      countdownId = null;
    }
  }

  function cancelPending() {
    stopCountdown();
    for (const id of timers) {
      clearTimeout(id);
      clearInterval(id);
    }
    timers.clear();
    for (const [id, resolve] of pendingSleeps) {
      clearTimeout(id);
      resolve();
    }
    pendingSleeps.clear();
  }

  /* ===== 机器人出牌 ===== */
  function randomCard() {
    return randomCardKey(rng);
  }

  function randomRole() {
    return ROLE_KEYS[Math.floor(rng() * ROLE_KEYS.length)];
  }

  /* 把机器人本回合选好的下一张牌（cardKey）插进出牌区：简单难度插在随机位置，普通/困难按选择顺序追加 */
  function aiInsertCard(player, cardKey) {
    if (player.hand.length === 0 || player.playArea.length >= MAX_PLAY) return false;
    if (cardCost(cardKey, player.role, player.discount2, player.discount1) > cyclesLeft(player)) return false;
    let handIndex = player.hand.indexOf(cardKey);
    if (handIndex < 0 || cardCost(player.hand[handIndex], player.role, player.discount2, player.discount1) > cyclesLeft(player)) {
      const affordable = player.hand.map((card, idx) => (cardCost(card, player.role, player.discount2, player.discount1) <= cyclesLeft(player) ? idx : -1)).filter(idx => idx >= 0);
      if (affordable.length === 0) return false;
      handIndex = affordable[Math.floor(rng() * affordable.length)];
    }
    const [card] = player.hand.splice(handIndex, 1);
    const pos = level === 'easy'
      ? Math.floor(rng() * (player.playArea.length + 1))
      : player.playArea.length;
    player.playArea.splice(pos, 0, { card, uid: ++uidCounter });
    return true;
  }

  /* 玩家提前点「立即结算」时，把机器人还没执行的出牌决策补齐，避免跳过思考时间变成压制 AI */
  function flushPendingAi() {
    for (const task of pendingAiTasks) {
      if (task.done) continue;
      task.done = true;
      clearTimeout(task.timerId);
      timers.delete(task.timerId);
      const bot = players[task.botSeatId];
      if (bot && bot.alive) aiInsertCard(bot, task.card);
    }
    pendingAiTasks = [];
  }

  /* 身份局里机器人的队友集合：主进程 & 内核线程互为队友；病毒、木马各自为战 */
  function teamIdsFor(bot) {
    if (mode !== 'identity') return null;
    if (bot.identity === 'root' || bot.identity === 'thread') {
      const ids = new Set();
      for (const p of players) {
        if (p.identity === 'root' || p.identity === 'thread') ids.add(p.seatId);
      }
      return ids;
    }
    return null;
  }

  /* ===== 回合流程 ===== */
  function startRound() {
    round += 1;
    currentExec = null;
    lastEffect = null;
    selectedCardIndex = null;
    result = null;
    phase = 'plan';
    timeLimit = limit;
    timeLeft = limit;

    for (const p of players) {
      p.playArea = [];
      p.flash = null;
      p.shield = false;
      p.mirror = Boolean(p.autoMirror) && round <= 3; // 🪞 镜像内存
    }

    // 死循环判定（先于摸牌）：最低位为 1（奇数血）→ 本回合跳过摸牌；偶数血 → 自动跳出。判定一次后标记消失
    const notices = [];
    for (const p of players) {
      if (!p.alive || !p.loop) continue;
      p.loop = false;
      if (p.bits[0] === 1) {
        p.skipDraw = true;
        notices.push(`🔂 ${p.name} 陷入死循环（${bitValue(p.bits)} 分是奇数血），本回合跳过摸牌`);
      } else {
        notices.push(`🔂 ${p.name} 血量是偶数，跳出了死循环`);
      }
    }
    // ⏭️ 跳过卡：被贴的人本回合跳过摸牌（判定一次后标记消失）
    for (const p of players) {
      if (!p.alive || !p.skipOnce) continue;
      p.skipOnce = false;
      p.skipDraw = true;
      notices.push(`⏭️ ${p.name} 被跳过卡命中，本回合跳过摸牌`);
    }
    roundNotice = notices.length > 0 ? notices.join('；') : null;

    const aliveIds = players.filter(p => p.alive).map(p => p.seatId);
    firstSeatId = aliveIds[Math.floor(rng() * aliveIds.length)];

    for (const p of players) {
      if (!p.alive) continue;
      if (p.skipDraw) {
        p.skipDraw = false;
        continue;
      }
      const cap = handCap(p.role, p.bonusHand);
      for (let k = 0; k < drawCount(p.role, p.bonusDraw) && p.hand.length < cap; k++) p.hand.push(randomCard());
    }
    publish();

    const bots = players.filter(p => p.kind === 'bot' && p.alive);
    pendingAiTasks = [];
    bots.forEach((bot, botIndex) => {
      // 本回合机器人要依次打出的牌（普通/困难由 ai.js 的策略挑选，简单随机）
      const planned = chooseAiPlays({ player: bot, players, level, rng, teamIds: teamIdsFor(bot) });
      planned.forEach((cardKey, k) => {
        const base = AI_BASE_DELAY_MS
          + botIndex * AI_SEAT_STAGGER_MS
          + k * AI_CARD_STAGGER_MS
          + rng() * AI_JITTER_MS;
        const cap = Math.max(600, (timeLimit - 1.5) * 1000);
        const task = { botSeatId: bot.seatId, card: cardKey, done: false, timerId: null };
        task.timerId = later(() => {
          if (task.done) return;
          task.done = true;
          const current = players[task.botSeatId];
          if (phase !== 'plan' || !current || !current.alive) return;
          if (aiInsertCard(current, task.card)) publish();
        }, Math.min(base, cap));
        pendingAiTasks.push(task);
      });
    });

    const token = runToken;
    stopCountdown();
    countdownId = setInterval(() => {
      if (destroyed || token !== runToken) {
        stopCountdown();
        return;
      }
      if (phase !== 'plan') {
        stopCountdown();
        return;
      }
      timeLeft = Math.max(0, timeLeft - 1);
      if (timeLeft === 0) {
        stopCountdown();
        beginResolve();
      } else {
        publish();
      }
    }, 1000);
    timers.add(countdownId);

    // 身份局人类已出局：本轮已由 checkGameOver 放行继续，这里安排机器人自动结算，避免每回合等 15~30 秒
    const me = players[mySeatId];
    if (mode === 'identity' && me && !me.alive) {
      later(() => {
        if (phase === 'plan') beginResolve();
      }, SPECTATE_AUTO_RESOLVE_MS / resolveSpeed);
    }
  }

  function flashPlayer(seatId, type) {
    const target = players[seatId];
    if (!target) return;
    target.flash = type;
    later(() => {
      const p = players[seatId];
      if (p && p.flash === type) {
        p.flash = null;
        publish();
      }
    }, FLASH_MS);
  }

  function checkGameOver() {
    const me = players[mySeatId];
    const alive = players.filter(p => p.alive);
    let ended = false;
    let winner = null;
    if (mode === 'identity') {
      winner = evaluateIdentityWinner(players);
      ended = Boolean(winner);
    } else {
      ended = !me || !me.alive || alive.length <= 1;
    }
    if (!ended) return false;
    phase = 'over';
    stopCountdown();
    let win;
    if (mode === 'identity') {
      win = Boolean(me && me.identity) && identityCamp(me.identity) === winner;
    } else {
      win = Boolean(me && me.alive) && alive.length === 1;
    }
    result = { outcome: win ? 'win' : 'lose', round };
    if (mode === 'identity') {
      result.winner = winner;
      result.myIdentity = me ? me.identity : null;
      result.identities = Object.fromEntries(players.map(p => [p.seatId, p.identity]));
    }
    publish();
    return true;
  }

  async function beginResolve() {
    if (phase !== 'plan') return;
    stopCountdown();
    flushPendingAi();

    const token = runToken;
    phase = 'resolve';
    selectedCardIndex = null;
    currentExec = null;
    lastEffect = null;
    publish();
    await wait(RESOLVE_LEAD_MS / resolveSpeed);
    if (destroyed || token !== runToken) return;

    const queue = buildResolveQueue(players, firstSeatId);
    const prevCardMap = buildPrevCardMap(players);
    for (let i = 0; i < queue.length; i++) {
      if (destroyed || token !== runToken) return;
      const item = queue[i];
      const prevCard = prevCardMap.get(item.uid) ?? null;
      currentExec = {
        qIndex: i,
        uid: item.uid,
        ownerId: item.ownerId,
        card: item.card,
        targetId: previewTargetId(players, item.ownerId, item.card, prevCard),
      };
      lastEffect = null;
      publish();

      await wait(REVEAL_MS / resolveSpeed);
      if (destroyed || token !== runToken) return;

      const info = applyCard(players, item.ownerId, item.card, rng, prevCard);
      players = info.players;
      currentExec = { ...currentExec, targetId: info.targetId };
      lastEffect = info.effect;
      if (info.flash) flashPlayer(info.flash.seatId, info.flash.type);
      publish();

      await wait(EFFECT_MS / resolveSpeed);
      if (destroyed || token !== runToken) return;
      if (checkGameOver()) return;
    }

    currentExec = null;
    lastEffect = null;
    for (const p of players) {
      p.playArea = [];
      p.shield = false;
      p.mirror = false;
    }
    publish();
    await wait(ROUND_GAP_MS / resolveSpeed);
    if (destroyed || token !== runToken) return;
    if (phase === 'over') return;
    startRound();
  }

  /* ===== 玩家操作 ===== */
  function selectCard(index) {
    if (phase !== 'plan') return;
    const me = players[mySeatId];
    if (!me || !me.alive || me.playArea.length >= MAX_PLAY) return;
    if (!Number.isInteger(index) || index < 0 || index >= me.hand.length) return;
    if (cardCost(me.hand[index], me.role, me.discount2, me.discount1) > cyclesLeft(me)) return;
    selectedCardIndex = selectedCardIndex === index ? null : index;
    publish();
  }

  function insertCard() {
    if (phase !== 'plan' || selectedCardIndex === null) return;
    const me = players[mySeatId];
    if (!me || !me.alive || me.playArea.length >= MAX_PLAY) return;
    if (selectedCardIndex < 0 || selectedCardIndex >= me.hand.length) {
      selectedCardIndex = null;
      publish();
      return;
    }
    const chosen = me.hand[selectedCardIndex];
    if (cardCost(chosen, me.role, me.discount2, me.discount1) > cyclesLeft(me)) {
      selectedCardIndex = null;
      publish();
      return;
    }
    const [card] = me.hand.splice(selectedCardIndex, 1);
    me.playArea.push({ card, uid: ++uidCounter });
    selectedCardIndex = null;
    publish();
  }

  function recallCard(uid) {
    if (phase !== 'plan') return;
    const me = players[mySeatId];
    if (!me || !me.alive) return;
    const idx = me.playArea.findIndex(item => item.uid === uid);
    if (idx < 0) return;
    const [item] = me.playArea.splice(idx, 1);
    me.hand.push(item.card);
    selectedCardIndex = null;
    publish();
  }

  function resolveNow() {
    if (phase !== 'plan') return;
    beginResolve();
  }

  function sendChat(text) {
    if (destroyed) return false;
    const content = String(text ?? '').trim().slice(0, CHAT_MAX_LENGTH);
    if (!content) return false;
    chatMessages = [
      ...chatMessages,
      {
        id: ++chatIdCounter,
        seatId: null,
        name: humanOccupant.name,
        avatar: humanOccupant.avatar,
        text: content,
        time: Date.now(),
      },
    ].slice(-CHAT_MAX_MESSAGES);
    publish();
    return true;
  }

  /*
   * 开局排座：单机由本地驱动随机分配座位（联网驱动不做这一步，直接采用服务端快照里的 mySeatId 与 players[].seatId）。
   * 返回按 seatId 索引的 players 数组。
   */
  function assignSeats() {
    const seatIds = Array.from({ length: roomSize }, (_, index) => index);
    for (let i = seatIds.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [seatIds[i], seatIds[j]] = [seatIds[j], seatIds[i]];
    }

    const next = new Array(roomSize);
    const chosenRole = normalizeRole(role);
    // 身份局：洗牌后把 主进程 / 内核线程 / 病毒 / 木马 随机分给 4 个座位
    let identityBag = null;
    if (mode === 'identity') {
      identityBag = [...IDENTITY_KEYS];
      for (let i = identityBag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [identityBag[i], identityBag[j]] = [identityBag[j], identityBag[i]];
      }
    }
    occupants.forEach((occupant, index) => {
      const seatId = seatIds[index];
      const isHuman = occupant.kind === 'human';
      if (isHuman) mySeatId = seatId;
      // 插件只给人类，环境词缀对所有人（含机器人）生效；公式统一在 constants.js 的 runBonuses
      const bonuses = runBonuses(isHuman ? mods || {} : {}, affix);
      next[seatId] = {
        seatId,
        name: occupant.name,
        avatar: occupant.avatar,
        kind: isHuman ? 'human' : 'bot',
        isHuman,
        role: isHuman && chosenRole ? chosenRole : randomRole(),
        identity: identityBag ? identityBag[seatId] : null,
        bonusCycles: bonuses.bonusCycles,
        bonusDraw: bonuses.bonusDraw,
        bonusHand: bonuses.bonusHand,
        discount2: bonuses.discount2,
        discount1: bonuses.discount1,
        cheatDeath: bonuses.cheatDeath,
        autoMirror: bonuses.autoMirror,
        bits: bitsFromValue(bonuses.hp),
        hand: [],
        playArea: [],
        alive: true,
        flash: null,
        hoarder: false,
        shield: false,
        mirror: false,
        loop: false,
        skipOnce: false,
      };
    });
    return next;
  }

  /* ===== 生命周期 ===== */
  function resetGame() {
    cancelPending();
    runToken += 1;
    uidCounter = 0;
    phase = 'idle';
    round = 0;
    timeLeft = 0;
    timeLimit = limit;
    selectedCardIndex = null;
    currentExec = null;
    lastEffect = null;
    roundNotice = null;
    result = null;

    players = assignSeats();
    firstSeatId = mySeatId;

    const botIds = players.filter(p => !p.isHuman).map(p => p.seatId);
    if (botIds.length > 0) {
      const hoarderId = botIds[Math.floor(rng() * botIds.length)];
      for (const p of players) p.hoarder = p.seatId === hoarderId;
    }

    startRound();
  }

  function start() {
    if (destroyed) return;
    resetGame();
  }

  function restart() {
    if (destroyed) return;
    resetGame();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    runToken += 1;
    cancelPending();
    listeners.clear();
  }

  return {
    subscribe,
    getSnapshot,
    start,
    restart,
    destroy,
    selectCard,
    insertCard,
    recallCard,
    resolveNow,
    sendChat,
    setSpeed,
    getSpeed,
  };
}
