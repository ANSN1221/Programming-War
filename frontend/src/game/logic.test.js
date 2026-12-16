import { describe, expect, it } from 'vitest';
import { applyCard, bitsToString, buildResolveQueue, decideAiCount, previewCardEffect } from './logic.js';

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
describe('previewCardEffect', () => {
  it('重设卡预览：点亮最右边灭着的灯并给出分数', () => {
    const players = [mkPlayer(0, [0, 1, 1, 1]), mkPlayer(1)]; // 1110 = 14
    const out = previewCardEffect(players, 0, 'reset');
    expect(out.kind).toBe('heal');
    expect(out.targetId).toBe(0);
    expect(out.text).toBe('点亮自己最右边灭着的灯：+1 分（1110 → 1111）');

    // 0111（7 分）时最右边灭着的灯是最左边那盏，一次回 8 分
    const low = [mkPlayer(0, [1, 1, 1, 0]), mkPlayer(1)]; // 0111 = 7
    const outLow = previewCardEffect(low, 0, 'reset');
    expect(outLow.text).toBe('点亮自己最右边灭着的灯：+8 分（0111 → 1111）');
  });

  it('满血时重设卡预览提示空放无效', () => {
    const players = [mkPlayer(0), mkPlayer(1)];
    const out = previewCardEffect(players, 0, 'reset');
    expect(out.kind).toBe('risk');
    expect(out.text).toContain('空放无效');
  });

  it('攻击卡预览：奇数血只掉 1 分，偶数血掉 2 分', () => {
    const odd = [mkPlayer(0), mkPlayer(1, [1, 1, 1, 0])]; // 0111 = 7
    const outOdd = previewCardEffect(odd, 0, 'attack');
    expect(outOdd.targetId).toBe(1);
    expect(outOdd.kind).toBe('hurt');
    expect(outOdd.text).toBe('将打掉 P1 的 1 分（0111 → 0110）');

    const even = [mkPlayer(0), mkPlayer(1, [0, 1, 1, 1])]; // 1110 = 14
    const outEven = previewCardEffect(even, 0, 'attack');
    expect(outEven.text).toBe('将打掉 P1 的 2 分（1110 → 1100）');
  });

  it('攻击卡预览：能清零时标出直接淘汰', () => {
    const players = [mkPlayer(0), mkPlayer(1, [1, 0, 0, 0])]; // 0001 = 1
    const out = previewCardEffect(players, 0, 'attack');
    expect(out.lethal).toBe(true);
    expect(out.text).toContain('直接淘汰');
  });

  it('逆袭卡预览打上家', () => {
    const players = [mkPlayer(0), mkPlayer(1), mkPlayer(2, [0, 1, 1, 1])];
    const out = previewCardEffect(players, 0, 'prevAttack');
    expect(out.targetId).toBe(2);
    expect(out.text).toContain('P2 的 2 分');
  });

  it('倒置卡预览按最右两盏灯的亮灭给出回血/掉血倾向', () => {
    const bothOn = previewCardEffect([mkPlayer(0), mkPlayer(1)], 0, 'flip');
    expect(bothOn.kind).toBe('risk');
    expect(bothOn.text).toContain('只会掉 1~2 分');

    const bothOff = previewCardEffect([mkPlayer(0, [0, 0, 1, 1]), mkPlayer(1)], 0, 'flip');
    expect(bothOff.kind).toBe('heal');
    expect(bothOff.text).toContain('只会回 1~2 分');
  });

  it('倒置卡预览：1 血或 2 血时明确警告可能直接出局', () => {
    const atOne = previewCardEffect([mkPlayer(0, [1, 0, 0, 0]), mkPlayer(1)], 0, 'flip');
    expect(atOne.lethal).toBe(true);
    expect(atOne.text).toContain('出局');
    const atTwo = previewCardEffect([mkPlayer(0, [0, 1, 0, 0]), mkPlayer(1)], 0, 'flip');
    expect(atTwo.lethal).toBe(true);
    const atThree = previewCardEffect([mkPlayer(0, [1, 1, 0, 0]), mkPlayer(1)], 0, 'flip');
    expect(atThree.lethal).toBeUndefined();
  });
});
