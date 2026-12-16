import { describe, expect, it } from 'vitest';
import { makeExecLogEntry, makeResultLogEntry } from './log.js';

function snap(extra = {}) {
  return {
    round: 2,
    mySeatId: 0,
    players: [
      { seatId: 0, name: '阿甲', alive: true, bits: [1, 1, 1, 1] },
      { seatId: 1, name: '机器人 A', alive: true, bits: [0, 1, 1, 1] },
      { seatId: 2, name: '机器人 B', alive: true, bits: [1, 1, 1, 1] },
    ],
    currentExec: null,
    lastEffect: null,
    result: null,
    ...extra,
  };
}

describe('战报条目', () => {
  it('攻击卡结算 → attack 类型，带出牌人 / 目标名', () => {
    const s = snap({
      currentExec: { qIndex: 1, uid: 7, ownerId: 0, card: 'attack', targetId: 1 },
      lastEffect: '阿甲 ⚔️ 机器人 A：1110 → 1100',
    });
    const entry = makeExecLogEntry(s, 5);
    expect(entry).toMatchObject({
      seq: 5,
      round: 2,
      kind: 'attack',
      cardKey: 'attack',
      emoji: '⚔️',
      ownerSeatId: 0,
      ownerName: '阿甲',
      targetSeatId: 1,
      targetName: '机器人 A',
      text: '阿甲 ⚔️ 机器人 A：1110 → 1100',
      isMe: true,
    });
  });

  it('攻击无目标 / 无效果时归为 info；重设归 heal；倒置归 self', () => {
    const noTarget = snap({
      currentExec: { qIndex: 0, uid: 1, ownerId: 0, card: 'prevAttack', targetId: null },
      lastEffect: '没有可攻击的目标',
    });
    expect(makeExecLogEntry(noTarget, 1).kind).toBe('info');

    const heal = snap({
      currentExec: { qIndex: 0, uid: 2, ownerId: 0, card: 'reset', targetId: 0 },
      lastEffect: '阿甲：1110 → 1111',
    });
    expect(makeExecLogEntry(heal, 2)).toMatchObject({ kind: 'heal', emoji: '🔧', isMe: true });

    const flip = snap({
      currentExec: { qIndex: 0, uid: 3, ownerId: 1, card: 'flip', targetId: 1 },
      lastEffect: '机器人 A 翻转低位：1110 → 1100',
    });
    const flipEntry = makeExecLogEntry(flip, 3);
    expect(flipEntry).toMatchObject({ kind: 'self', emoji: '🔄', isMe: false, ownerName: '机器人 A' });
  });

  it('还没结算出文本时返回 null', () => {
    const s = snap({ currentExec: { qIndex: 0, uid: 1, ownerId: 0, card: 'attack', targetId: 1 } });
    expect(makeExecLogEntry(s, 1)).toBeNull();
    expect(makeExecLogEntry(snap(), 1)).toBeNull();
  });

  it('结算结果条目：胜 / 负文案与回合数', () => {
    const win = makeResultLogEntry(snap({ result: { outcome: 'win', round: 6 } }), 9);
    expect(win).toMatchObject({ seq: 9, round: 6, kind: 'victory', emoji: '🏆' });
    expect(win.text).toContain('你赢了');
    expect(win.text).toContain('第 6 回合');

    const lose = makeResultLogEntry(snap({ result: { outcome: 'lose', round: 3 } }), 10);
    expect(lose).toMatchObject({ kind: 'death', emoji: '💀' });
    expect(lose.text).toContain('被淘汰');
    expect(makeResultLogEntry(snap(), 1)).toBeNull();
  });

  it('身份局结算战报按阵营描述胜负（木马输了但人还活着，不能写被淘汰）', () => {
    const loseAsTrojan = makeResultLogEntry(snap({
      mode: 'identity',
      result: { outcome: 'lose', round: 10, winner: 'virus', myIdentity: 'trojan' },
    }), 11);
    expect(loseAsTrojan.text).toContain('病毒阵营获胜');
    expect(loseAsTrojan.text).toContain('你没赢');
    expect(loseAsTrojan.text).not.toContain('被淘汰');

    const winAsRoot = makeResultLogEntry(snap({
      mode: 'identity',
      result: { outcome: 'win', round: 8, winner: 'root', myIdentity: 'thread' },
    }), 12);
    expect(winAsRoot.text).toContain('主进程阵营获胜');
    expect(winAsRoot.text).toContain('你赢了');
  });
});
