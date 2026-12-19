// DOM overlay for the Kingpin fight: boss health, objective, hero health,
// screen-space markers for the boss and the power cells, banners and the victory card.
// Self-contained: injects its own markup and styles.

const CSS = `
#boss-ui { position: fixed; inset: 0; pointer-events: none; z-index: 38; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; }
#boss-ui.hidden { display: none; }
.bh-top { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); width: min(560px, 54vw); text-align: center; transition: opacity .4s; }
.bh-top.off { opacity: 0; }
.bh-name { font: 800 13px/1 system-ui, sans-serif; letter-spacing: .32em; text-transform: uppercase; text-shadow: 0 2px 8px #000; }
.bh-name small { font-weight: 600; letter-spacing: .18em; color: rgba(255,210,170,.8); margin-left: 10px; }
.bh-bar { position: relative; height: 12px; margin-top: 7px; border-radius: 3px; background: rgba(8,8,12,.75); border: 1px solid rgba(255,255,255,.22); overflow: hidden; box-shadow: 0 3px 14px rgba(0,0,0,.5); }
.bh-fill { position: absolute; inset: 0; transform-origin: left; background: linear-gradient(90deg, #a2122b, #ff3d3d 60%, #ff8a3d); transition: transform .25s ease-out; }
.bh-lag { position: absolute; inset: 0; transform-origin: left; background: rgba(255,240,200,.75); transition: transform .9s ease-in .25s; }
.bh-shield { position: absolute; inset: 0; background: repeating-linear-gradient(115deg, rgba(110,220,255,.55) 0 6px, rgba(60,140,255,.25) 6px 12px); opacity: 0; transition: opacity .3s; }
.bh-bar.shielded .bh-shield { opacity: 1; }
.bh-notch { position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(0,0,0,.8); }
.bh-status { margin-top: 7px; font-size: 12px; font-weight: 600; letter-spacing: .04em; color: rgba(255,236,214,.92); text-shadow: 0 1px 6px #000; }
.bh-cells { display: inline-flex; gap: 6px; margin-left: 8px; vertical-align: middle; }
.bh-cell { width: 10px; height: 10px; transform: rotate(45deg); border: 1.5px solid rgba(255,140,60,.9); }
.bh-cell.lit { background: rgba(255,120,30,.35); box-shadow: 0 0 8px rgba(255,120,30,.8); }
.bh-cell.charged { border-color: #6fe8ff; background: #6fe8ff; box-shadow: 0 0 10px #6fe8ff; }
.bh-cell.done { border-color: rgba(255,255,255,.35); background: rgba(255,255,255,.35); }
.bh-hp { position: absolute; bottom: 22px; left: 50%; transform: translateX(-50%); width: 240px; text-align: center; transition: opacity .4s; }
.bh-hp.off { opacity: 0; }
.bh-hp-bar { height: 7px; border-radius: 4px; background: rgba(8,8,12,.7); border: 1px solid rgba(255,255,255,.2); overflow: hidden; }
.bh-hp-fill { height: 100%; transform-origin: left; background: linear-gradient(90deg, #ff7a1a, #ffc35a); transition: transform .15s; }
.bh-hp-fill.low { background: linear-gradient(90deg, #ff2a2a, #ff6a3d); }
.bh-hp-label { font-size: 10px; letter-spacing: .2em; text-transform: uppercase; color: rgba(255,255,255,.6); margin-bottom: 4px; }
.bh-vignette { position: absolute; inset: 0; background: radial-gradient(ellipse at center, transparent 45%, rgba(200,0,20,.65)); opacity: 0; }
.bh-ko { position: absolute; inset: 0; background: rgba(30,0,4,.85); opacity: 0; transition: opacity .35s; }
.bh-banner { position: absolute; top: 30%; left: 0; right: 0; text-align: center; opacity: 0; transition: opacity .35s, transform .35s; transform: translateY(8px); }
.bh-banner.show { opacity: 1; transform: none; }
.bh-banner h2 { margin: 0; font: 900 clamp(28px, 5vw, 58px)/1 system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #fff; text-shadow: 0 0 24px rgba(255,90,30,.85), 0 4px 18px #000; }
.bh-banner p { margin: 10px 0 0; font-size: 15px; font-weight: 600; color: rgba(255,226,200,.95); text-shadow: 0 2px 10px #000; }
.bh-toast { position: absolute; top: 58%; left: 0; right: 0; text-align: center; font-size: 13px; font-weight: 700; letter-spacing: .08em; color: #9fe9ff; text-shadow: 0 2px 8px #000; opacity: 0; transition: opacity .2s; }
.bh-toast.show { opacity: 1; }
.bh-marker { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; font-weight: 700; text-shadow: 0 1px 4px #000; will-change: transform; }
.bh-marker i { width: 14px; height: 14px; transform: rotate(45deg); border: 2px solid #ff8a2a; background: rgba(255,120,30,.3); box-shadow: 0 0 12px rgba(255,120,30,.9); }
.bh-marker.charged i { border-color: #6fe8ff; background: rgba(111,232,255,.5); box-shadow: 0 0 12px #6fe8ff; }
.bh-marker.boss i { border-radius: 50%; transform: none; border-color: #ff3d3d; background: rgba(255,40,40,.35); box-shadow: 0 0 14px rgba(255,40,40,.9); }
.bh-marker.edge { opacity: .85; }
.bh-win { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(40,12,0,.55), rgba(0,0,0,.82)); opacity: 0; transition: opacity .8s; }
.bh-win.show { opacity: 1; }
.bh-win-card { text-align: center; padding: 28px 40px; border-radius: 14px; border: 1px solid rgba(255,190,120,.35); background: rgba(14,10,8,.75); box-shadow: 0 10px 50px rgba(0,0,0,.6), 0 0 60px rgba(255,100,20,.25); }
.bh-win-card h1 { margin: 0; font: 900 clamp(30px, 5vw, 60px)/1 system-ui, sans-serif; letter-spacing: .12em; color: #ffd27a; text-shadow: 0 0 30px rgba(255,140,40,.8); }
.bh-win-card .sub { margin-top: 10px; font-size: 16px; color: rgba(255,240,220,.9); }
.bh-win-card .stats { margin-top: 18px; display: flex; gap: 28px; justify-content: center; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.6); }
.bh-win-card .stats b { display: block; margin-top: 4px; font-size: 22px; letter-spacing: 0; color: #fff; }
.bh-win-card .again { margin-top: 20px; font-size: 12px; letter-spacing: .2em; text-transform: uppercase; color: rgba(255,200,150,.85); }
`;

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function createBossHud() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'boss-ui';
  root.className = 'hidden';
  root.innerHTML = `
    <div class="bh-vignette"></div>
    <div class="bh-markers"></div>
    <div class="bh-top off">
      <div class="bh-name">Kingpin<small></small></div>
      <div class="bh-bar"><div class="bh-lag"></div><div class="bh-fill"></div><div class="bh-shield"></div>
        <div class="bh-notch" style="left:33.33%"></div><div class="bh-notch" style="left:66.66%"></div></div>
      <div class="bh-status"></div>
    </div>
    <div class="bh-toast"></div>
    <div class="bh-banner"><h2></h2><p></p></div>
    <div class="bh-hp off"><div class="bh-hp-label">Health</div><div class="bh-hp-bar"><div class="bh-hp-fill"></div></div></div>
    <div class="bh-ko"></div>
    <div class="bh-win"><div class="bh-win-card">
      <h1>Kingpin Defeated</h1>
      <div class="sub">Times Square is free. The city is yours.</div>
      <div class="stats"><div>Time<b class="w-time"></b></div><div>Shields broken<b class="w-shields"></b></div><div>Crew<b class="w-crew"></b></div></div>
      <div class="again">Press Enter to fight again</div>
    </div></div>`;
  document.body.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const el = {
    top: $('.bh-top'), phase: $('.bh-name small'), bar: $('.bh-bar'), fill: $('.bh-fill'), lag: $('.bh-lag'),
    status: $('.bh-status'), toast: $('.bh-toast'),
    banner: $('.bh-banner'), bannerH: $('.bh-banner h2'), bannerP: $('.bh-banner p'),
    hp: $('.bh-hp'), hpFill: $('.bh-hp-fill'), vignette: $('.bh-vignette'), ko: $('.bh-ko'),
    win: $('.bh-win'), wTime: $('.w-time'), wShields: $('.w-shields'), wCrew: $('.w-crew'),
    markers: $('.bh-markers'),
  };

  let bannerTimer = 0, toastTimer = 0, flash = 0;
  const markerPool = [];
  let lastStatus = '';
  let lastVis = false, lastEngaged = false, lastShielded = false, lastPhase = '';
  let lastBossFill = '', lastHeroShow = false, lastHeroFill = '', lastHeroLow = false;
  let lastFlashStr = '0.000', lastBannerShow = false, lastToastShow = false, lastWin = false;

  function banner(title, sub = '', seconds = 3.2) {
    el.bannerH.textContent = title;
    el.bannerP.textContent = sub;
    if (!lastBannerShow) { lastBannerShow = true; el.banner.classList.add('show'); }
    bannerTimer = seconds;
  }

  function toast(text, seconds = 1.2) {
    el.toast.textContent = text;
    if (!lastToastShow) { lastToastShow = true; el.toast.classList.add('show'); }
    toastTimer = seconds;
  }

  function setStatus(html) {
    if (html === lastStatus) return;
    lastStatus = html;
    el.status.innerHTML = html;
  }

  function marker(i) {
    let m = markerPool[i];
    if (!m) {
      m = document.createElement('div');
      m.className = 'bh-marker';
      m.innerHTML = '<i></i><span></span>';
      m.label = m.querySelector('span');
      m._vis = true;
      m._cls = 'bh-marker';
      el.markers.appendChild(m);
      markerPool[i] = m;
    }
    return m;
  }

  return {
    banner,
    toast,
    setVisible(v) {
      const b = Boolean(v);
      if (b === lastVis) return;
      lastVis = b;
      root.classList.toggle('hidden', !b);
    },
    damageFlash(amount) { flash = Math.min(1, flash + amount); },
    setKO(v) { el.ko.style.opacity = v ? '1' : '0'; },
    /**
     * boss: { engaged, hp, mhp, ph, shielded, phaseLabel } | status: html
     * hero: { hp, show }
     * markers: [{ x, y, text, kind, edge }] (screen px)
     */
    update(dt, { boss, status, hero, markers, win }) {
      const eng = Boolean(boss.engaged);
      if (eng !== lastEngaged) { lastEngaged = eng; el.top.classList.toggle('off', !eng); }
      if (eng) {
        const f = (boss.mhp ? Math.max(0, boss.hp / boss.mhp) : 0).toFixed(4);
        if (f !== lastBossFill) {
          lastBossFill = f;
          el.fill.style.transform = `scaleX(${f})`;
          el.lag.style.transform = `scaleX(${f})`;
        }
        const sh = Boolean(boss.shielded);
        if (sh !== lastShielded) { lastShielded = sh; el.bar.classList.toggle('shielded', sh); }
        if (boss.phaseLabel !== lastPhase) { lastPhase = boss.phaseLabel; el.phase.textContent = boss.phaseLabel; }
      }
      setStatus(status);

      const hShow = Boolean(hero.show);
      if (hShow !== lastHeroShow) { lastHeroShow = hShow; el.hp.classList.toggle('off', !hShow); }
      if (hShow) {
        const hf = Math.max(0, hero.hp / 100).toFixed(3);
        if (hf !== lastHeroFill) { lastHeroFill = hf; el.hpFill.style.transform = `scaleX(${hf})`; }
        const low = hero.hp < 35;
        if (low !== lastHeroLow) { lastHeroLow = low; el.hpFill.classList.toggle('low', low); }
      }

      if (flash > 0.0005) {
        flash *= Math.exp(-dt * 3);
        if (flash < 0.0005) flash = 0;
      }
      const fStr = flash.toFixed(3);
      if (fStr !== lastFlashStr) { lastFlashStr = fStr; el.vignette.style.opacity = fStr; }

      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0 && lastBannerShow) { lastBannerShow = false; el.banner.classList.remove('show'); }
      }
      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0 && lastToastShow) { lastToastShow = false; el.toast.classList.remove('show'); }
      }

      for (let i = 0; i < markers.length; i++) {
        const mk = markers[i];
        const m = marker(i);
        if (!m._vis) { m._vis = true; m.style.display = ''; }
        m.style.transform = `translate3d(${mk.x.toFixed(1)}px, ${mk.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        const cls = `bh-marker ${mk.kind}${mk.edge ? ' edge' : ''}`;
        if (m._cls !== cls) { m._cls = cls; m.className = cls; }
        if (m.label.textContent !== mk.text) m.label.textContent = mk.text;
      }
      for (let i = markers.length; i < markerPool.length; i++) {
        const m = markerPool[i];
        if (m._vis) { m._vis = false; m.style.display = 'none'; }
      }

      const wShow = Boolean(win);
      if (wShow !== lastWin) { lastWin = wShow; el.win.classList.toggle('show', wShow); }
      if (wShow) {
        el.wTime.textContent = fmtTime(win.time);
        el.wShields.textContent = String(win.shields);
        el.wCrew.textContent = win.crew === 1 ? 'Solo' : `${win.crew} heroes`;
      }
    },
  };
}
