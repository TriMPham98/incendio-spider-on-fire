import * as THREE from 'three';
import { WORLD } from '../world/config.js';

// ===========================================================================
// Player visibility & tactical tracking HUD:
//   1. Heading-up Midtown mini-map radar (pre-rendered static map layer -> <0.05ms/frame)
//   2. Screen-space player beacons (visible through skyscrapers with occluded state)
//      + off-screen directional edge arrows with callsign, distance, and elevation hint
//   3. Live distance updates in the multiplayer roster
// ===========================================================================

const RADAR_SIZE = 148;
const RADAR_WORLD_RADIUS = 135; // meters visible from center to radar rim

export function createPlayerTracker({ camera, player, multiplayer }) {
  const markerLayer = document.getElementById('player-markers');
  const radarCanvas = document.getElementById('minimap-canvas');
  const radarCtx = radarCanvas?.getContext('2d') ?? null;

  // Pre-render the static Midtown map geometry once onto a cached offscreen canvas!
  const MAP_RES = 320;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = mapCanvas.height = MAP_RES;
  const mctx = mapCanvas.getContext('2d');
  const { land } = WORLD;
  const span = Math.max(land.maxX - land.minX, land.maxZ - land.minZ) + 24;
  const toMap = (wx, wz) => [
    MAP_RES * 0.5 + (wx / span) * MAP_RES,
    MAP_RES * 0.5 + (wz / span) * MAP_RES,
  ];
  const scaleM = MAP_RES / span;

  function bakeStaticMap() {
    mctx.clearRect(0, 0, MAP_RES, MAP_RES);
    // Roadway base
    mctx.fillStyle = '#151822';
    mctx.fillRect(0, 0, MAP_RES, MAP_RES);

    const [bx, bz] = toMap(-40, -40);
    mctx.fillStyle = 'rgba(255, 224, 170, 0.14)';
    mctx.fillRect(bx, bz, 80 * scaleM, 80 * scaleM);
    mctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    for (const center of WORLD.streets) {
      const [a, b] = toMap(center - 10, land.minZ);
      mctx.fillRect(a, b, 20 * scaleM, 300 * scaleM);
      mctx.fillRect(b, a, 300 * scaleM, 20 * scaleM);
    }

    // Building footprints
    for (const fp of WORLD.mapFootprints) {
      const [x0, z0] = toMap(fp.x0, fp.z0);
      const w = (fp.x1 - fp.x0) * scaleM;
      const d = (fp.z1 - fp.z0) * scaleM;
      if (fp.kind === 'landmark') {
        mctx.fillStyle = 'rgba(255, 196, 74, 0.55)';
        mctx.strokeStyle = 'rgba(255, 220, 120, 0.9)';
      } else {
        mctx.fillStyle = 'rgba(98, 118, 152, 0.42)';
        mctx.strokeStyle = 'rgba(155, 182, 224, 0.35)';
      }
      mctx.lineWidth = 1;
      mctx.fillRect(x0, z0, w, d);
      mctx.strokeRect(x0 + 0.5, z0 + 0.5, Math.max(0, w - 1), Math.max(0, d - 1));
    }

    // Mark the sanctuary and its south entrance.
    const [cx, cz] = toMap(0, -6);
    mctx.fillStyle = '#fff4ce';
    mctx.fillRect(cx - 2, cz - 11, 4, 22);
    mctx.fillRect(cx - 8, cz - 5, 16, 4);
    mctx.fillRect(cx - 4, toMap(0, 16)[1], 8, 3);

    // Playable perimeter boundary ring
    const [lx0, lz0] = toMap(land.minX, land.minZ);
    mctx.strokeStyle = 'rgba(255, 128, 64, 0.38)';
    mctx.lineWidth = 2;
    mctx.strokeRect(lx0, lz0, (land.maxX - land.minX) * scaleM, (land.maxZ - land.minZ) * scaleM);
  }
  bakeStaticMap();

  // Setup crisp HiDPI radar canvas & cached viewport dimensions (avoid per-frame layout reads)
  let radarDpr = 1;
  let coneGrd = null;
  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let radarDirty = true;
  function resizeRadar() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    if (!radarCanvas) return;
    radarDpr = Math.min(window.devicePixelRatio || 1, 2);
    radarCanvas.width = Math.round(RADAR_SIZE * radarDpr);
    radarCanvas.height = Math.round(RADAR_SIZE * radarDpr);
    radarCanvas.style.width = `${RADAR_SIZE}px`;
    radarCanvas.style.height = `${RADAR_SIZE}px`;
    if (radarCtx) {
      const half = RADAR_SIZE * 0.5;
      coneGrd = radarCtx.createRadialGradient(half, half, 4, half, half, half * 0.72);
      coneGrd.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      coneGrd.addColorStop(1, 'rgba(255, 255, 255, 0)');
    }
    radarDirty = true;
  }
  resizeRadar();

  // DOM marker pool keyed by remote player id
  const markers = new Map(); // id -> { el, arrowEl, labelEl, distEl, occluded, lastText }

  function ensureMarker(r) {
    let m = markers.get(r.id);
    if (m) return m;
    if (!markerLayer) return null;

    const el = document.createElement('div');
    el.className = 'p-marker';
    el.style.setProperty('--p-col', r.palette.css);

    const arrowEl = document.createElement('span');
    arrowEl.className = 'p-marker-arrow';

    const pill = document.createElement('div');
    pill.className = 'p-marker-pill';

    const dot = document.createElement('span');
    dot.className = 'p-marker-dot';

    const labelEl = document.createElement('span');
    labelEl.className = 'p-marker-name';
    labelEl.textContent = r.name;

    const distEl = document.createElement('span');
    distEl.className = 'p-marker-dist';

    pill.append(dot, labelEl, distEl);
    el.append(pill, arrowEl);
    markerLayer.appendChild(el);

    m = { el, arrowEl, labelEl, distEl, occluded: false, lastDist: '', lastName: r.name };
    markers.set(r.id, m);
    return m;
  }

  function pruneMarkers(activeIds) {
    for (const [id, m] of markers) {
      if (!activeIds.has(id)) {
        m.el.remove();
        markers.delete(id);
      }
    }
  }

  // Reusable scratch vectors (zero per-frame GC)
  const _proj = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const _toTarget = new THREE.Vector3();
  const _rayDir = new THREE.Vector3();
  const _activeIds = new Set();

  let losTimer = 0;
  let rosterTimer = 0;
  let radarTimer = 0;
  let lastRadarX = NaN, lastRadarZ = NaN, lastRadarYaw = NaN, lastRemoteCount = -1;
  let elapsed = 0;

  function drawRadar(myPos, camYaw, remotes) {
    if (!radarCtx) return;
    const ctx = radarCtx;
    const half = RADAR_SIZE * 0.5;
    const pxPerM = half / RADAR_WORLD_RADIUS;

    ctx.save();
    ctx.setTransform(radarDpr, 0, 0, radarDpr, 0, 0);
    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Circular radar clip
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();

    // Deep dark radar background
    ctx.fillStyle = '#0d1018';
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Draw pre-rendered Midtown map translated & rotated heading-up!
    // Forward direction in world is (-sin(camYaw), -cos(camYaw)); rotating by camYaw aligns forward to -Y (up on canvas).
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(camYaw);
    const drawSize = span * pxPerM;
    ctx.drawImage(
      mapCanvas,
      -drawSize * 0.5 - myPos.x * pxPerM,
      -drawSize * 0.5 - myPos.z * pxPerM,
      drawSize,
      drawSize,
    );
    ctx.restore();

    // Subtle concentric range rings (50m, 100m)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (const rm of [50, 100]) {
      ctx.beginPath();
      ctx.arc(half, half, rm * pxPerM, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Soft player view cone pointing straight up (cached gradient)
    ctx.fillStyle = coneGrd;
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.arc(half, half, half * 0.72, -Math.PI * 0.5 - 0.52, -Math.PI * 0.5 + 0.52);
    ctx.closePath();
    ctx.fill();

    // North compass pip on rim
    const nAng = camYaw - Math.PI * 0.5;
    const nx = half + Math.cos(nAng) * (half - 9);
    const ny = half + Math.sin(nAng) * (half - 9);
    ctx.fillStyle = 'rgba(255, 200, 120, 0.85)';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);

    // Draw every remote player as a bright pulsing beacon dot!
    const cosY = Math.cos(camYaw);
    const sinY = Math.sin(camYaw);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);

    for (const r of remotes.values()) {
      if (!r.hasState) continue;
      const dx = r.position.x - myPos.x;
      const dz = r.position.z - myPos.z;
      const dy = r.position.y - myPos.y;
      // Rotate world delta by camYaw into heading-up radar space
      let rx = (dx * cosY - dz * sinY) * pxPerM;
      let ry = (dx * sinY + dz * cosY) * pxPerM;
      const distPx = Math.hypot(rx, ry);
      const maxR = half - 10;
      const clamped = distPx > maxR;
      if (clamped) {
        rx = (rx / distPx) * maxR;
        ry = (ry / distPx) * maxR;
      }
      const px = half + rx;
      const py = half + ry;

      // Pulsing halo ring
      ctx.strokeStyle = r.palette.css;
      ctx.globalAlpha = 0.25 + 0.45 * (1 - pulse);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 5 + pulse * 5.5, 0, Math.PI * 2);
      ctx.stroke();

      // Solid player blip
      ctx.globalAlpha = 1;
      ctx.fillStyle = r.palette.css;
      ctx.beginPath();
      ctx.arc(px, py, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Tiny elevation chevron above/below blip if > 6m height difference
      if (Math.abs(dy) > 6) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        if (dy > 0) {
          ctx.moveTo(px, py - 9.5);
          ctx.lineTo(px - 3, py - 6.2);
          ctx.lineTo(px + 3, py - 6.2);
        } else {
          ctx.moveTo(px, py + 9.5);
          ctx.lineTo(px - 3, py + 6.2);
          ctx.lineTo(px + 3, py + 6.2);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // Draw local player arrow right at center
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(half, half - 6.5);
    ctx.lineTo(half - 4.5, half + 4.5);
    ctx.lineTo(half, half + 2.0);
    ctx.lineTo(half + 4.5, half + 4.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function update(dt) {
    elapsed += dt;
    losTimer -= dt;
    rosterTimer -= dt;
    radarTimer -= dt;
    const checkLos = losTimer <= 0;
    if (checkLos) losTimer = 0.16;
    const updateRoster = rosterTimer <= 0;
    if (updateRoster) rosterTimer = 0.25;

    const myPos = player.object.position;
    camera.getWorldDirection(_camFwd);
    // Camera heading yaw matching player's yaw convention: forward = (-sin(yaw), -cos(yaw))
    const camYaw = Math.atan2(-_camFwd.x, -_camFwd.z);

    // Throttle radar Canvas2D redraw to 30 Hz and skip entirely when idle in solo mode
    const remoteCount = multiplayer.remotes.size;
    if (radarDirty || radarTimer <= 0) {
      const moved = radarDirty || remoteCount > 0 || remoteCount !== lastRemoteCount
        || Math.abs(myPos.x - lastRadarX) > 0.15
        || Math.abs(myPos.z - lastRadarZ) > 0.15
        || Math.abs(camYaw - lastRadarYaw) > 0.008;
      if (moved) {
        drawRadar(myPos, camYaw, multiplayer.remotes);
        lastRadarX = myPos.x;
        lastRadarZ = myPos.z;
        lastRadarYaw = camYaw;
        lastRemoteCount = remoteCount;
        radarDirty = false;
        radarTimer = 1 / 30;
      }
    }

    if (remoteCount === 0 && markers.size === 0) return;

    const padX = 56;
    const padY = 46;
    const halfW = vw * 0.5;
    const halfH = vh * 0.5;

    _activeIds.clear();
    for (const r of multiplayer.remotes.values()) {
      if (!r.hasState) continue;
      _activeIds.add(r.id);

      const m = ensureMarker(r);
      if (!m) continue;

      const displayName = r.pointing ? `👉 ${r.name}` : r.name;
      if (m.lastName !== displayName) {
        m.lastName = displayName;
        m.labelEl.textContent = displayName;
      }

      const dist = Math.round(myPos.distanceTo(r.position));
      const dy = Math.round(r.position.y - myPos.y);
      const elev = Math.abs(dy) >= 7 ? (dy > 0 ? ' ▲' : ' ▼') : '';
      const distStr = `${dist}m${elev}`;
      if (m.lastDist !== distStr) {
        m.lastDist = distStr;
        m.distEl.textContent = distStr;
      }

      // Line-of-sight check against city colliders so occluded players show subtle X-ray treatment
      if (checkLos && player.grid) {
        _toTarget.set(r.position.x, r.position.y + 1.4, r.position.z);
        _rayDir.subVectors(_toTarget, camera.position);
        const rayDist = _rayDir.length();
        if (rayDist > 1.5) {
          _rayDir.divideScalar(rayDist);
          const hit = player.grid.raycast(camera.position, _rayDir, rayDist - 0.8);
          m.occluded = Boolean(hit);
        } else {
          m.occluded = false;
        }
      }

      // Project world head position to screen space
      _proj.set(r.position.x, r.position.y + 2.45, r.position.z);
      _proj.project(camera);

      const behind = _proj.z > 1;
      let sx = (_proj.x * 0.5 + 0.5) * vw;
      let sy = (-_proj.y * 0.5 + 0.5) * vh;

      const onScreen = !behind && sx >= padX && sx <= vw - padX && sy >= padY && sy <= vh - padY;
      if (onScreen) {
        m.el.classList.remove('offscreen');
        m.el.classList.toggle('occluded', m.occluded);
        m.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        m.arrowEl.style.transform = '';
      } else {
        // Clamp smoothly to the viewport edge with an accurate directional arrow
        let dx = sx - halfW;
        let dyS = sy - halfH;
        if (behind) {
          dx = -dx;
          dyS = -dyS;
        }
        const ang = Math.atan2(dyS, dx);
        const maxX = halfW - padX;
        const maxY = halfH - padY;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const tX = Math.abs(cosA) > 1e-4 ? maxX / Math.abs(cosA) : Infinity;
        const tY = Math.abs(sinA) > 1e-4 ? maxY / Math.abs(sinA) : Infinity;
        const t = Math.min(tX, tY);
        const ex = halfW + cosA * t;
        const ey = halfH + sinA * t;

        m.el.classList.add('offscreen');
        m.el.classList.remove('occluded');
        m.el.style.transform = `translate3d(${ex.toFixed(1)}px, ${ey.toFixed(1)}px, 0) translate(-50%, -50%)`;
        m.arrowEl.style.transform = `rotate(${(ang + Math.PI * 0.5).toFixed(3)}rad)`;
      }

      // Also update live distance in the top-right roster item if present
      if (updateRoster) {
        const tagEl = document.querySelector(`[data-roster-id="${r.id}"]`);
        if (tagEl) tagEl.textContent = `P${r.slot + 1} · ${dist}m`;
      }
    }

    pruneMarkers(_activeIds);
  }

  window.addEventListener('resize', resizeRadar);

  return { update };
}
