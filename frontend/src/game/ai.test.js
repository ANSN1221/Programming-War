import { describe, expect, it } from 'vitest';
import { chooseAiPlays, evaluateFor, bitScore } from './ai.js';
import { applyCard } from './logic.js';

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

describe('bitScore / evaluateFor', () => {
  it('位值按 1、2、4、8 累加', () => {
    expect(bitScore([1, 1, 1, 1])).toBe(15);
    expect(bitScore([0, 1, 1, 0])).toBe(6);
    expect(bitScore([0, 0, 0, 0])).toBe(0);
  });

  it('自己被清零时得分极低', () => {
    const alive = evaluateFor([mk(0), mk(1)], 0);
    const dead = evaluateFor([mk(0, [1, 1, 1, 1], { alive: false }), mk(1)], 0);
    expect(alive).toBeGreaterThan(dead + 500);
  });
});

describe('chooseAiPlays', () => {
  it('普通难度：优先打出有效攻击，而不是满血空放的重设卡', () => {
    const me = mk(0, [1, 1, 1, 1], { hand: ['reset', 'attack'] });
    const foe = mk(1, [0, 1, 1, 1]); // 1110 = 14，偶数血，攻击掉 2 分
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'normal', rng: () => 0.5 });
    expect(picked[0]).toBe('attack');
    expect(picked).toHaveLength(1);
    expect(me.hand).toEqual(['reset', 'attack']); // 不修改入参
  });

  it('普通难度：倒置卡两盏小灯都亮着（期望亏）时不优先于空放的重设卡', () => {
    const me = mk(0, [1, 1, 1, 1], { hand: ['flip', 'reset'] });
    const foe = mk(1, [1, 1, 1, 1]);
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'normal', rng: () => 0.5 });
    expect(picked[0]).toBe('reset');
  });

  it('简单难度：随机抽牌（不挑最优），数量由 decideAiCount 决定', () => {
    const me = mk(0, [1, 1, 1, 1], { hand: ['reset', 'attack'] });
    const foe = mk(1, [1, 1, 1, 1]);
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'easy', rng: () => 0.9 });
    expect(picked).toHaveLength(2); // rng 0.9 → 数量 2 → 两张都出
    expect([...picked].sort()).toEqual(['attack', 'reset']);
  });

  it('困难难度：能一击淘汰残血对手时先出攻击卡', () => {
    const me = mk(0, [1, 1, 1, 1], {
      hoarder: true,
      hand: ['reset', 'attack', 'flip', 'flip', 'flip', 'flip'],
    });
    const foe = mk(1, [1, 0, 0, 0]); // 0001 = 1，一击即清零
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'hard', rng: () => 0.5 });
    expect(picked.length).toBeLessThanOrEqual(3);
    expect(picked.length).toBeGreaterThanOrEqual(1);
    expect(picked[0]).toBe('attack');
  });

  it('蓄牌型机器人手牌 >= 6 张时：简单按数量出 3 张，困难只挑有正收益的牌', () => {
    const me = mk(0, [1, 1, 1, 1], {
      hoarder: true,
      hand: ['attack', 'attack', 'reset', 'reset', 'flip', 'flip'],
    });
    const foe = mk(1, [1, 1, 1, 1]);
    const easy = chooseAiPlays({ player: me, players: [me, foe], level: 'easy', rng: () => 0.5 });
    expect(easy).toHaveLength(3);
    // 困难：两张攻击打完对手还是 12 血（偶数才掉 2），剩下的重设/倒置都没有正收益 → 只出 2 张
    const hard = chooseAiPlays({ player: me, players: [me, foe], level: 'hard', rng: () => 0.5 });
    expect(hard).toEqual(['attack', 'attack']);
  });

  it('困难难度：手里攒够攻击牌时会一路爆发到周期用光，把 14 血对手一轮打死', () => {
    const me = mk(0, [1, 1, 1, 1], { hand: ['attack', 'attack', 'attack', 'attack'] });
    const foe = mk(1, [0, 1, 1, 1]); // 1110 = 14：14→12→8→0，正好 3 张攻击
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'hard', rng: () => 0.5 });
    expect(picked).toEqual(['attack', 'attack', 'attack']); // 时钟周期 3 个，只能打 3 张
    let ps = [me, foe];
    for (const card of picked) ps = applyCard(ps, 0, card, () => 0.5).players;
    expect(ps[1].alive).toBe(false);
  });

  it('时钟周期不够时不再出牌（4 张攻击也只能打 3 张，满血打不死）', () => {
    const me = mk(0, [1, 1, 1, 1], { hand: ['attack', 'attack', 'attack', 'attack'] });
    const foe = mk(1, [1, 1, 1, 1]);
    const picked = chooseAiPlays({ player: me, players: [me, foe], level: 'hard', rng: () => 0.5 });
    expect(picked).toHaveLength(3);
    let ps = [me, foe];
    for (const card of picked) ps = applyCard(ps, 0, card, () => 0.5).players;
    expect(ps[1].alive).toBe(true);
    expect(ps[1].bits).toEqual([0, 0, 0, 1]); // 15→14→12→8
  });

  it('出牌区快满 / 周期用完时不再出牌；已淘汰不出牌', () => {
    const me = mk(0, [1, 1, 1, 1], {
      playArea: [{ card: 'attack', uid: 1 }, { card: 'attack', uid: 2 }],
      hand: ['attack', 'attack', 'attack', 'attack'],
    });
    const foe = mk(1, [1, 1, 1, 1]);
    // 已用 2 个周期，只剩 1 个 → 只补 1 张
    expect(chooseAiPlays({ player: me, players: [me, foe], level: 'hard', rng: () => 0.5 })).toHaveLength(1);
    const spent = mk(0, [1, 1, 1, 1], {
      playArea: [{ card: 'attack', uid: 1 }, { card: 'attack', uid: 2 }, { card: 'attack', uid: 3 }],
      hand: ['attack'],
    });
    expect(chooseAiPlays({ player: spent, players: [spent, foe], level: 'hard', rng: () => 0.5 })).toEqual([]);
    const dead = mk(0, [1, 1, 1, 1], { alive: false, hand: ['attack'] });
    expect(chooseAiPlays({ player: dead, players: [dead, foe], level: 'hard', rng: () => 0.5 })).toEqual([]);
  });
});

describe('身份局 AI 队友识别（teamIds）', () => {
  it('队友掉血会拉低评分，没有队友标记时同一局面反而更有利', () => {
    const healthy = [mk(0), mk(1, [1, 1, 1, 1]), mk(2, [1, 1, 1, 1])];
    const hurtTeammate = [mk(0), mk(1, [0, 0, 0, 1]), mk(2, [1, 1, 1, 1])];
    const team = new Set([0, 1]);
    expect(evaluateFor(healthy, 0, team)).toBeGreaterThan(evaluateFor(hurtTeammate, 0, team));
    // 没有队友概念（经典混战 / 病毒 / 木马）时，别人掉血是好事
    expect(evaluateFor(healthy, 0, null)).toBeLessThan(evaluateFor(hurtTeammate, 0, null));
  });
});
