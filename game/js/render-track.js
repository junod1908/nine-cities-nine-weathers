// World rendering for the nine street circuits.
//
// This module owns everything that is painted in world space underneath
// the karts: the city ground, roadside dressing, the shortcut lane, the
// asphalt itself, start line, boost pads, item boxes, dropped slicks and
// loose particles. It also paints the minimap the HUD asks for.
//
// The static half of a circuit (ground, dressing, shortcut, road, start
// line) never changes during a race, so prerenderTrack() bakes it once
// into an offscreen canvas that covers the track bounds. drawWorld()
// then blits that canvas and paints only the animated layer on top:
// pulsing boost chevrons, bobbing item boxes, slicks and particles.
//
// Interface used by the rest of the game:
//   prerenderTrack(track)              -> canvas, stored on track._prerender
//   drawWorld(ctx, state)              -> world space, camera already applied
//   drawMinimap(ctx, state, x, y, w, h)-> screen space panel
//
// Track data comes from track-data.js: 720 centre-line samples with
// {x, y, angle, s}, a length, padded bounds, a road width, one shortcut
// segment {ax, ay, bx, by}, boost pads and a per-city palette. The city
// definition also carries the weather key, which flavours the ground
// dressing here while city-weather.js handles grip, wind and sky effects.

import { pointAt, seededRandom, distToSegment } from './track-data.js';

const TAU = Math.PI * 2;

// The shortcut lane is drivable within 40 units of its centre line
// (see isOnShortcut in track-data.js), so paint it a touch wider than
// the physics corridor and let the main road cover both of its mouths.
const SHORTCUT_PAINT_WIDTH = 88;

// Grid slots painted behind the start line. These mirror the slot
// layout race-state.js uses when it places the eight karts, so a kart
// always sits inside its own painted box on the countdown screen.
const GRID_ROWS = 4;
const GRID_FIRST_ROW_S = -70;
const GRID_ROW_GAP = 95;
const GRID_LATERAL = 58;

// Fallback palette, only used if a track definition ever arrives
// without one. Real cities always bring their own colours.
const FALLBACK_PALETTE = {
  bg: '#274b5c',
  bgAlt: '#1d3a47',
  road: '#333c47',
  edge: '#dfe9ee',
  kerbA: '#e0a32e',
  kerbB: '#f5f1e6',
  decor: '#3d6b7d',
  decor2: '#2c5263',
  shortcut: '#7d8b96'
};

// ---------------------------------------------------------------------
// Small numeric and colour helpers
// ---------------------------------------------------------------------

