/*
 * Canvas 粒子特效引擎：攻击光束、回血 + 号、比特翻转爆发。
 * 移植自参考样品 byte_card.html 的 FX 模块，独立于 React，驱动只负责给出座位坐标。
 */
export function createFxEngine(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let items = [];
  let running = false;
  let destroyed = false;
  let rafId = 0;

  function resize() {
    if (destroyed) return;
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureLoop() {
    if (running || destroyed) return;
    if (W === 0 || H === 0) resize();
    running = true;
    rafId = requestAnimationFrame(tick);
  }

  function tick(ts) {
    if (destroyed) return;
    ctx.clearRect(0, 0, W, H);
    items = items.filter(it => ts - it.born < it.life);
    for (const it of items) draw(it, ts);
    if (items.length) {
      rafId = requestAnimationFrame(tick);
    } else {
      running = false;
    }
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
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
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
    const color = opts.color || '#ef4444';
    const core = opts.core || '#fbbf24';
    const arrowC = opts.arrowColor || '#fde047';
    const sparkA = opts.sparkA || '#fbbf24';
    const sparkB = opts.sparkB || '#f87171';

    items.push({
      kind: 'beam',
      from,
      to,
      arrow: true,
      color,
      core,
      arrowColor: arrowC,
      born: now,
      life: 760,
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
        life: 520 + Math.random() * 320,
      });
    }
    items.push({ kind: 'ring', x: to.x, y: to.y, r0: 10, r1: 74, color, born: now + 260, life: 520 });
    items.push({ kind: 'ring', x: to.x, y: to.y, r0: 6, r1: 44, color: core, born: now + 340, life: 420 });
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
        life: 950 + Math.random() * 320,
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
        life: 620 + Math.random() * 280,
      });
    }
    items.push({
      kind: 'ring',
      x: pos.x,
      y: pos.y,
      r0: 8,
      r1: 58,
      color: up ? '#22c55e' : '#ef4444',
      born: now,
      life: 520,
    });
    ensureLoop();
  }

  function destroy() {
    destroyed = true;
    running = false;
    items = [];
    cancelAnimationFrame(rafId);
    if (ctx) ctx.clearRect(0, 0, W, H);
  }

  window.addEventListener('resize', resize);
  let observer = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(resize);
    observer.observe(canvas);
  }
  resize();

  return {
    resize,
    attackBeam,
    healPlus,
    flipBurst,
    destroy() {
      window.removeEventListener('resize', resize);
      if (observer) observer.disconnect();
      destroy();
    },
  };
}
