// Entry point: canvas, keyboard/mouse input, the animation loop, event
// playback (sound, banners, confetti) and the frozen screenshot poses.

import {
  createGame, setupRace, startCup, nextRace, updateRace,
  computePositions, spawnConfetti, CUP_POINTS
} from './race-state.js';
import { pointAt } from './track-data.js';
import { kartSpeed } from './kart-physics.js';
import { prerenderTrack, drawWorld } from './render-track.js';
import { drawKarts } from './render-karts.js';
import { drawHud, drawMenu, drawFinish, MENU_LAYOUT, FINISH_LAYOUT } from './hud.js';
import { createAudio, ensureAudio, toggleMute, playSfx, setEngine } from './audio.js';
import { drawCityWeather } from './city-weather.js';

const VIEW_W = 1280;
const VIEW_H = 720;

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot');
const speedScale = Math.max(0.1, Math.min(6, parseFloat(params.get('speed')) || 1));

const state = createGame();
const audio = createAudio();
window.__game = state;

const keys = new Set();
let itemQueued = false;
let hover = { card: -1, button: null };
let lastScreen = '';
let prerenderKey = '';

function wakeAudio() {
  ensureAudio(audio);
}

function currentInput() {
  const input = {
    up: keys.has('arrowup') || keys.has('w'),
    down: keys.has('arrowdown') || keys.has('s'),
    left: keys.has('arrowleft') || keys.has('a'),
    right: keys.has('arrowright') || keys.has('d'),
    drift: keys.has('shift') || keys.has(' '),
    useItem: itemQueued
  };
  itemQueued = false;
  return input;
}

function announceScreen() {
  if (state.screen === lastScreen) return;
  lastScreen = state.screen;
  if (!statusEl) return;
  const messages = {
    menu: 'Menu. Choose a track, then start the cup.',
    countdown: 'Race starting. ' + state.trackDef.name + '.',
    race: 'Racing on ' + state.trackDef.name + '.',
    finish: 'Race finished. Final standings shown.'
  };
  statusEl.textContent = messages[state.screen] || state.screen;
}

function startSingleRace() {
  state.cup.active = false;
  state.demo = false;
  setupRace(state, state.trackIndex);
}

function startDemo() {
  startCup(state);
  state.demo = true;
}

function goToMenu() {
  state.cup.active = false;
  state.demo = false;
  state.screen = 'menu';
}

function onKeyDown(event) {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
    event.preventDefault();
  }
  wakeAudio();
  if (event.repeat) {
    keys.add(key);
    return;
  }
  keys.add(key);

  if (key === 'm') toggleMute(audio);
  if (key === 'e') itemQueued = true;
  if (key === 'p' || key === 'escape') {
    if (state.screen === 'race' || state.screen === 'countdown') {
      state.paused = !state.paused;
    }
  }
  if (key === 'r' && state.screen !== 'menu') {
    state.paused = false;
    setupRace(state, state.trackIndex);
  }

  if (state.screen === 'menu') {
    if (/^[1-9]$/.test(key)) {
      state.trackIndex = Number(key) - 1;
    } else if (key === 'enter') {
      state.demo = false;
      startCup(state);
    } else if (key === 's') {
      startSingleRace();
    } else if (key === 'd') {
      startDemo();
    }
  } else if (state.screen === 'finish') {
    if (key === 'enter') nextRace(state);
    if (key === 'escape') goToMenu();
  }
}

function onKeyUp(event) {
  keys.delete(event.key.toLowerCase());
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => keys.clear());

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (VIEW_W / rect.width),
    y: (event.clientY - rect.top) * (VIEW_H / rect.height)
  };
}

function inside(point, box) {
  return point.x >= box.x && point.x <= box.x + box.w &&
    point.y >= box.y && point.y <= box.y + box.h;
}

canvas.addEventListener('mousemove', (event) => {
  const point = canvasPoint(event);
  hover = { card: -1, button: null };
  if (state.screen === 'menu') {
    MENU_LAYOUT.cards.forEach((card, i) => {
      if (inside(point, card)) hover.card = i;
    });
    for (const button of MENU_LAYOUT.buttons) {
      if (inside(point, button)) hover.button = button.id;
    }
  } else if (state.screen === 'finish') {
    for (const button of FINISH_LAYOUT.buttons) {
      if (inside(point, button)) hover.button = button.id;
    }
  }
});

canvas.addEventListener('click', (event) => {
  wakeAudio();
  const point = canvasPoint(event);
  if (state.screen === 'menu') {
    MENU_LAYOUT.cards.forEach((card, i) => {
      if (inside(point, card)) state.trackIndex = i;
    });
    for (const button of MENU_LAYOUT.buttons) {
      if (!inside(point, button)) continue;
      if (button.id === 'cup') {
        state.demo = false;
        startCup(state);
      } else if (button.id === 'single') {
        startSingleRace();
      } else if (button.id === 'demo') {
        startDemo();
      }
    }
  } else if (state.screen === 'finish') {
    for (const button of FINISH_LAYOUT.buttons) {
      if (!inside(point, button)) continue;
      if (button.id === 'next') nextRace(state);
      else if (button.id === 'menu') goToMenu();
    }
  } else if (state.screen === 'race') {
    itemQueued = true;
  }
});

