import { describe, expect, it } from 'vitest';
import { applyCard, previewCardEffect, previewTargetId } from './logic.js';
import { evaluateFor } from './ai.js';
import { simulateRun, simulateStage } from './simulate.js';

function mk(seatId, bits = [1, 1, 1, 1], extra = {}) {
  return {
    seatId,
    name: `P${seatId}`,
    alive: true,
    bits: [...bits],
    hand: [],
    playArea: [],
    hoarder: false,
    ...extra,
  };
}

describe('UNO 风格新牌：反转卡', () => {
  it('按位取反：1 分血变 14 分；满血变 0 直接出局', () => {
    const low = [mk(0, [1, 0, 0, 0]), mk(1)];
    const out = applyCard(low, 0, 'reverse');
    expect(out.players[0].bits).toEqual([0, 1, 1, 1]); // 15 - 1 = 14
    expect(out.players[0].alive).toBe(true);

    const full = [mk(0, [1, 1, 1, 1]), mk(1)];
    const dead = applyCard(full, 0, 'reverse');
    expect(dead.players[0].bits).toEqual([0, 0, 0, 0]);
    expect(dead.players[0].alive).toBe(false);
    expect(dead.flash).toEqual({ seatId: 0, type: 'hurt' });
  });

  it('预览会警告满血自爆，残血显示回血', () => {
    const full = previewCardEffect([mk(0), mk(1)], 0, 'reverse');
    expect(full.lethal).toBe(true);
    expect(full.kind).toBe('risk');
    const low = previewCardEffect([mk(0, [1, 0, 0, 0]), mk(1)], 0, 'reverse');
    expect(low.kind).toBe('heal');
    expect(low.text).toContain('14');
  });
});

describe('UNO 风格新牌：跳过卡', () => {
  it('贴给下一家：标记 skipOnce，重复贴无效', () => {
    const players = [mk(0), mk(1), mk(2)];
    const out = applyCard(players, 0, 'skip');
    expect(out.targetId).toBe(1);
    expect(out.players[1].skipOnce).toBe(true);
    expect(players[1].skipOnce).toBeUndefined(); // 不修改入参
    const again = applyCard(out.players, 0, 'skip');
    expect(again.effect).toContain('重复');
  });

  it('目标预览指向下一家，重复贴给风险提示', () => {
    const players = [mk(0), mk(1), mk(2)];
    expect(previewTargetId(players, 0, 'skip')).toBe(1);
    const p = previewCardEffect(players, 0, 'skip');
    expect(p.targetId).toBe(1);
    expect(p.kind).toBe('hurt');
    const dup = previewCardEffect([mk(0), mk(1, undefined, { skipOnce: true })], 0, 'skip');
    expect(dup.kind).toBe('risk');
  });
});

