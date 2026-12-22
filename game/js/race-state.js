// Race flow: game state, grid setup, the per-frame update, positions,
// cup points and confetti. Rendering and input live elsewhere.

import { TRACKS, buildTrack, pointAt } from './track-data.js';
import { RACER_DEFS, createKart, updateKart, collideKarts } from './kart-physics.js';
import { aiInput } from './ai-racers.js';
import { placeItemBoxes, updateItems, useItem } from './items.js';
import { updateSize } from './size-shift.js';

export const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const TOTAL_LAPS = 3;
const RACE_TIME_CAP = 420;
const PLAYER_GRID_SLOT = 5;
const CONFETTI_COLOURS = ['#e8322a', '#f5b301', '#12b886', '#2470e0', '#ef5da8', '#8b3fd9', '#ffffff'];

export function createGame() {
  const trackDef = TRACKS[0];
  return {
    screen: 'menu',
    track: buildTrack(trackDef),
    trackDef,
    trackIndex: 0,
    karts: [],
    player: null,
    boxes: [],
    slicks: [],
    particles: [],
    banner: { text: '', sub: '', timer: 0 },
    time: 0,
    raceTime: 0,
    countdown: 0,
    camera: { x: 0, y: 0, zoom: 1, shake: 0 },
    cup: { points: [0, 0, 0, 0, 0, 0, 0, 0], raceIndex: 0, active: false },
    events: [],
    positions: [],
    demo: false,
    frozen: false,
    paused: false,
    finalLapShown: false,
    finishedCount: 0,
    finishDelay: 0,
    _cupAwarded: false,
    _prevPlayerLap: 1,
    _lastCountShown: 0
  };
}

export function setupRace(state, trackIndex) {
  const index = Math.max(0, Math.min(TRACKS.length - 1, trackIndex | 0));
  state.trackIndex = index;
  state.trackDef = TRACKS[index];
  state.track = buildTrack(state.trackDef);
  const track = state.track;

  // Eight unique grid slots behind the start line; the player starts
  // mid-pack in slot 5 so there are rivals to chase and to dodge.
  const slots = [0, 1, 2, 3, 4, 6, 7];
  let slotCursor = 0;
  state.karts = RACER_DEFS.map((def, id) => {
    const isPlayer = id === 0;
    const kart = createKart(def, id, isPlayer);
    const slot = isPlayer ? PLAYER_GRID_SLOT : slots[slotCursor++];
    const row = Math.floor(slot / 2);
    const column = slot % 2;
    const s = -70 - row * 95;
    const lat = column ? -58 : 58;
    const spot = pointAt(track, s, lat);
    kart.x = spot.x;
    kart.y = spot.y;
    kart.angle = spot.angle;
    kart.vx = 0;
    kart.vy = 0;
    kart.sPos = ((s % track.length) + track.length) % track.length;
    kart.prevS = kart.sPos;
    kart.lat = lat;
    kart.totalProgress = s;
    kart.lap = 1;
    kart.position = slot + 1;
    kart.finished = false;
    kart.finishTime = 0;
    kart.item = null;
    kart.rouletteItem = null;
    kart.aiSeed = id * 1.37 + 0.5;
    kart.aiItemTimer = 4 + id * 0.7;
    kart.stuckTimer = 0;
    kart.recoverTimer = 0;
    kart._stagT = 0;
    kart._stagProg = s;
    return kart;
  });
  state.player = state.karts[0];

  placeItemBoxes(state);
  state.slicks = [];
  state.particles = [];
  state.events = [];
  state.screen = 'countdown';
  state.countdown = 3.999;
  state.raceTime = 0;
  state.banner = { text: '', sub: '', timer: 0 };
  state.events.push({
    type: 'banner',
    text: state.trackDef.name,
    sub: '3 LAPS - TINY SHORTCUT'
  });
  state.camera.x = state.player.x;
  state.camera.y = state.player.y;
  state.camera.zoom = 1;
  state.camera.shake = 0;
  state._cupAwarded = false;
  state._prevPlayerLap = 1;
  state._lastCountShown = Math.ceil(state.countdown);
  state.finalLapShown = false;
  state.finishedCount = 0;
  state.finishDelay = 0;
  computePositions(state);
  return state;
}

export function startCup(state) {
  state.cup = { points: [0, 0, 0, 0, 0, 0, 0, 0], raceIndex: 0, active: true };
  setupRace(state, 0);
  return state;
}

