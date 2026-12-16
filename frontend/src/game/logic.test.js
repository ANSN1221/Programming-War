import { describe, expect, it } from 'vitest';
import { applyCard, bitsToString, buildResolveQueue, decideAiCount } from './logic.js';

function mkPlayer(seatId, bits = [1, 1, 1, 1], extra = {}) {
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

describe('bitsToString', () => {
  it('按高位到低位显示（索引 0 是最低位）', () => {
    expect(bitsToString([1, 1, 1, 1])).toBe('1111');
    expect(bitsToString([0, 1, 1, 1])).toBe('1110');
    expect(bitsToString([0, 0, 0, 0])).toBe('0000');
  });
});

describe('buildResolveQueue', () => {
  it('从先手起顺时针、逐轮每人各出一张', () => {
    const players = [
      mkPlayer(0, undefined, { playArea: [{ uid: 1, card: 'reset' }, { uid: 2, card: 'attack' }] }),
      mkPlayer(1, undefined, { playArea: [{ uid: 3, card: 'flip' }] }),
      mkPlayer(2),
    ];
    const queue = buildResolveQueue(players, 1);
    expect(queue.map(item => item.uid)).toEqual([3, 1, 2]);
    expect(queue.map(item => item.ownerId)).toEqual([1, 0, 0]);
  });
});

describe('applyCard', () => {
  it('重设卡把最小的 0 位变 1', () => {
    const players = [mkPlayer(0, [0, 1, 0, 0]), mkPlayer(1)];
    const out = applyCard(players, 0, 'reset');
    expect(out.players[0].bits).toEqual([1, 1, 0, 0]);
    expect(out.flash).toEqual({ seatId: 0, type: 'heal' });
    // 不修改入参
    expect(players[0].bits).toEqual([0, 1, 0, 0]);
  });

  it('重设卡满血时无变化', () => {
    const players = [mkPlayer(0), mkPlayer(1)];
    const out = applyCard(players, 0, 'reset');
    expect(out.players[0].bits).toEqual([1, 1, 1, 1]);
    expect(out.flash).toBeNull();
  });

  it('攻击卡打中下一家最小的 1 位', () => {
    const players = [mkPlayer(0), mkPlayer(1, [0, 1, 1, 1])];
    const out = applyCard(players, 0, 'attack');
    expect(out.targetId).toBe(1);
    expect(out.players[1].bits).toEqual([0, 0, 1, 1]);
  });

  it('逆袭卡打中上一家', () => {
    const players = [mkPlayer(0), mkPlayer(1), mkPlayer(2)];
    const out = applyCard(players, 0, 'prevAttack');
    expect(out.targetId).toBe(2);
    expect(out.players[2].bits).toEqual([0, 1, 1, 1]);
  });

  it('倒置卡只翻低两位：rng 决定翻 1 分灯还是 2 分灯', () => {
    const players = [mkPlayer(0), mkPlayer(1)];
    const out0 = applyCard(players, 0, 'flip', () => 0.1); // 取第 0 位（1 分灯）
    expect(out0.players[0].bits).toEqual([0, 1, 1, 1]);
    expect(out0.flash).toEqual({ seatId: 0, type: 'hurt' });
    const out1 = applyCard(players, 0, 'flip', () => 0.9); // 取第 1 位（2 分灯）
    expect(out1.players[0].bits).toEqual([1, 0, 1, 1]);
    expect(out1.flash).toEqual({ seatId: 0, type: 'hurt' });
  });

  it('倒置卡不会翻动高位（4 分灯与 8 分灯保持原样）', () => {
    const players = [mkPlayer(0, [1, 0, 0, 0]), mkPlayer(1)]; // 0001：左边两盏都灭着
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      const out = applyCard(players, 0, 'flip', () => r);
      expect(out.players[0].bits[2]).toBe(0);
      expect(out.players[0].bits[3]).toBe(0);
    }
  });

  it('四位归零即淘汰，之后攻击跳过阵亡座位', () => {
    const players = [mkPlayer(0), mkPlayer(1, [0, 0, 0, 1]), mkPlayer(2)];
    const first = applyCard(players, 0, 'attack');
    expect(first.players[1].alive).toBe(false);
    const second = applyCard(first.players, 0, 'attack');
    expect(second.targetId).toBe(2);
  });
});

describe('decideAiCount', () => {
  it('蓄牌型手牌少时按概率不出牌', () => {
    const player = mkPlayer(0, undefined, { hoarder: true, hand: ['reset', 'flip'] });
    expect(decideAiCount(player, () => 0)).toBe(0); // 0 < 0.7 → 不出
    expect(decideAiCount(player, () => 0.9)).toBe(1); // 0.9 ≥ 0.7 → 出 1 张
  });

  it('已淘汰或出牌区满时不出牌', () => {
    const dead = mkPlayer(0, undefined, { alive: false, hand: ['reset'] });
    expect(decideAiCount(dead)).toBe(0);
    const full = mkPlayer(0, undefined, {
      hand: ['reset'],
      playArea: Array.from({ length: 5 }, (_, i) => ({ uid: i + 1, card: 'reset' })),
    });
    expect(decideAiCount(full)).toBe(0);
  });
});