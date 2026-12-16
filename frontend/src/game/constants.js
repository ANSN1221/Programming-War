export const MAX_PLAY = 5;
export const MAX_HAND = 8;
export const DRAW_PER_ROUND = 3;
export const INITIAL_BITS = [1, 1, 1, 1];
export const THINK_TIME = 20;
export const THINK_TIME_OPTIONS = [15, 20, 30];
export const SPEED_OPTIONS = [1, 2, 3];
export const CLOCK_CYCLES = 3; // 每回合的「时钟周期」预算：每张牌按 cost 扣费，插满或没费了就不能再插
export const CHAT_MAX_LENGTH = 80;
export const CHAT_MAX_MESSAGES = 100;
export const NAME_MAX_LENGTH = 12;

export const CARD_TYPES = {
  reset: {
    key: 'reset',
    name: '重设卡',
    emoji: '🔧',
    icon: 'reset',
    cost: 1,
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
    cost: 1,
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
    cost: 1,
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
    cost: 1,
    desc: '使上一家最小的 1 位变为 0',
    plain: '灭掉上一家最右边亮着的灯（伤害 1~8）',
    tip: '和攻击卡一样疼，只是打你的上家；2 人局里上下家是同一个人，两张效果一样',
    bg: 'linear-gradient(160deg,#7c2d12,#f97316)',
  },
  shr: {
    key: 'shr',
    name: '右移卡',
    emoji: '⏩',
    icon: 'shr',
    cost: 2,
    desc: 'x = x >> 1：使下一家血量整除 2',
    plain: '下一家血量减半（向下取整）：15→7、8→4',
    tip: '对高血对手最狠：15 血一刀掉 8 分（15→7），8 血 8→4；对 1~3 分残血只掉 1~2 分，不如攻击卡收尾',
    bg: 'linear-gradient(160deg,#0f766e,#14b8a6)',
  },
  swap: {
    key: 'swap',
    name: '交换卡',
    emoji: '🔁',
    icon: 'swap',
    cost: 2,
    desc: 'swap(self, next)：交换双方血量',
    plain: '和下一家互换全部血量',
    tip: '自己残血、下一家满血时一举翻盘（1 血换 15 血）；自己血多时千万别用',
    bg: 'linear-gradient(160deg,#9d174d,#ec4899)',
  },
  break: {
    key: 'break',
    name: '断点卡',
    emoji: '⛔',
    icon: 'break',
    cost: 1,
    desc: 'try { 后续 } catch：抵消本回合第一次受到的伤害',
    plain: '给自己挂护盾：本回合第一次被别人打时，伤害无效',
    tip: '按出牌顺序结算，越早插越早生效；只挡别人造成的伤害（攻击/逆袭/右移），自己翻灯不算；没挡到就白放',
    bg: 'linear-gradient(160deg,#334155,#64748b)',
  },
  loop: {
    key: 'loop',
    name: '死循环卡',
    emoji: '🔂',
    icon: 'loop',
    cost: 1,
    desc: 'while(1)：贴在下一家身上，下回合按其最低位判定',
    plain: '贴在下一家身上：他下回合开始时若是奇数血就跳过摸牌，偶数血则自动跳出',
    tip: '把对手血量卡在单数（1、3、5…15）他就摸不到牌；对手对你用这招时，记得把自己血量变成偶数来跳出循环',
    bg: 'linear-gradient(160deg,#3f6212,#84cc16)',
  },
  copy: {
    key: 'copy',
    name: '复制卡',
    emoji: '📋',
    icon: 'copy',
    cost: 2,
    desc: 'memcpy：重复自己出牌区里上一张牌',
    plain: '再执行一次你自己上张插进去的牌',
    tip: '接在攻击 / 右移 / 交换后面等于连打两次；放在第一个位置会空放，白费 2 个周期',
    bg: 'linear-gradient(160deg,#3730a3,#818cf8)',
  },
  reverse: {
    key: 'reverse',
    name: '反转卡',
    emoji: '🔃',
    icon: 'reverse',
    cost: 1,
    desc: '~x：把自己每一位灯取反（血 = 15 − x）',
    plain: '翻转自己的全部灯：亮的灭、灭的亮，血变成 15 − 当前血量',
    tip: '残血翻盘神卡：1 分血一翻变 14 分！但满血 15 分时千万别用，一翻直接变 0 分出局；14 分用只会剩 1 分',
    bg: 'linear-gradient(160deg,#0e7490,#22d3ee)',
  },
  skip: {
    key: 'skip',
    name: '跳过卡',
    emoji: '⏭️',
    icon: 'skip',
    cost: 2,
    desc: 'continue; 跳过下一家的摸牌阶段',
    plain: '贴在下一家身上：TA 下回合跳过摸牌',
    tip: '只跳一回合、判定一次就消失。对手手牌越攒越多越怕这招；和死循环卡一起用，可以让对手连续几回合摸不到牌',
    bg: 'linear-gradient(160deg,#475569,#94a3b8)',
  },
  mirror: {
    key: 'mirror',
    name: '反弹卡',
    emoji: '🪞',
    icon: 'mirror',
    cost: 2,
    desc: 'catch (e) { throw e; } 把本回合第一次受到的伤害原样弹回',
    plain: '给自己挂反弹：本回合第一次被别人攻击 / 逆袭 / 右移时，伤害原样弹回给对方',
    tip: '比断点护盾（1 费）贵，但不止抵消，还能让对方自食其果；只有 1 次，没被打到就白放；对方有断点护盾可以挡下反弹',
    bg: 'linear-gradient(160deg,#5b21b6,#c084fc)',
  },
};

