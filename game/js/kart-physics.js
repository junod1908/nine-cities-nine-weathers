import { SIZE_DEFS, shortcutGateBlock } from './size-shift.js';
import { applyCityWeather } from './city-weather.js';
import { nearestOnTrack, surfaceAt, pointAt } from './track-data.js';

export const RACER_DEFS = [
  { name: 'YOU', color: '#e8322a', dark: '#8f1410', personality: { skill: 1.0, aggression: 0.5, lineOffset: 0, itemDelay: 0.8, shortcutFan: 0.5 } },
  { name: 'AZURE', color: '#2470e0', dark: '#123a78', personality: { skill: 1.01, aggression: 0.85, lineOffset: -0.35, itemDelay: 0.7, shortcutFan: 0.35 } },
  { name: 'SUNNY', color: '#f5b301', dark: '#8a6400', personality: { skill: 0.97, aggression: 0.35, lineOffset: 0.55, itemDelay: 1.4, shortcutFan: 0.2 } },
  { name: 'VIOLET', color: '#8b3fd9', dark: '#4a1f7a', personality: { skill: 0.99, aggression: 0.65, lineOffset: 0.15, itemDelay: 0.9, shortcutFan: 0.75 } },
  { name: 'MINT', color: '#12b886', dark: '#0a6b4e', personality: { skill: 0.95, aggression: 0.25, lineOffset: -0.65, itemDelay: 1.8, shortcutFan: 0.45 } },
  { name: 'PINK', color: '#ef5da8', dark: '#8a2f60', personality: { skill: 0.98, aggression: 0.55, lineOffset: 0.75, itemDelay: 1.1, shortcutFan: 0.6 } },
  { name: 'ORANGE', color: '#f26d21', dark: '#8a3a0e', personality: { skill: 0.96, aggression: 0.95, lineOffset: -0.15, itemDelay: 0.5, shortcutFan: 0.3 } },
  { name: 'TEAL', color: '#0aa2b5', dark: '#055a64', personality: { skill: 1.0, aggression: 0.45, lineOffset: 0.35, itemDelay: 1.2, shortcutFan: 0.9 } }
];

export function createKart(def, id, isPlayer) {
  const p = def.personality || {};
  return {
    id, name: def.name, color: def.color, dark: def.dark, isPlayer: !!isPlayer,
    x: 0, y: 0, vx: 0, vy: 0, angle: 0, steer: 0,
    driftDir: 0, driftCharge: 0, driftTier: 0, drifting: false,
    boostTimer: 0, spinTimer: 0, spinDir: 1, invulnTimer: 0,
    sizeKind: 'normal', sizeTimer: 0, scale: 1,
    item: null, itemRoulette: 0, itemSpinTimer: 0,
    shieldTimer: 0, springTimer: 0,
    lap: 1, totalProgress: 0, sPos: 0, sampleIdx: 0, lat: 0,
    finished: false, finishTime: 0, offroad: false,
    personality: {
      skill: p.skill ?? 1,
      aggression: p.aggression ?? 0.5,
      lineOffset: p.lineOffset ?? 0,
      itemDelay: p.itemDelay ?? 1,
      shortcutFan: p.shortcutFan ?? 0.5
    },
    aiItemTimer: 0, aiSeed: Math.random() * 1000,
    prevS: 0, gateMsgTimer: 0, bumpCooldown: 0, driftSparkTimer: 0
  };
}

export function kartSpeed(kart) {
  const c = Math.cos(kart.angle), s = Math.sin(kart.angle);
  return kart.vx * c + kart.vy * s;
}

function pushSfx(state, name) {
  if (state && state.events) state.events.push({ type: 'sfx', name });
}

function pushBanner(state, text, sub = '') {
  if (state && state.events) state.events.push({ type: 'banner', text, sub });
}

function spawnSpark(state, x, y, vx, vy, life, color, size) {
  if (!state.particles) state.particles = [];
  state.particles.push({ x, y, vx, vy, life, maxLife: life, color, size, shape: 'spark' });
}

