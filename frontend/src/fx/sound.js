/*
 * WebAudio 合成音效，移植自参考样品 byte_card.html 的 SFX 模块。
 * 不依赖音频文件；首次播放需在用户点击手势内调用 resume() 解锁 AudioContext。
 */
export const SFX = (() => {
  let ctx = null;
  let master = null;
  let muted = false;

  /* 静音开关：只拦声音输出，不拦 AudioContext 初始化（取消静音后无需再次手势解锁） */
  function setMuted(value) {
    muted = Boolean(value);
  }

  function isMuted() {
    return muted;
  }

  function init() {
    if (ctx) return;
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.28;
    master.connect(ctx.destination);
  }

  function resume() {
    init();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  function tone({ freq = 440, dur = 0.15, type = 'sine', vol = 0.4, when = 0, slideTo = null, attack = 0.008 }) {
    if (!ctx || muted) return;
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
    if (!ctx || muted) return;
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
    setMuted,
    isMuted,
    click() {
      init();
      tone({ freq: 900, dur: 0.04, type: 'square', vol: 0.12 });
    },
    select() {
      init();
      tone({ freq: 700, dur: 0.06, type: 'triangle', vol: 0.22 });
    },
    insert() {
      init();
      tone({ freq: 700, dur: 0.09, type: 'square', vol: 0.2 });
      tone({ freq: 1050, dur: 0.09, type: 'square', vol: 0.14, when: 0.045 });
    },
    recall() {
      init();
      tone({ freq: 620, dur: 0.1, type: 'triangle', vol: 0.22, slideTo: 340 });
    },
    draw() {
      init();
      [660, 830, 1000].forEach((f, i) => tone({ freq: f, dur: 0.1, type: 'sine', vol: 0.16, when: i * 0.07 }));
    },
    roundStart() {
      init();
      tone({ freq: 523, dur: 0.1, type: 'sine', vol: 0.2 });
      tone({ freq: 659, dur: 0.16, type: 'sine', vol: 0.2, when: 0.1 });
    },
    tick() {
      init();
      tone({ freq: 1150, dur: 0.045, type: 'square', vol: 0.1 });
    },
    reveal() {
      init();
      tone({ freq: 880, dur: 0.14, type: 'triangle', vol: 0.26 });
      tone({ freq: 1320, dur: 0.12, type: 'sine', vol: 0.13, when: 0.05 });
    },
    attack() {
      init();
      noise({ dur: 0.24, vol: 0.5, filterFreq: 2800, sweepTo: 200 });
      tone({ freq: 200, dur: 0.34, type: 'sawtooth', vol: 0.34, slideTo: 55 });
      tone({ freq: 1300, dur: 0.1, type: 'square', vol: 0.1 });
    },
    heal() {
      init();
      [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.16, type: 'sine', vol: 0.2, when: i * 0.06 }));
    },
    flipUp() {
      init();
      tone({ freq: 420, dur: 0.18, type: 'triangle', vol: 0.24, slideTo: 920 });
    },
    flipDown() {
      init();
      tone({ freq: 920, dur: 0.18, type: 'triangle', vol: 0.24, slideTo: 420 });
    },
    hurt() {
      init();
      tone({ freq: 130, dur: 0.24, type: 'sawtooth', vol: 0.3, slideTo: 60 });
    },
    death() {
      init();
      [420, 320, 240, 160].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'sine', vol: 0.24, when: i * 0.13 }));
    },
    invalid() {
      init();
      tone({ freq: 260, dur: 0.14, type: 'square', vol: 0.16, slideTo: 200 });
    },
    win() {
      init();
      [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'sine', vol: 0.24, when: i * 0.11 }));
    },
    lose() {
      init();
      [523, 392, 311, 233].forEach((f, i) => tone({ freq: f, dur: 0.26, type: 'triangle', vol: 0.24, when: i * 0.14 }));
    },
  };
})();