export function nextRace(state) {
  if (state.cup.active && state.cup.raceIndex < TRACKS.length - 1) {
    state.cup.raceIndex += 1;
    setupRace(state, state.cup.raceIndex);
  } else {
    state.cup.active = false;
    state.screen = 'menu';
  }
  return state;
}

export function computePositions(state) {
  const order = state.karts.map((kart) => kart.id);
  const byId = new Map(state.karts.map((kart) => [kart.id, kart]));
  order.sort((a, b) => {
    const ka = byId.get(a);
    const kb = byId.get(b);
    if (ka.finished && kb.finished) return ka.finishTime - kb.finishTime;
    if (ka.finished) return -1;
    if (kb.finished) return 1;
    return kb.totalProgress - ka.totalProgress;
  });
  state.positions = order;
  order.forEach((id, i) => {
    byId.get(id).position = i + 1;
  });
  return order;
}

export function standings(state) {
  const byId = new Map(state.karts.map((kart) => [kart.id, kart]));
  const ids = state.positions.length ? state.positions : computePositions(state);
  return ids.map((id) => byId.get(id));
}

export function spawnConfetti(state, x, y, n = 90) {
  for (let i = 0; i < n; i++) {
    const life = 1.6 + Math.random() * 1.0;
    state.particles.push({
      x,
      y,
      vx: (Math.random() * 2 - 1) * 210,
      vy: -(120 + Math.random() * 260),
      life,
      maxLife: life,
      color: CONFETTI_COLOURS[Math.floor(Math.random() * CONFETTI_COLOURS.length)],
      size: 5 + Math.random() * 4,
      shape: 'confetti',
      type: 'confetti',
      rot: Math.random() * Math.PI * 2,
      gravity: 260,
      drag: 0.985
    });
  }
}

function updateParticles(state, dt) {
  const kept = [];
  for (const p of state.particles) {
    p.life -= dt;
    if (p.life <= 0) continue;
    const gravity = p.gravity ?? ((p.shape || p.type) === 'confetti' ? 260 : 0);
    p.vy += gravity * dt;
    if (p.drag) {
      const factor = Math.pow(p.drag, dt * 60);
      p.vx *= factor;
      p.vy *= factor;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.rot !== undefined) p.rot += dt * 6;
    kept.push(p);
  }
  state.particles = kept;
}

function followCamera(state, dt, snap = false) {
  const player = state.player;
  if (!player) return;
  const targetX = player.x + player.vx * 0.35;
  const targetY = player.y + player.vy * 0.35;
  if (snap) {
    state.camera.x = targetX;
    state.camera.y = targetY;
  } else {
    const blend = 1 - Math.exp(-4 * dt);
    state.camera.x += (targetX - state.camera.x) * blend;
    state.camera.y += (targetY - state.camera.y) * blend;
  }
  const zoomTarget = player.sizeKind === 'big' ? 0.82
    : player.sizeKind === 'tiny' ? 1.12 : 1;
  const zoomBlend = 1 - Math.exp(-3 * dt);
  state.camera.zoom += (zoomTarget - state.camera.zoom) * zoomBlend;
  state.camera.zoom = Math.max(0.7, Math.min(1.3, state.camera.zoom));
}

function awardCupPoints(state) {
  if (!state.cup.active || state._cupAwarded) return;
  computePositions(state);
  state.positions.forEach((id, i) => {
    state.cup.points[id] += CUP_POINTS[i] || 0;
  });
  state._cupAwarded = true;
}

function recoverStagnantKart(state, kart) {
  // A kart that has barely advanced in 2.5 s is wedged somewhere; put it
  // back on the centre line, facing along the track, briefly invulnerable.
  const spot = pointAt(state.track, kart.sPos, 0);
  kart.x = spot.x;
  kart.y = spot.y;
  kart.angle = spot.angle;
  kart.vx = 0;
  kart.vy = 0;
  kart.lat = 0;
  kart.prevS = kart.sPos;
  kart.invulnTimer = Math.max(kart.invulnTimer, 1.2);
  kart.spinTimer = 0;
  kart.drifting = false;
  kart.driftCharge = 0;
  if (kart.isPlayer) {
    followCamera(state, 0, true);
    if (!state.demo) {
      state.events.push({ type: 'banner', text: 'BACK ON TRACK', sub: '' });
    }
  }
}

