/* =========================================================
   常量与数据
   ========================================================= */
const MAX_PLAY = 5;
const DRAW_PER_ROUND = 3;

/* 手牌上限：防止长期不出牌导致手牌无限堆积 */
const MAX_HAND = 8;

/* 结算节奏（毫秒）。集中在这里，改数值即可整体调速 */
const TIMING = {
  beforeResolve: 380,   // 进入结算前的停顿
  reveal: 620,          // 亮牌播报停留
  applyGap: 30,         // 应用效果与特效之间的间隙
  afterFx: 900,         // 特效播完到下一张
  beforeNextRound: 500  // 清场到下一回合
};

/* 结算倍速：1 = 常速，3 = 快速。玩家可在结算中切换 */
let speedFactor = 1;

const CARD_TYPES = {
  reset: {
    key: 'reset', name: '重设卡', emoji: '🔧', icon: 'reset', tag: 'VAR / REPAIR',
    desc: '将自己最小的 0 位变为 1', code: 'bits.set(zero, 1)',
    bg: 'linear-gradient(160deg,#1e40af,#3b82f6)'
  },
  flip: {
    key: 'flip', name: '倒置卡', emoji: '🔄', icon: 'flip', tag: 'BIT / XOR',
    desc: '随机翻转自己低两位之一 0↔1', code: 'bits[i] ^= 1',
    bg: 'linear-gradient(160deg,#6b21a8,#a855f7)'
  },
  attack: {
    key: 'attack', name: '攻击卡', emoji: '⚔️', icon: 'attack', tag: 'FN / NEXT',
    desc: '使下一家最小的 1 位变为 0', code: 'next().bits.clear()',
    bg: 'linear-gradient(160deg,#991b1b,#ef4444)'
  },
  prevAttack: {
    key: 'prevAttack', name: '逆袭卡', emoji: '🗡️', icon: 'counter', tag: 'GIT / PREV',
    desc: '使上一家最小的 1 位变为 0', code: 'prev().bits.clear()',
    bg: 'linear-gradient(160deg,#7c2d12,#f97316)'
  }
};
const CARD_KEYS = Object.keys(CARD_TYPES);

const $ = id => document.getElementById(id);
const isCodeTheme = () => document.body.classList.contains('code');
const themedGlyph = (icon, legacy) => isCodeTheme() ? pwIcon(icon) : legacy;

