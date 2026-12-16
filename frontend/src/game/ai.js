import { CARD_TYPES, MAX_PLAY } from './constants.js';
import { applyCard, decideAiCount, cyclesLeft, cardCost } from './logic.js';

/*
 * 单机机器人难度策略（纯函数，便于单测）：
 *   easy   简单：随机抽牌、随机出几张、随机顺序（decideAiCount 只决定数量），但不会超出时钟周期预算
 *   normal 普通：数量仍按 decideAiCount（含蓄牌型），但每张牌按“一步收益”挑最优的
 *   hard   困难：只要“再出一张还有正收益”就一路爆发（最多到出牌区满 / 周期用光），会攒攻击牌一轮秒人，
 *          也会算两步、会用断点护盾、死循环、右移、交换、复制
 *
 * 评估口径（都是“自己越血厚、对手越残越好”）：
 *   自己血量 × 1.15（自己被清零直接算 -1000，避免自杀式倒置卡）
 * + 每个对手 (15 - 对手血量) × 0.85
 * + 淘汰一个对手 +30
 * + 自己的断点护盾 +3；对手的断点护盾 -3；对手身上的死循环 +2.5
 * 倒置卡结果随机：按“翻 1 分灯 / 翻 2 分灯”两种结果的均值评分。
 */

export const AI_LEVELS = ['easy', 'normal', 'hard'];
export const DEFAULT_AI_LEVEL = 'normal';
export const AI_LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };

const STATS_KEY = 'bw_ai_level';

export function normalizeAiLevel(value) {
  return AI_LEVELS.includes(value) ? value : DEFAULT_AI_LEVEL;
}

export function loadAiLevel() {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_AI_LEVEL;
    return normalizeAiLevel(localStorage.getItem(STATS_KEY));
  } catch {
    return DEFAULT_AI_LEVEL;
  }
}

export function saveAiLevel(level) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STATS_KEY, normalizeAiLevel(level));
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function bitScore(bits) {
  return bits.reduce((sum, bit, index) => sum + (bit ? (1 << index) : 0), 0);
}

/* teamIds：身份局里的队友座位集合（队友的血量也算进自己的“阵营分”，不会误伤队友） */
export function evaluateFor(players, myId, teamIds = null) {
  const me = players[myId];
  let score = me && me.alive ? bitScore(me.bits) * 1.15 : -1000;
  if (me && me.alive) {
    if (me.shield) score += 3;
    if (me.mirror) score += 4.5;
    if (me.skipOnce) score -= 2.5;
    if (me.loop) score -= 2.5;
  }
  for (const player of players) {
    if (player.seatId === myId) continue;
    const isTeammate = Boolean(teamIds && teamIds.has(player.seatId));
    if (isTeammate) {
      if (player.alive) score += bitScore(player.bits) * 0.85;
      continue;
    }
    if (!player.alive) {
      score += 30;
      continue;
    }
    score += (15 - bitScore(player.bits)) * 0.85;
    if (player.shield) score -= 3;
    if (player.mirror) score -= 4.5;
    if (player.skipOnce) score += 2.5;
    if (player.loop) score += 2.5;
  }
  return score;
}

function clonePlayers(players) {
  return players.map(player => ({ ...player, bits: [...player.bits] }));
}

/* 打出一张牌后的平均得分：倒置卡取两种翻转结果的平均；复制卡按上一张打过的牌评估 */
function scoreCard(sim, myId, cardKey, lastPicked, rng, teamIds = null) {
  if (cardKey === 'flip') {
    const a = evaluateFor(applyCard(sim, myId, 'flip', () => 0.1).players, myId, teamIds);
    const b = evaluateFor(applyCard(sim, myId, 'flip', () => 0.9).players, myId, teamIds);
    return (a + b) / 2;
  }
  if (cardKey === 'copy') {
    if (!lastPicked) return evaluateFor(sim, myId, teamIds);
    return scoreCard(sim, myId, lastPicked, null, rng, teamIds);
  }
  return evaluateFor(applyCard(sim, myId, cardKey, rng).players, myId, teamIds);
}

