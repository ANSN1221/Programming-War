import {
  IDENTITY_KEYS,
  MAX_PLAY,
  ROLE_KEYS,
  RUN_STAGES,
  applyRunUpgrade,
  emptyRunMods,
  randomCardKey,
  rollRunAffixes,
  rollRunUpgrades,
  runBonuses,
} from './constants.js';
import {
  applyCard,
  buildPrevCardMap,
  buildResolveQueue,
  cardCost,
  cyclesLeft,
  drawCount,
  evaluateIdentityWinner,
  handCap,
  identityCamp,
} from './logic.js';
import { chooseAiPlays } from './ai.js';

/*
 * 无界面、同步的规则模拟器：只用于「平衡模拟」（scripts/balance.mjs）和单测，
 * 复刻 localDriver 的回合流程（摸牌 → 同时规划 → 按座位顺序结算 → 胜负判定），
 * 把动画、倒计时、定时器全部去掉，几秒钟就能跑几百轮刷机模式。
 * 人类玩家在这里由「模拟玩家策略」代打（默认按困难档 AI 的选牌水平）。
 */

function shuffle(list, rng) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function bitsFromHp(hp) {
  return [0, 1, 2, 3].map(index => (hp >> index) & 1);
}

function pickRandom(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

function teamIdsFor(player, players, mode) {
  if (mode !== 'identity') return null;
  if (player.identity === 'root' || player.identity === 'thread') {
    return new Set(players.filter(p => p.identity === 'root' || p.identity === 'thread').map(p => p.seatId));
  }
  return null;
}

function insertPlanned(player, cardKey, lvl, rng, nextUid) {
  if (!player.alive || player.hand.length === 0 || player.playArea.length >= MAX_PLAY) return;
  const costOf = card => cardCost(card, player.role, Boolean(player.discount2), Boolean(player.discount1));
  if (costOf(cardKey) > cyclesLeft(player)) return;
  let handIndex = player.hand.indexOf(cardKey);
  if (handIndex < 0 || costOf(player.hand[handIndex]) > cyclesLeft(player)) {
    const affordable = player.hand.map((card, idx) => (costOf(card) <= cyclesLeft(player) ? idx : -1)).filter(idx => idx >= 0);
    if (affordable.length === 0) return;
    handIndex = pickRandom(affordable, rng);
  }
  const [card] = player.hand.splice(handIndex, 1);
  const pos = lvl === 'easy' ? Math.floor(rng() * (player.playArea.length + 1)) : player.playArea.length;
  player.playArea.splice(pos, 0, { card, uid: nextUid() });
}

export function simulateStage({
  size,
  aiLevel = 'normal',
  role = 'random',
  mods = null,
  affix = 'none',
  humanLevel = 'hard',
  rng = Math.random,
  maxRounds = 120,
} = {}) {
  const mode = size === 4 ? 'identity' : 'classic';
  const identities = shuffle(IDENTITY_KEYS, rng);
  const chosenRole = ROLE_KEYS.includes(role) ? role : null;
  let players = [];
  for (let seatId = 0; seatId < size; seatId++) {
    const isHuman = seatId === 0;
    const bonuses = runBonuses(isHuman ? mods || {} : {}, affix);
    players.push({
      seatId,
      name: isHuman ? '你' : `机器人${seatId}`,
      kind: isHuman ? 'human' : 'bot',
      isHuman,
      role: isHuman && chosenRole ? chosenRole : pickRandom(ROLE_KEYS, rng),
      identity: mode === 'identity' ? identities[seatId] : null,
      bonusCycles: bonuses.bonusCycles,
      bonusDraw: bonuses.bonusDraw,
      bonusHand: bonuses.bonusHand,
      discount2: bonuses.discount2,
      discount1: bonuses.discount1,
      cheatDeath: bonuses.cheatDeath,
      autoMirror: bonuses.autoMirror,
      bits: bitsFromHp(bonuses.hp),
      hand: [],
      playArea: [],
      alive: true,
      shield: false,
      mirror: false,
      loop: false,
      skipOnce: false,
      hoarder: false,
    });
  }
  const botIds = players.filter(p => !p.isHuman).map(p => p.seatId);
  if (botIds.length > 0) players[pickRandom(botIds, rng)].hoarder = true;

  let uid = 0;
  const nextUid = () => {
    uid += 1;
    return uid;
  };

  const endState = () => {
    const me = players[0];
    const alive = players.filter(p => p.alive);
    if (mode === 'identity') {
      const winner = evaluateIdentityWinner(players);
      if (!winner) return null;
      return { win: Boolean(me && me.identity) && identityCamp(me.identity) === winner, winner };
    }
    if (!me || !me.alive || alive.length <= 1) {
      return { win: Boolean(me && me.alive) && alive.length === 1, winner: null };
    }
    return null;
  };

  for (let round = 1; round <= maxRounds; round++) {
    for (const p of players) {
      p.playArea = [];
      p.shield = false;
      p.mirror = Boolean(p.autoMirror) && round <= 3;
    }
    // 死循环 + 跳过卡判定（先于摸牌）
    for (const p of players) {
      if (!p.alive || !p.loop) continue;
      p.loop = false;
      if (p.bits[0] === 1) p.skipDraw = true;
    }
    for (const p of players) {
      if (!p.alive || !p.skipOnce) continue;
      p.skipOnce = false;
      p.skipDraw = true;
    }
    // 摸牌
    for (const p of players) {
      if (!p.alive) continue;
      if (p.skipDraw) {
        p.skipDraw = false;
        continue;
      }
      const cap = handCap(p.role, p.bonusHand);
      const count = drawCount(p.role, p.bonusDraw);
      for (let k = 0; k < count && p.hand.length < cap; k++) p.hand.push(randomCardKey(rng));
    }

    // 规划：所有存活玩家同时基于回合开始时的局面做决策（与 localDriver 一致）
    const aliveIds = players.filter(p => p.alive).map(p => p.seatId);
    if (aliveIds.length === 0) break;
    const firstSeatId = pickRandom(aliveIds, rng);
    const plans = [];
    for (const p of players) {
      if (!p.alive) continue;
      const lvl = p.isHuman ? humanLevel : aiLevel;
      const planned = chooseAiPlays({ player: p, players, level: lvl, rng, teamIds: teamIdsFor(p, players, mode) });
      plans.push({ player: p, planned, lvl });
    }
    for (const { player, planned, lvl } of plans) {
      for (const cardKey of planned) insertPlanned(player, cardKey, lvl, rng, nextUid);
    }

    // 结算：按座位顺序逐张执行
    const queue = buildResolveQueue(players, firstSeatId);
    const prevCardMap = buildPrevCardMap(players);
    let ended = null;
    for (const item of queue) {
      const info = applyCard(players, item.ownerId, item.card, rng, prevCardMap.get(item.uid) ?? null);
      players = info.players;
      ended = endState();
      if (ended) break;
    }
    if (!ended) ended = endState();
    if (ended) return { win: ended.win, rounds: round, winner: ended.winner };
  }
  return { win: false, rounds: maxRounds, winner: null, timedOut: true };
}

/* 跑一整轮刷机模式（最多 5 关）；policy({ stageIndex, mods, choices, rng }) 返回要选的插件 key */
export function simulateRun({ rng = Math.random, role = 'random', humanLevel = 'hard', policy = null, affixes = null, affixRoller = rollRunAffixes } = {}) {
  const list = affixes || affixRoller(rng);
  let mods = emptyRunMods();
  for (let stageIndex = 0; stageIndex < RUN_STAGES.length; stageIndex++) {
    const stage = RUN_STAGES[stageIndex];
    const res = simulateStage({ size: stage.size, aiLevel: stage.aiLevel, role, mods, affix: list[stageIndex], humanLevel, rng });
    if (!res.win) return { won: false, cleared: stageIndex, mods, affixes: list };
    if (stageIndex === RUN_STAGES.length - 1) return { won: true, cleared: RUN_STAGES.length, mods, affixes: list };
    const choices = rollRunUpgrades(mods, rng);
    const key = policy ? policy({ stageIndex, mods, choices, rng }) : choices[0].key;
    mods = applyRunUpgrade(mods, key);
  }
  return { won: true, cleared: RUN_STAGES.length, mods, affixes: list };
}