function clamp(value, low, high) {
  if (value < low) return low;
  if (value > high) return high;
  return value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Stable string hash so each city gets the same dressing layout on
// every load and every machine. Dressing must never reshuffle between
// the prerender and a later redraw, and screenshots must stay honest.
function hashString(text) {
  let hash = 2166136261;
  const str = String(text || '');
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return { r: 255, g: 255, b: 255 };
  const value = parseInt(clean, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function rgbString(rgb) {
  return 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')';
}

function rgbaString(rgb, alpha) {
  return 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + alpha + ')';
}

// Lighten (amount > 0) or darken (amount < 0) a hex colour. Used for
// tree canopies, gear shading and rooftop tones derived from the city
// palette instead of hard-coding a second palette per city.
function shade(hex, amount) {
  const rgb = hexToRgb(hex);
  const target = amount >= 0 ? 255 : 0;
  const t = clamp(Math.abs(amount), 0, 1);
  return rgbString({
    r: Math.round(lerp(rgb.r, target, t)),
    g: Math.round(lerp(rgb.g, target, t)),
    b: Math.round(lerp(rgb.b, target, t))
  });
}

function withAlpha(hex, alpha) {
  return rgbaString(hexToRgb(hex), clamp(alpha, 0, 1));
}

// ---------------------------------------------------------------------
// Track accessors
// ---------------------------------------------------------------------

function paletteOf(track) {
  const palette = track && track.def && track.def.palette;
  return palette || FALLBACK_PALETTE;
}

function weatherOf(track) {
  const weather = track && track.def && track.def.weather;
  return weather || 'sunset';
}

function cityNameOf(track) {
  const name = track && track.def && track.def.name;
  return name || 'CITY';
}

function roadWidthOf(track) {
  return track && track.roadWidth ? track.roadWidth : 260;
}

function boundsOf(track) {
  if (track && track.bounds) return track.bounds;
  return { minX: -600, minY: -600, maxX: 3600, maxY: 3000 };
}

// A point beside the centre line: sample plus its left-hand normal
// scaled by the lateral offset. Positive lateral is the driver's left
// when travelling along the sample angle, matching pointAt().
function offsetPoint(sample, lateral) {
  return {
    x: sample.x - Math.sin(sample.angle) * lateral,
    y: sample.y + Math.cos(sample.angle) * lateral
  };
}

// Trace the closed centre line (or a lateral offset of it) as a path.
// Stroking this path with a wide line is how the whole road is built:
// kerbs, edges, asphalt and lane paint are the same path at different
// widths, so they can never drift apart on a curve.
function traceCentreLine(ctx, track, lateral) {
  const samples = track.samples;
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const p = lateral ? offsetPoint(samples[i], lateral) : samples[i];
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function strokeCentreLine(ctx, track, lateral, width, style, dash) {
  ctx.save();
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  traceCentreLine(ctx, track, lateral);
  ctx.stroke();
  ctx.restore();
}

// Coarse distance from a point to the road, checking every fourth
// sample. Dressing placement only needs "clearly off the asphalt", so
// the coarse pass is plenty and keeps prerendering nine cities cheap.
function distanceToRoad(track, x, y) {
  const samples = track.samples;
  let best = Infinity;
  for (let i = 0; i < samples.length; i += 4) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

function distanceToShortcut(track, x, y) {
  const sc = track.shortcut;
  if (!sc) return Infinity;
  return distToSegment(x, y, sc.ax, sc.ay, sc.bx, sc.by).dist;
}

// True when a dressing item of the given radius would sit clear of the
// asphalt, the kerbs and the shortcut lane.
function isClearOfRoad(track, x, y, radius) {
  const roadHalf = roadWidthOf(track) / 2;
  if (distanceToRoad(track, x, y) < roadHalf + radius + 26) return false;
  if (distanceToShortcut(track, x, y) < SHORTCUT_PAINT_WIDTH / 2 + radius + 30) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------
// Canvas shape helpers
// ---------------------------------------------------------------------

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillCircle(ctx, x, y, r, style) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = style;
  ctx.fill();
}

function fillEllipse(ctx, x, y, rx, ry, rotation, style) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation || 0, 0, TAU);
  ctx.fillStyle = style;
  ctx.fill();
}

// ---------------------------------------------------------------------
// City ground
// ---------------------------------------------------------------------

// The ground is a city plan seen from above: broad alternating bands
// for street blocks, a faint cross grid, and a deterministic speckle
// so large empty infields do not read as flat colour. Everything is
// derived from the palette, so the same code paints a rain-dark quay
// and a pale snowfield without special cases.
function paintGround(ctx, track) {
  const palette = paletteOf(track);
  const bounds = boundsOf(track);
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;

  ctx.fillStyle = palette.bg;
  ctx.fillRect(bounds.minX, bounds.minY, width, height);

  // Alternating vertical bands, one city block wide.
  const bandWidth = 190;
  const firstBand = Math.floor(bounds.minX / bandWidth);
  const lastBand = Math.ceil(bounds.maxX / bandWidth);
  ctx.fillStyle = palette.bgAlt;
  for (let band = firstBand; band <= lastBand; band++) {
    if (band % 2 === 0) continue;
    ctx.fillRect(band * bandWidth, bounds.minY, bandWidth, height);
  }

  // Faint horizontal streets crossing the bands.
  ctx.save();
  ctx.strokeStyle = withAlpha(palette.decor2, 0.35);
  ctx.lineWidth = 3;
  const streetGap = 260;
  const firstStreet = Math.floor(bounds.minY / streetGap);
  const lastStreet = Math.ceil(bounds.maxY / streetGap);
  ctx.beginPath();
  for (let street = firstStreet; street <= lastStreet; street++) {
    const y = street * streetGap;
    ctx.moveTo(bounds.minX, y);
    ctx.lineTo(bounds.maxX, y);
  }
  ctx.stroke();
  ctx.restore();

  paintGroundSpeckle(ctx, track);
  paintWeatherGround(ctx, track);
}

// Small deterministic flecks across the whole bounds. Seeded from the
// city name so the pattern is part of the city, not of the session.
function paintGroundSpeckle(ctx, track) {
  const palette = paletteOf(track);
  const bounds = boundsOf(track);
  const rng = seededRandom(hashString(cityNameOf(track) + ':speckle'));
  const flecks = 420;

  ctx.save();
  for (let i = 0; i < flecks; i++) {
    const x = lerp(bounds.minX, bounds.maxX, rng());
    const y = lerp(bounds.minY, bounds.maxY, rng());
    const r = 2 + rng() * 5;
    const light = rng() > 0.5;
    ctx.globalAlpha = 0.05 + rng() * 0.08;
    fillCircle(ctx, x, y, r, light ? shade(palette.bg, 0.45) : shade(palette.bg, -0.35));
  }
  ctx.restore();
}

// Weather written into the ground itself, under the road: puddles for
// rain and storm, drifts for snow, sand sheets for dust, heat cracks,
// neon glow pools, hail drifts of white pellets, fog banks and long
// sunset shadows. The sky-space half of the weather (falling rain,
// fog wash) lives in city-weather.js; this layer is what stays put.
function paintWeatherGround(ctx, track) {
  const weather = weatherOf(track);
  const palette = paletteOf(track);
  const bounds = boundsOf(track);
  const rng = seededRandom(hashString(cityNameOf(track) + ':weather-ground'));

  const scatter = (count, draw) => {
    for (let i = 0; i < count; i++) {
      const x = lerp(bounds.minX + 60, bounds.maxX - 60, rng());
      const y = lerp(bounds.minY + 60, bounds.maxY - 60, rng());
      draw(x, y, rng);
    }
  };

  ctx.save();
  if (weather === 'rain' || weather === 'storm') {
    // Standing water: pale ellipses with a brighter rim on one side.
    scatter(46, (x, y, rand) => {
      const rx = 34 + rand() * 70;
      const ry = rx * (0.32 + rand() * 0.2);
      const rot = rand() * TAU;
      fillEllipse(ctx, x, y, rx, ry, rot, 'rgba(190,225,245,0.16)');
      fillEllipse(ctx, x - rx * 0.18, y - ry * 0.3, rx * 0.55, ry * 0.5, rot,
        'rgba(225,245,255,0.14)');
    });
  } else if (weather === 'snow' || weather === 'hail') {
    // Drifted banks: soft white mounds with a blue-grey shadow lip.
    scatter(52, (x, y, rand) => {
      const rx = 40 + rand() * 84;
      const ry = rx * (0.3 + rand() * 0.22);
      const rot = rand() * TAU;
      fillEllipse(ctx, x, y + ry * 0.35, rx, ry, rot, 'rgba(120,155,185,0.20)');
      fillEllipse(ctx, x, y, rx, ry, rot, 'rgba(255,255,255,0.5)');
      fillEllipse(ctx, x - rx * 0.2, y - ry * 0.25, rx * 0.5, ry * 0.55, rot,
        'rgba(255,255,255,0.55)');
    });
    if (weather === 'hail') {
      // Scattered pellets that have not melted yet.
      scatter(130, (x, y, rand) => {
        fillCircle(ctx, x, y, 2 + rand() * 3, 'rgba(255,255,255,0.65)');
      });
    }
  } else if (weather === 'dust') {
    // Wind-blown sand sheets streaking across the blocks.
    scatter(44, (x, y, rand) => {
      const rx = 60 + rand() * 110;
      const ry = 10 + rand() * 18;
      const rot = -0.35 + rand() * 0.3;
      fillEllipse(ctx, x, y, rx, ry, rot, 'rgba(240,205,140,0.20)');
      fillEllipse(ctx, x + rx * 0.25, y + 6, rx * 0.55, ry * 0.7, rot,
        'rgba(255,225,165,0.16)');
    });
  } else if (weather === 'heat') {
    // Dry cracked earth: short dark polylines in the infield.
    ctx.strokeStyle = 'rgba(70,38,20,0.35)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    scatter(40, (x, y, rand) => {
      let px = x;
      let py = y;
      let angle = rand() * TAU;
      ctx.beginPath();
      ctx.moveTo(px, py);
      const joints = 3 + Math.floor(rand() * 3);
      for (let j = 0; j < joints; j++) {
        angle += (rand() - 0.5) * 1.1;
        px += Math.cos(angle) * (22 + rand() * 30);
        py += Math.sin(angle) * (22 + rand() * 30);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    });
  } else if (weather === 'neon') {
    // Light spilling from signs onto the pavement: magenta and cyan
    // pools, kept dim so the road edge stays the brightest line.
    scatter(42, (x, y, rand) => {
      const rx = 36 + rand() * 74;
      const ry = rx * 0.42;
      const colour = rand() > 0.5 ? '255,63,164' : '103,242,255';
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, rx);
      gradient.addColorStop(0, 'rgba(' + colour + ',0.20)');
      gradient.addColorStop(1, 'rgba(' + colour + ',0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.translate(-x, -y);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    });
  } else if (weather === 'fog') {
    // Low banks sitting on the ground, lighter than the wash above.
    scatter(38, (x, y, rand) => {
      const rx = 90 + rand() * 150;
      const ry = rx * (0.28 + rand() * 0.18);
      const rot = rand() * TAU;
      fillEllipse(ctx, x, y, rx, ry, rot, 'rgba(235,242,244,0.13)');
      fillEllipse(ctx, x + rx * 0.3, y - ry * 0.4, rx * 0.55, ry * 0.7, rot,
        'rgba(245,250,250,0.12)');
    });
  } else if (weather === 'sunset') {
    // Long warm shadows raking across the blocks.
    scatter(40, (x, y, rand) => {
      const rx = 70 + rand() * 120;
      const ry = 12 + rand() * 16;
      fillEllipse(ctx, x, y, rx, ry, 0.5, 'rgba(60,24,48,0.18)');
      fillEllipse(ctx, x - rx * 0.35, y - ry * 0.8, rx * 0.5, ry * 0.8, 0.5,
        'rgba(255,170,90,0.12)');
    });
  }
  ctx.restore();
  void palette;
}

// ---------------------------------------------------------------------
// Roadside dressing: trees, gears, flower beds, rooftops
// ---------------------------------------------------------------------

// One tree: trunk, three overlapping canopy blobs and a highlight.
// Canopy green is constant across cities (a tree is a tree), but it is
// tinted toward the city decor colour so neon and snow cities do not
// get the same cheerful park green as the sunset boulevards.
function drawTree(ctx, track, x, y, scale, rng) {
  const palette = paletteOf(track);
  const weather = weatherOf(track);
  let canopy = '#2e7d46';
  let canopyDark = '#1f5c33';
  let canopyLight = '#46a35e';
  if (weather === 'neon') {
    canopy = '#1d5c46';
    canopyDark = '#123c2e';
    canopyLight = '#2e8a68';
  } else if (weather === 'snow' || weather === 'hail') {
    canopy = '#2c6650';
    canopyDark = '#1d4a3a';
    canopyLight = '#7fb8a4';
  } else if (weather === 'dust' || weather === 'heat') {
    canopy = '#6d7d2e';
    canopyDark = '#4f5c1f';
    canopyLight = '#93a544';
  } else if (weather === 'sunset') {
    canopy = '#3a6b3a';
    canopyDark = '#2a4f2c';
    canopyLight = '#c47a3a';
  }
  void palette;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  // Ground shadow, offset like the kart shadows.
  fillEllipse(ctx, 7, 12, 34, 15, 0, 'rgba(0,0,0,0.20)');
  // Trunk.
  ctx.fillStyle = '#5a3d24';
  ctx.fillRect(-4, 2, 8, 20);
  // Canopy blobs.
  const blobs = [
    { x: 0, y: -22, r: 30 },
    { x: -24, y: -6, r: 22 },
    { x: 24, y: -6, r: 22 },
    { x: -10, y: -34, r: 20 },
    { x: 14, y: -32, r: 18 }
  ];
  for (const blob of blobs) {
    fillCircle(ctx, blob.x, blob.y, blob.r, canopyDark);
  }
  for (const blob of blobs) {
    fillCircle(ctx, blob.x - 3, blob.y - 4, blob.r * 0.82, canopy);
  }
  fillCircle(ctx, -12, -38, 13, canopyLight);
  fillCircle(ctx, 10, -30, 9, canopyLight);
  if (weather === 'snow' || weather === 'hail') {
    // A dusting of snow resting on top of the canopy.
    fillEllipse(ctx, -8, -46, 16, 6, -0.25, 'rgba(255,255,255,0.85)');
    fillEllipse(ctx, 14, -38, 11, 5, 0.2, 'rgba(255,255,255,0.75)');
  }
  // A few fruit / blossom dots, seeded so they stay put.
  const dots = 3 + Math.floor(rng() * 4);
  for (let i = 0; i < dots; i++) {
    const dx = (rng() - 0.5) * 52;
    const dy = -34 + rng() * 34;
    fillCircle(ctx, dx, dy, 2.6, weather === 'neon' ? '#ff3fa4' : '#e8b13c');
  }
  ctx.restore();
}

// A flat gear motif stamped into the pavement, in the decor tones.
// It reads as city machinery from above and breaks up empty infield
// without competing with the road.
function drawGear(ctx, track, x, y, radius, rotation) {
  const palette = paletteOf(track);
  const teeth = 9;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = withAlpha(palette.decor, 0.55);
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * TAU;
    const a1 = a0 + TAU / teeth * 0.38;
    const a2 = a0 + TAU / teeth * 0.5;
    const a3 = a0 + TAU / teeth * 0.88;
    const outer = radius;
    const inner = radius * 0.8;
    if (i === 0) ctx.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
    else ctx.lineTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
    ctx.lineTo(Math.cos(a0) * outer, Math.sin(a0) * outer);
    ctx.lineTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
    ctx.lineTo(Math.cos(a2) * inner, Math.sin(a2) * inner);
    ctx.lineTo(Math.cos(a3) * inner, Math.sin(a3) * inner);
  }
  ctx.closePath();
  ctx.fill();
  fillCircle(ctx, 0, 0, radius * 0.62, withAlpha(palette.decor2, 0.55));
  fillCircle(ctx, 0, 0, radius * 0.3, withAlpha(palette.bg, 0.8));
  ctx.restore();
}

// A small flower bed: dark soil disc, coloured heads with pale
// centres. The one piece of dressing that stays cheerful in every
// weather, which helps the eye find the infield at speed.
function drawFlowerBed(ctx, x, y, scale, rng) {
  const heads = ['#ef5da8', '#f5b301', '#ffffff', '#8b3fd9', '#ff7a59'];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  fillEllipse(ctx, 3, 6, 30, 13, 0, 'rgba(0,0,0,0.16)');
  fillEllipse(ctx, 0, 0, 30, 15, 0, 'rgba(46,84,44,0.55)');
  const count = 7 + Math.floor(rng() * 6);
  for (let i = 0; i < count; i++) {
    const fx = (rng() - 0.5) * 48;
    const fy = (rng() - 0.5) * 20;
    const colour = heads[Math.floor(rng() * heads.length)];
    for (let petal = 0; petal < 5; petal++) {
      const a = (petal / 5) * TAU;
      fillCircle(ctx, fx + Math.cos(a) * 4, fy + Math.sin(a) * 4, 3.6, colour);
    }
    fillCircle(ctx, fx, fy, 2.6, '#fff3c4');
  }
  ctx.restore();
}

// A flat rooftop block with a parapet and a couple of roof details.
// Only placed well clear of the road, and kept in decor tones so the
// circuit still reads first.
function drawRooftop(ctx, track, x, y, w, h, rotation, rng) {
  const palette = paletteOf(track);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  // Drop shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(-w / 2 + 10, -h / 2 + 14, w, h);
  // Roof slab and parapet.
  ctx.fillStyle = shade(palette.decor2, 0.08);
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = shade(palette.decor, 0.25);
  ctx.lineWidth = 6;
  ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
  ctx.strokeStyle = withAlpha(palette.decor, 0.5);
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2 + 14, -h / 2 + 14, w - 28, h - 28);
  // Roof furniture: vents, a stair bulkhead, a water tank circle.
  ctx.fillStyle = shade(palette.decor, 0.18);
  const vents = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < vents; i++) {
    const vx = (rng() - 0.5) * (w - 60);
    const vy = (rng() - 0.5) * (h - 60);
    ctx.fillRect(vx - 11, vy - 8, 22, 16);
  }
  ctx.fillStyle = shade(palette.decor2, -0.12);
  ctx.fillRect(-w / 2 + 22, -h / 2 + 22, 44, 34);
  fillCircle(ctx, w / 2 - 40, h / 2 - 40, 17, shade(palette.decor, 0.3));
  fillCircle(ctx, w / 2 - 40, h / 2 - 40, 10, shade(palette.decor2, 0.05));
  // Lit windows along one edge for the night city.
  if (weatherOf(track) === 'neon') {
    for (let i = 0; i < 6; i++) {
      const wx = -w / 2 + 24 + i * ((w - 48) / 5);
      ctx.fillStyle = i % 2 ? 'rgba(103,242,255,0.8)' : 'rgba(255,209,102,0.85)';
      ctx.fillRect(wx - 5, h / 2 - 16, 10, 7);
    }
  }
  ctx.restore();
}

// Scatter dressing over the bounds, rejecting anything that would
// touch the road or shortcut. Candidates come from the seeded rng in
// a fixed order, so a city always dresses the same way.
function paintDressing(ctx, track) {
  const bounds = boundsOf(track);
  const rng = seededRandom(hashString(cityNameOf(track) + ':dressing'));
  const attempts = 340;
  let placed = 0;

  for (let i = 0; i < attempts && placed < 150; i++) {
    const x = lerp(bounds.minX + 70, bounds.maxX - 70, rng());
    const y = lerp(bounds.minY + 70, bounds.maxY - 70, rng());
    const roll = rng();

    if (roll < 0.46) {
      const scale = 0.8 + rng() * 0.75;
      if (!isClearOfRoad(track, x, y, 44 * scale)) continue;
      drawTree(ctx, track, x, y, scale, rng);
    } else if (roll < 0.64) {
      const radius = 30 + rng() * 34;
      if (!isClearOfRoad(track, x, y, radius)) continue;
      drawGear(ctx, track, x, y, radius, rng() * TAU);
    } else if (roll < 0.84) {
      const scale = 0.8 + rng() * 0.7;
      if (!isClearOfRoad(track, x, y, 36 * scale)) continue;
      drawFlowerBed(ctx, x, y, scale, rng);
    } else {
      const w = 130 + rng() * 150;
      const h = 100 + rng() * 120;
      const radius = Math.hypot(w, h) / 2;
      if (!isClearOfRoad(track, x, y, radius * 0.82)) continue;
      const rotation = (Math.floor(rng() * 4) * Math.PI) / 2 + (rng() - 0.5) * 0.12;
      drawRooftop(ctx, track, x, y, w, h, rotation, rng);
    }
    placed++;
  }
}

// ---------------------------------------------------------------------
// The tiny-only shortcut
// ---------------------------------------------------------------------

// Geometry of the shortcut segment, shared by the lane painter, the
// gate posts and the sign so all three agree about where "along" and
// "across" are. Direction runs from the A mouth to the B mouth.
function shortcutGeometry(track) {
  const sc = track.shortcut;
  if (!sc) return null;
  const dx = sc.bx - sc.ax;
  const dy = sc.by - sc.ay;
  const length = Math.hypot(dx, dy) || 1;
  return {
    ax: sc.ax,
    ay: sc.ay,
    bx: sc.bx,
    by: sc.by,
    ux: dx / length,
    uy: dy / length,
    nx: -dy / length,
    ny: dx / length,
    length,
    midX: (sc.ax + sc.bx) / 2,
    midY: (sc.ay + sc.by) / 2,
    angle: Math.atan2(dy, dx)
  };
}

// The lane itself, painted before the main road so the road covers
// both mouths and the lane appears to dive underneath the circuit.
// Only a tiny kart fits the gate physics at each mouth, so the lane
// is deliberately narrow next to the 260-wide main road.
function paintShortcutLane(ctx, track) {
  const palette = paletteOf(track);
  const geo = shortcutGeometry(track);
  if (!geo) return;

  ctx.save();
  ctx.lineCap = 'round';

  // Soft shadow under the lane.
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = SHORTCUT_PAINT_WIDTH + 16;
  ctx.beginPath();
  ctx.moveTo(geo.ax, geo.ay + 8);
  ctx.lineTo(geo.bx, geo.by + 8);
  ctx.stroke();

  // Lane surface.
  ctx.strokeStyle = palette.shortcut;
  ctx.lineWidth = SHORTCUT_PAINT_WIDTH;
  ctx.beginPath();
  ctx.moveTo(geo.ax, geo.ay);
  ctx.lineTo(geo.bx, geo.by);
  ctx.stroke();

  // Worn centre where tiny tyres actually run.
  ctx.strokeStyle = 'rgba(0,0,0,0.10)';
  ctx.lineWidth = 44;
  ctx.beginPath();
  ctx.moveTo(geo.ax, geo.ay);
  ctx.lineTo(geo.bx, geo.by);
  ctx.stroke();

  // Edge lines.
  ctx.strokeStyle = withAlpha(palette.edge, 0.85);
  ctx.lineWidth = 5;
  for (const side of [-1, 1]) {
    const off = (SHORTCUT_PAINT_WIDTH / 2 - 4) * side;
    ctx.beginPath();
    ctx.moveTo(geo.ax + geo.nx * off, geo.ay + geo.ny * off);
    ctx.lineTo(geo.bx + geo.nx * off, geo.by + geo.ny * off);
    ctx.stroke();
  }

  // Dashed centre line.
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 6;
  ctx.setLineDash([30, 26]);
  ctx.beginPath();
  ctx.moveTo(geo.ax, geo.ay);
  ctx.lineTo(geo.bx, geo.by);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// Gate posts at both mouths: a pair of striped bollards marking the
// exact gap a tiny kart must thread. Painted after the road so the
// posts sit on the kerb where the block physics lives.
function paintShortcutGates(ctx, track) {
  const palette = paletteOf(track);
  const geo = shortcutGeometry(track);
  if (!geo) return;

  // The mouths themselves sit on the main road's centre line, so the
  // posts stand a road-half-width inside the lane, flanking it where
  // it leaves the asphalt instead of sitting on the racing surface.
  const inset = roadWidthOf(track) / 2 + 24;
  const mouths = [
    { x: geo.ax + geo.ux * inset, y: geo.ay + geo.uy * inset },
    { x: geo.bx - geo.ux * inset, y: geo.by - geo.uy * inset }
  ];

  for (const mouth of mouths) {
    for (const side of [-1, 1]) {
      const off = (SHORTCUT_PAINT_WIDTH / 2 + 12) * side;
      const px = mouth.x + geo.nx * off;
      const py = mouth.y + geo.ny * off;
      fillEllipse(ctx, px + 4, py + 7, 17, 8, 0, 'rgba(0,0,0,0.25)');
      fillCircle(ctx, px, py, 15, palette.kerbB);
      fillCircle(ctx, px, py, 15, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 15, 0, TAU);
      ctx.clip();
      ctx.fillStyle = palette.kerbA;
      ctx.fillRect(px - 15, py - 5, 30, 10);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(px, py, 15, 0, TAU);
      ctx.strokeStyle = 'rgba(10,16,24,0.55)';
      ctx.lineWidth = 3;
      ctx.stroke();
      fillCircle(ctx, px - 4, py - 5, 4, 'rgba(255,255,255,0.75)');
    }
  }
}

// The TINY ONLY sign beside the lane midpoint. Arrows point along the
// lane from the A mouth to the B mouth, so mirrored cities get "<<<"
// instead of lying to the driver. The sign is offset to the side of
// the lane that keeps it off the main road where possible.
function paintShortcutSign(ctx, track) {
  const geo = shortcutGeometry(track);
  if (!geo) return;

  const roadHalf = roadWidthOf(track) / 2;
  let side = -1;
  const candidateX = geo.midX + geo.nx * 118 * side;
  const candidateY = geo.midY + geo.ny * 118 * side;
  if (distanceToRoad(track, candidateX, candidateY) < roadHalf + 60) {
    side = 1;
  }
  const signX = geo.midX + geo.nx * 118 * side;
  const signY = geo.midY + geo.ny * 118 * side;
  const arrows = geo.bx >= geo.ax ? '>>>' : '<<<';
  const label = geo.bx >= geo.ax ? 'TINY ONLY' + arrows : arrows + 'TINY ONLY';

  ctx.save();
  ctx.translate(signX, signY);
  ctx.font = 'bold 34px Arial, sans-serif';
  const textWidth = ctx.measureText(label).width;
  const w = textWidth + 44;
  const h = 58;

  // Post and shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  roundedRectPath(ctx, -w / 2 + 5, -h / 2 + 8, w, h, 16);
  ctx.fill();
  ctx.fillStyle = '#3a4652';
  ctx.fillRect(-5, h / 2 - 4, 10, 30);

  // Board.
  roundedRectPath(ctx, -w / 2, -h / 2, w, h, 16);
  ctx.fillStyle = '#141c26';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#f5b301';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('TINY ONLY', geo.bx >= geo.ax ? -34 : 34, 2);
  ctx.fillStyle = '#f5b301';
  const arrowX = geo.bx >= geo.ax ? w / 2 - 52 : -w / 2 + 52;
  ctx.fillText(arrows, arrowX, 2);
  ctx.restore();
}

// ---------------------------------------------------------------------
// The road
// ---------------------------------------------------------------------

// Layered strokes of the same centre-line path, widest first:
// shadow, alternating kerbs, edge line, asphalt, tyre wear, lane
// paint and the dashed centre. Because every layer shares the path,
// the road furniture hugs the racing line through every bend.
function paintRoad(ctx, track) {
  const palette = paletteOf(track);
  const roadWidth = roadWidthOf(track);

  // Drop shadow so the circuit lifts off the city plan.
  ctx.save();
  ctx.translate(0, 10);
  strokeCentreLine(ctx, track, 0, roadWidth + 34, 'rgba(0,0,0,0.20)');
  ctx.restore();

  // Kerbs: pale base, then the coloured blocks dashed over it. One
  // dashed stroke paints both edges at once and the blocks stay in
  // step around the whole lap.
  strokeCentreLine(ctx, track, 0, roadWidth + 28, palette.kerbB);
  strokeCentreLine(ctx, track, 0, roadWidth + 28, palette.kerbA, [52, 52]);

  // Edge line just inside the kerb.
  strokeCentreLine(ctx, track, 0, roadWidth + 10, palette.edge);

  // Asphalt.
  strokeCentreLine(ctx, track, 0, roadWidth, palette.road);

  // Polished tyre lines where the pack actually runs.
  strokeCentreLine(ctx, track, -40, 40, 'rgba(0,0,0,0.10)');
  strokeCentreLine(ctx, track, 40, 40, 'rgba(0,0,0,0.10)');
  strokeCentreLine(ctx, track, 0, 54, 'rgba(255,255,255,0.04)');

  // Lane paint at the item-box lanes.
  strokeCentreLine(ctx, track, -68, 4, 'rgba(255,255,255,0.16)', [24, 30]);
  strokeCentreLine(ctx, track, 68, 4, 'rgba(255,255,255,0.16)', [24, 30]);

  // Dashed centre line, the main speed reference at a glance.
  strokeCentreLine(ctx, track, 0, 7, 'rgba(255,255,255,0.55)', [38, 34]);

  paintApexLights(ctx, track);
}

// Small glowing studs on both edges. They matter most in Mirelune
// fog, where the weather note tells the driver to follow them, but
// every city gets them as kerb reflectors; neon runs them brighter.
function paintApexLights(ctx, track) {
  const palette = paletteOf(track);
  const weather = weatherOf(track);
  const roadHalf = roadWidthOf(track) / 2;
  const samples = track.samples;
  const step = weather === 'fog' ? 14 : 24;
  const glow = weather === 'fog' || weather === 'neon';

  for (let i = 0; i < samples.length; i += step) {
    const sample = samples[i];
    for (const side of [-1, 1]) {
      const p = offsetPoint(sample, (roadHalf + 4) * side);
      if (glow) {
        fillCircle(ctx, p.x, p.y, 11, withAlpha(palette.edge, 0.28));
      }
      fillCircle(ctx, p.x, p.y, 4.5, palette.edge);
      fillCircle(ctx, p.x - 1.5, p.y - 1.5, 1.8, 'rgba(255,255,255,0.9)');
    }
  }
}

// Chequered start/finish band across the road at s = 0, plus the
// painted grid boxes behind it. The band is drawn in the start
// sample's local frame so it sits square across the direction of
// travel however the city is rotated or mirrored.
function paintStartLine(ctx, track) {
  const roadWidth = roadWidthOf(track);
  const start = pointAt(track, 0, 0);

  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(start.angle);
  const depth = 46;
  const cols = 3;
  const rows = 8;
  const cellDepth = depth / cols;
  const cellAcross = roadWidth / rows;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const dark = (c + r) % 2 === 0;
      ctx.fillStyle = dark ? '#14181f' : '#f7f9fa';
      ctx.fillRect(
        -depth / 2 + c * cellDepth,
        -roadWidth / 2 + r * cellAcross,
        cellDepth + 0.5,
        cellAcross + 0.5
      );
    }
  }
  ctx.strokeStyle = 'rgba(10,16,24,0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(-depth / 2, -roadWidth / 2, depth, roadWidth);
  ctx.restore();

  paintGridBoxes(ctx, track);
}