// --- screenshot poses -----------------------------------------------------
// Frozen, honest poses built from the real race state: the same karts,
// track and HUD the player sees, arranged at the moment that sells the hook.

function placeKart(kart, s, lat, totalProgress, lap) {
  const spot = pointAt(state.track, s, lat);
  kart.x = spot.x;
  kart.y = spot.y;
  kart.angle = spot.angle;
  kart.vx = 0;
  kart.vy = 0;
  kart.sPos = ((s % state.track.length) + state.track.length) % state.track.length;
  kart.prevS = kart.sPos;
  kart.lat = lat;
  kart.totalProgress = totalProgress;
  kart.lap = lap;
  kart.sizeKind = 'normal';
  kart.sizeTimer = 0;
  kart.scale = 1;
  kart.item = null;
  kart.itemRoulette = 0;
  kart.itemSpinTimer = 0;
  kart.rouletteItem = null;
  kart.boostTimer = 0;
  kart.spinTimer = 0;
  kart.shieldTimer = 0;
  kart.springTimer = 0;
  kart.drifting = false;
  kart.driftCharge = 0;
  kart.driftTier = 0;
  kart.finished = false;
  kart.finishTime = 0;
  return kart;
}

function driveAt(kart, speed) {
  kart.vx = Math.cos(kart.angle) * speed;
  kart.vy = Math.sin(kart.angle) * speed;
}

function poseCover() {
  // Rainy Asian street circuit, whole pack in frame: giant hero crossing the
  // finish line, seven distinct-colour rivals close behind, two of them tiny.
  setupRace(state, 0);
  const L = state.track.length;
  state.screen = 'race';
  state.raceTime = 48.2;
  const player = placeKart(state.player, 170, -20, L + 170, 2);
  player.sizeKind = 'big';
  player.scale = 2.4;
  player.sizeTimer = 6.4;
  player.item = 'shrink';
  player.boostTimer = 0.6;
  driveAt(player, 390);

  const offsets = [95, 150, 205, 265, 330, 400, 475];
  const lats = [72, -78, 28, -52, 84, -18, 40];
  state.karts.slice(1).forEach((kart, i) => {
    placeKart(kart, 170 - offsets[i], lats[i], L + 170 - offsets[i], 2);
    if (i === 0 || i === 2) {
      kart.sizeKind = 'tiny';
      kart.scale = 0.52;
      kart.sizeTimer = 5;
    }
    driveAt(kart, 340);
  });

  // Keep the first item row in frame and stocked.
  for (const box of state.boxes) {
    const frac = box.s / L;
    box.active = frac >= 0.06 && frac <= 0.14;
  }
  computePositions(state);
  state.camera.x = player.x + Math.cos(player.angle) * 30;
  state.camera.y = player.y + Math.sin(player.angle) * 30;
  state.camera.zoom = 0.9;
}

function poseMenu() {
  // The nine-city proof: 3x3 street-circuit cards, each with its weather.
  setupRace(state, 0);
  state.screen = 'menu';
  state.trackIndex = 0;
}

function poseGrid() {
  setupRace(state, 0);
  state.countdown = 2.4;
  const xs = state.karts.map((k) => k.x);
  const ys = state.karts.map((k) => k.y);
  state.camera.x = (Math.min(...xs) + Math.max(...xs)) / 2;
  state.camera.y = (Math.min(...ys) + Math.max(...ys)) / 2 - 40;
  state.camera.zoom = 0.94;
}

function poseTiny() {
  setupRace(state, 3);
  const L = state.track.length;
  const sc = state.track.shortcut;
  state.screen = 'race';
  state.raceTime = 42.6;
  const player = state.player;
  placeKart(player, L * 0.55, 0, L + L * 0.55, 2);
  player.x = (sc.ax + sc.bx) / 2;
  player.y = (sc.ay + sc.by) / 2;
  player.angle = Math.atan2(sc.by - sc.ay, sc.bx - sc.ax);
  player.sizeKind = 'tiny';
  player.scale = 0.52;
  player.sizeTimer = 6;
  player.item = 'turbo';
  driveAt(player, 320);

  const deltas = [-160, 120, 60, -80, -150, -220, -290];
  const lats = [0, 40, -50, 60, -30, 20, -70];
  state.karts.slice(1).forEach((kart, i) => {
    const progress = player.totalProgress + deltas[i];
    placeKart(kart, progress - L, lats[i], progress, 2);
    if (i === 0) {
      kart.sizeKind = 'big';
      kart.scale = 1.8;
      kart.sizeTimer = 5;
    }
    driveAt(kart, 330);
  });
  computePositions(state);
  state.camera.x = player.x + 90;
  state.camera.y = player.y - 30;
  state.camera.zoom = 1.12;
}

