import * as THREE from 'three';

// Times Square LED billboard atlas.
// 4 cols x 8 rows of 512x256 (2:1) tiles. Rows 0-3 are "page A", rows 4-7 "page B":
// every screen shows its page-A ad and rotates to the page-B ad in the same slot
// (see createBillboardMaterial), like the real rotating ad loops on Times Square.
// Most ads are styled after real Times Square advertising (Broadway, beverages, tech,
// fashion, finance, transit, New Year's Eve), with fictional brands. A few slots are
// Incendio easter eggs: the INCENDIO musical, IGNITE energy, XVIII watches, the news flash.

const COLS = 4;
const PAGE_ROWS = 4;
const TW = 512;
const TH = 256;

const SANS = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
const COND = '"Arial Narrow", "Helvetica Neue Condensed", "Roboto Condensed", Arial, sans-serif';
const SERIF = '"Didot", "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif';

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- drawing helpers (all coordinates are tile-local: 0..512 x 0..256) ----------

function lin(c, x0, y0, x1, y1, stops) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}

function fill(c, style, x = 0, y = 0, w = TW, h = TH) {
  c.fillStyle = style;
  c.fillRect(x, y, w, h);
}

function glow(c, x, y, r, color, alpha = 1) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.save();
  c.globalAlpha = alpha;
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.restore();
}

