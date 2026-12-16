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

/*
 * 选牌时的“这一下会发生什么”预览（纯函数，不改状态）。
 * 返回 { targetId, kind: 'hurt' | 'heal' | 'risk', text, lethal? }：
 *   targetId 用于高亮座位面板（自己或上下家）；text 直接展示在提示行。
 */
export function previewCardEffect(players, ownerId, cardKey) {
  const actor = players[ownerId];
  if (!actor || !actor.alive) return null;
  const bits = actor.bits;

  if (cardKey === 'reset') {
    const i = bits.indexOf(0);
    if (i < 0) return { targetId: ownerId, kind: 'risk', text: '已满血（1111），重设卡空放无效' };
    const next = [...bits];
    next[i] = 1;
    const gain = 1 << i;
    return {
      targetId: ownerId,
      kind: 'heal',
      text: `点亮自己最右边灭着的灯：+${gain} 分（${bitsToString(bits)} → ${bitsToString(next)}）`,
    };
  }

  if (cardKey === 'flip') {
    const low0 = bits[0];
    const low1 = bits[1];
    // 1 血或 2 血（只剩最低位的一盏灯亮着）：翻到那一盏就直接归零出局，必须明确警告
    if (bits[2] === 0 && bits[3] === 0 && low0 + low1 === 1) {
      return {
        targetId: ownerId,
        kind: 'risk',
        lethal: true,
        text: `⚠ 你现在只有 ${low0 + low1 * 2} 分血：倒置卡有一半概率直接把自己翻到出局，千万别用！`,
      };
    }
    if (low0 === 1 && low1 === 1) {
      return { targetId: ownerId, kind: 'risk', text: '最右边两盏灯都亮着，翻了只会掉 1~2 分' };
    }
    if (low0 === 0 || low1 === 0) {
      const text = low0 === 0 && low1 === 0
        ? '最右边两盏灯都灭着，翻了只会回 1~2 分'
        : '随机翻最右边两盏灯之一：可能回 1~2 分，也可能掉 1~2 分';
      return { targetId: ownerId, kind: low0 === 0 && low1 === 0 ? 'heal' : 'risk', text };
    }
    return { targetId: ownerId, kind: 'risk', text: '随机翻最右边两盏灯之一' };
  }

  if (isAttackCard(cardKey)) {
    const tid = cardKey === 'attack' ? nextAliveSeat(players, ownerId) : prevAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可攻击的目标' };
    const target = players[tid];
    const i = target.bits.indexOf(1);
    if (i < 0) return { targetId: tid, kind: 'risk', text: `${target.name} 没有亮着的灯` };
    const next = [...target.bits];
    next[i] = 0;
    const damage = 1 << i;
    const lethal = next.every(bit => bit === 0);
    return {
      targetId: tid,
      kind: 'hurt',
      lethal,
      text: `将打掉 ${target.name} 的 ${damage} 分（${bitsToString(target.bits)} → ${bitsToString(next)}）${lethal ? '，直接淘汰！' : ''}`,
    };
  }

  return null;
}
