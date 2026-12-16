// 刷机模式平衡模拟：用不同「选插件流派」的模拟玩家各跑 N 轮，看通关率是否趋向一条固定最优路径。
// 用法：node scripts/balance.mjs [每策略轮数，默认 400]
import { RUN_UPGRADES } from '../src/game/constants.js';
import { simulateRun, simulateStage } from '../src/game/simulate.js';

const N = Number(process.argv[2]) || 400;

// 可复现的伪随机（mulberry32），保证每次跑出来的数字一致
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 流派优先级表：模拟「玩家心里有一个想玩的 build」，每次三选一挑优先级最高的那个
const BUILDS = {
  '爆发周期流': ['cycles', 'turbo', 'discount2', 'glass', 'discount1', 'draw', 'hand', 'autoMirror', 'cheatDeath'],
  '大牌流(2费减费)': ['discount2', 'cycles', 'turbo', 'glass', 'discount1', 'draw', 'hand', 'autoMirror', 'cheatDeath'],
  '铺场流(1费0费)': ['discount1', 'cycles', 'discount2', 'draw', 'hand', 'turbo', 'autoMirror', 'glass', 'cheatDeath'],
  '手牌流(摸牌+上限)': ['draw', 'hand', 'cheatDeath', 'turbo', 'cycles', 'discount2', 'discount1', 'glass', 'autoMirror'],
  '防守免死流': ['cheatDeath', 'hand', 'draw', 'cycles', 'discount2', 'discount1', 'autoMirror', 'turbo', 'glass'],
  '风险流(超频散热+裸奔)': ['turbo', 'glass', 'cycles', 'discount2', 'discount1', 'draw', 'hand', 'autoMirror', 'cheatDeath'],
  '随机选': null,
};

function policyFor(priority) {
  return ({ choices, rng }) => {
    if (!priority) return choices[Math.floor(rng() * choices.length)].key;
    for (const key of priority) {
      const found = choices.find(choice => choice.key === key);
      if (found) return key;
    }
    return choices[0].key;
  };
}

// 模拟「人类水平」：expert = 每一关都按困难档 AI 出牌，casual = 普通档
const LEVELS = { expert: 'hard', casual: 'normal' };

console.log(`刷机模式平衡模拟：每个流派 ${N} 轮（角色随机、环境词缀随机）\n`);
console.log('流派'.padEnd(24) + 'expert'.padEnd(10) + 'casual'.padEnd(10) + '各关通过率(expert，第1~5关)');
for (const [label, priority] of Object.entries(BUILDS)) {
  const cols = [];
  let stageRates = '';
  for (const [lvlName, level] of Object.entries(LEVELS)) {
    const rng = makeRng(20261216 + label.length * 977 + lvlName.length * 31);
    let wins = 0;
    const cleared = [0, 0, 0, 0, 0];
    for (let i = 0; i < N; i++) {
      const res = simulateRun({ rng, humanLevel: level, policy: policyFor(priority) });
      if (res.won) wins += 1;
      for (let s = 0; s < res.cleared; s++) cleared[s] += 1;
    }
    cols.push(`${(wins / N * 100).toFixed(1)}%`.padEnd(10));
    if (lvlName === 'expert') stageRates = cleared.map(c => `${(c / N * 100).toFixed(0)}%`).join(' / ');
  }
  console.log(label.padEnd(24) + cols.join('') + stageRates);
}

// 单个插件强度：同一关（3 人普通、无环境词缀）带 1 层该插件 vs 不带，看有没有超模插件
console.log('\n单个插件强度（第 3 关 · 3 人普通 · 无环境，各 600 局）');
const M = 600;
let baseWin = 0;
for (let i = 0; i < M; i++) {
  const res = simulateStage({ size: 3, aiLevel: 'normal', mods: null, affix: 'none', humanLevel: 'hard', rng: makeRng(1000 + i) });
  if (res.win) baseWin += 1;
}
console.log(`无插件`.padEnd(24) + `${(baseWin / M * 100).toFixed(1)}%`);
for (const upgrade of RUN_UPGRADES) {
  let wins = 0;
  for (let i = 0; i < M; i++) {
    const res = simulateStage({ size: 3, aiLevel: 'normal', mods: { [upgrade.key]: 1 }, affix: 'none', humanLevel: 'hard', rng: makeRng(1000 + i) });
    if (res.win) wins += 1;
  }
  console.log(`${upgrade.name}[${upgrade.tag}]`.padEnd(24) + `${(wins / M * 100).toFixed(1)}%`);
}