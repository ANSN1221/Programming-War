/*
 * 本地战绩：存在 localStorage['bw_stats']，只记录本机玩家的对局结果。
 * 纯函数 recordResult 便于单测；读写在浏览器里做，异常时安全回退。
 */
const STATS_KEY = 'bw_stats';
const MAX_RECENT = 5;

export const EMPTY_STATS = { games: 0, wins: 0, streak: 0, bestStreak: 0, last: [] };

function safeInt(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function sanitizeStats(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATS, last: [] };
  const last = Array.isArray(raw.last)
    ? raw.last.slice(0, MAX_RECENT).map(item => ({
      win: Boolean(item && item.win),
      round: safeInt(item && item.round),
      roomSize: safeInt(item && item.roomSize),
      time: safeInt(item && item.time),
    }))
    : [];
  return {
    games: safeInt(raw.games),
    wins: Math.min(safeInt(raw.wins), safeInt(raw.games)),
    streak: safeInt(raw.streak),
    bestStreak: Math.max(safeInt(raw.streak), safeInt(raw.bestStreak)),
    last,
  };
}

export function loadStats() {
  try {
    if (typeof localStorage === 'undefined') return { ...EMPTY_STATS, last: [] };
    return sanitizeStats(JSON.parse(localStorage.getItem(STATS_KEY) || 'null'));
  } catch {
    return { ...EMPTY_STATS, last: [] };
  }
}

export function saveStats(stats) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function recordResult(prev, { outcome, round = 0, roomSize = 0 } = {}, now = Date.now()) {
  const base = sanitizeStats(prev);
  const win = outcome === 'win';
  const games = base.games + 1;
  const wins = base.wins + (win ? 1 : 0);
  const streak = win ? base.streak + 1 : 0;
  const bestStreak = Math.max(base.bestStreak, streak);
  const last = [{ win, round: safeInt(round), roomSize: safeInt(roomSize), time: safeInt(now) }, ...base.last].slice(0, MAX_RECENT);
  return { games, wins, streak, bestStreak, last };
}