function spawnBurst(state, x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.4 + Math.random() * 0.8);
    spawnSpark(state, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + Math.random() * 0.25, color, 2 + Math.random() * 3);
  }
}

export function spinKart(state, kart, dir) {
  if (!kart) return false;
  if (kart.invulnTimer > 0 || kart.shieldTimer > 0) {
    if (kart.shieldTimer > 0) {
      kart.shieldTimer = 0;
      pushSfx(state, 'shield');
      if (kart.isPlayer) pushBanner(state, 'SHIELD BLOCK!', '');
    }
    return false;
  }
  kart.spinTimer = 0.95;
  kart.spinDir = dir || 1;
  kart.driftCharge = 0;
  kart.driftTier = 0;
  kart.drifting = false;
  kart.boostTimer = 0;
  pushSfx(state, 'spin');
  if (kart.isPlayer) pushBanner(state, 'SPUN OUT!', '');
  return true;
}

export function updateKart(state, kart, input, dt) {
  if (!state || !kart) return;
  input = input || {};
  const sizeDef = SIZE_DEFS[kart.sizeKind] || SIZE_DEFS.normal || { maxSpeed: 435, accel: 520 };
  const maxBase = sizeDef.maxSpeed ?? 435;
  const accelBase = sizeDef.accel ?? 520;

  kart.boostTimer = Math.max(0, kart.boostTimer - dt);
  kart.invulnTimer = Math.max(0, kart.invulnTimer - dt);
  kart.shieldTimer = Math.max(0, kart.shieldTimer - dt);
  kart.springTimer = Math.max(0, kart.springTimer - dt);
  kart.gateMsgTimer = Math.max(0, (kart.gateMsgTimer || 0) - dt);
  kart.bumpCooldown = Math.max(0, (kart.bumpCooldown || 0) - dt);

  if (kart.spinTimer > 0) {
    const before = kart.spinTimer;
    kart.spinTimer = Math.max(0, kart.spinTimer - dt);
    kart.angle += kart.spinDir * Math.PI * 2 * dt / 0.95;
    const decay = Math.exp(-3.2 * dt);
    kart.vx *= decay;
    kart.vy *= decay;
    kart.x += kart.vx * dt;
    kart.y += kart.vy * dt;
    if (before > 0 && kart.spinTimer <= 0) {
      kart.spinTimer = 0;
      kart.invulnTimer = 2;
    }
    return;
  }

  const c0 = Math.cos(kart.angle), s0 = Math.sin(kart.angle);
  let fwdSpeed = kart.vx * c0 + kart.vy * s0;
  const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  kart.steer = steerInput;
  const sizeTurn = kart.sizeKind === 'big' ? 0.78 : kart.sizeKind === 'tiny' ? 1.18 : 1;
  let turnRate = 2.55 * Math.min(1, Math.abs(fwdSpeed) / 180) * sizeTurn;
  if (fwdSpeed < 0) turnRate = -turnRate;

  if (input.drift && steerInput !== 0 && fwdSpeed > 230 && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = steerInput;
    kart.driftCharge = 0;
    kart.driftTier = 0;
    kart.driftSparkTimer = 0;
  }

  if (kart.drifting) {
    const angBefore = kart.angle;
    kart.angle += (kart.driftDir * 1.15 + steerInput * 0.3) * turnRate * dt;
    // Carry momentum around the corner so drift holds speed.
    const rot = (kart.angle - angBefore) * 0.58;
    const rc = Math.cos(rot), rs = Math.sin(rot);
    const nvx = kart.vx * rc - kart.vy * rs;
    kart.vy = kart.vx * rs + kart.vy * rc;
    kart.vx = nvx;
    kart.driftCharge += dt;
    kart.driftTier = kart.driftCharge >= 1.25 ? 2 : kart.driftCharge >= 0.5 ? 1 : 0;
    kart.driftSparkTimer = (kart.driftSparkTimer || 0) - dt;
    if (kart.driftSparkTimer <= 0) {
      kart.driftSparkTimer = 0.025;
      const col = kart.driftTier === 2 ? '#ffd23f' : kart.driftTier === 1 ? '#3fa9ff' : '#ffffff';
      const ca = Math.cos(kart.angle), sa = Math.sin(kart.angle);
      const back = 28 * kart.scale;
      const side = (Math.random() - 0.5) * 18 * kart.scale;
      const px = kart.x - ca * back - sa * side;
      const py = kart.y - sa * back + ca * side;
      spawnSpark(
        state, px, py,
        -ca * (40 + Math.random() * 60) - sa * (Math.random() * 40 - 20),
        -sa * (40 + Math.random() * 60) + ca * (Math.random() * 40 - 20),
        0.22 + Math.random() * 0.18, col, 2 + Math.random() * 2.5
      );
    }
    if (!input.drift || Math.abs(fwdSpeed) < 105) {
      const tier = kart.driftTier;
      if (tier > 0) {
        kart.boostTimer = Math.max(kart.boostTimer, tier === 2 ? 0.95 : 0.55);
        pushSfx(state, 'boost');
        const ca = Math.cos(kart.angle), sa = Math.sin(kart.angle);
        spawnBurst(state, kart.x - ca * 30 * kart.scale, kart.y - sa * 30 * kart.scale, tier === 2 ? '#ffd23f' : '#3fa9ff', 10, 160);
      }
      kart.drifting = false;
      kart.driftCharge = 0;
      kart.driftTier = 0;
    }
  } else {
    kart.angle += steerInput * turnRate * dt;
  }

  const near = nearestOnTrack(state.track, kart.x, kart.y, kart.sampleIdx);
  const surface = surfaceAt(state.track, kart.x, kart.y, kart, near);
  kart.sPos = near.s;
  kart.sampleIdx = near.idx;
  kart.lat = near.lat;
  kart.offroad = surface === 'offroad';

  const weather = applyCityWeather(state, kart, dt);
  const offFactor = kart.offroad ? (kart.sizeKind === 'big' ? 0.72 : 0.58) : 1;
  // Rubber-band keeps the city pack together without scripting results.
  const gap = kart.isPlayer ? 0 : Math.max(-0.04, Math.min(0.05,
    ((state.player?.totalProgress || 0) - kart.totalProgress) / 9000));
  let maxSpeed = maxBase * offFactor * weather.speed *
    (kart.isPlayer ? 1 : kart.personality.skill + gap);
  if (kart.boostTimer > 0) maxSpeed += 150;
  if (kart.springTimer > 0) maxSpeed += 180;

  const c = Math.cos(kart.angle), s = Math.sin(kart.angle);
  if (input.up) {
    const acc = accelBase * (kart.boostTimer > 0 ? 1.6 : 1);
    kart.vx += c * acc * dt;
    kart.vy += s * acc * dt;
  } else if (input.down) {
    kart.vx -= c * 260 * dt;
    kart.vy -= s * 260 * dt;
  }

  let fwd = kart.vx * c + kart.vy * s;
  let lat = -kart.vx * s + kart.vy * c;
  const grip = (kart.drifting ? 3.1 : kart.sizeKind === 'tiny' ? 10 : kart.sizeKind === 'big' ? 7 : 9) * weather.grip;
  lat *= Math.exp(-grip * dt);
  if (fwd > maxSpeed) fwd = maxSpeed + (fwd - maxSpeed) * Math.exp(-1.8 * dt);
  else if (fwd < -150) fwd = -150 + (fwd + 150) * Math.exp(-2.5 * dt);
  else fwd *= Math.exp(-0.12 * dt);
  kart.vx = c * fwd - s * lat;
  kart.vy = s * fwd + c * lat;

  const px = kart.x, py = kart.y;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  // Soft outer barrier: nobody drives off into the scenery forever.
  if (near.dist > 430) {
    const cpt = pointAt(state.track, near.s, 0);
    const dx = kart.x - cpt.x, dy = kart.y - cpt.y;
    const d = Math.hypot(dx, dy) || 1;
    kart.x = cpt.x + dx / d * 430;
    kart.y = cpt.y + dy / d * 430;
    kart.vx *= 0.55; kart.vy *= 0.55;
  }
  if (shortcutGateBlock(state, kart)) {
    kart.x = px;
    kart.y = py;
    kart.vx *= 0.2;
    kart.vy *= 0.2;
  }

  if (state.track && state.track.boostPads) {
    for (const pad of state.track.boostPads) {
      const dx = kart.x - pad.x, dy = kart.y - pad.y;
      if (dx * dx + dy * dy < 62 * 62 && kart.boostTimer < 0.5) {
        kart.boostTimer = 0.7;
        if (kart.isPlayer) pushSfx(state, 'boost');
        spawnBurst(state, kart.x, kart.y, '#ffd23f', 10, 180);
      }
    }
  }

  const L = state.track.length || 1;
  if (kart.prevS === undefined || kart.prevS === null) kart.prevS = near.s;
  let delta = near.s - kart.prevS;
  if (delta > L / 2) delta -= L;
  else if (delta < -L / 2) delta += L;
  if (Math.abs(delta) < 400) kart.totalProgress += delta;
  kart.prevS = near.s;
  if (kart.totalProgress >= 0) {
    kart.lap = Math.max(1, Math.min(3, Math.floor(kart.totalProgress / L) + 1));
  } else {
    kart.lap = 1;
  }
}