function T(c, str, x, y, o = {}) {
  const { size = 32, weight = 800, color = '#fff', align = 'center', font = SANS, maxW, spacing = 0, italic = false, shadow, stroke } = o;
  c.save();
  c.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${font}`;
  c.textAlign = align;
  c.textBaseline = 'middle';
  if ('letterSpacing' in c) c.letterSpacing = `${spacing}px`;
  if (shadow) {
    c.shadowColor = shadow;
    c.shadowBlur = size * 0.35;
  }
  if (stroke) {
    c.lineWidth = stroke[1];
    c.strokeStyle = stroke[0];
    c.lineJoin = 'round';
    c.strokeText(str, x, y, maxW);
  }
  c.fillStyle = color;
  c.fillText(str, x, y, maxW);
  c.restore();
}

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h);
}

function stars(c, x, y, n, size, color) {
  c.save();
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const cx = x + i * size * 1.25;
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 ? size * 0.22 : size * 0.5;
      c.lineTo(cx + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  }
  c.restore();
}

// Tiny condensed movie/Broadway "billing block" lines.
function billing(c, x, y, w, color, lines = 3) {
  c.save();
  c.fillStyle = color;
  const r = seeded(Math.round(x * 7 + y * 13));
  for (let l = 0; l < lines; l++) {
    let cx = x;
    while (cx < x + w - 6) {
      const ww = 6 + r() * 22;
      c.fillRect(cx, y + l * 6, Math.min(ww, x + w - cx), 2.2);
      cx += ww + 3;
    }
  }
  c.restore();
}

function skyline(c, baseY, color, seed, minH = 20, maxH = 90) {
  const r = seeded(seed);
  c.fillStyle = color;
  let x = -10;
  while (x < TW + 10) {
    const w = 14 + r() * 30;
    const h = minH + r() * (maxH - minH);
    c.fillRect(x, baseY - h, w, h + 2);
    if (r() < 0.2) c.fillRect(x + w * 0.4, baseY - h - 18, w * 0.2, 18);
    x += w + 1;
  }
}

function can(c, cx, cy, w, h, body, dark, label, labelColor = '#fff', stripe) {
  const x = cx - w / 2, y = cy - h / 2;
  c.save();
  rr(c, x, y, w, h, w * 0.12);
  c.fillStyle = lin(c, x, 0, x + w, 0, [dark, body, body, '#ffffff', body, dark]);
  c.fill();
  c.clip();
  if (stripe) {
    c.fillStyle = stripe;
    c.beginPath();
    c.moveTo(x, y + h * 0.62);
    c.bezierCurveTo(x + w * 0.4, y + h * 0.48, x + w * 0.6, y + h * 0.78, x + w, y + h * 0.6);
    c.lineTo(x + w, y + h * 0.7);
    c.bezierCurveTo(x + w * 0.6, y + h * 0.88, x + w * 0.4, y + h * 0.58, x, y + h * 0.72);
    c.fill();
  }
  // condensation droplets
  const r = seeded(Math.round(cx * 31 + cy));
  c.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 40; i++) {
    c.beginPath();
    c.arc(x + r() * w, y + h * 0.12 + r() * h * 0.85, 0.6 + r() * 1.6, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  // rims
  c.fillStyle = lin(c, x, 0, x + w, 0, ['#6c7178', '#e6e9ee', '#9aa0a8']);
  c.fillRect(x + 2, y - 3, w - 4, 8);
  c.fillRect(x + 3, y + h - 5, w - 6, 7);
  c.save();
  c.translate(cx, cy + h * 0.05);
  c.rotate(-Math.PI / 2);
  T(c, label, 0, 0, { size: w * 0.34, weight: 900, color: labelColor, maxW: h * 0.75, italic: true });
  c.restore();
}

function phone(c, cx, cy, w, h, screen) {
  const x = cx - w / 2, y = cy - h / 2;
  rr(c, x - 3, y - 3, w + 6, h + 6, w * 0.2);
  c.fillStyle = lin(c, x, y, x + w, y + h, ['#9aa3ad', '#2c3138', '#c9d0d8']);
  c.fill();
  rr(c, x, y, w, h, w * 0.17);
  c.fillStyle = '#05060a';
  c.fill();
  c.save();
  rr(c, x + 4, y + 4, w - 8, h - 8, w * 0.14);
  c.clip();
  screen(x + 4, y + 4, w - 8, h - 8);
  // glass reflection
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + w, y);
  c.lineTo(x, y + h * 0.6);
  c.fill();
  c.restore();
  rr(c, cx - w * 0.16, y + 9, w * 0.32, 8, 4);
  c.fillStyle = '#000';
  c.fill();
}

function flames(c, x0, x1, baseY, height, seed, alpha = 1) {
  const r = seeded(seed);
  const layers = [
    ['rgba(160,10,0,0.9)', 1.0],
    ['rgba(255,80,0,0.9)', 0.78],
    ['rgba(255,190,40,0.9)', 0.5],
    ['rgba(255,245,200,0.85)', 0.24],
  ];
  c.save();
  c.globalAlpha = alpha;
  for (const [col, hs] of layers) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x0, baseY);
    let x = x0;
    while (x < x1) {
      const w = 18 + r() * 34;
      const h = height * hs * (0.45 + r() * 0.75);
      c.quadraticCurveTo(x + w * 0.15, baseY - h * 0.55, x + w * 0.5, baseY - h);
      c.quadraticCurveTo(x + w * 0.62, baseY - h * 0.45, x + w, baseY - h * 0.12);
      x += w;
    }
    c.lineTo(x1, baseY);
    c.closePath();
    c.fill();
  }
  c.restore();
}

function beams(c, pts, color, alpha = 0.18) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const [sx, sy, ex, spread] of pts) {
    const g = c.createLinearGradient(sx, sy, ex, TH);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = alpha;
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(sx - 3, sy);
    c.lineTo(sx + 3, sy);
    c.lineTo(ex + spread, TH);
    c.lineTo(ex - spread, TH);
    c.closePath();
    c.fill();
  }
  c.restore();
}

function crowd(c, baseY, color, seed) {
  const r = seeded(seed);
  c.fillStyle = color;
  for (let x = -8; x < TW + 8; x += 9 + r() * 6) {
    const h = 22 + r() * 16;
    c.beginPath();
    c.arc(x, baseY - h, 6 + r() * 2, 0, Math.PI * 2);
    c.fill();
    c.fillRect(x - 8, baseY - h + 4, 16, h);
    if (r() < 0.15) c.fillRect(x + 3, baseY - h - 22, 3, 18); // raised arm
  }
}

// ---------- ads ----------
// Page A (index 0-15) keeps the slot numbers that city.js places on specific landmarks.

const ADS = [
  // 0 — EASTER EGG: INCENDIO, the Broadway musical
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#050203', '#2a0505', '#6b0d06']));
    glow(c, 256, 250, 260, 'rgba(255,90,10,0.55)');
    flames(c, -10, 522, 262, 120, 18, 0.95);
    T(c, 'INCENDIO', 256, 98, { size: 88, weight: 700, font: SERIF, spacing: 10, color: '#fff3dc', shadow: 'rgba(255,120,30,0.9)', maxW: 480 });
    T(c, 'THE CITY IS BURNING TO SEE IT', 256, 34, { size: 15, weight: 700, spacing: 4, color: '#ffcf8a' });
    T(c, '"A BLAZING, BREATHTAKING TRIUMPH."', 256, 150, { size: 15, weight: 600, italic: true, font: SERIF, color: '#fff' });
    stars(c, 196, 174, 5, 20, '#ffcc33');
    T(c, 'LYRIC THEATRE · NOW PLAYING', 256, 228, { size: 17, weight: 800, spacing: 3, color: '#1a0600' });
  },
  // 1 — NASDAQ MarketSite (curved tower) live market wall
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#001a4d', '#00297a', '#000f2e']));
    c.strokeStyle = 'rgba(80,160,255,0.15)';
    c.lineWidth = 1;
    for (let y = 70; y < 200; y += 26) { c.beginPath(); c.moveTo(20, y); c.lineTo(492, y); c.stroke(); }
    const r = seeded(77);
    c.strokeStyle = '#26e07f';
    c.lineWidth = 3;
    c.beginPath();
    let v = 170;
    for (let i = 0; i <= 60; i++) {
      v = Math.max(80, Math.min(195, v - 1.1 + (r() - 0.45) * 9));
      i === 0 ? c.moveTo(20 + i * 7.9, v) : c.lineTo(20 + i * 7.9, v);
    }
    c.stroke();
    c.lineTo(494, 200); c.lineTo(20, 200); c.closePath();
    c.fillStyle = 'rgba(38,224,127,0.12)';
    c.fill();
    T(c, 'Nasdaq', 22, 34, { size: 34, weight: 800, align: 'left', color: '#fff' });
    T(c, 'COMPOSITE', 160, 36, { size: 13, weight: 700, align: 'left', spacing: 2, color: '#8fb8ff' });
    T(c, '21,486.32', 490, 30, { size: 30, weight: 800, align: 'right', color: '#fff' });
    T(c, '▲ 264.18 (+1.24%)', 490, 56, { size: 15, weight: 700, align: 'right', color: '#26e07f' });
    fill(c, '#000a1f', 0, 214, TW, 42);
    T(c, 'AAPL 241.10 ▲0.8   MSFT 488.92 ▲1.1   NVDA 172.44 ▲2.6   AMZN 231.05 ▼0.3   META 701.33 ▲0.9', 8, 235, { size: 14, weight: 700, align: 'left', font: COND, color: '#d8e6ff', maxW: 500 });
  },
  // 2 — Cola: classic red beverage spectacular
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#e3001b', '#b00014', '#7a000c']));
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.moveTo(0, 190);
    c.bezierCurveTo(160, 140, 300, 240, 512, 160);
    c.lineTo(512, 176);
    c.bezierCurveTo(300, 258, 160, 158, 0, 206);
    c.fill();
    glow(c, 400, 120, 140, 'rgba(255,220,220,0.35)');
    can(c, 405, 120, 74, 150, '#e3001b', '#6d0009', 'Cresta', '#fff', 'rgba(255,255,255,0.9)');
    T(c, 'Cresta', 40, 88, { size: 76, weight: 900, italic: true, align: 'left', font: SERIF, color: '#fff' });
    T(c, 'Taste the night.', 44, 146, { size: 26, weight: 600, align: 'left', color: '#fff' });
    T(c, 'ICE COLD · ORIGINAL TASTE', 44, 230, { size: 13, weight: 800, align: 'left', spacing: 3, color: '#ffd9dc' });
  },
  // 3 — Broadway musical: LANTERNS
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#050b1f', '#0d1b3d', '#1a1030']));
    const r = seeded(303);
    for (let i = 0; i < 22; i++) {
      const x = r() * TW, y = 20 + r() * 150, s = 6 + r() * 14;
      glow(c, x, y, s * 3.5, 'rgba(255,170,60,0.45)');
      rr(c, x - s * 0.5, y - s * 0.7, s, s * 1.4, s * 0.4);
      c.fillStyle = 'rgba(255,196,110,0.95)';
      c.fill();
    }
    T(c, 'LANTERNS', 256, 118, { size: 74, weight: 400, font: SERIF, spacing: 14, color: '#fff4e0', shadow: 'rgba(255,170,60,0.8)' });
    T(c, 'THE NEW MUSICAL', 256, 166, { size: 16, weight: 700, spacing: 8, color: '#ffc874' });
    T(c, '"LUMINOUS. YOU WILL NOT FORGET IT."', 256, 200, { size: 13, italic: true, font: SERIF, weight: 600, color: '#d9e2ff' });
    T(c, 'MAJESTIC THEATRE · 247 W 44TH ST', 256, 234, { size: 13, weight: 800, spacing: 2, color: '#fff' });
  },
  // 4 — Luxury fashion: MAISON VERRE
  (c) => {
    fill(c, lin(c, 0, 0, TW, 0, ['#ece6dc', '#f6f2ea', '#d8cfc2']));
    // editorial model silhouette
    c.fillStyle = '#111';
    c.beginPath();
    c.ellipse(372, 52, 17, 21, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(352, 74); c.lineTo(392, 74); c.lineTo(408, 150); c.lineTo(430, 256);
    c.lineTo(318, 256); c.lineTo(338, 150); c.closePath();
    c.fill();
    c.fillStyle = '#b28a4a';
    c.fillRect(340, 132, 64, 6);
    T(c, 'MAISON VERRE', 40, 102, { size: 38, weight: 400, align: 'left', font: SERIF, spacing: 7, color: '#111', maxW: 270 });
    c.fillStyle = '#111';
    c.fillRect(42, 128, 60, 2);
    T(c, 'PARIS · NEW YORK', 40, 152, { size: 13, weight: 600, align: 'left', spacing: 5, color: '#333' });
    T(c, 'THE HOLIDAY COLLECTION', 40, 214, { size: 12, weight: 700, align: 'left', spacing: 3, color: '#111' });
  },
  // 5 — Broadway revival: BIG CITY BLUES (marquee bulbs)
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#ffd23f', '#f5a300']));
    fill(c, '#141210', 18, 18, 476, 220);
    c.fillStyle = '#fff2b0';
    for (let i = 0; i < 26; i++) {
      const x = 12 + i * 19.4;
      for (const y of [9, 247]) { c.beginPath(); c.arc(x, y, 4.2, 0, Math.PI * 2); c.fill(); }
    }
    beams(c, [[256, 18, 120, 70], [256, 18, 392, 70]], 'rgba(255,230,160,1)', 0.12);
    T(c, 'BIG CITY', 256, 82, { size: 64, weight: 900, font: SERIF, spacing: 6, color: '#ffd23f' });
    T(c, 'BLUES', 256, 140, { size: 52, weight: 400, italic: true, font: SERIF, spacing: 10, color: '#fff' });
    T(c, 'BROADWAY\'S BIGGEST DANCE MUSICAL', 256, 186, { size: 14, weight: 800, spacing: 3, color: '#ffd23f' });
    T(c, 'HUDSON THEATRE', 256, 214, { size: 13, weight: 700, spacing: 4, color: '#fff' });
  },
  // 6 — Smartphone launch: NOVA 12 PRO
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#000', '#0b0d14', '#000']));
    glow(c, 360, 128, 170, 'rgba(90,120,255,0.35)');
    phone(c, 360, 130, 96, 196, (x, y, w, h) => {
      fill(c, lin(c, 0, y, 0, y + h, ['#0a1030', '#3a1a5a', '#ff7a3c']), x, y, w, h);
      c.save();
      c.translate(x, y);
      c.scale(w / TW, h / TH);
      skyline(c, 260, '#05060c', 61, 60, 180);
      c.restore();
    });
    T(c, 'NOVA 12 PRO', 40, 96, { size: 40, weight: 700, align: 'left', color: '#fff', spacing: 1 });
    T(c, 'Night mode, reimagined.', 40, 136, { size: 20, weight: 400, align: 'left', color: '#b9c3ff' });
    T(c, 'SHOT ON NOVA', 40, 206, { size: 12, weight: 700, align: 'left', spacing: 4, color: '#8a8fa8' });
  },
  // 7 — Times Square welcome / clock & weather (it is midnight)
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#0c0f18', '#141a2a']));
    fill(c, '#d7262f', 0, 0, TW, 54);
    T(c, 'TIMES SQUARE', 256, 28, { size: 28, weight: 900, spacing: 8, color: '#fff' });
    T(c, '12:04', 196, 128, { size: 96, weight: 300, color: '#fff' });
    T(c, 'AM', 330, 150, { size: 26, weight: 600, color: '#cdd6ea' });
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.fillRect(372, 80, 2, 96);
    T(c, '34°F', 436, 112, { size: 38, weight: 600, color: '#fff' });
    T(c, 'CLEAR', 436, 150, { size: 14, weight: 700, spacing: 3, color: '#9fc3ff' });
    T(c, 'THE CROSSROADS OF THE WORLD', 256, 222, { size: 15, weight: 700, spacing: 5, color: '#ffcf5a' });
  },
  // 8 — EASTER EGG: XVIII watches
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#050505', '#16130e', '#050505']));
    const cx = 390, cy = 128;
    glow(c, cx, cy, 130, 'rgba(255,140,40,0.25)');
    c.fillStyle = lin(c, cx - 90, cy - 90, cx + 90, cy + 90, ['#f3d48a', '#8a6420', '#f7e2a8', '#6e4c14']);
    c.beginPath(); c.arc(cx, cy, 92, 0, Math.PI * 2); c.fill();
    c.fillStyle = lin(c, cx, cy - 80, cx, cy + 80, ['#20140d', '#3a1408']);
    c.beginPath(); c.arc(cx, cy, 80, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#e8c670';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2, l = i % 5 ? 4 : 11;
      c.lineWidth = i % 5 ? 1 : 3;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * 76, cy + Math.sin(a) * 76);
      c.lineTo(cx + Math.cos(a) * (76 - l), cy + Math.sin(a) * (76 - l));
      c.stroke();
    }
    T(c, 'XVIII', cx, cy - 36, { size: 15, weight: 600, font: SERIF, color: '#e8c670', spacing: 2 });
    c.lineCap = 'round';
    c.strokeStyle = '#f5e6c0';
    c.lineWidth = 5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + 2, cy - 48); c.stroke();
    c.lineWidth = 3; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + 62, cy + 6); c.stroke();
    c.strokeStyle = '#ff5a1f';
    c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - 30, cy + 62); c.stroke();
    T(c, 'XVIII', 40, 98, { size: 64, weight: 400, font: SERIF, align: 'left', color: '#e8c670', spacing: 8 });
    T(c, 'FORGED IN FIRE', 42, 148, { size: 15, weight: 700, align: 'left', spacing: 6, color: '#fff' });
    T(c, 'THE EMBER CHRONOGRAPH', 42, 214, { size: 11, weight: 600, align: 'left', spacing: 3, color: '#a39272' });
  },
  // 9 — Observatory: SKYDECK 100
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#0a1d4a', '#3a3f86', '#e57b56', '#ffc36a']));
    skyline(c, 256, '#0b1024', 99, 50, 170);
    c.fillStyle = '#0b1024';
    c.fillRect(250, 28, 18, 230); c.fillRect(244, 60, 30, 200); c.fillRect(256, 6, 6, 24); // tower
    T(c, 'SKYDECK 100', 30, 52, { size: 38, weight: 900, align: 'left', color: '#fff', shadow: 'rgba(0,0,0,0.6)' });
    T(c, 'Midtown, from above.', 32, 90, { size: 19, weight: 500, align: 'left', color: '#fff' });
    fill(c, '#ffc36a', 340, 196, 150, 34);
    T(c, 'OPEN TIL 2AM', 415, 213, { size: 15, weight: 900, spacing: 2, color: '#0b1024' });
  },
  // 10 — Arena tour: PULSE WORLD TOUR
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#120024', '#3b0060', '#0a0012']));
    beams(c, [[60, 0, 140, 50], [180, 0, 260, 40], [330, 0, 250, 40], [452, 0, 380, 50]], 'rgba(255,60,220,1)', 0.22);
    beams(c, [[256, 0, 256, 120]], 'rgba(80,200,255,1)', 0.12);
    crowd(c, 262, '#06000c', 1010);
    T(c, 'PULSE', 256, 70, { size: 78, weight: 900, spacing: 16, color: '#fff', shadow: 'rgba(255,60,220,0.9)' });
    T(c, 'WORLD TOUR 2026', 256, 122, { size: 18, weight: 800, spacing: 8, color: '#ffe23a' });
    T(c, 'MADISON SQUARE GARDEN · DEC 30 & 31', 256, 156, { size: 15, weight: 700, spacing: 2, color: '#fff' });
    T(c, 'FINAL SHOWS ADDED', 256, 182, { size: 12, weight: 800, spacing: 4, color: '#ff8de8' });
  },
  // 11 — Bank: HARBOR TRUST
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#00402e', '#006b4a', '#00261c']));
    c.fillStyle = '#fff';
    rr(c, 40, 46, 56, 56, 8); c.fill();
    c.fillStyle = '#006b4a';
    c.fillRect(52, 82, 32, 8); c.fillRect(56, 60, 6, 22); c.fillRect(65, 60, 6, 22); c.fillRect(74, 60, 6, 22);
    c.beginPath(); c.moveTo(50, 60); c.lineTo(68, 50); c.lineTo(86, 60); c.fill();
    T(c, 'HARBOR TRUST', 112, 76, { size: 34, weight: 800, align: 'left', color: '#fff', spacing: 2 });
    T(c, 'Bank on New York.', 42, 150, { size: 40, weight: 300, align: 'left', color: '#fff' });
    T(c, 'Open an account in minutes.  Member FDIC', 42, 216, { size: 13, weight: 500, align: 'left', color: '#b8e8d4' });
  },
  // 12 — TKTS: tonight's discounted musicals
  (c) => {
    fill(c, '#0d0d10');
    fill(c, '#e2232f', 0, 0, 150, TH);
    T(c, 'tkts', 75, 92, { size: 54, weight: 900, color: '#fff' });
    T(c, 'TONIGHT', 75, 150, { size: 16, weight: 800, spacing: 3, color: '#fff' });
    T(c, 'MUSICALS', 75, 172, { size: 16, weight: 800, spacing: 3, color: '#fff' });
    const rows = [['LANTERNS', '50%'], ['BIG CITY BLUES', '40%'], ['INCENDIO', '30%'], ['VELVET', '50%'], ['THE HARBOR', '40%']];
    rows.forEach(([n, p], i) => {
      const y = 34 + i * 46;
      T(c, n, 170, y, { size: 22, weight: 700, align: 'left', font: COND, color: '#ffd76a', maxW: 240 });
      T(c, p, 492, y, { size: 24, weight: 800, align: 'right', font: COND, color: '#fff' });
      if (i < rows.length - 1) fill(c, 'rgba(255,255,255,0.12)', 166, y + 22, 330, 1);
    });
  },
  // 13 — MTA subway: Times Sq-42 St lines (real line bullets & colors)
  (c) => {
    fill(c, '#0b0b0c');
    fill(c, '#fff', 0, 22, TW, 2);
    T(c, 'Times Sq–42 St', 28, 64, { size: 40, weight: 700, align: 'left', font: 'Helvetica, Arial, sans-serif', color: '#fff' });
    const lines = [['1', '#EE352E'], ['2', '#EE352E'], ['3', '#EE352E'], ['7', '#B933AD'], ['N', '#FCCC0A'], ['Q', '#FCCC0A'], ['R', '#FCCC0A'], ['W', '#FCCC0A'], ['S', '#808183'], ['A', '#0039A6'], ['C', '#0039A6'], ['E', '#0039A6']];
    lines.forEach(([l, col], i) => {
      const x = 44 + i * 39.5;
      c.fillStyle = col;
      c.beginPath(); c.arc(x, 136, 17, 0, Math.PI * 2); c.fill();
      T(c, l, x, 137, { size: 22, weight: 700, font: 'Helvetica, Arial, sans-serif', color: col === '#FCCC0A' ? '#000' : '#fff' });
    });
    T(c, 'Late nights: trains run every 20 min', 28, 200, { size: 18, weight: 500, align: 'left', color: '#ddd' });
    T(c, 'Check before you go', 28, 228, { size: 13, weight: 500, align: 'left', color: '#999' });
  },
  // 14 — Broadway magic show: VELVET
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#2a0010', '#520022', '#14000a']));
    c.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = 0; x < TW; x += 22) c.fillRect(x, 0, 9, TH); // curtain folds
    glow(c, 256, 120, 150, 'rgba(255,200,120,0.4)');
    T(c, 'VELVET', 256, 104, { size: 80, weight: 400, font: SERIF, spacing: 18, color: '#f7e1a8', shadow: 'rgba(255,190,90,0.8)' });
    T(c, 'THE MAGIC SPECTACULAR', 256, 154, { size: 16, weight: 700, spacing: 6, color: '#fff' });
    T(c, 'PALACE THEATRE · MUST CLOSE JAN 4', 256, 214, { size: 13, weight: 700, spacing: 3, color: '#f7c96a' });
  },
  // 15 — New Year's Eve countdown (live day count from the player's clock)
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#030612', '#0c1838', '#030612']));
    const r = seeded(1515);
    for (let i = 0; i < 70; i++) {
      c.fillStyle = ['#ffd84a', '#ff4d8d', '#4dd2ff', '#ffffff'][i % 4];
      c.globalAlpha = 0.7;
      c.fillRect(r() * TW, r() * TH, 2 + r() * 4, 6 + r() * 6);
    }
    c.globalAlpha = 1;
    glow(c, 410, 100, 90, 'rgba(180,220,255,0.6)');
    c.fillStyle = lin(c, 380, 70, 440, 130, ['#ffffff', '#9ad3ff', '#e0b0ff', '#ffffff']);
    c.beginPath(); c.arc(410, 100, 40, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(30,40,90,0.35)'; c.lineWidth = 1;
    for (let k = -3; k <= 3; k++) {
      c.beginPath(); c.ellipse(410, 100, 40, Math.abs(k) * 12, 0, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.ellipse(410, 100, Math.abs(k) * 12, 40, 0, 0, Math.PI * 2); c.stroke();
    }
    c.fillStyle = '#c9d4e4'; c.fillRect(407, 140, 6, 116);
    T(c, "NEW YEAR'S EVE", 40, 50, { size: 20, weight: 800, align: 'left', spacing: 6, color: '#ffd84a' });
    const now = new Date();
    const nye = new Date(now.getFullYear(), 11, 31);
    const days = Math.max(0, Math.ceil((nye - now) / 86400000));
    T(c, String(now.getFullYear() + 1), 38, 120, { size: 92, weight: 900, align: 'left', color: '#fff', shadow: 'rgba(120,180,255,0.8)' });
    T(c, `${days === 0 ? 'TONIGHT' : days === 1 ? '1 DAY TO GO' : days + ' DAYS TO GO'} · BALL DROP AT MIDNIGHT`, 40, 214, { size: 14, weight: 700, align: 'left', spacing: 2, color: '#cfe0ff' });
  },

  // ---------------- PAGE B (index 16-31): rotates into the same screens ----------------

  // 16 — Streaming series premiere
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#02080c', '#0a2a33', '#04161c']));
    glow(c, 120, 70, 70, 'rgba(220,240,255,0.7)');
    c.fillStyle = '#eef6ff';
    c.beginPath(); c.arc(120, 70, 24, 0, Math.PI * 2); c.fill();
    skyline(c, 256, '#010406', 1616, 40, 120);
    T(c, 'NIGHTFALL', 300, 104, { size: 62, weight: 300, spacing: 12, color: '#e6fbff' });
    T(c, 'SEASON 3', 300, 148, { size: 18, weight: 800, spacing: 8, color: '#5ee0ff' });
    T(c, 'STREAMING DEC 19 · ONLY ON VIVID+', 300, 214, { size: 13, weight: 700, spacing: 2, color: '#fff' });
  },
  // 17 — Nasdaq listing congratulations (real MarketSite ritual)
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#00163f', '#0037a3', '#001033']));
    c.strokeStyle = 'rgba(0,200,255,0.25)';
    c.lineWidth = 2;
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(470, 40, 40 + i * 30, 0, Math.PI * 2); c.stroke(); }
    T(c, 'Nasdaq', 256, 46, { size: 30, weight: 800, color: '#fff' });
    T(c, 'congratulates', 256, 82, { size: 18, weight: 400, color: '#9cc2ff' });
    T(c, 'HALCYON BIOSCIENCES', 256, 128, { size: 40, weight: 800, color: '#fff', maxW: 470 });
    T(c, 'on its initial public offering', 256, 168, { size: 18, weight: 400, color: '#9cc2ff' });
    fill(c, '#00d0ff', 196, 196, 120, 34);
    T(c, 'NASDAQ: HLCY', 256, 213, { size: 15, weight: 800, color: '#001033' });
  },
  // 18 — EASTER EGG: IGNITE energy drink
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#0a0a0a', '#1d0a02', '#0a0a0a']));
    flames(c, 300, 520, 262, 150, 1818, 0.85);
    can(c, 410, 124, 58, 170, '#ff5a00', '#3a0e00', 'IGNITE', '#fff', 'rgba(0,0,0,0.7)');
    T(c, 'IGNITE', 36, 92, { size: 72, weight: 900, italic: true, align: 'left', color: '#ff6a10', stroke: ['#000', 4] });
    T(c, 'ZERO SUGAR. ALL FIRE.', 40, 146, { size: 22, weight: 800, align: 'left', color: '#fff' });
    T(c, 'NEW BLOOD ORANGE', 40, 212, { size: 12, weight: 800, align: 'left', spacing: 4, color: '#ffb36a' });
  },
  // 19 — Broadway play: THE HARBOR
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#1a2632', '#3c5568', '#101820']));
    beams(c, [[410, 96, 0, 30]], 'rgba(255,240,200,1)', 0.25);
    c.fillStyle = '#0c1218';
    c.beginPath(); c.moveTo(400, 100); c.lineTo(420, 100); c.lineTo(432, 210); c.lineTo(388, 210); c.fill();
    fill(c, '#ffe9b0', 402, 88, 16, 14);
    fill(c, '#0a0f14', 0, 204, TW, 52);
    T(c, 'THE HARBOR', 40, 92, { size: 48, weight: 400, font: SERIF, align: 'left', spacing: 6, color: '#fff' });
    T(c, 'A NEW PLAY', 42, 136, { size: 15, weight: 700, align: 'left', spacing: 6, color: '#c8d8e6' });
    billing(c, 42, 156, 300, 'rgba(220,230,240,0.55)', 3);
    T(c, 'BOOTH THEATRE · LIMITED ENGAGEMENT', 40, 230, { size: 13, weight: 700, align: 'left', spacing: 2, color: '#fff' });
  },
  // 20 — Sneakers: STRIDE AIR 9
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#ff3d6e', '#ff7b2e', '#ffc23a']));
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.beginPath(); c.arc(360, 128, 110, 0, Math.PI * 2); c.fill();
    // sneaker silhouette
    c.fillStyle = '#111';
    c.beginPath();
    c.moveTo(250, 170); c.quadraticCurveTo(262, 104, 310, 98); c.lineTo(360, 120);
    c.quadraticCurveTo(420, 128, 470, 160); c.quadraticCurveTo(486, 176, 470, 186);
    c.lineTo(256, 186); c.closePath(); c.fill();
    c.fillStyle = '#fff';
    c.fillRect(252, 182, 222, 10);
    c.strokeStyle = '#ff3d6e'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(300, 160); c.quadraticCurveTo(380, 120, 450, 168); c.stroke();
    T(c, 'STRIDE', 34, 76, { size: 56, weight: 900, italic: true, align: 'left', color: '#fff' });
    T(c, 'AIR 9', 36, 124, { size: 32, weight: 800, italic: true, align: 'left', color: '#111' });
    T(c, 'Run the city.', 36, 214, { size: 18, weight: 700, align: 'left', color: '#fff' });
  },
  // 21 — Late-night fast food
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#ffcc00', '#ffb000']));
    // burger
    const cx = 380, cy = 140;
    c.fillStyle = '#d98a2b'; c.beginPath(); c.ellipse(cx, cy - 32, 92, 46, 0, Math.PI, 0); c.fill();
    c.fillStyle = '#5ab030'; c.fillRect(cx - 98, cy - 34, 196, 10);
    c.fillStyle = '#ffd23a'; c.beginPath(); c.moveTo(cx - 96, cy - 24); c.lineTo(cx + 96, cy - 24); c.lineTo(cx + 70, cy - 4); c.lineTo(cx - 70, cy - 4); c.fill();
    c.fillStyle = '#4a2410'; rr(c, cx - 96, cy - 18, 192, 30, 12); c.fill();
    c.fillStyle = '#c47a28'; rr(c, cx - 90, cy + 14, 180, 30, 14); c.fill();
    c.fillStyle = '#fff5d0';
    for (let i = 0; i < 12; i++) { c.beginPath(); c.ellipse(cx - 60 + (i % 6) * 24, cy - 56 + Math.floor(i / 6) * 14, 3, 1.6, 0.4, 0, Math.PI * 2); c.fill(); }
    T(c, 'THE', 34, 54, { size: 22, weight: 900, align: 'left', color: '#c8102e' });
    T(c, 'MIDNIGHT', 32, 98, { size: 52, weight: 900, align: 'left', color: '#c8102e' });
    T(c, 'STACK', 32, 148, { size: 52, weight: 900, align: 'left', color: '#1a1a1a' });
    fill(c, '#c8102e', 32, 190, 190, 40);
    T(c, 'OPEN 24 HOURS', 127, 211, { size: 18, weight: 900, color: '#fff' });
  },
  // 22 — Laptop / on-device AI: HYPERION
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#05070f', '#0e1630', '#05070f']));
    c.strokeStyle = 'rgba(82,196,255,0.12)';
    for (let i = 0; i < TW; i += 24) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, TH); c.stroke(); }
    for (let i = 0; i < TH; i += 24) { c.beginPath(); c.moveTo(0, i); c.lineTo(TW, i); c.stroke(); }
    glow(c, 380, 120, 140, 'rgba(82,196,255,0.4)');
    c.fillStyle = '#1c2230'; c.beginPath(); c.moveTo(280, 190); c.lineTo(480, 190); c.lineTo(500, 204); c.lineTo(260, 204); c.fill();
    rr(c, 296, 64, 168, 122, 6); c.fillStyle = '#0a0d14'; c.fill();
    fill(c, lin(c, 300, 68, 460, 182, ['#1b2cff', '#52c4ff', '#b45cff']), 302, 70, 156, 110);
    T(c, 'HYPERION', 36, 88, { size: 46, weight: 300, align: 'left', spacing: 6, color: '#fff' });
    T(c, 'Your AI. On device.', 38, 132, { size: 20, weight: 500, align: 'left', color: '#8fdcff' });
    T(c, 'HYPERION BOOK X · FROM $1,299', 38, 214, { size: 12, weight: 700, align: 'left', spacing: 2, color: '#8a93b0' });
  },
  // 23 — EASTER EGG: breaking news flash
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#0b1a3a', '#081128']));
    // grainy "eyewitness" sky shot with a fiery streak between towers
    skyline(c, 168, '#030712', 2323, 50, 150);
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(255,120,30,0.9)';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(150, 40); c.quadraticCurveTo(250, 120, 360, 50); c.stroke();
    c.restore();
    glow(c, 360, 50, 26, 'rgba(255,170,60,1)');
    fill(c, '#c8102e', 0, 168, 150, 34);
    T(c, 'BREAKING', 75, 186, { size: 20, weight: 900, spacing: 2, color: '#fff' });
    fill(c, '#fff', 150, 168, 362, 34);
    T(c, 'LIVE · MIDTOWN · 12:04 AM', 162, 186, { size: 15, weight: 800, align: 'left', color: '#c8102e' });
    fill(c, 'rgba(5,10,25,0.92)', 0, 202, TW, 54);
    T(c, '"MAN ON FIRE" SEEN SWINGING ABOVE BROADWAY', 14, 228, { size: 22, weight: 800, align: 'left', font: COND, color: '#fff', maxW: 484 });
    T(c, 'CHANNEL 9', 494, 22, { size: 14, weight: 900, align: 'right', color: '#fff' });
  },
  // 24 — Fragrance: NOIR N°7
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#000', '#1a1408', '#000']));
    glow(c, 380, 140, 120, 'rgba(255,200,110,0.35)');
    const bx = 340, by = 80;
    c.fillStyle = lin(c, bx, 0, bx + 80, 0, ['rgba(255,220,150,0.25)', 'rgba(255,240,210,0.7)', 'rgba(180,130,60,0.35)']);
    rr(c, bx, by, 80, 120, 6); c.fill();
    c.fillStyle = 'rgba(80,50,10,0.55)'; rr(c, bx + 8, by + 30, 64, 82, 4); c.fill();
    c.fillStyle = lin(c, bx + 24, 0, bx + 56, 0, ['#8a6a2a', '#f0d68f', '#6a4e18']);
    c.fillRect(bx + 24, by - 34, 32, 36);
    T(c, 'N°7', bx + 40, by + 70, { size: 18, weight: 400, font: SERIF, color: '#f0d68f' });
    T(c, 'NOIR', 40, 100, { size: 72, weight: 400, font: SERIF, align: 'left', spacing: 16, color: '#f0d68f' });
    T(c, 'EAU DE PARFUM', 44, 152, { size: 14, weight: 600, align: 'left', spacing: 7, color: '#fff' });
    T(c, 'THE NEW FRAGRANCE', 44, 214, { size: 11, weight: 600, align: 'left', spacing: 4, color: '#9a8a66' });
  },
  // 25 — Airline: JFK -> Paris
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#0a4fd6', '#3b8bff', '#a8d4ff']));
    c.fillStyle = 'rgba(255,255,255,0.6)';
    for (const [x, y, s] of [[90, 200, 1], [300, 220, 1.4], [460, 190, 0.9]]) {
      c.beginPath(); c.ellipse(x, y, 60 * s, 16 * s, 0, 0, Math.PI * 2); c.fill();
    }
    // jet silhouette
    c.save();
    c.translate(380, 86); c.rotate(-0.12); c.fillStyle = '#fff';
    rr(c, -80, -9, 160, 18, 9); c.fill();
    c.beginPath(); c.moveTo(-10, 0); c.lineTo(30, 0); c.lineTo(-20, 52); c.lineTo(-38, 52); c.fill();
    c.beginPath(); c.moveTo(-10, 0); c.lineTo(30, 0); c.lineTo(-20, -40); c.lineTo(-34, -40); c.fill();
    c.beginPath(); c.moveTo(-66, 0); c.lineTo(-80, -30); c.lineTo(-90, -30); c.lineTo(-80, 0); c.fill();
    c.restore();
    T(c, 'JFK → PARIS', 34, 70, { size: 42, weight: 900, align: 'left', color: '#fff' });
    T(c, 'Nonstop, every night.', 36, 112, { size: 20, weight: 500, align: 'left', color: '#fff' });
    T(c, 'FROM $489', 36, 160, { size: 26, weight: 900, align: 'left', color: '#ffe14a' });
    T(c, 'AEROLINE', 36, 224, { size: 18, weight: 900, align: 'left', spacing: 6, color: '#0a2a6e' });
  },
  // 26 — Movie: IRONCLAD
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#0c0c0e', '#3a1e0a', '#0c0c0e']));
    glow(c, 256, 230, 220, 'rgba(255,120,30,0.45)');
    c.fillStyle = '#050506';
    c.beginPath(); c.moveTo(256, 30); c.lineTo(296, 70); c.lineTo(286, 170); c.lineTo(256, 196); c.lineTo(226, 170); c.lineTo(216, 70); c.fill();
    T(c, 'IRONCLAD', 256, 112, { size: 76, weight: 900, spacing: 10, color: lin(c, 0, 80, 0, 140, ['#f2f2f2', '#9aa0a8']), maxW: 490 });
    T(c, 'ONLY IN THEATERS DECEMBER 18', 256, 168, { size: 15, weight: 800, spacing: 4, color: '#ffb066' });
    billing(c, 120, 192, 272, 'rgba(255,255,255,0.5)', 3);
    fill(c, '#fff', 456, 222, 40, 18);
    T(c, 'PG-13', 476, 231, { size: 11, weight: 900, color: '#000' });
  },
  // 27 — Insurance
  (c) => {
    fill(c, lin(c, 0, 0, TW, 0, ['#0047bb', '#0072ff']));
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(420, 50); c.lineTo(470, 66); c.lineTo(466, 140); c.quadraticCurveTo(448, 188, 420, 202); c.quadraticCurveTo(392, 188, 374, 140); c.lineTo(370, 66); c.closePath(); c.fill();
    c.fillStyle = '#0060e6';
    c.beginPath(); c.moveTo(420, 72); c.lineTo(450, 82); c.lineTo(448, 136); c.quadraticCurveTo(438, 166, 420, 178); c.fill();
    T(c, 'The city is loud.', 34, 74, { size: 34, weight: 700, align: 'left', color: '#fff' });
    T(c, "We've got you covered.", 34, 116, { size: 28, weight: 400, align: 'left', color: '#cfe1ff' });
    T(c, 'SHIELDWELL', 34, 206, { size: 26, weight: 900, align: 'left', spacing: 3, color: '#fff' });
    T(c, 'AUTO · HOME · RENTERS', 220, 207, { size: 11, weight: 700, align: 'left', spacing: 2, color: '#cfe1ff' });
  },
  // 28 — TKTS: tonight's plays
  (c) => {
    fill(c, '#0d0d10');
    fill(c, '#e2232f', 0, 0, 150, TH);
    T(c, 'tkts', 75, 92, { size: 54, weight: 900, color: '#fff' });
    T(c, 'TONIGHT', 75, 150, { size: 16, weight: 800, spacing: 3, color: '#fff' });
    T(c, 'PLAYS', 75, 172, { size: 16, weight: 800, spacing: 3, color: '#fff' });
    const rows = [['THE HARBOR', '40%'], ['A SMALL ROOM', '50%'], ['GLASS HOUSES', '30%'], ['NORTH RIVER', '50%'], ['8:00 PM CURTAIN', '']];
    rows.forEach(([n, p], i) => {
      const y = 34 + i * 46;
      T(c, n, 170, y, { size: 22, weight: 700, align: 'left', font: COND, color: i === 4 ? '#9aa' : '#ffd76a', maxW: 240 });
      if (p) T(c, p, 492, y, { size: 24, weight: 800, align: 'right', font: COND, color: '#fff' });
      if (i < rows.length - 1) fill(c, 'rgba(255,255,255,0.12)', 166, y + 22, 330, 1);
    });
  },
  // 29 — Food delivery app
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#ff4f3b', '#ff2a68']));
    phone(c, 400, 132, 92, 186, (x, y, w, h) => {
      fill(c, '#fff', x, y, w, h);
      fill(c, '#ff4f3b', x, y, w, 34);
      for (let i = 0; i < 4; i++) {
        fill(c, ['#ffd0a8', '#c6f0c0', '#ffe2a0', '#ffc6d6'][i], x + 8, y + 44 + i * 34, 26, 26);
        fill(c, '#d8d8de', x + 40, y + 50 + i * 34, w - 50, 5);
        fill(c, '#ececf0', x + 40, y + 60 + i * 34, w - 64, 4);
      }
    });
    T(c, 'Midnight cravings?', 34, 72, { size: 34, weight: 800, align: 'left', color: '#fff' });
    T(c, 'Delivered in 20 min.', 34, 114, { size: 26, weight: 400, align: 'left', color: '#fff' });
    rr(c, 34, 176, 190, 44, 22); c.fillStyle = '#fff'; c.fill();
    T(c, 'DASHBITE', 129, 199, { size: 20, weight: 900, spacing: 2, color: '#ff2a68' });
  },
  // 30 — Immersive art exhibition
  (c) => {
    fill(c, lin(c, 0, 0, TW, TH, ['#0a1450', '#1b2f8a', '#0a1040']));
    c.lineWidth = 5;
    for (let i = 0; i < 26; i++) {
      c.strokeStyle = i % 3 === 0 ? 'rgba(255,214,90,0.55)' : 'rgba(110,170,255,0.4)';
      c.beginPath();
      const cx = (i * 73) % TW, cy = 30 + ((i * 41) % 120);
      c.arc(cx, cy, 18 + (i % 4) * 9, i * 0.6, i * 0.6 + 4.2);
      c.stroke();
    }
    for (const [x, y] of [[80, 50], [200, 30], [440, 60], [330, 26]]) {
      glow(c, x, y, 26, 'rgba(255,230,120,0.9)');
    }
    T(c, 'STARRY NIGHTS', 256, 140, { size: 52, weight: 800, spacing: 4, color: '#ffe27a', shadow: 'rgba(0,0,40,0.9)' });
    T(c, 'THE IMMERSIVE EXPERIENCE', 256, 186, { size: 15, weight: 700, spacing: 6, color: '#fff' });
    T(c, 'TICKETS ON SALE NOW · PIER 36', 256, 222, { size: 12, weight: 700, spacing: 3, color: '#c8d6ff' });
  },
  // 31 — Weather
  (c) => {
    fill(c, lin(c, 0, 0, 0, TH, ['#071226', '#10254a']));
    T(c, 'NEW YORK CITY', 30, 34, { size: 16, weight: 800, align: 'left', spacing: 4, color: '#9fc3ff' });
    c.fillStyle = '#e6eeff';
    c.beginPath(); c.arc(84, 120, 34, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#10254a';
    c.beginPath(); c.arc(100, 108, 30, 0, Math.PI * 2); c.fill();
    T(c, '34°', 142, 122, { size: 80, weight: 300, align: 'left', color: '#fff' });
    T(c, 'Clear · Wind NW 8 mph', 32, 196, { size: 16, weight: 500, align: 'left', color: '#cfe0ff' });
    const days = [['THU', '41°', '30°'], ['FRI', '38°', '27°'], ['SAT', '44°', '33°']];
    days.forEach(([d, hi, lo], i) => {
      const x = 330 + i * 60;
      fill(c, 'rgba(255,255,255,0.07)', x - 26, 70, 52, 120);
      T(c, d, x, 90, { size: 13, weight: 800, color: '#9fc3ff' });
      T(c, hi, x, 134, { size: 22, weight: 600, color: '#fff' });
      T(c, lo, x, 166, { size: 16, weight: 500, color: '#8aa0c8' });
    });
  },
];

export function createBillboardAtlas() {
  const W = COLS * TW;
  const H = PAGE_ROWS * 2 * TH;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  ADS.forEach((draw, idx) => {
    const x = (idx % COLS) * TW;
    const y = Math.floor(idx / COLS) * TH;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, TW, TH);
    ctx.clip();
    draw(ctx);
    // LED panel seams + dark bezel so mip levels never bleed between tiles
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let sx = 64; sx < TW; sx += 64) ctx.fillRect(sx, 0, 1, TH);
    for (let sy = 64; sy < TH; sy += 64) ctx.fillRect(0, sy, TW, 1);
    ctx.strokeStyle = '#050608';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, TW, TH);
    ctx.restore();
  });

  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  // cols/rows describe UV layout; pageTiles = ads per page (page B lives 0.5 below in V)
  return { map: t, cols: COLS, rows: PAGE_ROWS * 2, pageTiles: COLS * PAGE_ROWS };
}

// Billboard material: HDR-bright LED screens (bloom picks up highlights), each screen
// rotating between its page-A and page-B ad on its own schedule with a short crossfade,
// plus a fine LED pixel grid that only appears up close.
export function createBillboardMaterial(atlas) {
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.MeshBasicMaterial({ map: atlas.map, toneMapped: false });
  mat.color.setScalar(1.45);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_MAP
  vec2 bbUv = vMapUv;
  float tileCol = floor(bbUv.x * ${COLS.toFixed(1)});
  float tileRow = floor((1.0 - bbUv.y) * ${(PAGE_ROWS * 2).toFixed(1)});
  float tileId = tileCol + tileRow * ${COLS.toFixed(1)};
  float period = 9.0 + fract(sin(tileId * 91.7) * 4375.85) * 6.0;
  float cyc = mod(uTime + fract(sin(tileId * 12.9898) * 43758.5453) * 2.0 * period, 2.0 * period);
  float pageB = smoothstep(period - 0.35, period, cyc) * (1.0 - smoothstep(2.0 * period - 0.35, 2.0 * period, cyc));
  vec4 adA = texture2D(map, bbUv);
  vec4 adB = texture2D(map, bbUv - vec2(0.0, 0.5));
  vec4 sampledDiffuseColor = mix(adA, adB, pageB);
  vec2 led = bbUv * vec2(${(COLS * TW / 2).toFixed(1)}, ${(PAGE_ROWS * 2 * TH / 2).toFixed(1)});
  vec2 ledF = abs(fract(led) - 0.5);
  float ledFade = 1.0 - smoothstep(0.25, 0.6, max(fwidth(led).x, fwidth(led).y));
  sampledDiffuseColor.rgb *= 1.0 - 0.35 * ledFade * smoothstep(0.32, 0.5, max(ledF.x, ledF.y));
  diffuseColor *= sampledDiffuseColor;
#endif`,
      );
  };
  return {
    material: mat,
    update(dt) {
      uniforms.uTime.value += dt;
    },
  };
}
