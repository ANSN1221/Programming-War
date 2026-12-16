export const MAX_PLAY = 5;
export const MAX_HAND = 8;
export const DRAW_PER_ROUND = 3;
export const INITIAL_BITS = [1, 1, 1, 1];
export const THINK_TIME = 20;
export const THINK_TIME_OPTIONS = [15, 20, 30];
export const SPEED_OPTIONS = [1, 2, 3];
export const CHAT_MAX_LENGTH = 80;
export const CHAT_MAX_MESSAGES = 100;
export const NAME_MAX_LENGTH = 12;

export const CARD_TYPES = {
  reset: {
    key: 'reset',
    name: '重设卡',
    emoji: '🔧',
    icon: 'reset',
    // desc：卡面「代码副标题」，给程序员看的位操作写法；plain：给所有人看的大白话
    desc: '将自己最小的 0 位变为 1',
    plain: '点亮自己最右边灭着的灯（回血）',
    tip: '回血量看二进制：7 血用直接 +8 回满（0111→1111），11 血 +4、13 血 +2、14 血 +1；1/2/4/8 血时只回 1~2 分。满血时用不出来（没有灭灯可点）',
    bg: 'linear-gradient(160deg,#1e40af,#3b82f6)',
  },
  flip: {
    key: 'flip',
    name: '倒置卡',
    emoji: '🔄',
    icon: 'flip',
    desc: '随机翻转自己低两位之一 0↔1',
    plain: '随机翻最右边两盏灯中的一盏：亮变灭、灭变亮',
    tip: '只在 1 分灯、2 分灯里随机翻一盏：4/8/12 血时两盏都灭，稳赚 1~2 分；1 血或 2 血时有一半概率直接把自己翻到出局，千万别用！',
    bg: 'linear-gradient(160deg,#6b21a8,#a855f7)',
  },
  attack: {
    key: 'attack',
    name: '攻击卡',
    emoji: '⚔️',
    icon: 'attack',
    desc: '使下一家最小的 1 位变为 0',
    plain: '灭掉下一家最右边亮着的灯（伤害 1~8）',
    tip: '对手血量是奇数只掉 1 分，偶数才掉 2/4/8 分。连续打同一个人越大越疼：满血 15 只要 4 张攻击就能打死（15→14→12→8→0）',
    bg: 'linear-gradient(160deg,#991b1b,#ef4444)',
  },
  prevAttack: {
    key: 'prevAttack',
    name: '逆袭卡',
    emoji: '🗡️',
    icon: 'counter',
    desc: '使上一家最小的 1 位变为 0',
    plain: '灭掉上一家最右边亮着的灯（伤害 1~8）',
    tip: '和攻击卡一样疼，只是打你的上家；2 人局里上下家是同一个人，两张效果一样',
    bg: 'linear-gradient(160deg,#7c2d12,#f97316)',
  },
};

export const CARD_KEYS = Object.keys(CARD_TYPES);

export function isAttackCard(cardKey) {
  return cardKey === 'attack' || cardKey === 'prevAttack';
}