function poseFinish() {
  setupRace(state, 8);
  const L = state.track.length;
  state.screen = 'finish';
  state.raceTime = 86.8;
  const player = placeKart(state.player, 140, 0, 3 * L + 140, 3);
  player.finished = true;
  player.finishTime = 86.8;
  driveAt(player, 300);

  const lats = [-40, 30, -20, 50, -60, 10, 0];
  state.karts.slice(1).forEach((kart, i) => {
    const progress = 3 * L + 80 - i * 70;
    placeKart(kart, progress - 2 * L, lats[i], progress, 3);
    kart.finished = progress >= 3 * L;
    kart.finishTime = kart.finished ? 86.8 + (i + 1) * 1.7 : 0;
    driveAt(kart, 300);
  });
  computePositions(state);
  state.cup.active = true;
  state.cup.raceIndex = 0;
  state.cup.points = [0, 0, 0, 0, 0, 0, 0, 0];
  state.positions.forEach((id, i) => {
    state.cup.points[id] = CUP_POINTS[i] || 0;
  });
  state.camera.x = player.x;
  state.camera.y = player.y;
  state.camera.zoom = 1.15;
  spawnConfetti(state, player.x, player.y, 90);
  spawnConfetti(state, player.x, player.y - 60, 90);
}

function applyShotPose(mode) {
  if (mode === 'cover') poseCover();
  else if (mode === 'menu') poseMenu();
  else if (mode === 'grid') poseGrid();
  else if (mode === 'tiny') poseTiny();
  else if (mode === 'finish') poseFinish();
  else return false;
  state.frozen = true;
  state.paused = false;
  state.events = [];
  state.banner = { text: '', sub: '', timer: 0 };
  return true;
}

// --- events, rendering, loop ----------------------------------------------

function consumeEvents() {
  for (const event of state.events) {
    if (event.type === 'sfx') {
      playSfx(audio, event.name);
    } else if (event.type === 'banner') {
      state.banner = { text: event.text, sub: event.sub || '', timer: 2.2 };
    } else if (event.type === 'confetti') {
      spawnConfetti(state, event.x, event.y, 90);
    }
  }
  state.events = [];
}

function ensurePrerender() {
  const key = state.trackIndex + ':' + Math.round(state.track.length);
  if (key !== prerenderKey || !state.track._prerender) {
    state.track._prerender = prerenderTrack(state.track);
    prerenderKey = key;
  }
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b2233';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  if (state.screen === 'menu') {
    drawMenu(ctx, state, hover);
    return;
  }

  ensurePrerender();
  const cam = state.camera;
  const shakeX = (Math.random() * 2 - 1) * cam.shake * 14;
  const shakeY = (Math.random() * 2 - 1) * cam.shake * 14;
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x + shakeX, -cam.y + shakeY);
  drawWorld(ctx, state);
  drawKarts(ctx, state);
  ctx.restore();

  drawCityWeather(ctx, state, VIEW_W, VIEW_H);
  drawHud(ctx, state);
  if (state.screen === 'finish') drawFinish(ctx, state);

  if (state.paused) {
    ctx.fillStyle = 'rgba(8,12,20,.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 72px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2);
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('Press P to resume', VIEW_W / 2, VIEW_H / 2 + 64);
  }
}

function advance(dt) {
  if (state.frozen) {
    // Screenshot pose: only the clock and particles move.
    state.time += dt;
    for (const p of state.particles) {
      p.life -= dt;
      p.vy += (p.gravity || 0) * dt;
      if (p.drag) {
        const factor = Math.pow(p.drag, dt * 60);
        p.vx *= factor;
        p.vy *= factor;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.rot !== undefined) p.rot += dt * 6;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    state.events = [];
    return;
  }
  if (state.paused) return;
  updateRace(state, currentInput(), dt);
  consumeEvents();
  if (state.screen === 'race' && state.player) {
    const ratio = Math.max(0, Math.min(1.2, kartSpeed(state.player) / 420));
    setEngine(audio, ratio, state.player.drifting);
  } else {
    setEngine(audio, 0, false);
  }
}

let lastTimestamp = performance.now();
let shotAnnounced = false;

function frame(now) {
  const rawDt = Math.min(0.033, Math.max(0, (now - lastTimestamp) / 1000));
  lastTimestamp = now;
  let remaining = rawDt * speedScale;
  while (remaining > 0) {
    const step = Math.min(remaining, 1 / 60);
    advance(step);
    remaining -= step;
  }
  announceScreen();
  render();
  if (state.frozen && !shotAnnounced) {
    shotAnnounced = true;
    window.__shotReady = true;
  }
  requestAnimationFrame(frame);
}

// --- boot -------------------------------------------------------------------

if (shotMode && applyShotPose(shotMode)) {
  // Pose is set; the loop renders it frozen.
} else if (params.get('demo') === '1') {
  startDemo();
}
announceScreen();
requestAnimationFrame(frame);
