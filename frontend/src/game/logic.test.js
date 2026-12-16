import { describe, expect, it } from 'vitest';
import { applyCard, bitsToString, buildPrevCardMap, buildResolveQueue, cardCost, cyclesLeft, cyclesMax, cyclesUsed, decideAiCount, drawCount, effectivePrevCard, handCap, previewCardEffect } from './logic.js';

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

describe('P1 新牌与时钟周期', () => {
  it('右移卡：下一家血量减半取整（15→7，掉 8 分）', () => {
    const ps = [mkPlayer(0), mkPlayer(1, [1, 1, 1, 1])];
    const info = applyCard(ps, 0, 'shr');
    expect(bitValueOf(info.players[1].bits)).toBe(7);
    expect(info.flash).toEqual({ seatId: 1, type: 'hurt' });
  });

  it('交换卡：双方血量互换', () => {
    const ps = [mkPlayer(0, [1, 1, 0, 0]), mkPlayer(1, [0, 1, 1, 1])]; // 3 ↔ 14
    const info = applyCard(ps, 0, 'swap');
    expect(bitValueOf(info.players[0].bits)).toBe(14);
    expect(bitValueOf(info.players[1].bits)).toBe(3);
  });

  it('断点卡：挂盾后挡掉下一次攻击，护盾消耗掉', () => {
    let ps = [mkPlayer(0), mkPlayer(1)];
    ps = applyCard(ps, 0, 'break').players;
    expect(ps[0].shield).toBe(true);
    const hit = applyCard(ps, 1, 'attack');
    expect(bitValueOf(hit.players[0].bits)).toBe(15);
    expect(hit.players[0].shield).toBe(false);
    expect(hit.effect).toContain('断点拦截');
    // 护盾用掉后第二次攻击正常生效
    const hit2 = applyCard(hit.players, 1, 'attack');
    expect(bitValueOf(hit2.players[0].bits)).toBe(14);
  });

  it('死循环卡：给下一家贴上标记，重复贴浪费', () => {
    let ps = [mkPlayer(0), mkPlayer(1)];
    ps = applyCard(ps, 0, 'loop').players;
    expect(ps[1].loop).toBe(true);
    const again = applyCard(ps, 0, 'loop');
    expect(again.effect).toContain('已经有死循环');
  });

  it('复制卡：重复自己上一张牌的效果；没有上一张则空放', () => {
    const ps = [mkPlayer(0), mkPlayer(1, [0, 0, 1, 1])]; // 12 血
    const copied = applyCard(ps, 0, 'copy', () => 0.5, 'attack');
    expect(bitValueOf(copied.players[1].bits)).toBe(8); // 12 → 8
    expect(copied.effect).toContain('复制');
    const noop = applyCard(ps, 0, 'copy', () => 0.5, null);
    expect(bitValueOf(noop.players[1].bits)).toBe(12);
    expect(noop.effect).toContain('空放');
  });

  it('effectivePrevCard / buildPrevCardMap：多张复制都指向源头牌', () => {
    expect(effectivePrevCard([{ card: 'copy' }])).toBeNull();
    expect(effectivePrevCard([{ card: 'attack' }, { card: 'copy' }, { card: 'copy' }])).toBe('attack');
    const ps = [mkPlayer(0), mkPlayer(1)];
    ps[0].playArea = [{ card: 'shr', uid: 11 }, { card: 'copy', uid: 12 }, { card: 'copy', uid: 13 }];
    const map = buildPrevCardMap(ps);
    expect(map.get(11)).toBeNull();
    expect(map.get(12)).toBe('shr');
    expect(map.get(13)).toBe('shr');
  });

  it('时钟周期：按卡费累计，3 费封顶；右移/交换/复制 2 费', () => {
    expect(cardCost('attack')).toBe(1);
    expect(cardCost('shr')).toBe(2);
    expect(cardCost('swap')).toBe(2);
    expect(cardCost('copy')).toBe(2);
    const p = mkPlayer(0);
    p.playArea = [{ card: 'shr', uid: 1 }, { card: 'attack', uid: 2 }];
    expect(cyclesUsed(p)).toBe(3);
    expect(cyclesLeft(p)).toBe(0);
    p.playArea = [{ card: 'attack', uid: 1 }];
    expect(cyclesLeft(p)).toBe(2);
  });

  it('新牌预览：右移淘汰提示、交换赚亏、死循环奇偶判定、断点与护盾拦截', () => {
    const shr = previewCardEffect([mkPlayer(0), mkPlayer(1, [1, 0, 0, 0])], 0, 'shr');
    expect(shr.kind).toBe('hurt');
    expect(shr.lethal).toBe(true);
    expect(shr.text).toContain('直接淘汰');

    const swapGain = previewCardEffect([mkPlayer(0, [1, 0, 0, 0]), mkPlayer(1)], 0, 'swap');
    expect(swapGain.kind).toBe('heal');
    expect(swapGain.text).toContain('赚');
    const swapLose = previewCardEffect([mkPlayer(0), mkPlayer(1, [1, 0, 0, 0])], 0, 'swap');
    expect(swapLose.kind).toBe('risk');
    expect(swapLose.text).toContain('亏');

    const loopOdd = previewCardEffect([mkPlayer(0), mkPlayer(1)], 0, 'loop');
    expect(loopOdd.kind).toBe('hurt');
    expect(loopOdd.text).toContain('跳过摸牌');
    const loopEven = previewCardEffect([mkPlayer(0), mkPlayer(1, [0, 1, 1, 1])], 0, 'loop');
    expect(loopEven.kind).toBe('risk');
    expect(loopEven.text).toContain('跳出');

    const shielded = mkPlayer(1, [1, 1, 1, 1], { shield: true });
    const atk = previewCardEffect([mkPlayer(0), shielded], 0, 'attack');
    expect(atk.kind).toBe('risk');
    expect(atk.text).toContain('断点');

    const brk = previewCardEffect([mkPlayer(0), mkPlayer(1)], 0, 'break');
    expect(brk.kind).toBe('heal');

    const copyPrev = mkPlayer(0, [1, 1, 1, 1], { playArea: [{ card: 'shr', uid: 1 }] });
    const cp = previewCardEffect([copyPrev, mkPlayer(1)], 0, 'copy');
    expect(cp.text).toContain('复制');
    expect(cp.text).toContain('右移');
    const cpEmpty = previewCardEffect([mkPlayer(0), mkPlayer(1)], 0, 'copy');
    expect(cpEmpty.text).toContain('空放');
  });
});

