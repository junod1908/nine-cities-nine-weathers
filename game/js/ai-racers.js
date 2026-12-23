import { pointAt, nearestOnTrack } from './track-data.js';
import { kartSpeed } from './kart-physics.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t, cy = ay + dy * t;
  return Math.hypot(px - cx, py - cy);
}

export function aiInput(state, kart, dt) {
  const track = state.track;
  const p = kart.personality;
  const speed = Math.hypot(kart.vx, kart.vy);

  // Rubber band via skill only (no teleport, no scripted result): a smooth
  // pack term toward the median AI progress (max 8%) plus a smaller player
  // term (max 4%), hard-capped at +-12% total and eased over ~0.5s so speed
  // never pops. Base skill spread is halved so personalities differ by
  // aggression and line, not by raw pace. The field stays one comeback pack.
  if (kart.baseSkill === undefined) kart.baseSkill = 1 + (p.skill - 1) * 0.5;
  const player = state.player;
  let target = 0;
  if (player && kart !== player && !kart.finished) {
    const lapLen = Math.max(1, state.track.length);
    const pack = state.karts
      .filter((k) => k !== player && !k.finished)
      .map((k) => k.totalProgress)
      .sort((a, b) => a - b);
    const median = pack.length
      ? pack[Math.floor(pack.length / 2)]
      : player.totalProgress;
    const packTerm = -0.08 * Math.tanh((kart.totalProgress - median) / (0.04 * lapLen));
    const playerTerm = -0.04 * Math.tanh((kart.totalProgress - player.totalProgress) / (0.06 * lapLen));
    target = Math.max(-0.12, Math.min(0.12, packTerm + playerTerm));
  }
  const prev = kart.rubberAdj || 0;
  const eased = prev + (target - prev) * (1 - Math.exp(-dt / 0.5));
  kart.rubberAdj = Math.max(prev - 0.05 * dt, Math.min(prev + 0.05 * dt, eased));
  kart.rubber = 1 + kart.rubberAdj;
  p.skill = kart.baseSkill * kart.rubber;

  // Stuck recovery
  if (state.screen === 'race') {
    if (speed < 28) kart.stuckTimer = (kart.stuckTimer || 0) + dt;
    else kart.stuckTimer = 0;
    if ((kart.stuckTimer || 0) > 1.6) {
      kart.recoverTimer = 0.8;
      kart.stuckTimer = 0;
    }
  } else {
    kart.stuckTimer = 0;
  }

  if (kart.recoverTimer > 0) {
    kart.recoverTimer -= dt;
    const c = pointAt(track, kart.sPos, 0);
    const diff = wrapAngle(Math.atan2(c.y - kart.y, c.x - kart.x) - kart.angle);
    return {
      up: false,
      down: true,
      left: diff > 0.04,
      right: diff < -0.04,
      drift: false,
      useItem: false
    };
  }

  // Target lateral line: personality offset + drifter swing
  const swing = 38 * (1 + Math.abs(p.lineOffset) / 90);
  let targetLat = Math.max(-78, Math.min(78, p.lineOffset * 85 + Math.sin(state.time * 0.35 + kart.aiSeed) * 26));

  // Avoid slicks ahead within 120
  for (const sl of state.slicks || []) {
    const dx = sl.x - kart.x, dy = sl.y - kart.y;
    const d = Math.hypot(dx, dy);
    if (d < 120) {
      const fwd = dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle);
      if (fwd > -10) {
        const slLat = nearestOnTrack(track, sl.x, sl.y).lat;
        const away = kart.lat >= slLat ? 1 : -1;
        targetLat += away * 70;
      }
    }
  }

  // Avoid kart directly ahead within 90
  for (const o of state.karts) {
    if (o === kart) continue;
    const dx = o.x - kart.x, dy = o.y - kart.y;
    const d = Math.hypot(dx, dy);
    if (d < 90) {
      const fwd = dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle);
      if (fwd > 0) {
        const away = kart.lat >= o.lat ? 1 : -1;
        targetLat += away * 55;
      }
    }
  }

  // Shortcut targeting for tiny karts
  let targetX = null, targetY = null;
  const sc = track.shortcut;
  if (sc && kart.sizeKind === 'tiny') {
    const fan = p.shortcutFan || (((kart.aiSeed * 9301 + 49297) % 233280) / 233280) < 0.5;
    if (fan) {
      if (track._shortcutS === undefined) {
        track._shortcutS = nearestOnTrack(track, sc.ax, sc.ay).s;
      }
      const ds = (track._shortcutS - kart.sPos + track.length) % track.length;
      const segD = distSeg(kart.x, kart.y, sc.ax, sc.ay, sc.bx, sc.by);
      if (ds < 500 || segD < 140) {
        const dx = sc.bx - sc.ax, dy = sc.by - sc.ay;
        const len = Math.hypot(dx, dy) || 1;
        targetX = sc.bx + (dx / len) * 160;
        targetY = sc.by + (dy / len) * 160;
      }
    }
  }

  if (targetX === null) {
    const lookahead = 190 + speed * 0.55;
    const sT = (kart.sPos + lookahead) % track.length;
    const pt = pointAt(track, sT, targetLat);
    targetX = pt.x;
    targetY = pt.y;
  }

  const desired = Math.atan2(targetY - kart.y, targetX - kart.x);
  const diff = wrapAngle(desired - kart.angle);
  const ad = Math.abs(diff);

  const input = {
    up: true,
    down: false,
    left: diff < -0.04,
    right: diff > 0.04,
    drift: false,
    useItem: false
  };

  if (ad > 1.15 && speed > 300) {
    input.down = true;
    input.up = false;
  }

  // Drift with intent: initiate on medium corner, release when straightened to cash boost
  if (kart.driftDir && kart.driftDir !== 0) {
    input.drift = ad >= 0.18;
  } else if (ad >= 0.35 && ad <= 1.0 && speed > 300 && p.aggression > 0.45) {
    input.drift = true;
  }

  return input;
}