/* 抽牌权重：基础牌多一点，套路牌（交换/右移/复制/三张新牌）稍少，避免牌堆太偏 */
export const CARD_WEIGHTS = {
  reset: 4,
  flip: 2,
  attack: 4,
  prevAttack: 3,
  shr: 2,
  swap: 2,
  break: 2,
  loop: 2,
  copy: 2,
  reverse: 2,
  skip: 2,
  mirror: 2,
};

/* 按权重随机抽一张牌：单机驱动与平衡模拟器共用 */
export function randomCardKey(rng = Math.random) {
  let total = 0;
  for (const key of CARD_KEYS) total += CARD_WEIGHTS[key] ?? 1;
  let roll = rng() * total;
  for (const key of CARD_KEYS) {
    roll -= CARD_WEIGHTS[key] ?? 1;
    if (roll < 0) return key;
  }
  return CARD_KEYS[CARD_KEYS.length - 1];
}

export const CARD_KEYS = Object.keys(CARD_TYPES);

export function isAttackCard(cardKey) {
  return cardKey === 'attack' || cardKey === 'prevAttack';
}
/*
 * 程序语言角色（每人一个被动，开局随机；单机模式可在匹配界面指定想玩的）
 * 规则实现分别在 logic.js：cyclesMax / cardCost / handCap / drawCount / applyCard / previewCardEffect
 */
export const ROLES = {
  asm: {
    key: 'asm',
    name: '汇编 ASM',
    short: '汇编',
    emoji: '⚙️',
    desc: '每回合 4 个时钟周期（其他人只有 3 个）',
    tip: '多一个周期，就是能多插一张 1 费牌',
  },
  c: {
    key: 'c',
    name: 'C 语言',
    short: 'C',
    emoji: '🔧',
    desc: '攻击 / 逆袭改为灭掉目标最左边亮着的灯（伤害最大）',
    tip: '15 血一刀掉 8 分（1111→0111），8 血直接秒杀；缺点是会把对手变成奇数血',
  },
  python: {
    key: 'python',
    name: 'Python',
    short: 'Python',
    emoji: '🐍',
    desc: '每回合多摸 1 张牌（摸 4 张）',
    tip: '手牌更多，选择更多',
  },
  javascript: {
    key: 'javascript',
    name: 'JavaScript',
    short: 'JS',
    emoji: '🟨',
    desc: '倒置卡优先点亮最右边灭着的那盏灯，不会随机掉分',
    tip: '血量为 1 或 2 时也不会把自己翻出局，反而必定回血',
  },
  sql: {
    key: 'sql',
    name: 'SQL',
    short: 'SQL',
    emoji: '🗄️',
    desc: '重设卡、倒置卡不耗时钟周期（0 费）',
    tip: '每回合 3 个周期全留给攻击 / 右移 / 交换这些大牌',
  },
  haskell: {
    key: 'haskell',
    name: 'Haskell',
    short: 'Haskell',
    emoji: 'λ',
    desc: '手牌上限 +2（最多存 10 张）',
    tip: '惰性求值：攒牌更从容，配合蓄牌打法很舒服',
  },
};

export const ROLE_KEYS = Object.keys(ROLES);

export function normalizeRole(role) {
  return Object.prototype.hasOwnProperty.call(ROLES, role) ? role : null;
}

export function randomRole(rng = Math.random) {
  return ROLE_KEYS[Math.floor(rng() * ROLE_KEYS.length)];
}

/*
 * 4 人身份暗牌局（仅 4 人房自动开启；单机 4 人房同样生效）
 * root 主进程 + thread 内核线程 一队；virus 病毒 一队；trojan 木马 是内奸（独狼）。
 */
