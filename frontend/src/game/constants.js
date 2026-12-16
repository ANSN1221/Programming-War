export const MAX_PLAY = 5;
export const MAX_HAND = 8;
export const DRAW_PER_ROUND = 3;
export const INITIAL_BITS = [1, 1, 1, 1];
export const THINK_TIME = 20;
export const CHAT_MAX_LENGTH = 80;
export const CHAT_MAX_MESSAGES = 100;
export const NAME_MAX_LENGTH = 12;

export const CARD_TYPES = {
  reset: {
    key: 'reset',
    name: '重设卡',
    emoji: '🔧',
    desc: '将自己最小的 0 位变为 1',
    bg: 'linear-gradient(160deg,#1e40af,#3b82f6)',
  },
  flip: {
    key: 'flip',
    name: '倒置卡',
    emoji: '🔄',
    desc: '随机翻转自己的一位 0↔1',
    bg: 'linear-gradient(160deg,#6b21a8,#a855f7)',
  },
  attack: {
    key: 'attack',
    name: '攻击卡',
    emoji: '⚔️',
    desc: '使下一家最小的 1 位变为 0',
    bg: 'linear-gradient(160deg,#991b1b,#ef4444)',
  },
  prevAttack: {
    key: 'prevAttack',
    name: '逆袭卡',
    emoji: '🗡️',
    desc: '使上一家最小的 1 位变为 0',
    bg: 'linear-gradient(160deg,#7c2d12,#f97316)',
  },
};

export const CARD_KEYS = Object.keys(CARD_TYPES);

export function isAttackCard(cardKey) {
  return cardKey === 'attack' || cardKey === 'prevAttack';
}