function paintGridBoxes(ctx, track) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  for (let row = 0; row < GRID_ROWS; row++) {
    const s = GRID_FIRST_ROW_S - row * GRID_ROW_GAP;
    for (const lateral of [GRID_LATERAL, -GRID_LATERAL]) {
      const spot = pointAt(track, s, lateral);
      ctx.save();
      ctx.translate(spot.x, spot.y);
      ctx.rotate(spot.angle);
      ctx.strokeRect(-46, -34, 92, 68);
      ctx.restore();
    }
  }
  ctx.restore();
}

// Static base of a boost pad: dark plate with a gold rim. The moving
// chevrons are painted per frame in drawWorld so the pad pulses.
function paintBoostPadBase(ctx, track, pad) {
  const weather = weatherOf(track);
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundedRectPath(ctx, -52, -58, 104, 116, 18);
  ctx.fill();
  roundedRectPath(ctx, -56, -62, 112, 124, 18);
  ctx.fillStyle = weather === 'neon' ? '#1d1445' : '#2b2f38';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = weather === 'neon' ? '#67f2ff' : '#f5b301';
  ctx.stroke();
  ctx.restore();
}

function paintBoostPadBases(ctx, track) {
  for (const pad of track.boostPads || []) {
    paintBoostPadBase(ctx, track, pad);
  }
}