export const IDENTITIES = {
  root: {
    key: 'root',
    name: '主进程',
    emoji: '🧠',
    camp: 'root',
    desc: '把病毒和木马全部清掉你就赢（内核线程是你的帮手）',
  },
  thread: {
    key: 'thread',
    name: '内核线程',
    emoji: '🧵',
    camp: 'root',
    desc: '主进程的帮手：主进程活着并清掉病毒、木马，你和他一起赢',
  },
  virus: {
    key: 'virus',
    name: '病毒',
    emoji: '🦠',
    camp: 'virus',
    desc: '只要主进程出局你就赢（除非最后只剩木马一个人）',
  },
  trojan: {
    key: 'trojan',
    name: '木马',
    emoji: '🐴',
    camp: 'trojan',
    desc: '内奸：把其他人全清掉，最后只剩你自己时获胜',
  },
};

export const IDENTITY_KEYS = ['root', 'thread', 'virus', 'trojan'];

export const CAMP_LABELS = { root: '主进程阵营', virus: '病毒阵营', trojan: '木马' };

/*
 * 单机「刷机模式」（肉鸽）：连续 5 关，每过一关三选一拿一个插件（加成永久生效到本轮结束）。
 * 4 人房那一关（第 5 关）自动是身份暗牌局。
 * 除了插件，每一关还会随机带一个「环境词缀」（对所有人生效，包括机器人），让每一轮的关卡组合都不一样。
 */
export const RUN_STAGES = [
  { name: '单核测试', size: 2, aiLevel: 'easy', desc: '2 人经典混战 · 1 个简单机器人' },
  { name: '多线程竞争', size: 3, aiLevel: 'easy', desc: '3 人经典混战 · 2 个简单机器人' },
  { name: '死锁迷宫', size: 2, aiLevel: 'normal', desc: '2 人经典混战 · 1 个普通机器人' },
  { name: '内存风暴', size: 3, aiLevel: 'normal', desc: '3 人经典混战 · 2 个普通机器人' },
  { name: '内核崩溃', size: 4, aiLevel: 'hard', desc: '4 人身份暗牌局 · 3 个困难机器人' },
];

/*
 * 环境词缀：每轮第 2~5 关各随机一个（第 1 关固定标准环境），对所有人（含机器人）生效。
 *   cycles / draw / hand：直接加到每个人的 bonusCycles / bonusDraw / bonusHand 上
 *   fragile：所有人开局血量变成 7 分（0111）
 */
export const RUN_AFFIXES = {
  none: { key: 'none', name: '标准环境', emoji: '🖥️', desc: '本关没有额外规则' },
  lowPower: { key: 'lowPower', name: '供电不足', emoji: '🔋', desc: '所有人每回合时钟周期 -1（最少 1）', cycles: -1 },
  overclock: { key: 'overclock', name: '全员超频', emoji: '🌡️', desc: '所有人每回合时钟周期 +1', cycles: 1 },
  flood: { key: 'flood', name: '内存扩容', emoji: '🌊', desc: '所有人每回合多摸 1 张、手牌上限 +2', draw: 1, hand: 2 },
  leak: { key: 'leak', name: '内存泄漏', emoji: '🕳️', desc: '所有人每回合少摸 1 张（最少 1）', draw: -1 },
  fragile: { key: 'fragile', name: '内存脆弱', emoji: '💥', desc: '所有人开局只有 7 分血（0111）', fragile: true },
};

export const RUN_AFFIX_KEYS = Object.keys(RUN_AFFIXES);

/* 抽本轮的环境词缀表：第 1 关固定标准环境，第 2~5 关随机 */
export function rollRunAffixes(rng = Math.random, count = RUN_STAGES.length) {
  const pool = RUN_AFFIX_KEYS.filter(key => key !== 'none');
  const list = ['none'];
  for (let i = 1; i < count; i++) list.push(pool[Math.floor(rng() * pool.length)]);
  return list;
}

/*
 * 插件池：分几种流派，也有「强但带代价」的插件，避免永远只堆同一种。
 *   tag：流派标签（选插件界面展示）
 *   max：最多叠几层
 */
