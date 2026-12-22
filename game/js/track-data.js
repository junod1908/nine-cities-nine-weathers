// Nine fictional street circuits. Three street-plan shapes are rotated,
// mirrored and stretched into nine city layouts; every city carries its
// own weather, palette and driving note. All names are original.

const SHAPE_A = [
  [850, 450], [1300, 430], [1750, 480], [2100, 800],
  [2000, 1250], [1550, 1400], [1100, 1350], [700, 1400],
  [700, 1750], [1000, 1950], [1300, 1750], [1300, 1100]
];
const SHAPE_B = [
  [750, 700], [730, 1050], [730, 1400], [850, 1750],
  [1200, 1850], [1550, 1800], [1600, 1450], [1600, 1050],
  [1600, 700], [1550, 350], [1100, 200], [750, 350]
];
const SHAPE_C = [
  [900, 700], [850, 300], [1200, 150], [1550, 300],
  [1600, 700], [2100, 950], [1550, 1200], [1200, 1750],
  [850, 1200], [300, 950]
];
const SHORTCUTS = [
  { ax: 700, ay: 1600, bx: 1300, by: 1600 },
  { ax: 730, ay: 1050, bx: 1600, by: 1050 },
  { ax: 875, ay: 500, bx: 1575, by: 500 }
];

// Stretch a street plan so no two cities share the same lap rhythm.
function stretch(shape, sx, sy, flip) {
  return shape.map(([x, y]) => [
    Math.round((flip ? 2400 - x : x) * sx),
    Math.round(y * sy)
  ]);
}
function stretchGate(gate, sx, sy, flip) {
  const px = v => Math.round((flip ? 2400 - v : v) * sx);
  return { ax: px(gate.ax), ay: Math.round(gate.ay * sy), bx: px(gate.bx), by: Math.round(gate.by * sy) };
}

function city(name, subtitle, weather, shape, gate, sx, sy, flip, palette) {
  return {
    name, subtitle, weather, kind: 'city',
    palette,
    control: stretch(shape, sx, sy, flip),
    roadWidth: 260,
    shortcut: stretchGate(gate, sx, sy, flip),
    boostFractions: [0.16, 0.48, 0.76],
    itemFractions: [0.10, 0.38, 0.66, 0.965]
  };
}

