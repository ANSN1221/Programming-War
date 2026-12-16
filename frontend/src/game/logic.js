import { CARD_TYPES, CLOCK_CYCLES, DRAW_PER_ROUND, MAX_HAND, MAX_PLAY, isAttackCard } from './constants.js';

/*
 * 纯规则工具：不依赖 React / DOM，输入输出都是普通数据。
 * players 数组按 seatId 排布，players[seatId] 即该座位玩家。
 */

export function bitsToString(bits) {
  return [...bits].reverse().join('');
}

/* 4 盏灯的分数（1/2/4/8） */
export function bitValue(bits) {
  return bits.reduce((sum, bit, index) => sum + (bit ? 1 << index : 0), 0);
}

export function bitsFromValue(value) {
  return [0, 1, 2, 3].map(index => (value >> index) & 1);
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

/* ===== 时钟周期（每回合 3 个，按卡费扣） ===== */

/* 角色被动：汇编 ASM 每回合 4 个周期，其余 3 个；bonus 是刷机模式的插件加成 */
export function cyclesMax(role, bonus = 0) {
  const base = role === 'asm' ? CLOCK_CYCLES + 1 : CLOCK_CYCLES;
  return Math.max(1, base + (bonus || 0)); // 环境词缀可能扣周期，最少保留 1 个
}

/*
 * 角色被动：SQL 的重设卡、倒置卡 0 费
 * 刷机插件：discount2「精简指令集」让 2 费牌减 1 费；discount1「内联展开」让基础 1 费牌变成 0 费
 */
export function cardCost(cardKey, role, discount2 = false, discount1 = false) {
  if (role === 'sql' && (cardKey === 'reset' || cardKey === 'flip')) return 0;
  const base = CARD_TYPES[cardKey]?.cost ?? 1;
  if (discount1 && base === 1) return 0;
  let cost = base;
  if (discount2 && cost >= 2) cost -= 1;
  return cost;
}

export function cyclesUsed(player) {
  return (player?.playArea || []).reduce(
    (sum, item) => sum + cardCost(item.card, player.role, Boolean(player.discount2), Boolean(player.discount1)),
    0,
  );
}

export function cyclesLeft(player) {
  return Math.max(0, cyclesMax(player?.role, player?.bonusCycles || 0) - cyclesUsed(player));
}

/* 角色被动：Python 每回合摸 4 张；Haskell 手牌上限 10 张；bonus 是刷机模式的插件加成 */
export function drawCount(role, bonus = 0) {
  return Math.max(1, DRAW_PER_ROUND + (role === 'python' ? 1 : 0) + (bonus || 0)); // 最少摸 1 张
}

export function handCap(role, bonus = 0) {
  return Math.max(3, MAX_HAND + (role === 'haskell' ? 2 : 0) + (bonus || 0)); // 代价型插件会扣上限，最低 3 张
}

/* 复制卡：找自己出牌区里上一张「非复制」的牌（连续多张复制都指向同一张源头牌），没有则返回 null */
export function effectivePrevCard(playArea) {
  const area = playArea || [];
  for (let i = area.length - 1; i >= 0; i -= 1) {
    if (area[i].card !== 'copy') return area[i].card;
  }
  return null;
}

/* 这张牌实际作用在谁身上（复制卡按它复制的那张牌算） */
export function previewTargetId(players, ownerId, cardKey, prevCard = null) {
  const eff = cardKey === 'copy' ? prevCard : cardKey;
  if (eff === 'attack' || eff === 'shr' || eff === 'swap' || eff === 'loop' || eff === 'skip') {
    return nextAliveSeat(players, ownerId);
  }
  if (eff === 'prevAttack') return prevAliveSeat(players, ownerId);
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

/* 结算前给每张牌算好「它前面那张非复制牌」，用于复制卡与目标预览 */
export function buildPrevCardMap(players) {
  const map = new Map();
  for (const p of players) {
    let eff = null;
    for (const item of p.playArea || []) {
      map.set(item.uid, eff);
      if (item.card !== 'copy') eff = item.card;
    }
  }
  return map;
}

/*
 * 应用一张牌，返回新的 players（不修改入参）与播报信息。
 * flash: { seatId, type: 'heal' | 'hurt' } | null
 * prevCard：仅复制卡使用——它要复制的那张牌（由 buildPrevCardMap 算出），没有则空放
 */
export function applyCard(players, ownerId, cardKey, rng = Math.random, prevCard = null) {
  const owner = players[ownerId];
  if (!owner || !owner.alive) {
    return { players, effect: '已被淘汰，卡牌无效', targetId: null, flash: null };
  }

  // 复制卡：直接按上一张牌的效果再执行一次（以自己为出牌人）
  if (cardKey === 'copy') {
    if (!prevCard || prevCard === 'copy') {
      return { players, effect: `${owner.name} 复制空放：出牌区里还没有可复制的牌`, targetId: ownerId, flash: null };
    }
    const copied = applyCard(players, ownerId, prevCard, rng, null);
    return { ...copied, effect: `📋 复制 → ${copied.effect}` };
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
    // JavaScript 被动：最右两盏有灭着的就必定点亮它（不会随机掉分/出局）
    let i;
    if (actor.role === 'javascript') {
      if (actor.bits[0] === 0) i = 0;
      else if (actor.bits[1] === 0) i = 1;
      else i = Math.floor(rng() * 2);
    } else {
      i = Math.floor(rng() * 2);
    }
    actor.bits[i] = actor.bits[i] ? 0 : 1;
    effect = `${actor.name} 翻转低位：${before} → ${bitsToString(actor.bits)}`;
    flash = { seatId: ownerId, type: actor.bits[i] ? 'heal' : 'hurt' };
  } else if (cardKey === 'break') {
    if (actor.shield) {
      effect = `${actor.name} 的断点已在生效中，这张重复了`;
    } else {
      actor.shield = true;
      effect = `${actor.name} ⛔ 架起断点：本回合第一次受到伤害将被抵消`;
    }
  } else if (cardKey === 'loop') {
    const tid = nextAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      if (target.loop) {
        effect = `${target.name} 身上已经有死循环了，这张重复了`;
      } else {
        target.loop = true;
        effect = `${actor.name} 🔂 给 ${target.name} 贴上死循环（下回合开始若为奇数血将跳过摸牌）`;
      }
    } else {
      targetId = null;
      effect = '没有可贴死循环的目标';
    }
  } else if (cardKey === 'skip') {
    const tid = nextAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      if (target.skipOnce) {
        effect = `${target.name} 已经被贴过跳过卡了，这张重复了`;
      } else {
        target.skipOnce = true;
        effect = `${actor.name} ⏭️ 给 ${target.name} 贴上跳过卡（下回合跳过摸牌）`;
      }
    } else {
      targetId = null;
      effect = '没有可贴跳过卡的目标';
    }
  } else if (cardKey === 'reverse') {
    const before = bitsToString(actor.bits);
    const oldHp = bitValue(actor.bits);
    actor.bits = actor.bits.map(bit => (bit ? 0 : 1));
    const newHp = bitValue(actor.bits);
    effect = `${actor.name} 🔃 反转：${before} → ${bitsToString(actor.bits)}（15 − ${oldHp} = ${newHp} 分）`;
    flash = { seatId: ownerId, type: newHp > oldHp ? 'heal' : 'hurt' };
  } else if (cardKey === 'swap') {
    const tid = nextAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      const aBefore = bitValue(actor.bits);
      const tBefore = bitValue(target.bits);
      const aBits = [...actor.bits];
      actor.bits = [...target.bits];
      target.bits = aBits;
      effect = `${actor.name} 🔁 ${target.name}：交换血量 ${aBefore} ↔ ${tBefore}（${actor.name} 变成 ${bitValue(actor.bits)} 分，${target.name} 变成 ${bitValue(target.bits)} 分）`;
      flash = { seatId: ownerId, type: bitValue(actor.bits) >= aBefore ? 'heal' : 'hurt' };
    } else {
      targetId = null;
      effect = '没有可交换的目标';
    }
  } else if (cardKey === 'shr') {
    const tid = nextAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      const before = bitsToString(target.bits);
      const oldHp = bitValue(target.bits);
      const newHp = Math.floor(oldHp / 2);
      if (target.shield) {
        target.shield = false;
        effect = `${actor.name} ⏩ 对 ${target.name} 执行右移，但被 ⛔ 断点拦截，伤害无效（${before}）`;
        flash = { seatId: tid, type: 'heal' };
      } else if (target.mirror) {
        target.mirror = false;
        if (actor.shield) {
          actor.shield = false;
          effect = `${actor.name} ⏩ 对 ${target.name} 执行右移，被 🪞 反弹，但 ${actor.name} 自己的 ⛔ 断点把反弹挡掉了（${before}）`;
          flash = { seatId: tid, type: 'heal' };
        } else {
          const aBefore = bitsToString(actor.bits);
          const aHp = bitValue(actor.bits);
          const newA = Math.floor(aHp / 2);
          actor.bits = bitsFromValue(newA);
          effect = `${actor.name} ⏩ ${target.name}：被 🪞 反弹，右移落回 ${actor.name} 自己头上（${aBefore} → ${bitsToString(actor.bits)}，掉 ${aHp - newA} 分）`;
          flash = { seatId: ownerId, type: 'hurt' };
        }
      } else {
        target.bits = bitsFromValue(newHp);
        effect = `${actor.name} ⏩ ${target.name}：${before} → ${bitsToString(target.bits)}（血量减半，掉 ${oldHp - newHp} 分）`;
        flash = { seatId: tid, type: 'hurt' };
      }
    } else {
      targetId = null;
      effect = '没有可减半的目标';
    }
  } else if (isAttackCard(cardKey)) {
    const tid = cardKey === 'attack'
      ? nextAliveSeat(next, ownerId)
      : prevAliveSeat(next, ownerId);
    if (tid !== null) {
      targetId = tid;
      const target = next[tid];
      const before = bitsToString(target.bits);
      const arrow = cardKey === 'attack' ? '⚔️' : '🗡️';
      if (target.shield) {
        target.shield = false;
        effect = `${actor.name} ${arrow} ${target.name}：被 ⛔ 断点拦截，伤害无效（${before}）`;
        flash = { seatId: tid, type: 'heal' };
      } else if (target.mirror) {
        target.mirror = false;
        const reflectIdx = actor.role === 'c' ? target.bits.lastIndexOf(1) : target.bits.indexOf(1);
        if (reflectIdx < 0) {
          effect = `${target.name} 没有亮着的灯，反弹落空`;
        } else if (actor.shield) {
          actor.shield = false;
          effect = `${actor.name} ${arrow} ${target.name}：被 🪞 反弹，但 ${actor.name} 自己的 ⛔ 断点把反弹挡掉了（${before}）`;
          flash = { seatId: tid, type: 'heal' };
        } else {
          const aBefore = bitsToString(actor.bits);
          actor.bits[reflectIdx] = 0;
          effect = `${actor.name} ${arrow} ${target.name}：被 🪞 反弹，伤害弹回给 ${actor.name}（${aBefore} → ${bitsToString(actor.bits)}）`;
          flash = { seatId: ownerId, type: 'hurt' };
        }
      } else {
        // C 语言被动：攻击 / 逆袭改为清掉目标最高位（最左边亮着的灯），单次伤害最大
        const i = actor.role === 'c' ? target.bits.lastIndexOf(1) : target.bits.indexOf(1);
        if (i >= 0) {
          target.bits[i] = 0;
          effect = `${actor.name} ${arrow} ${target.name}：${before} → ${bitsToString(target.bits)}`;
          flash = { seatId: tid, type: 'hurt' };
        } else {
          effect = `${target.name} 没有 1 位，攻击无效`;
        }
      }
    } else {
      targetId = null;
      effect = '没有可攻击的目标';
    }
  }

  for (const p of next) {
    if (p.alive && p.bits.every(b => b === 0)) {
      // 刷机插件「🧯 异常捕获」：每关第一次致命伤害时保留 1 分血，不触发时正常出局
      if (p.cheatDeath && !p.cheatDeathUsed) {
        p.bits = bitsFromValue(1);
        p.cheatDeathUsed = true;
        effect += `（🧯 ${p.name} 触发异常捕获：保留 1 分血，免于出局）`;
      } else {
        p.alive = false;
      }
    }
  }

  return { players: next, effect, targetId, flash };
}

