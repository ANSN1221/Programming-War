import { MAX_PLAY } from './constants.js';
import { applyCard, decideAiCount } from './logic.js';

/*
 * 单机机器人难度策略（纯函数，便于单测）：
 *   easy   简单：与旧版一致——随机抽牌、随机出几张、随机顺序（decideAiCount 只决定数量）
 *   normal 普通：数量仍按 decideAiCount（含蓄牌型），但每张牌按“一步收益”挑最优的
 *   hard   困难：在普通基础上多看一步（两步贪心），会算“两张牌能不能直接收掉残血对手”
 *
 * 评估口径（都是“自己越血厚、对手越残越好”）：
 *   自己血量 × 1.15（自己被清零直接算 -1000，避免自杀式倒置卡）
 * + 每个对手 (15 - 对手血量) × 0.85
 * + 淘汰一个对手 +30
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

export function evaluateFor(players, myId) {
  const me = players[myId];
  let score = me && me.alive ? bitScore(me.bits) * 1.15 : -1000;
  for (const player of players) {
    if (player.seatId === myId) continue;
    if (!player.alive) score += 30;
    else score += (15 - bitScore(player.bits)) * 0.85;
  }
  return score;
}

function clonePlayers(players) {
  return players.map(player => ({ ...player, bits: [...player.bits] }));
}

/* 打出一张牌后的平均得分：倒置卡取两种翻转结果的平均 */
function scoreCard(sim, myId, cardIndex, hand, rng) {
  const card = hand[cardIndex];
  if (card === 'flip') {
    const a = evaluateFor(applyCard(sim, myId, 'flip', () => 0.1).players, myId);
    const b = evaluateFor(applyCard(sim, myId, 'flip', () => 0.9).players, myId);
    return (a + b) / 2;
  }
  return evaluateFor(applyCard(sim, myId, card, rng).players, myId);
}

function bestFollowUp(sim, myId, hand, rng) {
  let best = -Infinity;
  for (let i = 0; i < hand.length; i++) {
    best = Math.max(best, scoreCard(sim, myId, i, hand, rng));
  }
  return Number.isFinite(best) ? best : evaluateFor(sim, myId);
}

/*
 * 返回机器人本回合要依次打出的牌（按 key 数组，顺序即插入顺序）。
 * 不修改入参 player.hand / player.playArea，由调用方按返回的 key 从手牌里取走并插入出牌区。
 */
export function chooseAiPlays({ player, players, level = DEFAULT_AI_LEVEL, rng = Math.random, maxPlay = MAX_PLAY } = {}) {
  if (!player || !player.alive) return [];
  const lvl = normalizeAiLevel(level);
  const areaLeft = Math.min(maxPlay, MAX_PLAY - (player.playArea ? player.playArea.length : 0));
  if (areaLeft <= 0 || !player.hand || player.hand.length === 0) return [];

  // 困难：不只按 decideAiCount 出牌，只要「再出一张还有正收益」就可以一路爆发到出牌区满（会攒 4 张攻击一轮秒人）
  const burst = lvl === 'hard';
  const count = burst ? areaLeft : Math.min(areaLeft, decideAiCount(player, rng));

  // 简单：随机抽 count 张（与旧版手感一致）
  if (lvl === 'easy') {
    const hand = [...player.hand];
    const picked = [];
    for (let k = 0; k < count && hand.length > 0; k++) {
      const idx = Math.floor(rng() * hand.length);
      picked.push(hand.splice(idx, 1)[0]);
    }
    return picked;
  }

  const myId = player.seatId;
  let sim = clonePlayers(players);
  const hand = [...player.hand];
  const picked = [];

  for (let step = 0; step < count && hand.length > 0; step++) {
    const baseline = evaluateFor(sim, myId);
    let bestIndex = 0;
    let bestValue = -Infinity;
    for (let i = 0; i < hand.length; i++) {
      let value = scoreCard(sim, myId, i, hand, rng);

      if (lvl === 'hard' && step + 1 < count && hand.length > 1) {
        // 多看一步：第一张 + 剩余手牌里最好的一张
        const afterFirst = applyCard(sim, myId, hand[i], rng).players;
        const rest = hand.filter((_, k) => k !== i);
        const second = bestFollowUp(afterFirst, myId, rest, rng);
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

    // 困难爆发：下一张牌已经没有正收益就收手，避免白送血/空放
    if (burst && bestValue <= baseline + 0.05) break;

    const [card] = hand.splice(bestIndex, 1);
    picked.push(card);
    sim = applyCard(sim, myId, card, rng).players;
  }

  return picked;
}