function bestFollowUp(sim, myId, hand, lastPicked, budgetLeft, rng, role, discount2, discount1, teamIds) {
  let best = evaluateFor(sim, myId, teamIds);
  for (let i = 0; i < hand.length; i++) {
    const card = hand[i];
    if (cardCost(card, role, discount2, discount1) > budgetLeft) continue;
    if (card === 'copy' && !lastPicked) continue;
    best = Math.max(best, scoreCard(sim, myId, card, lastPicked, rng, teamIds));
  }
  return best;
}

/*
 * 返回机器人本回合要依次打出的牌（按 key 数组，顺序即插入顺序）。
 * 不修改入参 player.hand / player.playArea，由调用方按返回的 key 从手牌里取走并插入。
 * 选牌同时遵守两个上限：每回合最多 5 张、时钟周期总费用不超过 cyclesLeft(player)。
 */
export function chooseAiPlays({ player, players, level = DEFAULT_AI_LEVEL, rng = Math.random, maxPlay = MAX_PLAY, teamIds = null } = {}) {
  if (!player || !player.alive) return [];
  const lvl = normalizeAiLevel(level);
  const areaLeft = Math.min(maxPlay, MAX_PLAY - (player.playArea ? player.playArea.length : 0));
  if (areaLeft <= 0 || !player.hand || player.hand.length === 0) return [];
  let budgetLeft = cyclesLeft(player);
  if (budgetLeft <= 0) return [];

  // 困难：不只按 decideAiCount 出牌，只要「再出一张还有正收益」就可以一路爆发到出牌区满或周期用光
  const burst = lvl === 'hard';
  const count = burst ? areaLeft : Math.min(areaLeft, decideAiCount(player, rng));

  // 简单：随机抽 count 张（与旧版手感一致），只挑付得起的牌
  if (lvl === 'easy') {
    const hand = [...player.hand];
    const picked = [];
    for (let k = 0; k < count && hand.length > 0; k++) {
      const affordable = hand.map((card, idx) => (cardCost(card, player.role, Boolean(player.discount2), Boolean(player.discount1)) <= budgetLeft ? idx : -1)).filter(idx => idx >= 0);
      if (affordable.length === 0) break;
      const idx = affordable[Math.floor(rng() * affordable.length)];
      const [card] = hand.splice(idx, 1);
      picked.push(card);
      budgetLeft -= cardCost(card, player.role, Boolean(player.discount2), Boolean(player.discount1));
    }
    return picked;
  }

  const myId = player.seatId;
  let sim = clonePlayers(players);
  const hand = [...player.hand];
  const picked = [];
  let lastPicked = null;

  for (let step = 0; step < count && hand.length > 0; step++) {
    const baseline = evaluateFor(sim, myId, teamIds);
    let bestIndex = -1;
    let bestValue = -Infinity;
    for (let i = 0; i < hand.length; i++) {
      const card = hand[i];
      const cost = cardCost(card, player.role, Boolean(player.discount2), Boolean(player.discount1));
      if (cost > budgetLeft) continue;
      if (card === 'copy' && !lastPicked) continue;
      let value = scoreCard(sim, myId, card, lastPicked, rng, teamIds);

      if (lvl === 'hard' && step + 1 < count && hand.length > 1) {
        // 多看一步：第一张 + 剩余手牌（且在周期预算内）里最好的一张
        const afterFirst = applyCard(sim, myId, card, rng, lastPicked).players;
        const rest = hand.filter((_, k) => k !== i);
        const nextLast = card === 'copy' ? lastPicked : card;
        const second = bestFollowUp(afterFirst, myId, rest, nextLast, budgetLeft - cost, rng, player.role, Boolean(player.discount2), Boolean(player.discount1), teamIds);
        value = value * 0.4 + second * 0.6;
      } else if (lvl === 'normal') {
        // 普通难度加一点随机抖动，避免每局完全一样的出牌
        value += rng() * 0.6;
      }

      if (value > bestValue) {
        bestValue = value;
        bestIndex = i;
      }
    }

    if (bestIndex < 0) break;
    // 困难爆发：下一张牌已经没有正收益就收手，避免白送血/空放
    if (burst && bestValue <= baseline + 0.05) break;

    const [card] = hand.splice(bestIndex, 1);
    picked.push(card);
    budgetLeft -= cardCost(card, player.role, Boolean(player.discount2), Boolean(player.discount1));
    sim = applyCard(sim, myId, card, rng, lastPicked).players;
    if (card !== 'copy') lastPicked = card;
  }

  return picked;
}