/* 让原生 div/span 交互入口也能用 Enter / Space 触发，不改变原点击行为。 */
function makeActivatable(el, label) {
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  if (label) el.setAttribute('aria-label', label);
  el.addEventListener('keydown', event => {
    if (event.target !== el || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    el.click();
  });
}

/* 所有等待都过倍速系数：玩家在结算中按「加速」后，剩余动画整体提速 */
const sleep = ms => new Promise(r => setTimeout(r, ms / speedFactor));

let timerId = null;
let uidCounter = 0;

/* 局面代号：每开一局自增。所有延时回调都要校验它，
   否则上一局残留的 setTimeout 会在新局里继续执行（曾出现开局杂音） */
let epoch = 0;

/* 新手说明是否处于展开状态（展开时暂停倒计时） */
let guideOpen = false;
let guideReturnFocus = null;

/* 对局记录面板是否打开（同样会暂停倒计时） */
let logOpen = false;
let logReturnFocus = null;

/* 任一覆盖层打开时，牌面操作全部冻结 */
function uiBlocked() { return guideOpen || logOpen; }

/* 记录已播放过“插入动画”的卡牌 uid */
const animatedUids = new Set();

/* 新手说明是否已被关闭（点击开始游戏后不再显示） */
let guideDismissed = false;

/* =========================================================
   合成音效引擎
   ========================================================= */
const SFX = (() => {
  let ctx = null, master = null;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.28;
    master.connect(ctx.destination);
  }
  function resume() { init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }

  function tone({ freq = 440, dur = 0.15, type = 'sine', vol = 0.4, when = 0, slideTo = null, attack = 0.008 }) {
    if (!ctx) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function noise({ dur = 0.2, vol = 0.4, when = 0, filterFreq = 1800, type = 'lowpass', sweepTo = 300 }) {
    if (!ctx) return;
    const t0 = ctx.currentTime + when;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(100, sweepTo), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  return {
    resume,
    /* 静音只调总音量，不逐个方法判断 */
    setMuted(m) { init(); if (master) master.gain.value = m ? 0 : 0.28; },
    click()      { init(); tone({ freq: 900, dur: 0.04, type: 'square', vol: 0.12 }); },
    select()     { init(); tone({ freq: 700, dur: 0.06, type: 'triangle', vol: 0.22 }); },
    insert()     { init(); tone({ freq: 700, dur: 0.09, type: 'square', vol: 0.2 });
                   tone({ freq: 1050, dur: 0.09, type: 'square', vol: 0.14, when: 0.045 }); },
    recall()     { init(); tone({ freq: 620, dur: 0.1, type: 'triangle', vol: 0.22, slideTo: 340 }); },
    draw()       { init(); [660, 830, 1000].forEach((f, i) =>
                     tone({ freq: f, dur: 0.1, type: 'sine', vol: 0.16, when: i * 0.07 })); },
    roundStart() { init(); tone({ freq: 523, dur: 0.1, type: 'sine', vol: 0.2 });
                   tone({ freq: 659, dur: 0.16, type: 'sine', vol: 0.2, when: 0.1 }); },
    tick()       { init(); tone({ freq: 1150, dur: 0.045, type: 'square', vol: 0.1 }); },
    reveal()     { init(); tone({ freq: 880, dur: 0.14, type: 'triangle', vol: 0.26 });
                   tone({ freq: 1320, dur: 0.12, type: 'sine', vol: 0.13, when: 0.05 }); },
    attack()     { init();
                   noise({ dur: 0.24, vol: 0.5, filterFreq: 2800, sweepTo: 200 });
                   tone({ freq: 200, dur: 0.34, type: 'sawtooth', vol: 0.34, slideTo: 55 });
                   tone({ freq: 1300, dur: 0.1, type: 'square', vol: 0.1 }); },
    heal()       { init(); [523, 659, 784, 1046].forEach((f, i) =>
                     tone({ freq: f, dur: 0.16, type: 'sine', vol: 0.2, when: i * 0.06 })); },
    flipUp()     { init(); tone({ freq: 420, dur: 0.18, type: 'triangle', vol: 0.24, slideTo: 920 }); },
    flipDown()   { init(); tone({ freq: 920, dur: 0.18, type: 'triangle', vol: 0.24, slideTo: 420 }); },
    hurt()       { init(); tone({ freq: 130, dur: 0.24, type: 'sawtooth', vol: 0.3, slideTo: 60 }); },
    death()      { init(); [420, 320, 240, 160].forEach((f, i) =>
                     tone({ freq: f, dur: 0.22, type: 'sine', vol: 0.24, when: i * 0.13 })); },
    invalid()    { init(); tone({ freq: 260, dur: 0.14, type: 'square', vol: 0.16, slideTo: 200 }); },
    win()        { init(); [523, 659, 784, 1046, 1318].forEach((f, i) =>
                     tone({ freq: f, dur: 0.22, type: 'sine', vol: 0.24, when: i * 0.11 })); },
    lose()       { init(); [523, 392, 311, 233].forEach((f, i) =>
                     tone({ freq: f, dur: 0.26, type: 'triangle', vol: 0.24, when: i * 0.14 })); }
  };
})();

/* =========================================================
   视觉特效引擎（Canvas）
   ========================================================= */
const FX = (() => {
  const canvas = $('fxCanvas');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  let items = [];
  let running = false;

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  function ensureLoop() {
    if (running) return;
    if (W === 0 || H === 0) resize();
    running = true;
    requestAnimationFrame(tick);
  }

  function tick(ts) {
    ctx.clearRect(0, 0, W, H);
    items = items.filter(it => ts - it.born < it.life);
    for (const it of items) draw(it, ts);
    if (items.length) requestAnimationFrame(tick);
    else running = false;
  }

  function draw(it, now) {
    const t = (now - it.born) / it.life;
    if (t < 0 || t > 1) return;
    if (it.kind === 'beam') drawBeam(it, t);
    else if (it.kind === 'plus') drawPlus(it, t);
    else if (it.kind === 'spark') drawSpark(it, t);
    else if (it.kind === 'ring') drawRing(it, t);
  }

  function drawBeam(b, t) {
    const alpha = 1 - t;
    const segs = 10;
    const jitter = 18 * (1 - t * 0.4);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 26;
    ctx.lineWidth = 8 * (1 - t * 0.5);
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const jx = (i === 0 || i === segs) ? 0 : (Math.random() - 0.5) * jitter * 2;
      const jy = (i === 0 || i === segs) ? 0 : (Math.random() - 0.5) * jitter * 2;
      const x = b.from.x + (b.to.x - b.from.x) * f + jx;
      const y = b.from.y + (b.to.y - b.from.y) * f + jy;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = alpha * 0.95;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const fromR = 12 * (1 - t * 0.7);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = b.core || '#fbbf24';
    ctx.shadowColor = b.core || '#fbbf24';
    ctx.shadowBlur = 22;
    ctx.beginPath();
    ctx.arc(b.from.x, b.from.y, Math.max(0.5, fromR), 0, Math.PI * 2);
    ctx.fill();

    if (b.arrow) {
      const f = Math.min(1, 0.18 + t * 1.15);
      const ax = b.from.x + (b.to.x - b.from.x) * f;
      const ay = b.from.y + (b.to.y - b.from.y) * f;
      const ang = Math.atan2(b.to.y - b.from.y, b.to.x - b.from.x);
      const s = 20 * (1 - t * 0.25);

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = b.arrowColor || '#fde047';
      ctx.shadowColor = b.core || '#fbbf24';
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(s * 1.0, 0);
      ctx.lineTo(-s * 0.72, s * 0.66);
      ctx.lineTo(-s * 0.34, 0);
      ctx.lineTo(-s * 0.72, -s * 0.66);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawPlus(p, t) {
    const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
    const x = p.x + p.vx * t;
    const y = p.y + p.vy * t;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 14;
    ctx.font = `900 ${p.size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+', x, y);
    ctx.restore();
  }

  function drawSpark(s, t) {
    const alpha = 1 - t;
    const x = s.x + s.vx * t;
    const y = s.y + s.vy * t;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = s.color;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.3, s.size * (1 - t * 0.6)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRing(r, t) {
    const radius = r.r0 + (r.r1 - r.r0) * t;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.strokeStyle = r.color;
    ctx.shadowColor = r.color;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 4 * (1 - t);
    ctx.beginPath();
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function attackBeam(from, to, opts = {}) {
    const now = performance.now();
    const color   = opts.color || '#ef4444';
    const core    = opts.core || '#fbbf24';
    const arrowC  = opts.arrowColor || '#fde047';
    const sparkA  = opts.sparkA || '#fbbf24';
    const sparkB  = opts.sparkB || '#f87171';

    items.push({
      kind: 'beam', from, to, arrow: true,
      color, core, arrowColor: arrowC,
      born: now, life: 760
    });
    for (let i = 0; i < 20; i++) {
      const f = Math.random();
      items.push({
        kind: 'spark',
        x: from.x + (to.x - from.x) * f,
        y: from.y + (to.y - from.y) * f,
        vx: (Math.random() - 0.5) * 100,
        vy: (Math.random() - 0.5) * 100 - 30,
        size: 2 + Math.random() * 4,
        color: Math.random() > 0.5 ? sparkA : sparkB,
        born: now + i * 14,
        life: 520 + Math.random() * 320
      });
    }
    items.push({ kind: 'ring', x: to.x, y: to.y, r0: 10, r1: 74, color, born: now + 260, life: 520 });
    items.push({ kind: 'ring', x: to.x, y: to.y, r0: 6,  r1: 44, color: core, born: now + 340, life: 420 });
    ensureLoop();
  }

  function healPlus(pos) {
    const now = performance.now();
    for (let i = 0; i < 10; i++) {
      items.push({
        kind: 'plus',
        x: pos.x + (Math.random() - 0.5) * 80,
        y: pos.y + (Math.random() - 0.5) * 34,
        vx: (Math.random() - 0.5) * 26,
        vy: -60 - Math.random() * 55,
        size: 18 + Math.random() * 16,
        color: Math.random() > 0.35 ? '#4ade80' : '#a7f3d0',
        born: now + i * 55,
        life: 950 + Math.random() * 320
      });
    }
    items.push({ kind: 'ring', x: pos.x, y: pos.y, r0: 10, r1: 84, color: '#22c55e', born: now, life: 620 });
    ensureLoop();
  }

  function flipBurst(pos, up) {
    const now = performance.now();
    const colors = up ? ['#4ade80', '#bbf7d0', '#86efac'] : ['#f87171', '#fecaca', '#fca5a5'];
    for (let i = 0; i < 14; i++) {
      items.push({
        kind: 'spark',
        x: pos.x + (Math.random() - 0.5) * 56,
        y: pos.y + (Math.random() - 0.5) * 26,
        vx: (Math.random() - 0.5) * 60,
        vy: (up ? -1 : 1) * (40 + Math.random() * 60),
        size: 2.5 + Math.random() * 3.5,
        color: colors[Math.floor(Math.random() * colors.length)],
        born: now + i * 28,
        life: 620 + Math.random() * 280
      });
    }
    items.push({
      kind: 'ring', x: pos.x, y: pos.y, r0: 8, r1: 58,
      color: up ? '#22c55e' : '#ef4444',
      born: now, life: 520
    });
    ensureLoop();
  }

  return { attackBeam, healPlus, flipBurst, resize };
})();

/* =========================================================
   全局状态
   ========================================================= */
const state = {
  players: [],
  round: 0,
  phase: 'idle',
  timeLeft: 0,
  timeLimit: 10,
  selectedCardIdx: null,
  previewQueue: [],
  currentExec: null,
  lastEffect: null,
  hoarderId: null,
  /* 本局事件流：每张牌结算与每次淘汰都记一条，供「对局记录」回看 */
  log: [],
  /* 本局统计：出牌数、造成与承受的比特损失、击杀数 */
  stat: null
};

/* 历史战绩存放键与保留局数 */
const RECORD_KEY = 'bw_records';
const RECORD_LIMIT = 10;

/* 音效开关，记忆在本地 */
let sfxOn = (localStorage.getItem('bw_sfx') !== '0');

const bitsStr = p => p.bits.slice().reverse().join('');

function getThinkTime() {
  const v = parseInt($('timeSelect').value, 10);
  return (isNaN(v) || v < 5) ? 10 : v;
}

/* =========================================================
   初始化
   ========================================================= */
function initGame() {
  clearInterval(timerId);
  epoch++;                    // 作废上一局残留的延时回调
  speedFactor = 1;
  guideOpen = false;
  animatedUids.clear();
  state.players = [
    { id: 0, name: '你',      emoji: '😎', icon: 'user',      isHuman: true,  bits: [1,1,1,1], hand: [], playArea: [], alive: true, flash: null, hoarder: false },
    { id: 1, name: '左方 AI', emoji: '🤖', icon: 'variable',  isHuman: false, bits: [1,1,1,1], hand: [], playArea: [], alive: true, flash: null, hoarder: false },
    { id: 2, name: '上方 AI', emoji: '👾', icon: 'algorithm', isHuman: false, bits: [1,1,1,1], hand: [], playArea: [], alive: true, flash: null, hoarder: false },
    { id: 3, name: '右方 AI', emoji: '🐱', icon: 'branch',    isHuman: false, bits: [1,1,1,1], hand: [], playArea: [], alive: true, flash: null, hoarder: false }
  ];
  const aiIds = [1, 2, 3];
  const hoarderId = aiIds[Math.floor(Math.random() * aiIds.length)];
  state.hoarderId = hoarderId;
  state.players.forEach(p => { p.hoarder = (p.id === hoarderId); });

  state.round = 0;
  state.phase = 'idle';
  state.timeLeft = 0;
  state.timeLimit = getThinkTime();
  state.selectedCardIdx = null;
  state.previewQueue = [];
  state.currentExec = null;
  state.lastEffect = null;
  state.log = [];
  state.stat = { played: 0, dealt: 0, taken: 0, kills: 0 };
}

function randomCardKey() {
  return CARD_KEYS[Math.floor(Math.random() * CARD_KEYS.length)];
}

/* =========================================================
   AI 出牌数量决策
   ========================================================= */
function decideAiCount(p) {
  if (!p.alive) return 0;
  const areaLeft = MAX_PLAY - p.playArea.length;
  if (areaLeft <= 0) return 0;

  if (p.hoarder) {
    const handSize = p.hand.length;
    if (handSize >= 6) return Math.min(areaLeft, 3);
    if (handSize >= 4) {
      const r = Math.random();
      if (r < 0.5) return Math.min(areaLeft, 2);
      if (r < 0.8) return 1;
      return 0;
    }
    const r = Math.random();
    if (r < 0.7) return 0;
    return 1;
  }

  const r = Math.random();
  if (r < 0.3) return 0;
  if (r < 0.8) return 1;
  return Math.min(areaLeft, 2);
}

/* =========================================================
   执行队列
   ========================================================= */
function computeQueue() {
  const q = [];
  const maxLen = Math.max(0, ...state.players.map(p => p.playArea.length));
  for (let r = 0; r < maxLen; r++) {
    for (let pid = 0; pid < 4; pid++) {
      const it = state.players[pid].playArea[r];
      if (it) q.push({ ownerId: pid, card: it.card, uid: it.uid });
    }
  }
  return q;
}

function previewTargetId(ownerId, cardKey) {
  if (cardKey === 'attack') {
    const t = nextAlive(ownerId);
    return t ? t.id : null;
  }
  if (cardKey === 'prevAttack') {
    const t = prevAlive(ownerId);
    return t ? t.id : null;
  }
  return ownerId;
}

function isAttackCard(k) {
  return k === 'attack' || k === 'prevAttack';
}

/* =========================================================
   主循环
   ========================================================= */
async function nextRound() {
  if (state.phase === 'over') return;

  const think = getThinkTime();

  state.round++;
  state.currentExec = null;
  state.lastEffect = null;
  state.selectedCardIdx = null;
  state.phase = 'plan';
  state.timeLeft = think;
  state.timeLimit = think;

  state.players.forEach(p => {
    p.playArea.forEach(it => animatedUids.delete(it.uid));
    p.playArea = [];
  });

  for (const p of state.players) {
    if (!p.alive) continue;
    for (let k = 0; k < DRAW_PER_ROUND; k++) {
      if (p.hand.length >= MAX_HAND) break;   // 手牌封顶，攒满即停抽
      p.hand.push(randomCardKey());
    }
  }
  render();
  SFX.draw();
  SFX.roundStart();

  const ais = state.players.filter(p => !p.isHuman && p.alive);
  const myEpoch = epoch;
  ais.forEach((p, i) => {
    const count = decideAiCount(p);
    for (let k = 0; k < count; k++) {
      const baseDelay = 550 + i * 400 + k * 600 + Math.random() * 500;
      const maxDelay = Math.max(600, (think - 1.5) * 1000);
      const delay = Math.min(baseDelay, maxDelay);
      setTimeout(() => {
        /* epoch 不一致说明已经重开新局，这个回调必须作废 */
        if (myEpoch !== epoch) return;
        if (state.phase === 'plan' && p.alive) {
          aiInsert(p);
          render();
        }
      }, delay);
    }
  });

  startTimer(think);
}

function startTimer(sec, keepLimit) {
  clearInterval(timerId);
  if (!keepLimit) state.timeLimit = sec;
  state.timeLeft = sec;
  render();
  timerId = setInterval(() => {
    state.timeLeft--;
    renderCountdown();
    if (state.timeLeft > 0 && state.timeLeft <= 3) SFX.tick();
    if (state.timeLeft <= 0) {
      clearInterval(timerId);
      beginResolve();
    }
  }, 1000);
}

/* =========================================================
   出牌 / 收回
   ========================================================= */

/* 血量数值（bits[0] 是最低位） */
function hpOf(p) {
  return p.bits.reduce((s, b, i) => s + (b << i), 0);
}

/* AI 选牌优先级：残血先自愈，否则优先攻击，其次倒置，最后重设 */
function aiPickIndex(p) {
  const hand = p.hand;
  const find = k => hand.indexOf(k);

  if (hpOf(p) <= 3) {
    const r = find('reset');
    if (r >= 0) return r;
  }
  for (const key of ['attack', 'prevAttack', 'flip', 'reset']) {
    const i = find(key);
    if (i >= 0) return i;
  }
  return 0;
}

function aiInsert(p) {
  if (p.hand.length === 0) return;
  if (p.playArea.length >= MAX_PLAY) return;

  const hi = aiPickIndex(p);
  const card = p.hand.splice(hi, 1)[0];

  /* 攻击牌插到最前，让伤害更早结算；其余追加在末尾 */
  const front = isAttackCard(card);
  const pos = front ? 0 : p.playArea.length;
  p.playArea.splice(pos, 0, { card, uid: ++uidCounter });
  SFX.insert();
}

function humanInsert() {
  if (state.phase !== 'plan' || uiBlocked() || state.selectedCardIdx === null) return;
  const me = state.players[0];
  if (!me.alive) return;
  if (me.playArea.length >= MAX_PLAY) return;
  const card = me.hand.splice(state.selectedCardIdx, 1)[0];
  me.playArea.push({ card, uid: ++uidCounter });
  state.selectedCardIdx = null;
  SFX.insert();
  render();
}

function recallCard(uid) {
  if (state.phase !== 'plan' || uiBlocked()) return;
  const me = state.players[0];
  if (!me || !me.alive) return;
  const idx = me.playArea.findIndex(it => it.uid === uid);
  if (idx < 0) return;
  const item = me.playArea.splice(idx, 1)[0];
  me.hand.push(item.card);
  animatedUids.delete(item.uid);
  state.selectedCardIdx = null;
  SFX.recall();
  render();
}

function toggleSelect(idx) {
  if (state.phase !== 'plan' || uiBlocked()) return;
  const me = state.players[0];
  if (!me.alive || me.playArea.length >= MAX_PLAY) return;
  state.selectedCardIdx = (state.selectedCardIdx === idx) ? null : idx;
  SFX.select();
  render();
}

/* 调整出牌顺序：dir = -1 左移（更早结算），+1 右移 */
function movePlayItem(uid, dir) {
  if (state.phase !== 'plan' || uiBlocked()) return;
  const me = state.players[0];
  if (!me || !me.alive) return;
  const arr = me.playArea;
  const i = arr.findIndex(it => it.uid === uid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  SFX.select();
  render();
}

/* =========================================================
   新手说明：可随时展开，展开时暂停倒计时
   ========================================================= */
function openGuide() {
  if (guideOpen) return;
  guideReturnFocus = document.activeElement;
  /* 两个覆盖层互斥，同时开会互相遮挡 */
  logOpen = false;
  const lp = $('logPanel');
  if (lp) lp.classList.add('hidden');
  guideOpen = true;
  if (state.phase === 'plan') clearInterval(timerId);
  SFX.click();
  render();
  $('guideClose').focus();
}

function closeGuide() {
  /* 开局自动展示时 guideOpen 尚未置位，关闭也应记住用户选择。 */
  if (!guideOpen) {
    if (!guideDismissed && state.phase === 'idle') {
      guideDismissed = true;
      SFX.click();
      render();
    }
    return;
  }
  guideOpen = false;
  SFX.click();
  render();
  if (state.phase === 'plan' && state.timeLeft > 0) startTimer(state.timeLeft, true);
  if (guideReturnFocus && guideReturnFocus.isConnected) guideReturnFocus.focus();
  guideReturnFocus = null;
}

/* =========================================================
   结算倍速与音效开关
   ========================================================= */
function setSpeed(n) {
  speedFactor = n;
  SFX.click();
  render();
}

function toggleSound() {
  sfxOn = !sfxOn;
  localStorage.setItem('bw_sfx', sfxOn ? '1' : '0');
  SFX.resume();
  SFX.setMuted(!sfxOn);
  render();
}

/* =========================================================
   主题：代码终端（默认）/ 液态玻璃 / 经典牌桌
   ========================================================= */
const savedTheme = localStorage.getItem('bw_theme');
let theme = ['code', 'glass', 'classic'].includes(savedTheme) ? savedTheme : 'code';

function applyTheme(t) {
  theme = ['code', 'glass', 'classic'].includes(t) ? t : 'code';
  document.body.classList.toggle('code', theme === 'code');
  document.body.classList.toggle('glass', theme === 'glass');
  try { localStorage.setItem('bw_theme', theme); } catch (e) { /* 隐私模式下可能写不了 */ }
}

function toggleTheme() {
  const order = ['code', 'glass', 'classic'];
  applyTheme(order[(order.indexOf(theme) + 1) % order.length]);
  SFX.click();
  render();
}

/* =========================================================
   结算
   ========================================================= */
async function beginResolve() {
  if (state.phase !== 'plan') return;
  clearInterval(timerId);

  state.phase = 'resolve';
  state.selectedCardIdx = null;
  state.currentExec = null;
  state.lastEffect = null;
  state.previewQueue = computeQueue();
  render();
  await sleep(TIMING.beforeResolve);

  for (let i = 0; i < state.previewQueue.length; i++) {
    if (state.phase === 'over') return;
    const item = state.previewQueue[i];

    state.currentExec = {
      qIndex: i,
      uid: item.uid,
      ownerId: item.ownerId,
      card: item.card,
      targetId: previewTargetId(item.ownerId, item.card)
    };
    state.lastEffect = null;
    render();
    SFX.reveal();
    await sleep(TIMING.reveal);

    const hpBefore = state.players.map(p => hpOf(p));
    const info = applyCard(item.ownerId, item.card);
    const hpAfter = state.players.map(p => hpOf(p));
    logPlay(item, info, hpBefore, hpAfter);
    state.currentExec.targetId = info.targetId;
    state.lastEffect = info.effect;
    render();

    await sleep(TIMING.applyGap);
    playCardFx(item.ownerId, item.card, info);

    await sleep(TIMING.afterFx);

    if (checkGameOver()) return;
  }

  state.currentExec = null;
  state.lastEffect = null;
  state.players.forEach(p => {
    p.playArea.forEach(it => animatedUids.delete(it.uid));
    p.playArea = [];
  });
  render();
  await sleep(TIMING.beforeNextRound);

  if (state.phase === 'over') return;
  nextRound();
}

function playCardFx(ownerId, cardKey, result) {
  const fromPos = panelCenter(ownerId);

  if (isAttackCard(cardKey)) {
    const tid = result.targetId;
    if (tid != null) {
      const toPos = panelCenter(tid);
      if (fromPos && toPos) {
        if (cardKey === 'prevAttack') {
          FX.attackBeam(fromPos, toPos, {
            color: '#f97316', core: '#fb923c',
            arrowColor: '#ffedd5',
            sparkA: '#fdba74', sparkB: '#fca5a5'
          });
        } else {
          FX.attackBeam(fromPos, toPos);
        }
      }
      SFX.attack();
    } else {
      SFX.invalid();
    }
  }
  else if (cardKey === 'reset') {
    if (fromPos) FX.healPlus(fromPos);
    SFX.heal();
  }
  else if (cardKey === 'flip') {
    const up = (result.mood === 'heal');
    if (fromPos) FX.flipBurst(fromPos, up);
    if (up) SFX.flipUp(); else SFX.flipDown();
  }
}

function panelCenter(pid) {
  const panel = document.getElementById('panel-' + pid);
  const canvas = $('fxCanvas');
  if (!panel) return null;
  const pr = panel.getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  if (pr.width === 0) return null;
  return {
    x: pr.left - cr.left + pr.width / 2,
    y: pr.top - cr.top + pr.height / 2
  };
}

function applyCard(ownerId, cardKey) {
  const owner = state.players[ownerId];
  if (!owner || !owner.alive) {
    return { effect: '已被淘汰，卡牌无效', targetId: null, mood: 'neutral' };
  }

  let effect = '';
  let targetId = ownerId;
  let mood = 'neutral';

  if (cardKey === 'reset') {
    const before = bitsStr(owner);
    const i = owner.bits.indexOf(0);
    if (i >= 0) {
      owner.bits[i] = 1;
      effect = `${owner.name}：${before} → ${bitsStr(owner)}`;
      mood = 'heal';
      flashPlayer(owner, 'heal');
    } else {
      effect = `${owner.name} 没有 0 位，无变化（${before}）`;
    }
  }
  else if (cardKey === 'flip') {
    const before = bitsStr(owner);
    /* 只翻低两位：期望值中性，避免翻到高位一次掉 8 的负期望 */
    const i = Math.floor(Math.random() * 2);
    owner.bits[i] = owner.bits[i] ? 0 : 1;
    mood = owner.bits[i] ? 'heal' : 'hurt';
    effect = `${owner.name} 翻转低位：${before} → ${bitsStr(owner)}`;
    flashPlayer(owner, mood);
  }
  else if (isAttackCard(cardKey)) {
    const target = (cardKey === 'attack') ? nextAlive(ownerId) : prevAlive(ownerId);
    if (target) {
      targetId = target.id;
      const tb = bitsStr(target);
      const i = target.bits.indexOf(1);
      if (i >= 0) {
        target.bits[i] = 0;
        const arrow = (cardKey === 'attack') ? '⚔️' : '🗡️';
        effect = `${owner.name} ${arrow} ${target.name}：${tb} → ${bitsStr(target)}`;
        mood = 'hurt';
        flashPlayer(target, 'hurt');
        SFX.hurt();
      } else {
        effect = `${target.name} 没有 1 位，攻击无效`;
      }
    } else {
      targetId = null;
      effect = '没有可攻击的目标';
    }
  }

  checkDeaths();
  return { effect, targetId, mood };
}

function nextAlive(id) {
  for (let k = 1; k <= 4; k++) {
    const p = state.players[(id + k) % 4];
    if (p.alive) return p;
  }
  return null;
}

function prevAlive(id) {
  for (let k = 1; k <= 3; k++) {
    const p = state.players[(id - k + 4) % 4];
    if (p.alive) return p;
  }
  return null;
}

/* =========================================================
   对局记录与历史战绩
   ========================================================= */
function logPlay(item, info, before, after) {
  const t = CARD_TYPES[item.card];
  const owner = state.players[item.ownerId];
  const target = (info.targetId != null) ? state.players[info.targetId] : null;
  const attack = isAttackCard(item.card);

  state.log.push({
    round: state.round,
    kind: attack ? 'attack' : 'self',
    emoji: t.emoji,
    icon: t.icon,
    label: t.name,
    ownerEmoji: owner ? owner.emoji : '',
    ownerIcon: owner ? owner.icon : '',
    ownerName: owner ? owner.name : '',
    targetEmoji: target ? target.emoji : '',
    targetIcon: target ? target.icon : '',
    targetName: target ? target.name : '',
    effect: info.effect,
    delta: after.map((v, i) => v - before[i])
  });

  /* 统计只认玩家本人的战绩 */
  if (item.ownerId === 0) {
    state.stat.played++;
    if (attack && target && target.id !== 0) {
      state.stat.dealt += Math.max(0, before[target.id] - after[target.id]);
    }
    const kills = after.filter((v, i) => v === 0 && before[i] > 0 && i !== 0).length;
    state.stat.kills += kills;
  }
  state.stat.taken += Math.max(0, before[0] - after[0]);
}

function saveRecord(win) {
  const rec = {
    ts: Date.now(),
    win,
    rounds: state.round,
    played: state.stat.played,
    dealt: state.stat.dealt,
    taken: state.stat.taken,
    kills: state.stat.kills,
    players: state.players.map(p => ({
      name: p.name, emoji: p.emoji, icon: p.icon, alive: p.alive, final: bitsStr(p), isHuman: p.isHuman
    })),
    log: state.log.slice()
  };

  let list = loadRecords();
  list.unshift(rec);
  if (list.length > RECORD_LIMIT) list.length = RECORD_LIMIT;
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(list));
  } catch (e) {
    /* 本地存储写满时静默放弃，不影响游戏 */
  }
}

function loadRecords() {
  try {
    return JSON.parse(localStorage.getItem(RECORD_KEY)) || [];
  } catch (e) {
    return [];
  }
}

/* =========================================================
   记录面板：本局 / 战绩 两个页签
   ========================================================= */
let logTab = 'current';
let logRecIdx = -1;

function openLog(tab) {
  if (tab) logTab = tab;
  logReturnFocus = document.activeElement;
  /* 与规则说明互斥 */
  guideOpen = false;
  const gp = $('guide');
  if (gp) gp.classList.add('hidden');
  logOpen = true;
  if (state.phase === 'plan') clearInterval(timerId);
  SFX.click();
  renderLog();
  render();
  $('logClose').focus();
}

function closeLog() {
  if (!logOpen) return;
  logOpen = false;
  $('logPanel').classList.add('hidden');
  SFX.click();
  render();
  if (state.phase === 'plan' && state.timeLeft > 0) startTimer(state.timeLeft, true);
  if (logReturnFocus && logReturnFocus.isConnected) logReturnFocus.focus();
  logReturnFocus = null;
}

function fmtTime(ts) {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* 把一局的日志渲染成按回合分组的行 */
function logRowsHtml(log) {
  if (!log || !log.length) {
    return '<div class="log-empty">这一局还没有结算记录</div>';
  }
  const out = [];
  let lastRound = -1;
  for (const e of log) {
    if (e.round !== lastRound) {
      lastRound = e.round;
      out.push(`<div class="log-round">第 ${e.round} 回合</div>`);
    }
    if (e.kind === 'death') {
      out.push(`<div class="log-row death">
        <span class="log-emoji">${themedGlyph('death', '💀')}</span>
        <span class="log-main">${e.effect}</span>
      </div>`);
      continue;
    }
    const ownerIcon = e.ownerIcon || (e.ownerName === '你' ? 'user' : 'bot');
    const targetIcon = e.targetIcon || (e.targetName === '你' ? 'user' : 'bot');
    const who = `${themedGlyph(ownerIcon, e.ownerEmoji || '')} ${e.ownerName}`;
    const to = e.targetName ? `<span class="log-arrow">➜</span><span class="log-who">${themedGlyph(targetIcon, e.targetEmoji || '')} ${e.targetName}</span>` : '';
    const effect = isCodeTheme() ? String(e.effect).replace('⚔️', '→').replace('🗡️', '↩') : e.effect;
    out.push(`<div class="log-row ${e.kind}">
      <span class="log-emoji">${themedGlyph(e.icon || 'code', e.emoji || '')}</span>
      <span class="log-who">${who}</span>
      ${to}
      <span class="log-eff">${effect}</span>
    </div>`);
  }
  return out.join('');
}

function renderLog() {
  const panel = $('logPanel');
  if (!panel) return;
  panel.classList.remove('hidden');

  panel.querySelectorAll('.log-tab').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.tab === logTab);
  });

  const body = $('logBody');

  if (logTab === 'current') {
    const head = state.log.length
      ? `<div class="log-sum">出牌 ${state.stat.played} · 输出 ${state.stat.dealt} · 承伤 ${state.stat.taken} · 击杀 ${state.stat.kills}</div>`
      : '';
    body.innerHTML = head + logRowsHtml(state.log);
    return;
  }

  const list = loadRecords();
  if (!list.length) {
    body.innerHTML = '<div class="log-empty">还没有打完的对局。打完一局后，这里会留下战绩。</div>';
    return;
  }

  const items = list.map((r, i) => {
    const flag = r.win
      ? `<span class="rec-flag win">${themedGlyph('victory', '🏆')} 胜利</span>`
      : `<span class="rec-flag lose">${themedGlyph('death', '💀')} 淘汰</span>`;
    const players = r.players
      .map(p => `<span class="rec-p ${p.alive ? 'alive' : 'dead'}">${themedGlyph(p.icon || (p.isHuman ? 'user' : 'bot'), p.emoji)} ${p.final}</span>`)
      .join('');
    const open = i === logRecIdx;
    return `<div class="rec-item ${r.win ? 'win' : 'lose'}">
      <div class="rec-head" data-idx="${i}" role="button" tabindex="0" aria-expanded="${open}">
        ${flag}
        <span class="rec-rounds">第 ${r.rounds} 回合</span>
        <span class="rec-date">${fmtTime(r.ts)}</span>
      </div>
      <div class="rec-stat">出牌 ${r.played} · 输出 ${r.dealt} · 承伤 ${r.taken} · 击杀 ${r.kills}</div>
      <div class="rec-players">${players}</div>
      ${open ? `<div class="rec-detail">${logRowsHtml(r.log)}</div>` : ''}
    </div>`;
  }).join('');

  body.innerHTML = items;

  body.querySelectorAll('.rec-head').forEach(el => {
    const activate = () => {
      const i = +el.dataset.idx;
      logRecIdx = (logRecIdx === i) ? -1 : i;
      SFX.click();
      renderLog();
      body.querySelector(`.rec-head[data-idx="${i}"]`)?.focus();
    };
    el.onclick = activate;
    el.onkeydown = event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activate();
    };
  });
}

function checkDeaths() {
  for (const p of state.players) {
    if (p.alive && p.bits.every(b => b === 0)) {
      p.alive = false;
      state.log.push({
        round: state.round,
        kind: 'death',
        effect: `${p.name} 血量归零，被淘汰`
      });
      setTimeout(() => SFX.death(), 120);
    }
  }
}

function checkGameOver() {
  const me = state.players[0];
  const alive = state.players.filter(p => p.alive);

  if (!me.alive || alive.length <= 1) {
    state.phase = 'over';
    clearInterval(timerId);
    render();
    const win = me.alive && alive.length === 1;
    saveRecord(win);
    showOverlay(win);
    setTimeout(() => win ? SFX.win() : SFX.lose(), 260);
    return true;
  }
  return false;
}

function showOverlay(isWin) {
  const ov = $('overlay');
  ov.classList.remove('hidden');
  ov.classList.toggle('is-win', isWin);
  ov.classList.toggle('is-lose', !isWin);
  ov.querySelector('.overlay-emoji').innerHTML = themedGlyph(isWin ? 'victory' : 'death', isWin ? '🏆' : '💀');
  ov.querySelector('.overlay-title').textContent = isWin ? '你赢了！' : '你被淘汰了';
  ov.querySelector('.overlay-sub').textContent =
    isWin ? `坚持了 ${state.round} 个回合，最后的比特战士！`
          : `你在第 ${state.round} 回合倒下了……`;

  const st = $('overlayStat');
  if (st) {
    const s = state.stat;
    st.innerHTML = `出牌 <b>${s.played}</b> · 输出 <b>${s.dealt}</b> · 承伤 <b>${s.taken}</b> · 击杀 <b>${s.kills}</b>`;
  }
}

function flashPlayer(p, type) {
  p.flash = type;
  setTimeout(() => { p.flash = null; render(); }, 620);
}

/* =========================================================
   渲染
   ========================================================= */
function render() {
  state.previewQueue = computeQueue();
  renderSeats();
  renderHand();
  renderCountdown();
  renderResolvePanel();
  renderGuide();
  updatePhaseText();

  $('roundNum').textContent = state.round;
  $('aliveNum').textContent = state.players.filter(p => p.alive).length;

  const busy = (state.phase === 'plan' || state.phase === 'resolve');
  $('startBtn').disabled = busy;
  $('skipBtn').disabled = (state.phase !== 'plan' || uiBlocked());
  $('timeSelect').disabled = busy;

  /* 结算中才显示加速按钮，按当前倍速显示反向操作 */
  const sp = $('speedBtn');
  if (sp) {
    sp.hidden = (state.phase !== 'resolve');
    sp.innerHTML = `${themedGlyph('speed', '⏩')} ${speedFactor > 1 ? '常速' : '加速'}`;
    sp.setAttribute('aria-label', speedFactor > 1 ? '切换为常速结算' : '切换为三倍速结算');
  }

  const snd = $('soundBtn');
  if (snd) {
    snd.innerHTML = themedGlyph(sfxOn ? 'sound' : 'mute', sfxOn ? '🔊' : '🔇');
    snd.title = sfxOn ? '关闭音效' : '开启音效';
    snd.setAttribute('aria-label', snd.title);
    snd.setAttribute('aria-pressed', String(sfxOn));
  }

  const hb = $('helpBtn');
  if (hb) hb.disabled = uiBlocked() || state.phase === 'resolve';

  const lb = $('logBtn');
  if (lb) lb.disabled = logOpen;

  const tb = $('themeBtn');
  if (tb) {
    const names = { code: '代码终端', glass: '液态玻璃', classic: '经典牌桌' };
    const next = { code: 'glass', glass: 'classic', classic: 'code' };
    tb.innerHTML = theme === 'code' ? pwIcon('theme') : (theme === 'glass' ? '🫧' : '🎴');
    tb.title = `当前：${names[theme]}，点此切到${names[next[theme]]}`;
    tb.setAttribute('aria-label', tb.title);
  }

  const command = $('compileCommand');
  if (command) {
    const commands = { idle: 'deck.init()', plan: 'deck.compile()', resolve: 'queue.execute()', over: 'process.exit()' };
    command.textContent = commands[state.phase] || 'deck.compile()';
  }

  /* 结算页也随主题切换即时换图标，不重新开局、不写战绩。 */
  if (state.phase === 'over') {
    const me = state.players[0];
    showOverlay(me.alive && state.players.filter(p => p.alive).length === 1);
  }
}

/* 新手说明：开局前自动显示；之后靠「? 规则」按钮随时唤出 */
function renderGuide() {
  const show = guideOpen || (!guideDismissed && state.phase === 'idle');
  $('guide').classList.toggle('hidden', !show);
}

function renderCountdown() {
  const el = $('countdown');
  if (state.phase !== 'plan') { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');

  const t = Math.max(0, state.timeLeft);
  const pct = state.timeLimit > 0 ? (t / state.timeLimit) * 100 : 0;
  el.style.setProperty('--p', Math.max(0, Math.min(100, pct)));
  el.classList.toggle('warn', t <= Math.ceil(state.timeLimit * 0.5) && t > Math.ceil(state.timeLimit * 0.3));
  el.classList.toggle('danger', t <= Math.ceil(state.timeLimit * 0.3));
  $('cdNum').textContent = t;
}

function renderResolvePanel() {
  const el = $('resolvePanel');
  const show = (state.phase === 'resolve' && state.currentExec);
  el.classList.toggle('hidden', !show);
  if (!show) return;

  const t = CARD_TYPES[state.currentExec.card];
  const owner = state.players[state.currentExec.ownerId];
  const tid = state.currentExec.targetId;
  const target = (tid != null) ? state.players[tid] : null;
  const isSelf = target && target.id === owner.id;

  $('rpEmoji').innerHTML = themedGlyph(t.icon, t.emoji);
  $('rpName').textContent = t.name;
  $('rpBase').textContent = t.desc;
  $('rpFrom').innerHTML = `${themedGlyph(owner.icon, owner.emoji)} ${owner.name}`;
  $('rpArrow').textContent = isSelf ? '⟳' : '➜';
  $('rpTo').innerHTML = target
    ? (isSelf ? `${themedGlyph(owner.icon, owner.emoji)} 自身` : `${themedGlyph(target.icon, target.emoji)} ${target.name}`)
    : '无目标';
  $('rpEffect').textContent = state.lastEffect || '……';
}

function renderSeats() {
  const map = { seatBottom: 0, seatLeft: 1, seatTop: 2, seatRight: 3 };
  for (const [elId, pid] of Object.entries(map)) {
    const el = $(elId);
    el.innerHTML = '';
    el.appendChild(buildSeat(pid));
  }
  FX.resize();
}

function buildSeat(pid) {
  const p = state.players[pid];
  const inner = document.createElement('div');
  inner.className = 'seat-inner';

  const panel = makePlayerPanel(p);
  const area = makePlayArea(p);

  if (pid === 0) {
    inner.appendChild(area);
    inner.appendChild(panel);
  } else {
    inner.appendChild(panel);
    inner.appendChild(area);
  }
  return inner;
}

function makePlayerPanel(p) {
  const d = document.createElement('div');
  d.className = 'player-panel';
  d.id = 'panel-' + p.id;

  if (!p.alive) d.classList.add('dead');
  if (p.flash === 'hurt') d.classList.add('flash-hurt');
  if (p.flash === 'heal') d.classList.add('flash-heal');
  if (p.hoarder && p.alive) d.classList.add('hoarder');

  const ce = state.currentExec;
  if (state.phase === 'resolve' && ce) {
    if (p.id === ce.ownerId) {
      d.classList.add(isAttackCard(ce.card) ? 'attacker' : 'casting');
    }
    if (isAttackCard(ce.card) && ce.targetId === p.id && p.id !== ce.ownerId) {
      d.classList.add('targeted');
    }
  }
  if (state.phase === 'plan' && p.isHuman && p.alive) d.classList.add('active');

  const displayBits = [...p.bits].reverse();
  const bitsHtml = displayBits
    .map(b => `<span class="bit ${b ? 'on' : 'off'}">${b}</span>`)
    .join('');

  const full = p.playArea.length >= MAX_PLAY;
  const hoardTag = (p.hoarder && p.alive)
    ? `<span class="hoard-tag">${themedGlyph('hoard', '💤')} 蓄牌</span>`
    : '';

  d.innerHTML = `
    <div class="avatar">${themedGlyph(p.icon, p.emoji)}</div>
    <div class="pname">${p.name}${p.alive ? '' : ` ${themedGlyph('death', '💀')}`}${hoardTag}</div>
    <div class="bits">${bitsHtml}</div>
    <div class="handcount">${themedGlyph('deck', '🃏')} 手牌 ${p.hand.length}/${MAX_HAND} · 已出 <span class="${full ? 'full' : ''}">${p.playArea.length}/${MAX_PLAY}</span></div>
  `;
  return d;
}

function makePlayArea(p) {
  const el = document.createElement('div');
  el.className = 'play-area';

  p.playArea.forEach((item, idx) => {
    const qi = state.previewQueue.findIndex(q => q.uid === item.uid);
    const order = qi >= 0 ? qi + 1 : '';
    const isCur = state.currentExec && state.currentExec.uid === item.uid;
    const isDone = state.currentExec && qi >= 0 && qi < state.currentExec.qIndex;
    const t = CARD_TYPES[item.card];

    const d = document.createElement('div');
    d.className = 'mini-card';
    d.dataset.cardType = item.card;
    d.style.background = t.bg;

    if (!animatedUids.has(item.uid)) {
      d.classList.add('card-enter');
      animatedUids.add(item.uid);
    }

    if (isCur) d.classList.add('active');
    if (isDone) d.classList.add('used');

    const canRecall = p.isHuman && state.phase === 'plan' && p.alive && !uiBlocked();
    if (canRecall) {
      d.classList.add('recallable');
      d.title = `${t.name}：${t.desc}（点击收回手牌）`;
      d.onclick = () => recallCard(item.uid);
    } else {
      d.title = `${t.name}：${t.desc}`;
    }

    d.innerHTML = `
      <span class="mini-index">${order}</span>
      <span class="mini-emoji">${themedGlyph(t.icon, t.emoji)}</span>
    `;
    if (canRecall) makeActivatable(d, `${t.name}，点击或按回车收回手牌`);

    /* 左右移动按钮：调整结算顺序，位置决定谁先出手 */
    if (canRecall) {
      if (idx > 0) {
        const b = document.createElement('span');
        b.className = 'mini-move mv-left';
        b.innerHTML = themedGlyph('left', '◀');
        b.title = '提前一位结算';
        b.onclick = e => { e.stopPropagation(); movePlayItem(item.uid, -1); };
        makeActivatable(b, '提前一位结算');
        d.appendChild(b);
      }
      if (idx < p.playArea.length - 1) {
        const b = document.createElement('span');
        b.className = 'mini-move mv-right';
        b.innerHTML = themedGlyph('right', '▶');
        b.title = '延后一位结算';
        b.onclick = e => { e.stopPropagation(); movePlayItem(item.uid, 1); };
        makeActivatable(b, '延后一位结算');
        d.appendChild(b);
      }
    }

    el.appendChild(d);
  });

  if (p.isHuman && state.phase === 'plan' && p.alive && !uiBlocked()) {
    if (p.playArea.length >= MAX_PLAY) {
      const f = document.createElement('div');
      f.className = 'mini-slot-full';
      f.textContent = '已满';
      el.appendChild(f);
    } else {
      const s = document.createElement('div');
      s.className = 'mini-slot';
      s.innerHTML = themedGlyph('plus', '+');
      s.title = '把选中的手牌插入出牌区';
      s.setAttribute('aria-disabled', String(state.selectedCardIdx === null));
      s.onclick = () => humanInsert();
      makeActivatable(s, '把选中的手牌插入出牌区');
      el.appendChild(s);
    }
  }

  return el;
}

function renderHand() {
  const el = $('hand');
  el.innerHTML = '';
  const me = state.players[0];
  if (!me) return;

  if (!me.alive) {
    el.innerHTML = `<div class="empty-hint">你已被淘汰 ${themedGlyph('death', '💀')}</div>`;
    return;
  }
  if (state.phase === 'over') {
    el.innerHTML = `<div class="empty-hint">${themedGlyph('check', '✓')} 本局进程已结束</div>`;
    return;
  }
  if (me.hand.length === 0) {
    el.innerHTML = '<div class="empty-hint">手牌已空，等下一回合发牌…</div>';
    return;
  }

  const areaFull = me.playArea.length >= MAX_PLAY;
  const fullHp = me.bits.every(b => b === 1);

  me.hand.forEach((cardKey, idx) => {
    const t = CARD_TYPES[cardKey];
    const d = document.createElement('div');
    d.className = 'card';
    d.dataset.cardType = cardKey;
    d.style.background = t.bg;
    if (state.selectedCardIdx === idx) d.classList.add('selected');
    if (areaFull) d.classList.add('disabled');
    /* 满血时重设卡必然无效，提前标出来，避免玩家白出一张 */
    if (fullHp && cardKey === 'reset') {
      d.classList.add('no-effect');
      d.title = '满血时没有 0 位，这张牌此时无效';
    }
    d.innerHTML = `
      <div class="card-topline code-only"><span>${t.tag}</span><span>{${String(idx + 1).padStart(2, '0')}}</span></div>
      <div class="card-emoji">${themedGlyph(t.icon, t.emoji)}</div>
      <div class="card-name">${t.name}</div>
      <code class="card-code code-only">${t.code}</code>
      <div class="card-desc">${t.desc}</div>
    `;
    d.setAttribute('aria-pressed', String(state.selectedCardIdx === idx));
    d.setAttribute('aria-disabled', String(areaFull));
    d.onclick = () => toggleSelect(idx);
    makeActivatable(d, `${t.name}：${t.desc}`);
    el.appendChild(d);
  });
}

function updatePhaseText() {
  const el = $('phaseText');
  /* 窄屏用短文案：长句在手机上会把 HUD 撑成三行，白吃掉一截牌桌高度 */
  const narrow = window.innerWidth <= 720;
  const code = isCodeTheme();
  if (uiBlocked()) {
    if (code) el.textContent = guideOpen ? 'README / 规则说明 · 已暂停' : 'LOG / 对局记录 · 已暂停';
    else el.textContent = guideOpen ? '📖 规则说明（倒计时已暂停）' : '📜 对局记录（倒计时已暂停）';
    return;
  }
  switch (state.phase) {
    case 'idle':    el.textContent = code ? 'READY / 点击「开始游戏」' : '点击「开始游戏」'; break;
    case 'plan':    el.textContent = code
                      ? (narrow ? 'PLAN / 规划阶段' : 'PLAN / 规划阶段 — 插入卡牌，◀ ▶ 调顺序')
                      : (narrow ? '⏳ 规划阶段' : '⏳ 规划阶段 — 插入卡牌（点已插入的牌可收回，◀ ▶ 调顺序）'); break;
    case 'resolve': el.textContent = code ? 'RUN / 结算中…' : '⚡ 结算中…'; break;
    case 'over':    el.textContent = code ? 'EXIT / 游戏结束' : '🏁 游戏结束'; break;
  }
}

/* =========================================================
   事件绑定
   ========================================================= */
$('startBtn').onclick = () => {
  if (state.phase === 'plan' || state.phase === 'resolve') return;
  SFX.resume();
  SFX.setMuted(!sfxOn);
  guideDismissed = true;          // 关闭新手说明，之后不再自动弹出
  $('overlay').classList.add('hidden');
  initGame();
  render();
  nextRound();
};

$('restartBtn').onclick = () => {
  SFX.resume();
  SFX.setMuted(!sfxOn);
  guideDismissed = true;          // 再来一局也不再自动弹出说明
  $('overlay').classList.add('hidden');
  initGame();
  render();
  nextRound();
};

$('skipBtn').onclick = () => {
  if (state.phase !== 'plan' || uiBlocked()) return;
  SFX.click();
  clearInterval(timerId);
  beginResolve();
};

/* 新手说明的打开 / 关闭（说明层上有「开始游戏」和右上角关闭两种入口） */
$('helpBtn').onclick = () => openGuide();
$('guideClose').onclick = () => closeGuide();
$('speedBtn').onclick = () => setSpeed(speedFactor > 1 ? 1 : 3);
$('soundBtn').onclick = () => toggleSound();
$('themeBtn').onclick = () => toggleTheme();

/* 对局记录 */
$('logBtn').onclick = () => openLog('current');
$('logClose').onclick = () => closeLog();
$('overlayLogBtn').onclick = () => openLog('history');
document.querySelectorAll('.log-tab').forEach(btn => {
  btn.onclick = () => {
    logTab = btn.dataset.tab;
    logRecIdx = -1;
    SFX.click();
    renderLog();
  };
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (logOpen) closeLog();
  else if (guideOpen) closeGuide();
});

window.addEventListener('load', () => FX.resize());
window.addEventListener('resize', () => updatePhaseText());

/* =========================================================
   启动
   ========================================================= */
initGame();
applyTheme(theme);
render();
setTimeout(() => FX.resize(), 60);
