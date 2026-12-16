import { describe, expect, it } from 'vitest';
import {
  IDENTITY_KEYS,
  ROLE_KEYS,
  RUN_STAGES,
  applyRunUpgrade,
  emptyRunMods,
  rollRunUpgrades,
  runModsSummary,
} from './constants.js';
import {
  cardCost,
  cyclesMax,
  drawCount,
  evaluateIdentityWinner,
  handCap,
  identityCamp,
} from './logic.js';
import { createLocalDriver } from '../drivers/localDriver.js';
import { createSeats, fillWithBots } from '../rooms.js';

function mkPlayers(identities, dead = []) {
  return identities.map((identity, seatId) => ({ seatId, identity, alive: !dead.includes(seatId) }));
}

describe('4 人身份暗牌局胜负判定', () => {
  const all = ['root', 'thread', 'virus', 'trojan'];

  it('主进程活着且清掉病毒、木马 → 主进程阵营胜（内核线程同阵营）', () => {
    expect(evaluateIdentityWinner(mkPlayers(all, [1, 2, 3]))).toBe('root');
    expect(evaluateIdentityWinner(mkPlayers(all, [2, 3]))).toBe('root');
    expect(evaluateIdentityWinner(mkPlayers(all, [1]))).toBe(null);
    expect(identityCamp('root')).toBe('root');
    expect(identityCamp('thread')).toBe('root');
    expect(identityCamp('virus')).toBe('virus');
    expect(identityCamp('trojan')).toBe('trojan');
  });

  it('主进程出局后：只剩木马一人则木马胜，否则病毒阵营胜', () => {
    expect(evaluateIdentityWinner(mkPlayers(all, [0, 1, 2]))).toBe('trojan');
    expect(evaluateIdentityWinner(mkPlayers(all, [0, 1]))).toBe('virus');
    expect(evaluateIdentityWinner(mkPlayers(all, [0, 2]))).toBe('virus');
    expect(evaluateIdentityWinner(mkPlayers(all, [0, 1, 3]))).toBe('virus');
  });

  it('不是完整 4 人身份局时不误判', () => {
    expect(evaluateIdentityWinner(mkPlayers(['root', 'virus', 'trojan']))).toBe(null);
    expect(evaluateIdentityWinner(mkPlayers(['root', 'thread', 'virus', 'trojan']).map(p => ({ ...p, identity: null })))).toBe(null);
  });
});

describe('刷机模式插件', () => {
  it('三选一：从可升级插件里不重复抽 3 个；叠满后不再出现', () => {
    const picks = rollRunUpgrades(emptyRunMods(), () => 0);
    expect(picks).toHaveLength(3);
    expect(new Set(picks.map(p => p.key)).size).toBe(3);

    const mods = { cycles: 2, draw: 2, hand: 2, discount2: 1 };
    expect(rollRunUpgrades(mods)).toHaveLength(0);
    const onlyHand = rollRunUpgrades({ ...mods, hand: 1 });
    expect(onlyHand.map(p => p.key)).toEqual(['hand']);
  });

  it('applyRunUpgrade / runModsSummary', () => {
    let mods = emptyRunMods();
    mods = applyRunUpgrade(mods, 'cycles');
    mods = applyRunUpgrade(mods, 'discount2');
    expect(mods).toEqual({ cycles: 1, draw: 0, hand: 0, discount2: 1 });
    expect(runModsSummary(mods)).toContain('周期+1');
    expect(runModsSummary(mods)).toContain('2 费牌 -1 费');
    expect(runModsSummary(emptyRunMods())).toBe('暂无插件');
  });

  it('插件加成进入周期/摸牌/手牌上限/费用公式', () => {
    expect(cyclesMax('asm', 2)).toBe(6);
    expect(cyclesMax('python', 1)).toBe(4);
    expect(drawCount('python', 2)).toBe(6);
    expect(handCap('haskell', 2)).toBe(12);
    expect(cardCost('shr', null, true)).toBe(1);
    expect(cardCost('attack', null, true)).toBe(1);
    expect(cardCost('reset', 'sql', true)).toBe(0);
  });

  it('关卡表共 5 关，最后一关是 4 人身份局（困难）', () => {
    expect(RUN_STAGES).toHaveLength(5);
    expect(RUN_STAGES[4]).toMatchObject({ size: 4, aiLevel: 'hard' });
    expect(IDENTITY_KEYS).toHaveLength(4);
  });
});

describe('单机驱动：身份暗牌与刷机插件', () => {
  it('4 人房自动身份局：只暴露自己的身份；3 人房仍经典', () => {
    const d4 = createLocalDriver({ seats: fillWithBots(createSeats(4, '我')), role: 'random', thinkTime: 20 });
    d4.start();
    const s4 = d4.getSnapshot();
    expect(s4.mode).toBe('identity');
    const me = s4.players[s4.mySeatId];
    expect(IDENTITY_KEYS).toContain(me.identity);
    expect(ROLE_KEYS).toContain(me.role);
    expect(s4.myHand.length).toBe(drawCount(me.role));
    for (const p of s4.players) {
      if (p.seatId !== s4.mySeatId) expect(p.identity).toBe(null);
    }
    d4.destroy();

    const d3 = createLocalDriver({ seats: fillWithBots(createSeats(3, '我')), role: 'random', thinkTime: 20 });
    d3.start();
    const s3 = d3.getSnapshot();
    expect(s3.mode).toBe('classic');
    expect(s3.players.every(p => p.identity === null)).toBe(true);
    d3.destroy();
  });

  it('刷机插件只作用于人类玩家：周期+1 / 多摸 1 张 / 2 费牌减 1 费', () => {
    const mods = { cycles: 1, draw: 1, hand: 2, discount2: 1 };
    const d = createLocalDriver({ seats: fillWithBots(createSeats(2, '我')), role: 'python', thinkTime: 20, mods });
    d.start();
    const s = d.getSnapshot();
    const me = s.players[s.mySeatId];
    const bot = s.players.find(p => p.seatId !== s.mySeatId);
    expect(me.bonusCycles).toBe(1);
    expect(me.bonusDraw).toBe(1);
    expect(me.bonusHand).toBe(4); // mods.hand=2 层 × 每层 +2 张
    expect(me.discount2).toBe(true);
    expect(s.myHand.length).toBe(drawCount('python') + 1);
    expect(me.handCount).toBe(drawCount('python') + 1);
    expect(bot.bonusCycles).toBe(0);
    expect(bot.discount2).toBe(false);
    d.destroy();
  });
});