/*
 * 选牌时的“这一下会发生什么”预览（纯函数，不改状态）。
 * 返回 { targetId, kind: 'hurt' | 'heal' | 'risk', text, lethal? }：
 *   targetId 用于高亮座位面板（自己或目标座位）；text 直接展示在提示行。
 */
export function previewCardEffect(players, ownerId, cardKey) {
  const actor = players[ownerId];
  if (!actor || !actor.alive) return null;
  const bits = actor.bits;

  if (cardKey === 'copy') {
    const prev = effectivePrevCard(actor.playArea);
    if (!prev) {
      return { targetId: ownerId, kind: 'risk', text: '你出牌区里还没有上一张牌，复制会空放（白费 2 个周期）' };
    }
    const inner = previewCardEffect(players, ownerId, prev);
    if (!inner) return null;
    return { ...inner, text: `复制「${CARD_TYPES[prev].name}」→ ${inner.text}` };
  }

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
    // JavaScript 被动：有灭着的小灯就必定点亮它
    if (actor.role === 'javascript' && (low0 === 0 || low1 === 0)) {
      const idx = low0 === 0 ? 0 : 1;
      const next = [...bits];
      next[idx] = 1;
      return {
        targetId: ownerId,
        kind: 'heal',
        text: `JavaScript 隐式转换：必定点亮 ${1 << idx} 分灯，+${1 << idx} 分（${bitsToString(bits)} → ${bitsToString(next)}）`,
      };
    }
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

  if (cardKey === 'break') {
    if (actor.shield) {
      return { targetId: ownerId, kind: 'risk', text: '断点已经在生效中了，再插一张会浪费' };
    }
    return { targetId: ownerId, kind: 'heal', text: '给自己架起断点：本回合第一次被别人打时，伤害无效' };
  }

  if (cardKey === 'reverse') {
    const oldHp = bitValue(bits);
    const newHp = 15 - oldHp;
    if (newHp === 0) {
      return { targetId: ownerId, kind: 'risk', lethal: true, text: '⚠ 你现在是满血 15 分，反转后会变成 0 分直接出局，千万别用！' };
    }
    return {
      targetId: ownerId,
      kind: newHp > oldHp ? 'heal' : 'risk',
      text: `把自己全部灯翻转：${bitsToString(bits)} → ${bitsToString(bits.map(bit => (bit ? 0 : 1)))}（15 − ${oldHp} = ${newHp} 分${newHp > oldHp ? '，回血！' : '，会掉血！'}）`,
    };
  }

  if (cardKey === 'mirror') {
    if (actor.mirror) {
      return { targetId: ownerId, kind: 'risk', text: '反弹已经在生效中了，再插一张会浪费' };
    }
    return { targetId: ownerId, kind: 'heal', text: '给自己挂 🪞 反弹：本回合第一次被别人攻击 / 逆袭 / 右移时，伤害原样弹回给对方' };
  }

  if (cardKey === 'skip') {
    const tid = nextAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可贴跳过卡的目标' };
    const target = players[tid];
    if (target.skipOnce) return { targetId: tid, kind: 'risk', text: `${target.name} 已经被贴过跳过卡了，重复贴会浪费` };
    const handCount = Array.isArray(target.hand) ? target.hand.length : target.handCount;
    return {
      targetId: tid,
      kind: 'hurt',
      text: `给 ${target.name} 贴跳过卡：TA 下回合跳过摸牌${Number.isFinite(handCount) ? `（TA 现在有 ${handCount} 张手牌）` : ''}`,
    };
  }

  if (cardKey === 'loop') {
    const tid = nextAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可贴死循环的目标' };
    const target = players[tid];
    if (target.loop) return { targetId: tid, kind: 'risk', text: `${target.name} 身上已经有死循环了，重复贴会浪费` };
    const hp = bitValue(target.bits);
    if (target.bits[0] === 1) {
      return {
        targetId: tid,
        kind: 'hurt',
        text: `给 ${target.name} 贴死循环：TA 现在是奇数血（${hp} 分），下回合开始会跳过摸牌`,
      };
    }
    return {
      targetId: tid,
      kind: 'risk',
      text: `给 ${target.name} 贴死循环：TA 现在是偶数血（${hp} 分），下回合开始能跳出循环、正常摸牌`,
    };
  }

  if (cardKey === 'swap') {
    const tid = nextAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可交换的目标' };
    const target = players[tid];
    const myHp = bitValue(bits);
    const tHp = bitValue(target.bits);
    const gain = tHp > myHp;
    return {
      targetId: tid,
      kind: gain ? 'heal' : tHp === myHp ? 'risk' : 'risk',
      text: `和 ${target.name} 交换血量：你 ${myHp} → ${tHp} 分，TA ${tHp} → ${myHp} 分${gain ? '（赚！）' : tHp === myHp ? '（没变化）' : '（亏！）'}`,
    };
  }

  if (cardKey === 'shr') {
    const tid = nextAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可减半的目标' };
    const target = players[tid];
    const oldHp = bitValue(target.bits);
    const newHp = Math.floor(oldHp / 2);
    if (target.shield) {
      return { targetId: tid, kind: 'risk', text: `${target.name} 有 ⛔ 断点护盾，这次伤害会被挡掉` };
    }
    if (target.mirror) {
      return { targetId: tid, kind: 'risk', text: `${target.name} 有 🪞 反弹，这一下右移会弹回你自己头上！` };
    }
    const lethal = newHp === 0;
    return {
      targetId: tid,
      kind: 'hurt',
      lethal,
      text: `把 ${target.name} 的血量减半：${oldHp} → ${newHp} 分（掉 ${oldHp - newHp} 分）${lethal ? '，直接淘汰！' : ''}`,
    };
  }

  if (isAttackCard(cardKey)) {
    const tid = cardKey === 'attack' ? nextAliveSeat(players, ownerId) : prevAliveSeat(players, ownerId);
    if (tid === null) return { targetId: null, kind: 'risk', text: '没有可攻击的目标' };
    const target = players[tid];
    if (target.shield) {
      return { targetId: tid, kind: 'risk', text: `${target.name} 有 ⛔ 断点护盾，这次伤害会被挡掉` };
    }
    if (target.mirror) {
      return { targetId: tid, kind: 'risk', text: `${target.name} 有 🪞 反弹，这一下攻击会弹回你自己身上！` };
    }
    const i = actor.role === 'c' ? target.bits.lastIndexOf(1) : target.bits.indexOf(1);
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

/*
 * 4 人身份局胜负判定：返回 'root' | 'virus' | 'trojan'，还没分出胜负返回 null。
 *   - 主进程活着：病毒和木马都出局 → 主进程阵营胜（主进程 + 内核线程）
 *   - 主进程出局：只剩木马一人 → 木马胜；否则病毒阵营胜
 */
export function evaluateIdentityWinner(players) {
  if (!players || players.length !== 4 || !players.every(p => p.identity)) return null;
  const alive = players.filter(p => p.alive);
  const rootAlive = alive.some(p => p.identity === 'root');
  if (rootAlive) {
    const threatAlive = alive.some(p => p.identity === 'virus' || p.identity === 'trojan');
    return threatAlive ? null : 'root';
  }
  if (alive.length === 1 && alive[0].identity === 'trojan') return 'trojan';
  return 'virus';
}

export function identityCamp(identity) {
  if (identity === 'virus') return 'virus';
  if (identity === 'trojan') return 'trojan';
  if (identity === 'root' || identity === 'thread') return 'root';
  return null;
}