const TRACKS = [
  city('VEYRA QUAY', 'Rain-slick harbor streets', 'rain', SHAPE_A, SHORTCUTS[0], 1.25, 1.18, false,
    { bg: '#274b5c', bgAlt: '#1d3a47', road: '#333c47', edge: '#dfe9ee', kerbA: '#e0a32e', kerbB: '#f5f1e6', decor: '#3d6b7d', decor2: '#2c5263', shortcut: '#7d8b96' }),
  city('MIRELUNE', 'Fog over the old town grid', 'fog', SHAPE_B, SHORTCUTS[1], 1.28, 1.15, true,
    { bg: '#5d6b62', bgAlt: '#4c594f', road: '#454a4d', edge: '#eef3ee', kerbA: '#7fae8e', kerbB: '#f2f2ea', decor: '#718276', decor2: '#57665b', shortcut: '#98a39a' }),
  city('FROSTHOLLOW', 'Snow banks and icy avenues', 'snow', SHAPE_C, SHORTCUTS[2], 1.22, 1.2, false,
    { bg: '#cfe0ea', bgAlt: '#b9d0df', road: '#5a6672', edge: '#ffffff', kerbA: '#d94b3d', kerbB: '#ffffff', decor: '#9fc3d8', decor2: '#7fa8c0', shortcut: '#e8f2f8' }),
  city('DUSTARA FLATS', 'Dust wind across the flats', 'dust', SHAPE_A, SHORTCUTS[0], 1.3, 1.12, true,
    { bg: '#c99a58', bgAlt: '#b58544', road: '#5c4a38', edge: '#f3e2c2', kerbA: '#b5542c', kerbB: '#f5ead2', decor: '#a87c42', decor2: '#8a6534', shortcut: '#d8b57e' }),
  city('SOLMARA', 'Heat haze on terracotta streets', 'heat', SHAPE_B, SHORTCUTS[1], 1.24, 1.22, false,
    { bg: '#b56a44', bgAlt: '#9c5836', road: '#4a3b34', edge: '#ffe9c9', kerbA: '#e8c33c', kerbB: '#fff4e0', decor: '#8f4f30', decor2: '#74401f', shortcut: '#c98d5f' }),
  city('NEON VANTIS', 'Neon night downtown loop', 'neon', SHAPE_C, SHORTCUTS[2], 1.27, 1.16, true,
    { bg: '#1c1440', bgAlt: '#150f33', road: '#2c2a44', edge: '#67f2ff', kerbA: '#ff3fa4', kerbB: '#f5f1ff', decor: '#33256b', decor2: '#251a52', shortcut: '#4a3791' }),
  city('GALEPORT', 'Storm gusts off the sea wall', 'storm', SHAPE_A, SHORTCUTS[0], 1.21, 1.24, false,
    { bg: '#37524c', bgAlt: '#2b423d', road: '#39424a', edge: '#e6f2e2', kerbA: '#b7e04a', kerbB: '#f2f5e8', decor: '#47665e', decor2: '#35524b', shortcut: '#7d948c' }),
  city('HAILMOOR', 'Hail over steel-blue rooftops', 'hail', SHAPE_B, SHORTCUTS[1], 1.29, 1.13, true,
    { bg: '#4d6478', bgAlt: '#3e5264', road: '#3c4652', edge: '#f2f7fb', kerbA: '#f0c22e', kerbB: '#ffffff', decor: '#5f7a90', decor2: '#4a6176', shortcut: '#93a9ba' }),
  city('AUREL CROSSING', 'Golden sunset boulevards', 'sunset', SHAPE_C, SHORTCUTS[2], 1.26, 1.19, false,
    { bg: '#7a4460', bgAlt: '#653750', road: '#463a44', edge: '#ffe3b3', kerbA: '#f08c3c', kerbB: '#fff0d8', decor: '#8f5a52', decor2: '#71453f', shortcut: '#b57e63' })
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * (
    2 * p1[0] +
    (-p0[0] + p2[0]) * t +
    (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
    (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
  );
  const y = 0.5 * (
    2 * p1[1] +
    (-p0[1] + p2[1]) * t +
    (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
    (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
  );
  return { x, y };
}

export function buildTrack(def) {
  const pts = def.control;
  const n = pts.length;
  const totalSamples = 720;
  const samples = [];
  for (let k = 0; k < totalSamples; k++) {
    const tGlobal = (k / totalSamples) * n;
    const seg = Math.floor(tGlobal) % n;
    const t = tGlobal - Math.floor(tGlobal);
    const p0 = pts[(seg - 1 + n) % n];
    const p1 = pts[seg];
    const p2 = pts[(seg + 1) % n];
    const p3 = pts[(seg + 2) % n];
    const p = catmullRom(p0, p1, p2, p3, t);
    samples.push({ x: p.x, y: p.y, angle: 0, s: 0 });
  }
  let s = 0;
  for (let i = 0; i < totalSamples; i++) {
    const prev = samples[(i - 1 + totalSamples) % totalSamples];
    const next = samples[(i + 1) % totalSamples];
    samples[i].angle = Math.atan2(next.y - prev.y, next.x - prev.x);
    if (i > 0) {
      const dx = samples[i].x - samples[i - 1].x;
      const dy = samples[i].y - samples[i - 1].y;
      s += Math.hypot(dx, dy);
    }
    samples[i].s = s;
  }
  const last = samples[totalSamples - 1];
  const first = samples[0];
  const length = s + Math.hypot(first.x - last.x, first.y - last.y);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of samples) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bounds = {
    minX: minX - 500,
    minY: minY - 500,
    maxX: maxX + 500,
    maxY: maxY + 500
  };
  const track = {
    def,
    samples,
    length,
    bounds,
    roadWidth: def.roadWidth,
    shortcut: def.shortcut,
    boostPads: [],
    itemRows: def.itemFractions.map(f => f * length)
  };
  track.boostPads = def.boostFractions.map(f => {
    const sPos = f * length;
    const p = pointAt(track, sPos, 0);
    return { x: p.x, y: p.y, angle: p.angle, s: sPos };
  });
  return track;
}

export function pointAt(track, s, lat = 0) {
  const len = track.length;
  s = ((s % len) + len) % len;
  const samples = track.samples;
  const n = samples.length;
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  const j = (i + 1) % n;
  const s0 = samples[i].s;
  let s1 = samples[j].s;
  if (j === 0) s1 = len;
  const segLen = s1 - s0;
  const t = segLen > 0 ? (s - s0) / segLen : 0;
  const p0 = samples[i];
  const p1 = samples[j];
  const x = p0.x + (p1.x - p0.x) * t;
  const y = p0.y + (p1.y - p0.y) * t;
  let a0 = p0.angle;
  let a1 = p1.angle;
  let da = a1 - a0;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  const angle = a0 + da * t;
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  return { x: x + nx * lat, y: y + ny * lat, angle };
}

export function nearestOnTrack(track, x, y, hintIdx) {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDist2 = Infinity;
  // With a hint (a kart's last sample), search a window around it first so
  // parallel straights cannot steal progress; fall back to full search only
  // when the kart is far from that window (shortcut exit, recovery).
  if (hintIdx !== undefined && hintIdx !== null && isFinite(hintIdx)) {
    for (let k = -110; k <= 110; k += 2) {
      const i = ((hintIdx + k) % n + n) % n;
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) { bestDist2 = d2; bestIdx = i; }
    }
    if (bestDist2 < 260 * 260) {
      let best = bestIdx; let bd = Infinity;
      for (let k = -3; k <= 3; k++) {
        const i = ((bestIdx + k) % n + n) % n;
        const dx = x - samples[i].x; const dy = y - samples[i].y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = i; }
      }
      const p = samples[best];
      const dx = x - p.x; const dy = y - p.y;
      const nx = -Math.sin(p.angle); const ny = Math.cos(p.angle);
      return { idx: best, s: p.s, dist: Math.sqrt(bd), lat: dx * nx + dy * ny };
    }
    bestDist2 = Infinity;
  }
  for (let i = 0; i < n; i += 6) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestIdx = i;
    }
  }
  let best = bestIdx;
  bestDist2 = Infinity;
  for (let k = -6; k <= 6; k++) {
    const i = (bestIdx + k + n) % n;
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      best = i;
    }
  }
  const p = samples[best];
  const dx = x - p.x;
  const dy = y - p.y;
  const dist = Math.sqrt(bestDist2);
  const nx = -Math.sin(p.angle);
  const ny = Math.cos(p.angle);
  const lat = dx * nx + dy * ny;
  return { idx: best, s: p.s, dist, lat };
}

export function distToSegment(x, y, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = x - ax;
  const apy = y - ay;
  const abLen2 = abx * abx + aby * aby;
  let t = abLen2 > 0 ? (apx * abx + apy * aby) / abLen2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = x - cx;
  const dy = y - cy;
  return { dist: Math.hypot(dx, dy), t, cx, cy };
}

export function isOnShortcut(track, x, y) {
  const sc = track.shortcut;
  const res = distToSegment(x, y, sc.ax, sc.ay, sc.bx, sc.by);
  return res.dist <= 40;
}

export function surfaceAt(track, x, y, kart, near) {
  let n = near;
  if (!n) {
    n = nearestOnTrack(track, x, y);
    if (kart) kart._near = n;
  }
  if (n.dist <= track.roadWidth / 2) return 'road';
  if (kart && kart.sizeKind === 'tiny' && isOnShortcut(track, x, y)) return 'shortcut';
  return 'offroad';
}

export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { TRACKS };