export function collideKarts(state, dt) {
  if (!state || !state.karts) return;
  state._bumpCd = Math.max(0, (state._bumpCd || 0) - dt);
  const karts = state.karts;
  for (let i = 0; i < karts.length; i++) {
    const a = karts[i];
    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j];
      if (a.finished || b.finished) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const minDist = 30 * (a.scale + b.scale);
      if (dist >= minDist) continue;
      if (dist < 0.001) { dx = 0.01; dy = 0; dist = 0.01; }
      const nx = dx / dist, ny = dy / dist;
      const overlap = minDist - dist;
      const wa = a.scale * a.scale, wb = b.scale * b.scale, wt = wa + wb || 1;
      a.x -= nx * overlap * (wb / wt);
      a.y -= ny * overlap * (wb / wt);
      b.x += nx * overlap * (wa / wt);
      b.y += ny * overlap * (wa / wt);

      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const imp = -rel * 0.5;
        a.vx -= nx * imp * (wb / wt);
        a.vy -= ny * imp * (wb / wt);
        b.vx += nx * imp * (wa / wt);
        b.vy += ny * imp * (wa / wt);
      }

      const aBig = a.scale > 1.6, bBig = b.scale > 1.6;
      let crushed = false;
      if (aBig !== bBig) {
        const big = aBig ? a : b;
        const other = aBig ? b : a;
        if (kartSpeed(big) > 140 && other.invulnTimer <= 0 && other.spinTimer <= 0) {
          const dir = big === a ? 1 : -1;
          if (spinKart(state, other, dir)) {
            pushSfx(state, 'bump');
            if (other.isPlayer) pushBanner(state, 'CRUSHED!', '');
            else if (big.isPlayer) pushBanner(state, 'CRUSH!', '');
            big.vx *= 0.92;
            big.vy *= 0.92;
            crushed = true;
          }
        }
      }

      const aTiny = a.sizeKind === 'tiny' || a.scale < 0.7;
      const bTiny = b.sizeKind === 'tiny' || b.scale < 0.7;
      if (!crushed && aTiny !== bTiny) {
        const tiny = aTiny ? a : b;
        const other = aTiny ? b : a;
        const otherSpeed = Math.hypot(other.vx, other.vy);
        if (otherSpeed > 200 && tiny.invulnTimer <= 0 && tiny.spinTimer <= 0) {
          const dir = tiny === a ? 1 : -1;
          if (spinKart(state, tiny, dir)) pushSfx(state, 'bump');
        }
      }

      const sameSize = Math.abs(a.scale - b.scale) < 0.25;
      if (!crushed && sameSize && rel < -120 && state._bumpCd <= 0) {
        state._bumpCd = 0.12;
        pushSfx(state, 'bump');
        if (a.isPlayer || b.isPlayer) {
          if (state.camera) state.camera.shake = Math.max(state.camera.shake || 0, 0.25);
        }
      }
    }
  }
}