describe('UNO 风格新牌：反弹卡', () => {
  it('攻击被反弹：攻击者自己掉同一盏灯，被攻击者不掉血', () => {
    const attacker = mk(0, [1, 1, 1, 1]);
    const target = mk(1, [1, 1, 0, 0], { mirror: true }); // 3 分血
    const out = applyCard([attacker, target], 0, 'attack');
    expect(out.targetId).toBe(1);
    expect(out.players[1].bits).toEqual([1, 1, 0, 0]); // 没掉血
    expect(out.players[1].mirror).toBe(false); // 反弹用掉
    expect(out.players[0].bits).toEqual([0, 1, 1, 1]); // 攻击者掉了最低位
    expect(out.flash).toEqual({ seatId: 0, type: 'hurt' });
  });

  it('反弹只有一次：第二次攻击正常命中', () => {
    const first = applyCard([mk(0), mk(1, undefined, { mirror: true })], 0, 'attack');
    expect(first.players[0].bits).toEqual([0, 1, 1, 1]);
    const second = applyCard(first.players, 0, 'attack');
    expect(second.players[1].bits).toEqual([0, 1, 1, 1]); // 这次轮到被攻击者掉血
  });

  it('攻击者自己有断点护盾时，反弹被护盾挡掉', () => {
    const attacker = mk(0, [1, 1, 1, 1], { shield: true });
    const target = mk(1, undefined, { mirror: true });
    const out = applyCard([attacker, target], 0, 'attack');
    expect(out.players[0].bits).toEqual([1, 1, 1, 1]);
    expect(out.players[0].shield).toBe(false);
    expect(out.players[1].bits).toEqual([1, 1, 1, 1]);
    expect(out.effect).toContain('断点');
  });

  it('右移被反弹：右移落回攻击者自己头上', () => {
    const attacker = mk(0, [1, 1, 1, 1]); // 15
    const target = mk(1, [0, 1, 1, 1], { mirror: true }); // 14
    const out = applyCard([attacker, target], 0, 'shr');
    expect(out.players[0].bits).toEqual([1, 1, 1, 0]); // 15 >> 1 = 7
    expect(out.players[1].bits).toEqual([0, 1, 1, 1]);
  });

  it('预览会提示反弹风险，AI 评估也认识反弹/跳过 / 免死', () => {
    const players = [mk(0), mk(1, undefined, { mirror: true })];
    expect(previewCardEffect(players, 0, 'attack').kind).toBe('risk');
    expect(previewCardEffect(players, 0, 'attack').text).toContain('反弹');
    const meMirror = evaluateFor([mk(0, undefined, { mirror: true }), mk(1)], 0);
    const mePlain = evaluateFor([mk(0), mk(1)], 0);
    expect(meMirror).toBeGreaterThan(mePlain);
    const foeSkipped = evaluateFor([mk(0), mk(1, undefined, { skipOnce: true })], 0);
    const foePlain = evaluateFor([mk(0), mk(1)], 0);
    expect(foeSkipped).toBeGreaterThan(foePlain);
  });
});

describe('刷机插件：异常捕获（免死）', () => {
  it('第一次致命伤害保留 1 分血，第二次才真正出局', () => {
    const me = mk(0, [1, 1, 1, 1], { cheatDeath: true });
    const foe = mk(1, [1, 1, 1, 1]);
    // 直接把 P0 打到 1 分血，再用攻击收掉
    const low = applyCard(applyCard([me, foe], 1, 'shr').players, 1, 'shr'); // 15→7→3
    expect(low.players[0].bits).toEqual([1, 1, 0, 0]); // 3 分血
    // 反复攻击直到触发免死
    let players = low.players;
    let revived = false;
    for (let i = 0; i < 4 && players[0].alive; i++) {
      const before = players[0].alive;
      const res = applyCard(players, 1, 'attack');
      players = res.players;
      if (before && players[0].alive && players[0].cheatDeathUsed) revived = true;
    }
    expect(revived).toBe(true);
    expect(players[0].cheatDeathUsed).toBe(true);
    // 之后再受致命伤就正常出局
    const kill = applyCard([mk(0, [1, 0, 0, 0], { cheatDeath: true, cheatDeathUsed: true }), mk(1)], 1, 'attack');
    expect(kill.players[0].alive).toBe(false);
  });
});

describe('平衡模拟器', () => {
  function makeRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('单关模拟能正常跑完并返回布尔胜负', () => {
    const res = simulateStage({ size: 2, aiLevel: 'easy', role: 'c', affix: 'none', humanLevel: 'hard', rng: makeRng(42) });
    expect(typeof res.win).toBe('boolean');
    expect(res.rounds).toBeGreaterThanOrEqual(1);
    // 第 1 关（2 人简单机器人）高手胜率应明显高于一半
    let wins = 0;
    for (let i = 0; i < 30; i++) {
      if (simulateStage({ size: 2, aiLevel: 'easy', role: 'c', affix: 'none', humanLevel: 'hard', rng: makeRng(100 + i) }).win) wins += 1;
    }
    expect(wins).toBeGreaterThan(18);
  });

  it('整轮模拟：cleared 与 won 自洽，且环境词缀表长度等于关卡数', () => {
    for (let i = 0; i < 6; i++) {
      const res = simulateRun({ rng: makeRng(7 + i), role: 'c', humanLevel: 'hard' });
      expect(res.won).toBe(res.cleared === 5);
      expect(res.cleared).toBeGreaterThanOrEqual(0);
      expect(res.cleared).toBeLessThanOrEqual(5);
      expect(res.affixes).toHaveLength(5);
    }
  });
});