export const RUN_UPGRADES = [
  { key: 'cycles', name: '⚡ 超频供电', tag: '爆发', desc: '每回合时钟周期 +1（最多叠 2 层）', max: 2 },
  { key: 'discount2', name: '🔩 精简指令集', tag: '大牌', desc: '所有 2 费牌变成 1 费（限 1 次）', max: 1 },
  { key: 'discount1', name: '🔧 内联展开', tag: '铺场', desc: '所有 1 费牌变成 0 费，手牌上限 +1（限 1 次）', max: 1 },
  { key: 'draw', name: '📡 加宽总线', tag: '手牌', desc: '每回合多摸 1 张牌（最多叠 2 层）', max: 2 },
  { key: 'hand', name: '🧠 扩容缓存', tag: '手牌', desc: '手牌上限 +2（最多叠 2 层）', max: 2 },
  { key: 'turbo', name: '🔥 超频散热', tag: '风险', desc: '每回合时钟周期 +2、多摸 1 张牌，但手牌上限 -1（限 1 次）', max: 1 },
  { key: 'autoMirror', name: '🪞 镜像内存', tag: '防守', desc: '每关前 3 回合（第 1~3 回合）开局自动获得一层 🪞 反弹（限 1 次）', max: 1 },
  { key: 'cheatDeath', name: '🧯 异常捕获', tag: '防守', desc: '每关有 1 次免死（第一次致命伤害保留 1 分血），但每回合少摸 1 张牌（限 1 次）', max: 1 },
  { key: 'glass', name: '💎 裸奔编译', tag: '风险', desc: '每关开局只有 11 分血（少 4 分），但周期 +1、摸牌 +1（限 1 次）', max: 1 },
];

export const RUN_UPGRADE_KEYS = RUN_UPGRADES.map(upgrade => upgrade.key);

export function emptyRunMods() {
  const mods = {};
  for (const key of RUN_UPGRADE_KEYS) mods[key] = 0;
  return mods;
}

export function rollRunUpgrades(mods = {}, rng = Math.random) {
  const bag = RUN_UPGRADES.filter(upgrade => (mods[upgrade.key] || 0) < upgrade.max);
  const picked = [];
  while (picked.length < 3 && bag.length > 0) {
    picked.push(bag.splice(Math.floor(rng() * bag.length), 1)[0]);
  }
  return picked;
}

export function applyRunUpgrade(mods = {}, key) {
  return { ...emptyRunMods(), ...mods, [key]: (mods[key] || 0) + 1 };
}

/*
 * 插件 + 环境词缀 → 单个玩家身上的实际加成（localDriver 分配座位和平衡模拟器共用这一份公式）。
 *   mods 是玩家的插件（只给人类）；affixKey 是本关环境（给所有人）。
 *   返回 hp 是开局血量（满血 15，脆弱环境 7，裸奔编译再 -4）。
 */
export function runBonuses(mods = {}, affixKey = 'none') {
  const m = { ...(mods || {}) };
  const a = RUN_AFFIXES[affixKey] || RUN_AFFIXES.none;
  // 统一按「层数」线性计算，数值好调，也方便平衡模拟器直接传小数做敏感性测试
  const cycles = (Number(m.cycles) || 0) + (Number(m.turbo) || 0) * 2 + (Number(m.glass) || 0) + (a.cycles || 0);
  const draw = (Number(m.draw) || 0) + (Number(m.turbo) || 0) + (Number(m.glass) || 0) - (Number(m.cheatDeath) || 0) + (a.draw || 0);
  const hand = (Number(m.hand) || 0) * 2
    - (Number(m.turbo) || 0)
    + (Number(m.discount1) || 0)
    + (a.hand || 0);
  return {
    bonusCycles: cycles,
    bonusDraw: draw,
    bonusHand: hand,
    discount2: Boolean(m.discount2),
    discount1: Boolean(m.discount1),
    autoMirror: Boolean(m.autoMirror),
    cheatDeath: Boolean(m.cheatDeath),
    hp: (a.fragile ? 7 : 15) - (m.glass ? 4 : 0),
  };
}

export function runModsSummary(mods = {}) {
  const parts = [];
  if (mods.cycles) parts.push(`⚡周期+${mods.cycles}`);
  if (mods.turbo) parts.push('🔥周期+2/摸牌+1/手牌-1');
  if (mods.glass) parts.push('💎周期+1/摸牌+1/血-4');
  if (mods.discount2) parts.push('2 费牌 -1 费');
  if (mods.discount1) parts.push('🔧1 费牌 0 费/手牌+1');
  if (mods.draw) parts.push(`摸牌+${mods.draw}`);
  if (mods.autoMirror) parts.push('🪞前3回合反弹');
  if (mods.hand) parts.push(`手牌上限+${mods.hand * 2}`); // 每层扩容缓存 +2 张，mods.hand 存的是层数
  if (mods.cheatDeath) parts.push('🧯每关免死1次/摸牌-1');
  return parts.length > 0 ? parts.join(' · ') : '暂无插件';
}
