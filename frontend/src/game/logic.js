import { MAX_PLAY, isAttackCard } from './constants.js';

/*
 * 纯规则工具：不依赖 React / DOM，输入输出都是普通数据。
 * players 数组按 seatId 排布，players[seatId] 即该座位玩家。
 */

export function bitsToString(bits) {
  return [...bits].reverse().join('');
}

function findAliveSeat(players, seatId, delta) {
  const total = players.length;
  for (let k = 1; k < total; k++) {
    const idx = (((seatId + delta * k) % total) + total) % total;
    if (players[idx].alive) return idx;
  }
  return null;
}

export function nextAliveSeat(players, seatId) {
  return findAliveSeat(players, seatId, 1);
}

export function prevAliveSeat(players, seatId) {
  return findAliveSeat(players, seatId, -1);
}

export function previewTargetId(players, ownerId, cardKey) {
  if (cardKey === 'attack') return nextAliveSeat(players, ownerId);
  if (cardKey === 'prevAttack') return prevAliveSeat(players, ownerId);
  return ownerId;
}

export function decideAiCount(player, rng = Math.random) {
  if (!player.alive) return 0;
  const areaLeft = MAX_PLAY - player.playArea.length;
  if (areaLeft <= 0) return 0;

  if (player.hoarder) {
    const handSize = player.hand.length;
    if (handSize >= 6) return Math.min(areaLeft, 3);
    if (handSize >= 4) {
      const r = rng();
      if (r < 0.5) return Math.min(areaLeft, 2);
      if (r < 0.8) return 1;
      return 0;
    }
    return rng() < 0.7 ? 0 : 1;
  }

  const r = rng();
  if (r < 0.3) return 0;
  if (r < 0.8) return 1;
  return Math.min(areaLeft, 2);
}

/* 结算顺序：从先手开始按座位顺时针，每轮每人各出一张（第 1 张、第 2 张…） */
export function buildResolveQueue(players, firstSeatId) {
  const total = players.length;
  const maxLen = Math.max(0, ...players.map(p => p.playArea.length));
  const queue = [];
  for (let round = 0; round < maxLen; round++) {
    for (let k = 0; k < total; k++) {
      const seatId = (firstSeatId + k) % total;
      const item = players[seatId].playArea[round];
      if (item) queue.push({ ownerId: seatId, card: item.card, uid: item.uid });
    }
  }
  return queue;
}

/*
 * 应用一张牌，返回新的 players（不修改入参）与播报信息。
 * flash: { seatId, type: 'heal' | 'hurt' } | null
 */
export function applyCard(players, ownerId, cardKey, rng = Math.random) {
  const owner = players[ownerId];
  if (!owner || !owner.alive) {
    return { players, effect: '已被淘汰，卡牌无效', targetId: null, flash: null };
  }

  const next = players.map(p => ({ ...p, bits: [...p.bits] }));
  const actor = next[ownerId];
  let effect = '';
  let targetId = ownerId;
  let flash = null;

  if (cardKey === 'reset') {
    const before = bitsToString(actor.bits);
    const i = actor.bits.indexOf(0);
    if (i >= 0) {
      actor.bits[i] = 1;
      effect = `${actor.name}：${before} → ${bitsToString(actor.bits)}`;
      flash = { seatId: ownerId, type: 'heal' };
    } else {
      effect = `${actor.name} 没有 0 位，无变化（${before}）`;
    }
  } else if (cardKey === 'flip') {
    const before = bitsToString(actor.bits);
    // 只翻低两位（1 分灯和 2 分灯）：期望值中性，避免翻到高位一次掉 8 的负期望
    const i = Math.floor(rng() * 2);
    actor.bits[i] = actor.bits[i] ? 0 : 1;
    effect = `${actor.name} 翻转低位：${before} → ${bitsToString(actor.bits)}`;
    flash = { seatId: ownerId, type: actor.bits[i] ? 'heal' : 'hurt' };
  } else if (isAttackCard(cardKey)) {
    const tid = cardKey === 'attack'
      ? nextAliveSeat(next, ownerId)
      : prevAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      const before = bitsToString(target.bits);
      const i = target.bits.indexOf(1);
      if (i >= 0) {
        target.bits[i] = 0;
        const arrow = cardKey === 'attack' ? '⚔️' : '🗡️';
        effect = `${actor.name} ${arrow} ${target.name}：${before} → ${bitsToString(target.bits)}`;
        flash = { seatId: tid, type: 'hurt' };
      } else {
        effect = `${target.name} 没有 1 位，攻击无效`;
      }
    } else {
      targetId = null;
      effect = '没有可攻击的目标';
    }
  }

  for (const p of next) {
    if (p.alive && p.bits.every(b => b === 0)) p.alive = false;
  }

  return { players: next, effect, targetId, flash };
}
