// Nine fictional street-circuit cities, each with weather that changes
// how the kart actually drives: grip, wind push, heat, visibility.
// Original names and art direction only; no real series, logos or places.

export const CITY_WEATHER = {
  rain:   { label: 'RAIN',   grip: 0.62, speed: 0.97, wind: 0,    note: 'Wet streets: long slides, drift early' },
  fog:    { label: 'FOG',    grip: 0.92, speed: 0.99, wind: 0,    note: 'Fog: follow the glowing apex lights' },
  snow:   { label: 'SNOW',   grip: 0.55, speed: 0.95, wind: 0,    note: 'Snow: soft banks, icy steering' },
  dust:   { label: 'DUST',   grip: 0.85, speed: 0.98, wind: 55,   note: 'Dust wind pushes you sideways' },
  heat:   { label: 'HEAT',   grip: 1.08, speed: 1.02, wind: 0,    note: 'Heat: sticky tires, faster straights' },
  neon:   { label: 'NEON NIGHT', grip: 1.0, speed: 1.01, wind: 0, note: 'Neon night: boost pads glow brighter' },
  storm:  { label: 'STORM',  grip: 0.70, speed: 0.96, wind: 95,   note: 'Storm gusts shove the kart' },
  hail:   { label: 'HAIL',   grip: 0.78, speed: 0.94, wind: 30,   note: 'Hail: heavy sky, slower top speed' },
  sunset: { label: 'SUNSET', grip: 1.04, speed: 1.03, wind: 0,    note: 'Golden hour: warm grip, fast lap' }
};

export function weatherOf(state) {
  const key = state && state.trackDef && state.trackDef.weather;
  return CITY_WEATHER[key] || CITY_WEATHER.sunset;
}

// Called from kart physics every tick. Returns multipliers and applies
// sideways wind as a real force on velocity, gusting with race time.
export function applyCityWeather(state, kart, dt) {
  const w = weatherOf(state);
  if (w.wind > 0 && !kart.offroad) {
    const t = (state.raceTime || 0) + kart.id * 1.7;
    const gust = Math.sin(t * 0.9) + 0.6 * Math.sin(t * 2.3);
    const nx = -Math.sin(kart.angle);
    const ny = Math.cos(kart.angle);
    kart.vx += nx * w.wind * gust * dt;
    kart.vy += ny * w.wind * gust * dt;
  }
  return w;
}

// Screen-space weather so the city reads instantly in screenshots:
// rain streaks, fog wash, snow, dust, hail, heat shimmer bands,
// neon night vignette, storm slant, sunset glow.
export function drawCityWeather(ctx, state, W, H) {
  const key = (state.trackDef && state.trackDef.weather) || 'sunset';
  const t = state.time || 0;
  ctx.save();
  if (key === 'fog') {
    ctx.fillStyle = 'rgba(210,220,225,0.34)';
    ctx.fillRect(0, 0, W, H);
  } else if (key === 'neon') {
    ctx.fillStyle = 'rgba(10,6,40,0.30)';
    ctx.fillRect(0, 0, W, H);
  } else if (key === 'sunset') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,160,60,0.20)');
    g.addColorStop(1, 'rgba(120,40,90,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (key === 'heat') {
    ctx.fillStyle = 'rgba(255,190,80,0.10)';
    ctx.fillRect(0, 0, W, H);
  }
  const drops = key === 'rain' ? 130 : key === 'storm' ? 170 :
    key === 'snow' ? 110 : key === 'hail' ? 90 : key === 'dust' ? 90 : 0;
  for (let i = 0; i < drops; i++) {
    const seed = i * 137.5;
    const speed = key === 'snow' ? 60 : key === 'dust' ? 40 : 620;
    const x = ((seed + t * (key === 'dust' ? 190 : key === 'storm' ? 260 : 60)) % (W + 80)) - 40;
    const y = ((seed * 2.7 + t * speed) % (H + 60)) - 30;
    if (key === 'snow' || key === 'hail') {
      ctx.beginPath();
      ctx.arc(x, y, key === 'hail' ? 3.2 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
    } else if (key === 'dust') {
      ctx.beginPath();
      ctx.arc(x, y, 5 + (i % 5), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(216,164,92,0.20)';
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(180,220,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (key === 'storm' ? 16 : 6), y + 22);
      ctx.stroke();
    }
  }
  ctx.restore();
}
