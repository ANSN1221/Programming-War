import { NAME_MAX_LENGTH } from '../game/constants.js';

/* 默认昵称：玩家 + 随机五位数字（00000–99999，保证恰好 5 位） */
export function createDefaultName() {
  const digits = String(Math.floor(Math.random() * 100000)).padStart(5, '0');
  return `玩家${digits}`;
}

/* 规范化昵称：去首尾空白、折叠中间连续空白、按字符数截断到上限 */
export function normalizeName(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, NAME_MAX_LENGTH).join('');
}

/* 昵称持久化：用户点「保存」后在本地记住，刷新/下次打开仍是同一个名字 */
const PLAYER_NAME_KEY = 'bw_player_name';

export function loadPlayerName() {
  try {
    const saved = normalizeName(localStorage.getItem(PLAYER_NAME_KEY));
    return saved || createDefaultName();
  } catch {
    return createDefaultName();
  }
}

export function savePlayerName(name) {
  const value = normalizeName(name);
  if (!value) return;
  try {
    localStorage.setItem(PLAYER_NAME_KEY, value);
  } catch {
    /* 隐私模式下忽略 */
  }
}
