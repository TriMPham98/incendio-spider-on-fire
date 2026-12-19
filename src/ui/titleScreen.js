// Dynamic animated title screen controller for Incendio.
// Drives atmospheric fire/ember canvases, subtle burning-silk web glints,
// pointer-reactive 3D tilt/parallax, and the fiery ignition transition into gameplay.

const EMBER_PALETTE = [
  { core: '255, 244, 214', glow: '255, 166, 48' },  // hot amber-white
  { core: '255, 210, 120', glow: '255, 98, 18' },   // bright ember orange
  { core: '255, 148, 84',  glow: '212, 59, 79' },   // crimson-orange (matches logo halftone)
  { core: '240, 86, 98',   glow: '180, 26, 44' },   // deep crimson coal
];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

const HINT_READY = 'Press Enter to play';

export function initTitleScreen({ titleScreen, onEnter, isBlocked, isReady } = {}) {
  if (!titleScreen) return { destroy() {}, setProgress() {}, notifyReady() {}, beginFade() {} };

  const bgCanvas = titleScreen.querySelector('#title-fx-bg');
  const fgCanvas = titleScreen.querySelector('#title-fx-fg');
  const artStack = titleScreen.querySelector('#title-art-stack');
  const enterBtn = titleScreen.querySelector('#title-enter-btn');
  const hintEl = titleScreen.querySelector('.title-hint');

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const bgCtx = bgCanvas?.getContext('2d', { alpha: true });
  const fgCtx = fgCanvas?.getContext('2d', { alpha: true });

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Focal coordinates anchored to the live rendered logo box
  const focus = {
    cx: width * 0.5,
    cy: height * 0.44,
    heartY: height * 0.36,   // XVIII crimson shield center
    emblemY: height * 0.54,  // small hex-web emblem
    wordY: height * 0.66,    // INCENDIO wordmark
    artW: Math.min(width * 0.86, 520),
    artH: Math.min(height * 0.74, 720),
  };

  function measureFocus() {
    if (!artStack) return;
    const r = artStack.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      focus.cx = r.left + r.width * 0.5;
      focus.cy = r.top + r.height * 0.5;
      focus.heartY = r.top + r.height * 0.41;
      focus.emblemY = r.top + r.height * 0.67;
      focus.wordY = r.top + r.height * 0.83;
      focus.artW = r.width;
      focus.artH = r.height;
    }
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [bgCanvas, fgCanvas]) {
      if (!c) continue;
      c.width = Math.max(1, Math.floor(width * dpr));
      c.height = Math.max(1, Math.floor(height * dpr));
      c.style.width = `${width}px`;
      c.style.height = `${height}px`;
    }
    measureFocus();
  }

  // ------------------------------------------------------------------ particles
  const bgEmbers = [];
  const fgEmbers = [];
  const burstSparks = [];
  const smokeWisps = [];
  const webPulses = [];

  function spawnEmber(foreground, randomY = false) {
    const z = foreground ? rand(1.1, 1.7) : rand(0.35, 1.05);
    const palette = EMBER_PALETTE[Math.floor(Math.random() * EMBER_PALETTE.length)];
    // Distribute across viewport while enriching the central thermal plume around the logo
    const centerBias = Math.random() < 0.62;
    const x = centerBias
      ? focus.cx + rand(-focus.artW * 0.95, focus.artW * 0.95)
      : rand(-40, width + 40);
    const y = randomY ? rand(-20, height + 30) : height + rand(10, 90);

    const maxLife = rand(4.5, 11.0) / Math.sqrt(z);

    return {
      x,
      y,
      vx: rand(-16, 16) * z,
      vy: -rand(32, 96) * z,
      z,
      size: foreground ? rand(2.0, 4.0) * z : rand(1.2, 3.0) * z,
      life: randomY ? rand(0.12, 0.88) * maxLife : 0,
      maxLife,
      phase: rand(0, Math.PI * 2),
      freq: rand(0.9, 2.6),
      flickerSpeed: rand(5, 13),
      alpha: foreground ? rand(0.68, 1.0) : rand(0.48, 0.95),
      palette,
    };
  }

  function spawnSmoke(randomY = false) {
    const maxLife = rand(10, 18);
    return {
      x: focus.cx + rand(-focus.artW * 1.1, focus.artW * 1.1),
      y: randomY ? rand(height * 0.12, height * 1.08) : height + rand(40, 180),
      vx: rand(-10, 10),
      vy: -rand(16, 36),
      radius: rand(140, 320),
      alpha: rand(0.035, 0.075),
      hue: Math.random() < 0.55 ? '212, 42, 56' : '245, 92, 18',
      phase: rand(0, Math.PI * 2),
      life: randomY ? rand(0.15, 0.85) * maxLife : 0,
      maxLife,
    };
  }

  function initParticles() {
    bgEmbers.length = 0;
    fgEmbers.length = 0;
    smokeWisps.length = 0;
    webPulses.length = 0;

    const areaScale = Math.min(1.3, Math.max(0.7, (width * height) / (1440 * 900)));
    const bgCount = Math.round(135 * areaScale);
    const fgCount = Math.round(28 * areaScale);

    for (let i = 0; i < bgCount; i++) bgEmbers.push(spawnEmber(false, true));
    for (let i = 0; i < fgCount; i++) fgEmbers.push(spawnEmber(true, true));
    for (let i = 0; i < 18; i++) smokeWisps.push(spawnSmoke(true));
    for (let i = 0; i < 5; i++) {
      webPulses.push({
        spoke: Math.floor(rand(0, 8)),
        t: rand(0.15, 0.85),
        speed: rand(0.16, 0.28),
        delay: i < 2 ? 0 : rand(0.3, 2.0),
      });
    }
  }

  function spawnIgnitionBurst() {
    const count = 84;
    for (let i = 0; i < count; i++) {
      const fromWord = i % 3 === 0;
      const ox = fromWord
        ? focus.cx + rand(-focus.artW * 0.42, focus.artW * 0.42)
        : focus.cx + rand(-focus.artW * 0.16, focus.artW * 0.16);
      const oy = fromWord ? focus.wordY + rand(-18, 18) : focus.heartY + rand(-30, 30);
      const angle = rand(-Math.PI, Math.PI);
      const speed = rand(180, 680);
      const palette = EMBER_PALETTE[Math.floor(Math.random() * EMBER_PALETTE.length)];
      burstSparks.push({
        x: ox,
        y: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - rand(90, 240),
        size: rand(1.6, 4.4),
        life: 0,
        maxLife: rand(0.45, 0.95),
        palette,
      });
    }
  }

  // ------------------------------------------------------------------ pointer & state
  const pointer = {
    active: false,
    x: width * 0.5,
    y: height * 0.5,
    nx: 0,
    ny: 0,
    sx: 0,
    sy: 0,
    vx: 0,
    vy: 0,
  };
  let hovered = false;
  let stoke = 0;
  let ignited = false;
  let fading = false;
  let wantEnter = false;
  let igniteTime = 0;
  let destroyed = false;
  let elapsed = 0;
  let lastNow = performance.now();
  let rafId = 0;

  function setProgress(pct, label) {
    if (destroyed) return;
    const clamped = Math.max(0, Math.min(1, Number(pct) || 0));
    const warming = clamped < 1;
    if (enterBtn) {
      enterBtn.classList.toggle('is-warming', warming);
      enterBtn.style.setProperty('--load-progress', clamped.toFixed(3));
      enterBtn.textContent = wantEnter && warming ? 'Entering...' : 'Enter';
    }
    if (hintEl) {
      if (wantEnter && warming) hintEl.textContent = label || 'Entering as soon as Midtown is ready...';
      else if (warming && label) hintEl.textContent = label;
      else hintEl.textContent = HINT_READY;
    }
  }

  function notifyReady() {
    if (destroyed) return;
    titleScreen.classList.remove('waiting-ready');
    setProgress(1);
    if (wantEnter && !ignited) {
      wantEnter = false;
      triggerEnter();
    }
  }

  function beginFade() {
    fading = true;
  }

  function onPointerMove(e) {
    const prevX = pointer.x;
    const prevY = pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.nx = Math.max(-1, Math.min(1, (e.clientX / Math.max(1, width)) * 2 - 1));
    pointer.ny = Math.max(-1, Math.min(1, (e.clientY / Math.max(1, height)) * 2 - 1));
    if (pointer.active) {
      pointer.vx = Math.max(-900, Math.min(900, (pointer.x - prevX) * 28));
      pointer.vy = Math.max(-900, Math.min(900, (pointer.y - prevY) * 28));
    }
    pointer.active = true;
    hovered = true;
  }

  function onPointerLeave() {
    hovered = false;
    pointer.nx = 0;
    pointer.ny = 0;
  }

  function onFocusIn() { hovered = true; }
  function onFocusOut() { hovered = false; }

  function triggerEnter() {
    if (ignited || destroyed) return;
    if (isReady && !isReady()) {
      wantEnter = true;
      titleScreen.classList.add('waiting-ready');
      if (enterBtn) enterBtn.textContent = 'Entering...';
      if (hintEl) hintEl.textContent = 'Entering as soon as Midtown is ready...';
      return;
    }
    wantEnter = false;
    titleScreen.classList.remove('waiting-ready');
    ignited = true;
    igniteTime = 0;
    if (document.activeElement?.matches?.('input, textarea')) {
      document.activeElement.blur();
    }
    titleScreen.classList.add('igniting');
    if (!reducedMotion) spawnIgnitionBurst();
    onEnter?.();
  }

  // Only the Enter button starts the game by click; other clicks do nothing.
  function onTitleClick(e) {
    if (isBlocked?.()) return;
    if (e.target?.closest?.('#title-enter-btn')) triggerEnter();
  }

  const isEnterKey = (e) => e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';

  function onKeyDown(e) {
    if (ignited || destroyed || isBlocked?.()) return;
    const el = document.activeElement;
    const inInput = el?.matches?.('input, textarea');
    if (inInput && el.closest?.('#title-screen')) {
      // Callsign field: Enter starts, everything else types normally.
      if (isEnterKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        triggerEnter();
      }
      return;
    }
    // A card keeps focus after it is picked, so Enter there must still start. Space picks.
    if (isEnterKey(e) && el?.matches?.('.char-card.selected')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerEnter();
      return;
    }
    // A focused control (card, Settings & Controls, Enter) activates itself natively.
    if (el?.closest?.('#title-screen') && el.matches('button, [role="button"], a[href]')) return;
    if (isEnterKey(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      triggerEnter();
    } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      e.stopImmediatePropagation();
    }
  }

  // Keep keystrokes that reach title controls from leaking to the game's key handlers.
  function onTitleKeyDown(e) {
    if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation();
  }

  // ------------------------------------------------------------------ drawing helpers
  function drawBackdrop(ctx, t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const flicker =
      0.88 +
      0.06 * Math.sin(t * 2.15) +
      0.04 * Math.sin(t * 5.4 + 1.3) +
      0.02 * Math.sin(t * 11.1 + 0.4);
    const boost = 1 + stoke * 0.34 + (ignited ? Math.max(0, 1 - igniteTime * 2.2) * 0.9 : 0);

    // 1. Subtle gossamer radial web behind the spider emblem
    const webCx = focus.cx + pointer.sx * 14;
    const webCy = focus.heartY + pointer.sy * 10;
    const maxR = Math.hypot(width, height) * 0.52;
    const spokes = 8;

    ctx.save();
    ctx.lineWidth = 1;
    // Concentric subtle web rings
    const rings = [0.22, 0.38, 0.56, 0.78];
    for (let ri = 0; ri < rings.length; ri++) {
      const r = maxR * rings[ri];
      const ringAlpha = (0.022 + 0.012 * Math.sin(t * 0.9 - ri * 0.8)) * (1 + stoke * 0.5);
      ctx.strokeStyle = `rgba(220, 110, 118, ${ringAlpha.toFixed(4)})`;
      ctx.beginPath();
      for (let s = 0; s <= spokes; s++) {
        const a = (s / spokes) * Math.PI * 2 - Math.PI / 2 + Math.PI / 8;
        const sag = 0.93;
        const px = webCx + Math.cos(a) * r;
        const py = webCy + Math.sin(a) * r;
        if (s === 0) {
          ctx.moveTo(px, py);
        } else {
          const prevA = ((s - 1) / spokes) * Math.PI * 2 - Math.PI / 2 + Math.PI / 8;
          const midA = (prevA + a) * 0.5;
          const cx = webCx + Math.cos(midA) * r * sag;
          const cy = webCy + Math.sin(midA) * r * sag;
          ctx.quadraticCurveTo(cx, cy, px, py);
        }
      }
      ctx.stroke();
    }

    // Radial spokes with faint fade-out
    for (let s = 0; s < spokes; s++) {
      const a = (s / spokes) * Math.PI * 2 - Math.PI / 2 + Math.PI / 8;
      const ex = webCx + Math.cos(a) * maxR;
      const ey = webCy + Math.sin(a) * maxR;
      const grad = ctx.createLinearGradient(webCx, webCy, ex, ey);
      const baseA = (0.045 + stoke * 0.025) * flicker;
      grad.addColorStop(0, `rgba(212, 59, 79, ${baseA.toFixed(4)})`);
      grad.addColorStop(0.55, `rgba(255, 165, 130, ${(baseA * 0.55).toFixed(4)})`);
      grad.addColorStop(1, 'rgba(255, 120, 80, 0)');
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(webCx, webCy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Traveling burning-silk ember glints along radial spokes
    ctx.globalCompositeOperation = 'lighter';
    for (const p of webPulses) {
      if (p.delay > 0) continue;
      const a = (p.spoke / spokes) * Math.PI * 2 - Math.PI / 2 + Math.PI / 8;
      const r0 = Math.max(0.06, p.t - 0.1) * maxR;
      const r1 = p.t * maxR;
      const x0 = webCx + Math.cos(a) * r0;
      const y0 = webCy + Math.sin(a) * r0;
      const x1 = webCx + Math.cos(a) * r1;
      const y1 = webCy + Math.sin(a) * r1;
      const fade = Math.sin(Math.min(1, p.t) * Math.PI);
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(255, 90, 20, 0)');
      g.addColorStop(0.7, `rgba(255, 110, 35, ${(0.22 * fade * boost).toFixed(4)})`);
      g.addColorStop(1, `rgba(255, 220, 150, ${(0.34 * fade * boost).toFixed(4)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Living crimson/ember furnace glow behind XVIII shield & INCENDIO base
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const heartR = Math.max(focus.artW * 0.72, 220);
    const hx = focus.cx + pointer.sx * 24;
    const hy = focus.heartY + pointer.sy * 18;
    const heartGrad = ctx.createRadialGradient(hx, hy, 4, hx, hy, heartR);
    heartGrad.addColorStop(0, `rgba(235, 58, 76, ${(0.22 * flicker * boost).toFixed(4)})`);
    heartGrad.addColorStop(0.32, `rgba(200, 36, 48, ${(0.11 * flicker * boost).toFixed(4)})`);
    heartGrad.addColorStop(0.68, `rgba(140, 20, 24, ${(0.04 * flicker * boost).toFixed(4)})`);
    heartGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.arc(hx, hy, heartR, 0, Math.PI * 2);
    ctx.fill();

    // Bottom furnace heat bed rising underneath INCENDIO
    const baseR = Math.max(width * 0.58, 420);
    const bx = focus.cx + pointer.sx * 36;
    const by = height + baseR * 0.34;
    const baseGrad = ctx.createRadialGradient(bx, by, baseR * 0.08, bx, by, baseR);
    baseGrad.addColorStop(0, `rgba(255, 96, 20, ${(0.24 * flicker * boost).toFixed(4)})`);
    baseGrad.addColorStop(0.36, `rgba(198, 34, 48, ${(0.14 * flicker * boost).toFixed(4)})`);
    baseGrad.addColorStop(0.72, `rgba(110, 14, 24, ${(0.045 * flicker * boost).toFixed(4)})`);
    baseGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    // 3. Soft rising heat wisps / crimson smoke plumes
    for (const w of smokeWisps) {
      const lifeRatio = w.life / w.maxLife;
      const env = Math.sin(Math.min(1, lifeRatio) * Math.PI);
      const a = w.alpha * env * flicker * (1 + stoke * 0.35);
      if (a <= 0.001) continue;
      const g = ctx.createRadialGradient(w.x, w.y, 0, w.x, w.y, w.radius);
      g.addColorStop(0, `rgba(${w.hue}, ${a.toFixed(4)})`);
      g.addColorStop(0.55, `rgba(${w.hue}, ${(a * 0.38).toFixed(4)})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Background & mid-ground rising embers
    drawEmberList(ctx, bgEmbers, t, boost);
    ctx.restore();
  }

  function drawEmberList(ctx, list, t, boost) {
    for (const p of list) {
      const lifeRatio = p.life / p.maxLife;
      const env = Math.sin(Math.min(1, lifeRatio) * Math.PI);
      const twinkle = 0.62 + 0.38 * Math.sin(t * p.flickerSpeed + p.phase);
      const a = Math.min(1, p.alpha * env * twinkle * (0.9 + boost * 0.16));
      if (a <= 0.01) continue;

      const glowR = p.size * 4.6;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
      g.addColorStop(0, `rgba(${p.palette.core}, ${(a * 0.95).toFixed(4)})`);
      g.addColorStop(0.26, `rgba(${p.palette.glow}, ${(a * 0.58).toFixed(4)})`);
      g.addColorStop(1, `rgba(${p.palette.glow}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Crisp incandescent ember core
      ctx.fillStyle = `rgba(${p.palette.core}, ${Math.min(1, a * 1.15).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.7, p.size * 0.52), 0, Math.PI * 2);
      ctx.fill();

      // Tapered glowing motion trail aligned to actual drift velocity
      const dxv = p.lastDx ?? p.vx;
      const dyv = p.lastDy ?? p.vy;
      const speed = Math.hypot(dxv, dyv);
      if (speed > 42) {
        const tailLen = Math.min(28, speed * 0.16);
        const tx = p.x - (dxv / speed) * tailLen;
        const ty = p.y - (dyv / speed) * tailLen;
        const tg = ctx.createLinearGradient(p.x, p.y, tx, ty);
        tg.addColorStop(0, `rgba(${p.palette.core}, ${(a * 0.65).toFixed(4)})`);
        tg.addColorStop(0.45, `rgba(${p.palette.glow}, ${(a * 0.3).toFixed(4)})`);
        tg.addColorStop(1, `rgba(${p.palette.glow}, 0)`);
        ctx.strokeStyle = tg;
        ctx.lineWidth = Math.max(0.8, p.size * 0.55);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
    }
  }

  function drawForeground(ctx, t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const boost = 1 + stoke * 0.35;
    drawEmberList(ctx, fgEmbers, t, boost);

    // Ignition burst sparks & shockwave ring on Enter
    if (ignited) {
      const waveT = Math.min(1, igniteTime / 0.58);
      if (waveT < 1) {
        const easeOut = 1 - Math.pow(1 - waveT, 3);
        const ringR = 24 + easeOut * Math.max(width, height) * 0.56;
        const ringA = (1 - waveT) * 0.45;
        ctx.strokeStyle = `rgba(255, 130, 52, ${ringA.toFixed(4)})`;
        ctx.lineWidth = Math.max(1.5, (1 - waveT) * 10);
        ctx.beginPath();
        ctx.arc(focus.cx, focus.heartY, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Brief warm core flash
        const flashA = Math.pow(1 - waveT, 2.4) * 0.28;
        const fg = ctx.createRadialGradient(
          focus.cx, focus.heartY, 0,
          focus.cx, focus.heartY, Math.max(focus.artW * 0.9, 320),
        );
        fg.addColorStop(0, `rgba(255, 224, 160, ${flashA.toFixed(4)})`);
        fg.addColorStop(0.4, `rgba(255, 92, 24, ${(flashA * 0.65).toFixed(4)})`);
        fg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = fg;
        ctx.fillRect(0, 0, width, height);
      }

      for (const s of burstSparks) {
        const k = 1 - s.life / s.maxLife;
        if (k <= 0) continue;
        const speed = Math.hypot(s.vx, s.vy);
        const tail = Math.min(44, speed * 0.065);
        const nx = speed > 0.01 ? s.vx / speed : 0;
        const ny = speed > 0.01 ? s.vy / speed : -1;

        ctx.strokeStyle = `rgba(${s.palette.glow}, ${(k * 0.85).toFixed(4)})`;
        ctx.lineWidth = s.size * (0.65 + k * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - nx * tail, s.y - ny * tail);
        ctx.stroke();

        ctx.fillStyle = `rgba(${s.palette.core}, ${k.toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  // ------------------------------------------------------------------ simulation
  function updateEmberList(list, foreground, dt, t) {
    const draftMult = 1 + stoke * 0.36 + (ignited ? 1.4 : 0);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life += dt;

      // Subtle curling thermal turbulence
      const curl = Math.sin(t * p.freq + p.phase + p.y * 0.009) * 26 * p.z;
      const moveX = p.vx + curl;
      const moveY = p.vy * draftMult;
      p.lastDx = moveX;
      p.lastDy = moveY;
      p.x += moveX * dt;
      p.y += moveY * dt;

      // Pointer wind wake
      if (pointer.active && (Math.abs(pointer.vx) > 2 || Math.abs(pointer.vy) > 2)) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const distSq = dx * dx + dy * dy;
        const influenceR = 175;
        if (distSq < influenceR * influenceR) {
          const w = (1 - Math.sqrt(distSq) / influenceR) * 0.24 * p.z;
          p.vx += pointer.vx * w * dt * 6;
          p.vy += pointer.vy * w * dt * 4;
        }
      }

      // Dampen horizontal velocity back toward gentle drift
      p.vx *= Math.exp(-dt * 1.4);
      p.vy += (-38 * p.z - p.vy) * (1 - Math.exp(-dt * 0.7));

      if (p.life >= p.maxLife || p.y < -60 || p.x < -120 || p.x > width + 120) {
        list[i] = spawnEmber(foreground, false);
      }
    }
  }

  function step(now) {
    if (destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    elapsed += dt;
    if (ignited) igniteTime += dt;

    // Smooth stoke & pointer tilt
    const targetStoke = hovered || ignited ? 1 : 0;
    stoke += (targetStoke - stoke) * (1 - Math.exp(-dt * 4.5));

    const idleX = Math.sin(elapsed * 0.55) * 0.14;
    const idleY = Math.cos(elapsed * 0.42) * 0.11;
    const targetX = hovered ? pointer.nx : idleX;
    const targetY = hovered ? pointer.ny : idleY;
    const smooth = 1 - Math.exp(-dt * 5.2);
    pointer.sx += (targetX - pointer.sx) * smooth;
    pointer.sy += (targetY - pointer.sy) * smooth;
    pointer.vx *= Math.exp(-dt * 8);
    pointer.vy *= Math.exp(-dt * 8);

    // Push GPU-friendly CSS variables for 3D tilt & parallax
    titleScreen.style.setProperty('--tilt-y', `${(pointer.sx * 6.5).toFixed(3)}deg`);
    titleScreen.style.setProperty('--tilt-x', `${(-pointer.sy * 5.2).toFixed(3)}deg`);
    titleScreen.style.setProperty('--px', `${(pointer.sx * 12).toFixed(2)}px`);
    titleScreen.style.setProperty('--py', `${(pointer.sy * 9).toFixed(2)}px`);
    titleScreen.style.setProperty('--stoke', stoke.toFixed(3));

    // Update web pulses
    for (const p of webPulses) {
      if (p.delay > 0) {
        p.delay -= dt;
      } else {
        p.t += p.speed * (1 + stoke * 0.45) * dt;
        if (p.t > 1.12) {
          p.t = 0;
          p.spoke = Math.floor(rand(0, 8));
          p.speed = rand(0.14, 0.25);
          p.delay = rand(0.4, 2.2);
        }
      }
    }

    // Update smoke wisps
    for (let i = 0; i < smokeWisps.length; i++) {
      const w = smokeWisps[i];
      w.life += dt;
      w.x += (w.vx + Math.sin(elapsed * 0.4 + w.phase) * 12) * dt;
      w.y += w.vy * (1 + stoke * 0.25) * dt;
      if (w.life >= w.maxLife || w.y < -w.radius) {
        smokeWisps[i] = spawnSmoke(false);
      }
    }

    // Update embers
    updateEmberList(bgEmbers, false, dt, elapsed);
    updateEmberList(fgEmbers, true, dt, elapsed);

    // Update ignition burst sparks
    for (let i = burstSparks.length - 1; i >= 0; i--) {
      const s = burstSparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.exp(-dt * 2.2);
      s.vy = s.vy * Math.exp(-dt * 1.4) - 180 * dt; // buoyancy lift
      if (s.life >= s.maxLife) burstSparks.splice(i, 1);
    }

    // Once the title screen starts fading out into active 3D gameplay, stop redrawing the
    // heavy 2D background smoke/web/ember canvas so the GPU focuses 100% on the 3D scene.
    if (bgCtx && !fading) drawBackdrop(bgCtx, elapsed);
    if (fgCtx) drawForeground(fgCtx, elapsed);

    rafId = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ lifecycle
  resize();
  initParticles();

  // Re-measure once artwork layout settles (image decode / font layout)
  requestAnimationFrame(() => {
    measureFocus();
    if (reducedMotion && bgCtx) drawBackdrop(bgCtx, 0);
  });

  window.addEventListener('resize', resize);
  titleScreen.addEventListener('pointermove', onPointerMove);
  titleScreen.addEventListener('pointerleave', onPointerLeave);
  titleScreen.addEventListener('focusin', onFocusIn);
  titleScreen.addEventListener('focusout', onFocusOut);
  titleScreen.addEventListener('click', onTitleClick);
  titleScreen.addEventListener('keydown', onTitleKeyDown);
  window.addEventListener('keydown', onKeyDown, true);

  if (!reducedMotion) {
    lastNow = performance.now();
    rafId = requestAnimationFrame(step);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    titleScreen.removeEventListener('pointermove', onPointerMove);
    titleScreen.removeEventListener('pointerleave', onPointerLeave);
    titleScreen.removeEventListener('focusin', onFocusIn);
    titleScreen.removeEventListener('focusout', onFocusOut);
    titleScreen.removeEventListener('click', onTitleClick);
    titleScreen.removeEventListener('keydown', onTitleKeyDown);
    window.removeEventListener('keydown', onKeyDown, true);
    if (bgCtx) bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    if (fgCtx) fgCtx.clearRect(0, 0, fgCanvas.width, fgCanvas.height);
  }

  return { destroy, triggerEnter, setProgress, notifyReady, beginFade };
}