function bitValueOf(bits) {
  return bits.reduce((sum, bit, index) => sum + (bit ? 1 << index : 0), 0);
}

describe('P2 程序语言角色被动', () => {
  it('汇编 4 个周期；SQL 重设/倒置 0 费；Python 摸 4 张；Haskell 手牌上限 10', () => {
    expect(cyclesMax('asm')).toBe(4);
    expect(cyclesMax('python')).toBe(3);
    expect(cardCost('reset', 'sql')).toBe(0);
    expect(cardCost('flip', 'sql')).toBe(0);
    expect(cardCost('attack', 'sql')).toBe(1);
    expect(cardCost('shr', 'sql')).toBe(2);
    expect(drawCount('python')).toBe(4);
    expect(drawCount('c')).toBe(3);
    expect(handCap('haskell')).toBe(10);
    expect(handCap('c')).toBe(8);
    const sql = mkPlayer(0, [1, 1, 1, 1], { role: 'sql', playArea: [{ card: 'reset', uid: 1 }, { card: 'flip', uid: 2 }] });
    expect(cyclesUsed(sql)).toBe(0);
    expect(cyclesLeft(sql)).toBe(3);
  });

  it('C 语言：攻击改为灭最高位（15→7 掉 8 分），预览同步', () => {
    const me = mkPlayer(0, [1, 1, 1, 1], { role: 'c' });
    const foe = mkPlayer(1, [1, 1, 1, 1]);
    const info = applyCard([me, foe], 0, 'attack');
    expect(bitValueOf(info.players[1].bits)).toBe(7);
    const pv = previewCardEffect([me, foe], 0, 'attack');
    expect(pv.text).toContain('8 分');
    // 非 C 角色仍是灭最低位：15→14
    const normal = applyCard([mkPlayer(0), foe], 0, 'attack');
    expect(bitValueOf(normal.players[1].bits)).toBe(14);
  });

  it('JavaScript：倒置卡有灭着的小灯必定点亮，1 血也不会翻出局', () => {
    const js = mkPlayer(0, [1, 0, 0, 0], { role: 'javascript' }); // 1 血
    const info = applyCard([js, mkPlayer(1)], 0, 'flip', () => 0.99);
    expect(bitValueOf(info.players[0].bits)).toBe(3); // 1 → 3（点亮 2 分灯）
    const pv = previewCardEffect([mkPlayer(0, [1, 0, 0, 0], { role: 'javascript' }), mkPlayer(1)], 0, 'flip');
    expect(pv.kind).toBe('heal');
    expect(pv.text).toContain('JavaScript');
    expect(pv.lethal).toBeUndefined();
  });
});