// ---------------------------------------------------------------------
// Static scene and prerender
// ---------------------------------------------------------------------

// Everything that never moves, in paint order. Dressing goes down
// before the shortcut and road so nothing can overlap the asphalt;
// gates and the sign come last so they sit on top of the kerb.
function paintStaticScene(ctx, track) {
  paintGround(ctx, track);
  paintDressing(ctx, track);
  paintShortcutLane(ctx, track);
  paintRoad(ctx, track);
  paintStartLine(ctx, track);
  paintBoostPadBases(ctx, track);
  paintShortcutGates(ctx, track);
  paintShortcutSign(ctx, track);
}

// Bake the static scene into an offscreen canvas covering the track
// bounds. main.js calls this once per circuit and stores the result
// on track._prerender; drawWorld blits it back at the bounds origin.
export function prerenderTrack(track) {
  const bounds = boundsOf(track);
  const width = Math.ceil(bounds.maxX - bounds.minX);
  const height = Math.ceil(bounds.maxY - bounds.minY);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.translate(-bounds.minX, -bounds.minY);
  paintStaticScene(ctx, track);
  return canvas;
}

// ---------------------------------------------------------------------
// Animated layer: boost chevrons, item boxes, slicks, particles
// ---------------------------------------------------------------------

// Three chevrons marching along the pad in the direction of travel.
// The phase comes from state.time so every pad pulses in step and a
// frozen screenshot pose still shows a honest mid-pulse frame.
function drawBoostChevrons(ctx, track, pad, time) {
  const weather = weatherOf(track);
  const bright = weather === 'neon' ? '#67f2ff' : '#ffd23f';
  const dim = weather === 'neon' ? 'rgba(103,242,255,0.35)' : 'rgba(245,177,1,0.35)';
  const phase = (time * 2.2) % 1;

  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const t = (i + phase) / 3;
    const x = lerp(-38, 38, t);
    const alpha = 0.35 + 0.65 * Math.sin(t * Math.PI);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = i === 1 ? bright : dim;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(x - 16, -34);
    ctx.lineTo(x + 14, 0);
    ctx.lineTo(x - 16, 34);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoostPads(ctx, state) {
  const track = state.track;
  const time = state.time || 0;
  for (const pad of track.boostPads || []) {
    drawBoostChevrons(ctx, track, pad, time);
  }
}

// One item box: a rounded square with a warm gradient, white rim and
// a bold question mark, bobbing on its own phase so a row of five
// ripples instead of jumping in unison. Inactive boxes (picked up,
// waiting to respawn) fade to a ghost outline that fills back in as
// the respawn timer runs down.
function drawItemBox(ctx, box, time) {
  const phase = (box.phase || 0) * 0.055;
  const bob = Math.sin(time * 3.1 + phase) * 5;
  const size = 48;
  const half = size / 2;

  ctx.save();
  ctx.translate(box.x, box.y);

  // Shadow stays on the road while the box bobs above it.
  const shadowScale = 1 - (bob + 5) / 60;
  fillEllipse(ctx, 0, half + 8, half * 0.85 * shadowScale, 9 * shadowScale, 0,
    'rgba(0,0,0,0.28)');

  if (!box.active) {
    const ready = clamp(1 - (box.respawn || 0) / 6, 0, 1);
    ctx.globalAlpha = 0.14 + ready * 0.3;
    roundedRectPath(ctx, -half, -half + bob, size, size, 13);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  ctx.translate(0, bob);
  const gradient = ctx.createLinearGradient(-half, -half, half, half);
  gradient.addColorStop(0, '#ff8fb3');
  gradient.addColorStop(0.55, '#ef5da8');
  gradient.addColorStop(1, '#f59e0b');
  roundedRectPath(ctx, -half, -half, size, size, 13);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();

  // Gloss sweep across the top-left corner.
  ctx.save();
  roundedRectPath(ctx, -half, -half, size, size, 13);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(-half, -half);
  ctx.lineTo(half * 0.35, -half);
  ctx.lineTo(-half * 0.45, half);
  ctx.lineTo(-half, half);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.font = 'bold 36px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(90,20,60,0.55)';
  ctx.strokeText('?', 0, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('?', 0, 2);
  ctx.restore();
}

function drawItemBoxes(ctx, state) {
  const time = state.time || 0;
  for (const box of state.boxes || []) {
    drawItemBox(ctx, box, time);
  }
}

// A dropped melon slick: pink flesh, green rind, dark seeds, gently
// wobbling as it ages so it reads as something slippery rather than
// a painted decal. It shrinks away in its last second of life.
function drawSlick(ctx, slick, time) {
  const age = slick.age || 0;
  const lifeLeft = clamp((14 - age) / 1.2, 0, 1);
  const wobble = 1 + Math.sin(time * 5 + slick.x * 0.05) * 0.05;
  const radius = 34 * wobble * Math.min(1, lifeLeft + 0.25);

  ctx.save();
  ctx.translate(slick.x, slick.y);
  ctx.globalAlpha = clamp(lifeLeft, 0.15, 1);
  fillEllipse(ctx, 3, 6, radius, radius * 0.62, 0, 'rgba(0,0,0,0.25)');
  // Rind, then flesh inside it.
  fillEllipse(ctx, 0, 0, radius, radius * 0.66, 0, '#2f9e44');
  fillEllipse(ctx, 0, -2, radius * 0.86, radius * 0.54, 0, '#ef5da8');
  fillEllipse(ctx, -radius * 0.25, -radius * 0.22, radius * 0.4, radius * 0.2, -0.4,
    'rgba(255,255,255,0.35)');
  // Seeds.
  ctx.fillStyle = '#33222a';
  const seeds = [
    [-0.45, 0.05], [-0.15, 0.22], [0.18, 0.18], [0.45, -0.02],
    [-0.28, -0.18], [0.05, -0.05], [0.34, -0.24]
  ];
  for (const [sx, sy] of seeds) {
    ctx.beginPath();
    ctx.ellipse(sx * radius, sy * radius, 3, 4.4, sx, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawSlicks(ctx, state) {
  const time = state.time || 0;
  for (const slick of state.slicks || []) {
    drawSlick(ctx, slick, time);
  }
}

// Loose particles from every system that spawns them: drift and boost
// sparks, turbo flames, spring rings and finish confetti. Each kind
// carries {x, y, vx, vy, life, maxLife, color, size} plus a shape or
// type tag; unknown tags fall back to a plain fading disc.
function drawParticle(ctx, particle) {
  const maxLife = particle.maxLife || particle.life || 1;
  const lifeRatio = clamp(particle.life / maxLife, 0, 1);
  const kind = particle.shape || particle.type || 'spark';
  const size = particle.size || 4;

  ctx.save();
  ctx.globalAlpha = lifeRatio;
  ctx.translate(particle.x, particle.y);

  if (kind === 'confetti') {
    ctx.rotate(particle.rot || 0);
    ctx.fillStyle = particle.color || '#ffffff';
    ctx.fillRect(-size / 2, -size / 4, size, size / 2);
  } else if (kind === 'flame') {
    const r = size * (0.5 + lifeRatio * 0.7);
    fillCircle(ctx, 0, 0, r, particle.color || '#ff8a1f');
    fillCircle(ctx, 0, 0, r * 0.55, 'rgba(255,240,190,0.9)');
  } else if (kind === 'ring') {
    const r = size + (1 - lifeRatio) * 42;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.strokeStyle = particle.color || '#8b3fd9';
    ctx.lineWidth = 3.5 * lifeRatio + 0.5;
    ctx.stroke();
  } else {
    // Spark: a short streak along the velocity, or a dot if still.
    const vx = particle.vx || 0;
    const vy = particle.vy || 0;
    const speed = Math.hypot(vx, vy);
    ctx.strokeStyle = particle.color || '#ffd23f';
    ctx.fillStyle = particle.color || '#ffd23f';
    ctx.lineCap = 'round';
    if (speed > 24) {
      const tail = Math.min(26, speed * 0.05);
      ctx.lineWidth = Math.max(1.5, size * 0.55);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-vx / speed * tail, -vy / speed * tail);
      ctx.stroke();
    } else {
      fillCircle(ctx, 0, 0, size * 0.6, particle.color || '#ffd23f');
    }
  }
  ctx.restore();
}

function drawParticles(ctx, state) {
  for (const particle of state.particles || []) {
    if (particle.life > 0) drawParticle(ctx, particle);
  }
}

// ---------------------------------------------------------------------
// World entry point
// ---------------------------------------------------------------------

// Paint the whole circuit under the karts. The camera transform is
// already applied by main.js; this function works purely in world
// coordinates. The baked static canvas is blitted at the bounds
// origin, then the animated layer goes on top. If no prerender is
// available yet (first frame, or a test harness), the static scene is
// painted directly so the world is never blank.
export function drawWorld(ctx, state) {
  if (!state || !state.track) return;
  const track = state.track;
  const bounds = boundsOf(track);
  const prerender = track._prerender;

  if (prerender) {
    ctx.drawImage(prerender, bounds.minX, bounds.minY);
  } else {
    paintStaticScene(ctx, track);
  }

  drawBoostPads(ctx, state);
  drawSlicks(ctx, state);
  drawItemBoxes(ctx, state);
  drawParticles(ctx, state);
}

// ---------------------------------------------------------------------
// Minimap
// ---------------------------------------------------------------------

// Screen-space panel the HUD places at the bottom left: dark glass,
// the circuit outline in the edge colour, the shortcut as a dashed
// gold chord, a start tick, and one dot per kart with the player
// ringed in white so they can be found in a glance.
export function drawMinimap(ctx, state, x, y, w, h) {
  if (!state || !state.track) return;
  const track = state.track;
  const palette = paletteOf(track);
  const samples = track.samples;

  // Fit the circuit (not the padded bounds) into the panel.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sample of samples) {
    if (sample.x < minX) minX = sample.x;
    if (sample.y < minY) minY = sample.y;
    if (sample.x > maxX) maxX = sample.x;
    if (sample.y > maxY) maxY = sample.y;
  }
  const pad = 16;
  const scale = Math.min(
    (w - pad * 2) / Math.max(1, maxX - minX),
    (h - pad * 2) / Math.max(1, maxY - minY)
  );
  const originX = x + (w - (maxX - minX) * scale) / 2;
  const originY = y + (h - (maxY - minY) * scale) / 2;
  const projectX = (worldX) => originX + (worldX - minX) * scale;
  const projectY = (worldY) => originY + (worldY - minY) * scale;

  ctx.save();

  // Panel.
  roundedRectPath(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(8,18,28,0.78)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.stroke();

  // Clip the map drawing to the panel so a wide circuit cannot
  // spill dots over the HUD.
  roundedRectPath(ctx, x, y, w, h, 16);
  ctx.clip();

  // Faint city tint inside the panel.
  ctx.fillStyle = withAlpha(palette.bg, 0.35);
  ctx.fillRect(x, y, w, h);

  // Shortcut chord under the circuit outline.
  const geo = shortcutGeometry(track);
  if (geo) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245,177,1,0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(projectX(geo.ax), projectY(geo.ay));
    ctx.lineTo(projectX(geo.bx), projectY(geo.by));
    ctx.stroke();
    ctx.restore();
  }

  // Circuit outline: dark casing first so it reads on any tint,
  // then the pale edge colour on top.
  const traceMap = () => {
    ctx.beginPath();
    for (let i = 0; i < samples.length; i += 3) {
      const px = projectX(samples[i].x);
      const py = projectY(samples[i].y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  traceMap();
  ctx.strokeStyle = 'rgba(5,10,16,0.75)';
  ctx.lineWidth = 7;
  ctx.stroke();
  traceMap();
  ctx.strokeStyle = palette.edge;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Start tick.
  const start = samples[0];
  if (start) {
    const sx = projectX(start.x);
    const sy = projectY(start.y);
    fillCircle(ctx, sx, sy, 5, '#14181f');
    fillCircle(ctx, sx, sy, 3, '#ffffff');
  }

  // Kart dots, rivals first and the player last on top.
  const karts = (state.karts || []).slice().sort((a, b) => {
    return (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0);
  });
  for (const kart of karts) {
    const kx = projectX(kart.x);
    const ky = projectY(kart.y);
    if (kart.isPlayer) {
      fillCircle(ctx, kx, ky, 8.5, 'rgba(255,255,255,0.95)');
      fillCircle(ctx, kx, ky, 6, kart.color || '#e8322a');
      fillCircle(ctx, kx - 2, ky - 2, 2, 'rgba(255,255,255,0.9)');
    } else {
      fillCircle(ctx, kx, ky, 5, 'rgba(5,10,16,0.7)');
      fillCircle(ctx, kx, ky, 3.8, kart.color || '#ffffff');
    }
  }

  ctx.restore();
}
