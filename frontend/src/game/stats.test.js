import { describe, expect, it } from 'vitest';
import { EMPTY_STATS, recordResult, sanitizeStats, loadStats } from './stats.js';

describe('本地战绩', () => {
  it('第一局获胜：局数/胜场/连胜/最佳连胜都 +1，并记入最近一局', () => {
    const next = recordResult(EMPTY_STATS, { outcome: 'win', round: 4, roomSize: 3 }, 1000);
    expect(next).toEqual({
      games: 1,
      wins: 1,
      streak: 1,
      bestStreak: 1,
      last: [{ win: true, round: 4, roomSize: 3, time: 1000 }],
    });
  });

  it('连胜两局后输一局：连胜清零，最佳连胜保留', () => {
    let s = recordResult(EMPTY_STATS, { outcome: 'win', round: 3, roomSize: 2 }, 1);
    s = recordResult(s, { outcome: 'win', round: 5, roomSize: 2 }, 2);
    expect(s.streak).toBe(2);
    expect(s.bestStreak).toBe(2);
    s = recordResult(s, { outcome: 'lose', round: 2, roomSize: 2 }, 3);
    expect(s.games).toBe(3);
    expect(s.wins).toBe(2);
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(2);
    expect(s.last[0].win).toBe(false);
  });

  it('最近对局最多保留 5 条', () => {
    let s = EMPTY_STATS;
    for (let i = 0; i < 8; i++) s = recordResult(s, { outcome: i % 2 ? 'win' : 'lose', round: i, roomSize: 2 }, i + 1);
    expect(s.last).toHaveLength(5);
    expect(s.last[0].round).toBe(7);
    expect(s.games).toBe(8);
  });

  it('脏数据/空值安全回退', () => {
    expect(sanitizeStats(null)).toEqual(EMPTY_STATS);
    expect(sanitizeStats({ games: 2, wins: 9, streak: -3, bestStreak: 0, last: 'x' })).toEqual({
      games: 2,
      wins: 2,
      streak: 0,
      bestStreak: 0,
      last: [],
    });
    expect(loadStats()).toEqual(EMPTY_STATS); // 无 localStorage 环境回退为空战绩
  });
});
