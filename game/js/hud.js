import { TRACKS, buildTrack } from './track-data.js';
import { drawMinimap } from './render-track.js';
import { drawKart } from './render-karts.js';
import { ITEM_DEFS, drawItemIcon } from './items.js';
import { kartSpeed } from './kart-physics.js';
import { CUP_POINTS } from './race-state.js';

const W = 1280, H = 720;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ordinal = n => n === 1 ? '1ST' : n === 2 ? '2ND' : n === 3 ? '3RD' : n + 'TH';
const fmtTime = t => {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
};

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function txt(ctx, s, x, y, size, color = '#fff', align = 'left', stroke = true) {
  ctx.font = 'bold ' + size + 'px Arial, sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if (stroke) {
    ctx.lineWidth = Math.max(3, size * 0.13);
    ctx.strokeStyle = 'rgba(4,14,22,.88)';
    ctx.lineJoin = 'round';
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function pill(ctx, x, y, w, h, fill = 'rgba(8,18,28,.72)', stroke = 'rgba(255,255,255,.18)') {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

export const MENU_LAYOUT = {
  cards: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => ({
    x: 70 + (i % 3) * 390, y: 252 + Math.floor(i / 3) * 104, w: 360, h: 94
  })),
  buttons: [
    { id: 'cup', x: 266, y: 582, w: 340, h: 54, label: 'START CUP (9 CITIES)' },
    { id: 'single', x: 630, y: 582, w: 220, h: 54, label: 'SINGLE RACE' },
    { id: 'demo', x: 874, y: 582, w: 140, h: 54, label: 'DEMO' }
  ]
};

export const FINISH_LAYOUT = {
  buttons: [
    { id: 'next', x: 726, y: 590, w: 240, h: 50, label: 'NEXT RACE' },
    { id: 'menu', x: 986, y: 590, w: 240, h: 50, label: 'MENU' }
  ]
};

export function drawHud(ctx, state) {
  const p = state.player;
  if (!p) return;
  const pos = state.positions ? Math.max(1, state.positions.indexOf(p.id) + 1) : (p.position || 1);
  const lap = p.lap || 1;
  const laps = state.trackDef?.laps || 3;
  const trackName = state.trackDef?.name || state.track?.def?.name || TRACKS[state.trackIndex]?.name || 'TRACK';

  // top-left LAP
  pill(ctx, 18, 18, 190, 104);
  txt(ctx, 'LAP', 34, 44, 26, '#9fe8ff');
  txt(ctx, lap + '/' + laps, 34, 106, 64, '#fff');

  // top-right POS
  pill(ctx, W - 18 - 190, 18, 190, 104);
  txt(ctx, 'POS', W - 18 - 172, 44, 26, '#ffd166');
  txt(ctx, pos + '/' + (state.karts?.length || 8), W - 18 - 172, 108, 72, '#fff');

  // top-center track + time
  pill(ctx, 460, 18, 360, 40);
  txt(ctx, trackName + ' - ' + (state.trackDef?.weather || '').toUpperCase(), 640, 47, 25, '#fff', 'center');
  txt(ctx, fmtTime(state.raceTime), 640, 84, 26, '#d8f3ff', 'center');

  // countdown lights
  if (state.screen === 'countdown' && state.countdown > 0) {
    const c = Math.ceil(state.countdown);
    const lit = clamp(4 - c, 0, 3);
    for (let i = 0; i < 3; i++) {
      const on = i < lit;
      ctx.beginPath();
      ctx.arc(600 + i * 40, 104, 12, 0, Math.PI * 2);
      ctx.fillStyle = on ? (i < 2 ? '#ff4d4d' : '#4dff88') : 'rgba(255,255,255,.14)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,.55)';
      ctx.stroke();
    }
  }

  // minimap
  drawMinimap(ctx, state, 18, H - 178, 232, 160);

  // item slot
  const ix = W - 18 - 124, iy = H - 18 - 124;
  const roulette = !!(p.itemRoulette || p.itemSpinTimer > 0);
  const ready = !!p.item && !roulette;
  rr(ctx, ix, iy, 124, 124, 18);
  ctx.fillStyle = 'rgba(8,18,28,.78)';
  ctx.fill();
  ctx.lineWidth = ready ? 4 : 2;
  ctx.strokeStyle = ready ? '#ffd166' : 'rgba(255,255,255,.22)';
  ctx.stroke();

  // key hint E
  pill(ctx, ix + 8, iy + 8, 30, 26, 'rgba(255,255,255,.12)', 'rgba(255,255,255,.35)');
  txt(ctx, 'E', ix + 23, iy + 27, 18, '#fff', 'center', false);

  if (ready) {
    drawItemIcon(ctx, p.item, ix + 62, iy + 52, 72);
    const label = ITEM_DEFS[p.item]?.label || ITEM_DEFS[p.item]?.name || p.item;
    txt(ctx, label, ix + 62, iy + 112, 24, '#fff', 'center');
  } else if (roulette) {
    const list = Array.isArray(p.itemRoulette) ? p.itemRoulette : Object.keys(ITEM_DEFS);
    const idx = Math.floor((state.time || 0) * 12) % Math.max(1, list.length);
    const item = p.rouletteItem || list[idx];
    drawItemIcon(ctx, item, ix + 62, iy + 52, 72);
    txt(ctx, '...', ix + 62, iy + 112, 24, '#ffd166', 'center');
  } else {
    txt(ctx, 'ITEM', ix + 62, iy + 38, 24, '#bfe9ff', 'center');
    txt(ctx, '?', ix + 62, iy + 86, 48, '#8aa0ad', 'center');
    txt(ctx, 'get a box!', ix + 62, iy + 112, 18, '#bfe9ff', 'center');
  }

  // bottom-center speed + size/shield pills
  const sp = Math.round(Math.abs(kartSpeed(p)) * 0.36);
  txt(ctx, sp + ' km/h', 640, 620, 36, '#fff', 'center');

  const pills = [];
  if (p.sizeKind === 'big') pills.push({ t: 'BIG! ' + Math.max(0, Math.ceil(p.sizeTimer || 0)) + 's', c: '#ff5a4f' });
  if (p.sizeKind === 'tiny') pills.push({ t: 'tiny ' + Math.max(0, Math.ceil(p.sizeTimer || 0)) + 's', c: '#43d17a' });
  if ((p.shieldTimer || 0) > 0) pills.push({ t: 'SHIELD ' + Math.max(0, Math.ceil(p.shieldTimer)) + 's', c: '#4fc3f7' });
  if (pills.length) {
    const widths = pills.map(o => Math.max(96, o.t.length * 13 + 28));
    const total = widths.reduce((a, b) => a + b, 0) + (pills.length - 1) * 10;
    let x = 640 - total / 2;
    pills.forEach((o, i) => {
      pill(ctx, x, 548, widths[i], 30, o.c, 'rgba(0,0,0,.35)');
      txt(ctx, o.t, x + widths[i] / 2, 570, 20, '#fff', 'center', false);
      x += widths[i] + 10;
    });
  }

  // drift bar
  if (p.drifting || (p.driftCharge || 0) > 0) {
    const ratio = clamp((p.driftCharge || 0) > 1 ? (p.driftCharge || 0) / 2 : (p.driftCharge || 0), 0, 1);
    const col = (p.driftTier || 0) >= 2 ? '#ffd166' : '#4fc3f7';
    txt(ctx, 'DRIFT', 640, 650, 20, col, 'center');
    rr(ctx, 530, 660, 220, 14, 7);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fill();
    if (ratio > 0) {
      rr(ctx, 530, 660, Math.max(14, 220 * ratio), 14, 7);
      ctx.fillStyle = col;
      ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    rr(ctx, 530, 660, 220, 14, 7);
    ctx.stroke();
  }

  // wrong way: own lane below the banner, on a dark pill, never over the kart
  if ((state.raceTime || 0) > 3 && kartSpeed(p) < -40) {
    pill(ctx, 640 - 190, 486, 380, 56, 'rgba(60,8,8,.78)', '#ff5a4f');
    txt(ctx, 'WRONG WAY?', 640, 526, 40, '#ffb3ab', 'center');
  }

  // countdown number
  if (state.screen === 'countdown' && state.countdown > 0) {
    txt(ctx, String(Math.ceil(state.countdown)), 640, 410, 150, '#fff', 'center');
  }

  // banner
  if (state.banner && state.banner.timer > 0 && state.banner.text) {
    const t = state.banner.timer;
    const pop = 1 + 0.16 * clamp((t - 1.75) / 0.45, 0, 1);
    ctx.save();
    ctx.translate(640, 300);
    ctx.scale(pop, pop);
    txt(ctx, state.banner.text, 0, 0, 76, '#fff', 'center');
    if (state.banner.sub) txt(ctx, state.banner.sub, 0, 48, 32, '#ffd166', 'center');
    ctx.restore();
  }
}

function fakeKart(x, y, angle, color, dark, scale, sizeKind) {
  return {
    id: 99, name: 'deco', color, dark, isPlayer: false, x, y, angle,
    steer: 0, driftDir: 0, driftCharge: 0, driftTier: 0, boostTimer: 0,
    spinTimer: 0, spinDir: 1, invulnTimer: 0, sizeKind, sizeTimer: 0, scale,
    item: null, itemRoulette: null, itemSpinTimer: 0, shieldTimer: 0, springTimer: 0,
    lap: 1, totalProgress: 0, sPos: 0, sampleIdx: 0, lat: 0, finished: false,
    finishTime: 0, offroad: false, personality: {}, aiItemTimer: 0, aiSeed: 1
  };
}

export function drawMenu(ctx, state, hover) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0f6f7a');
  g.addColorStop(0.55, '#0d3d55');
  g.addColorStop(1, '#0b2233');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = '#fff';
  [[190, 120, 230], [1110, 610, 320], [980, 80, 150], [300, 650, 180]].forEach(([x, y, r]) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();

  // decorative karts
  drawKart(ctx, fakeKart(92, 152, -0.25, '#ff4d4d', '#8e1b1b', 1.35, 'big'), state.time || 0);
  drawKart(ctx, fakeKart(1188, 138, 0.18, '#43d17a', '#1b6b3a', 0.52, 'tiny'), state.time || 0);
  drawKart(ctx, fakeKart(1214, 204, -0.12, '#ffd166', '#8a6a1a', 0.52, 'tiny'), state.time || 0);

  txt(ctx, 'NINE CITIES,', 640, 96, 84, '#fff', 'center');
  txt(ctx, 'NINE WEATHERS', 640, 176, 84, '#ffd166', 'center');
  txt(ctx, 'Street circuits in rain, fog, snow, dust, heat and neon night.', 640, 222, 29, '#d8f3ff', 'center');

  if (!state._menuTracks) state._menuTracks = [];
  MENU_LAYOUT.cards.forEach((c, i) => {
    const def = TRACKS[i] || TRACKS[0];
    const pal = def.palette || {
      bg: ['#1b7f79', '#2a4d69', '#6b4f2a'][i],
      accent: ['#7dffcf', '#9fd3ff', '#ffd166'][i]
    };
    const selected = state.trackIndex === i;
    const hov = hover && (hover.card === i || hover === i);
    rr(ctx, c.x, c.y, c.w, c.h, 20);
    ctx.fillStyle = pal.bg || '#1b7f79';
    ctx.fill();
    ctx.lineWidth = selected ? 5 : hov ? 3 : 2;
    ctx.strokeStyle = selected ? '#ffd166' : hov ? '#fff' : 'rgba(255,255,255,.25)';
    ctx.stroke();

    if (!state._menuTracks[i]) state._menuTracks[i] = buildTrack(def);
    const tr = state._menuTracks[i];
    const samples = tr.samples || [];
    if (samples.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      samples.forEach(s => {
        minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
      });
      const ix = c.x + 196, iy = c.y + 10, iw = 142, ih = 74;
      ctx.save();
      ctx.beginPath();
      samples.forEach((s, j) => {
        const px = ix + (s.x - minX) / (maxX - minX || 1) * iw;
        const py = iy + (s.y - minY) / (maxY - minY || 1) * ih;
        if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.lineWidth = 9;
      ctx.strokeStyle = 'rgba(0,0,0,.35)';
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.strokeStyle = pal.accent || '#fff';
      ctx.stroke();
      ctx.restore();
    }

    txt(ctx, (i + 1) + ' ' + (def.name || 'TRACK'), c.x + 16, c.y + 38, 25, '#fff');
    txt(ctx, (def.weather || '').toUpperCase(), c.x + 16, c.y + 66, 21, '#ffd166');
    txt(ctx, def.subtitle || '', c.x + 16, c.y + 88, 15, '#d8f3ff');
  });

  MENU_LAYOUT.buttons.forEach(b => {
    const hov = hover && (hover.button === b.id || hover === b.id);
    const primary = b.id === 'cup';
    rr(ctx, b.x, b.y, b.w, b.h, 16);
    ctx.fillStyle = primary ? (hov ? '#ff7a70' : '#ff5a4f') : (hov ? '#2a6f82' : '#123b4a');
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hov ? '#fff' : 'rgba(255,255,255,.28)';
    ctx.stroke();
    txt(ctx, b.label, b.x + b.w / 2, b.y + 38, b.id === 'cup' ? 24 : 26, '#fff', 'center', false);
  });

  txt(ctx, 'WASD/Arrows drive - SHIFT drift - E item - M mute - Enter start', 640, 690, 24, '#bfe9ff', 'center');
}

export function drawFinish(ctx, state) {
  ctx.fillStyle = 'rgba(4,12,20,.45)';
  ctx.fillRect(0, 0, W, H);

  const px = 696, py = 60, pw = 560, ph = 600;
  rr(ctx, px, py, pw, ph, 24);
  ctx.fillStyle = 'rgba(8,18,28,.9)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.stroke();

  const player = state.player;
  const order = state.positions && state.positions.length ? state.positions.slice() :
    (state.karts || []).slice().sort((a, b) => (b.totalProgress || 0) - (a.totalProgress || 0)).map(k => k.id);
  const byId = new Map((state.karts || []).map(k => [k.id, k]));
  const pPos = Math.max(1, order.indexOf(player?.id) + 1);

  let title = pPos === 1 ? '1ST PLACE!' : 'FINISH!';
  if (state.cup && state.cup.raceIndex === 2) {
    let champ = null, best = -1;
    (state.karts || []).forEach(k => {
      const pts = state.cup.points?.[k.id] || 0;
      if (pts > best) { best = pts; champ = k; }
    });
    if (champ) title = 'CUP CHAMPION: ' + champ.name;
  }
  txt(ctx, title, px + pw / 2, py + 72, title.length > 18 ? 42 : 64, '#ffd166', 'center');

  txt(ctx, 'CUP', px + 430, py + 102, 18, '#9fe8ff', 'right', false);
  txt(ctx, 'RACE', px + 520, py + 102, 18, '#9fe8ff', 'right', false);

  for (let i = 0; i < 8; i++) {
    const k = byId.get(order[i]) || state.karts?.[i];
    if (!k) continue;
    const y = py + 118 + i * 44;
    rr(ctx, px + 18, y, pw - 36, 38, 10);
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.09)';
    ctx.fill();
    txt(ctx, String(i + 1), px + 38, y + 27, 24, '#fff', 'center', false);
    rr(ctx, px + 58, y + 10, 22, 18, 5);
    ctx.fillStyle = k.color || '#fff';
    ctx.fill();
    txt(ctx, k.name || 'KART', px + 92, y + 27, 23, '#fff', 'left', false);
    const cupPts = state.cup?.points?.[k.id] ?? 0;
    const racePts = CUP_POINTS[i] ?? 0;
    txt(ctx, String(cupPts), px + 430, y + 27, 22, '#ffd166', 'right', false);
    txt(ctx, '+' + racePts, px + 520, y + 27, 22, '#9fe8ff', 'right', false);
  }

  FINISH_LAYOUT.buttons.forEach(b => {
    rr(ctx, b.x, b.y, b.w, b.h, 14);
    ctx.fillStyle = b.id === 'next' ? '#ff5a4f' : '#123b4a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.3)';
    ctx.stroke();
    txt(ctx, b.label, b.x + b.w / 2, b.y + 33, 24, '#fff', 'center', false);
  });
}
