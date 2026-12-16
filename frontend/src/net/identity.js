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