function checkStagnation(state, kart, dt) {
  if (kart.finished || state.raceTime <= 4) {
    kart._stagT = 0;
    kart._stagProg = kart.totalProgress;
    return;
  }
  kart._stagT = (kart._stagT || 0) + dt;
  if (kart._stagT < 2.5) return;
  const gained = kart.totalProgress - (kart._stagProg ?? kart.totalProgress);
  kart._stagT = 0;
  kart._stagProg = kart.totalProgress;
  if (gained < 55) {
    recoverStagnantKart(state, kart);
    kart._stagProg = kart.totalProgress;
  }
}

function driveKart(state, kart, playerInput, dt) {
  const computerDriven = !kart.isPlayer || state.demo;
  const input = computerDriven ? aiInput(state, kart, dt) : (playerInput || {});
  if (input.useItem) useItem(state, kart);

  if (computerDriven) {
    kart.aiItemTimer -= dt;
    if (kart.aiItemTimer <= 0) {
      if (kart.item && kart.itemRoulette <= 0) {
        useItem(state, kart);
        kart.aiItemTimer = kart.personality.itemDelay * (0.7 + Math.random() * 0.8);
      } else {
        kart.aiItemTimer = 1.2;
      }
    }
  }

  updateSize(state, kart, dt);
  updateKart(state, kart, input, dt);
  checkStagnation(state, kart, dt);
}

function checkLapAndFinishEvents(state) {
  const player = state.player;
  if (player && player.lap !== state._prevPlayerLap) {
    if (player.lap === 2) {
      state.events.push({ type: 'banner', text: 'LAP 2', sub: '' });
      state.events.push({ type: 'sfx', name: 'lap' });
    } else if (player.lap >= 3 && !state.finalLapShown) {
      state.finalLapShown = true;
      state.events.push({ type: 'banner', text: 'FINAL LAP!', sub: '' });
      state.events.push({ type: 'sfx', name: 'finalLap' });
    }
    state._prevPlayerLap = player.lap;
  }

  const finishProgress = TOTAL_LAPS * state.track.length;
  for (const kart of state.karts) {
    if (!kart.finished && kart.totalProgress >= finishProgress) {
      kart.finished = true;
      kart.finishTime = state.raceTime;
      state.finishedCount += 1;
      if (kart.isPlayer) {
        computePositions(state);
        awardCupPoints(state);
        state.events.push({ type: 'banner', text: 'FINISH!', sub: '' });
        state.events.push({ type: 'sfx', name: 'finish' });
        state.events.push({ type: 'confetti', x: kart.x, y: kart.y });
        state.finishDelay = 2.2;
      }
    }
  }

  if (player && player.finished && state.finishDelay > 0) {
    // Counted down in updateRace so the confetti gets its moment.
  } else if (state.raceTime >= RACE_TIME_CAP && state.screen === 'race') {
    awardCupPoints(state);
    state.screen = 'finish';
  }
}

export function updateRace(state, playerInput, dt) {
  if (dt <= 0) return state;
  state.time += dt;
  if (state.banner.timer > 0) {
    state.banner.timer = Math.max(0, state.banner.timer - dt);
  }
  updateParticles(state, dt);
  state.camera.shake = Math.max(0, state.camera.shake - dt * 2.2);

  if (state.screen === 'countdown') {
    state.countdown -= dt;
    const shown = Math.ceil(state.countdown);
    if (shown !== state._lastCountShown && shown > 0) {
      state.events.push({ type: 'sfx', name: 'count' });
    }
    state._lastCountShown = shown;
    for (const kart of state.karts) updateSize(state, kart, dt);
    followCamera(state, dt);
    if (state.countdown <= 0) {
      state.countdown = 0;
      state.screen = 'race';
      state.events.push({ type: 'banner', text: 'GO!', sub: '' });
      state.events.push({ type: 'sfx', name: 'go' });
    }
    return state;
  }

  if (state.screen === 'race') {
    state.raceTime += dt;
    for (const kart of state.karts) driveKart(state, kart, playerInput, dt);
    collideKarts(state, dt);
    updateItems(state, dt);
    computePositions(state);
    checkLapAndFinishEvents(state);
    computePositions(state);

    if (state.player && state.player.finished && state.finishDelay > 0) {
      state.finishDelay -= dt;
      if (state.finishDelay <= 0) state.screen = 'finish';
    }
    followCamera(state, dt);
    return state;
  }

  if (state.screen === 'finish') {
    followCamera(state, dt);
  }
  return state;
}
