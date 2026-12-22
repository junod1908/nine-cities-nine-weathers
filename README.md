# NINE CITIES, NINE WEATHERS

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/junod1908/nine-cities-nine-weathers/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/junod1908/nine-cities-nine-weathers/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Nine fictional street circuits, nine weathers that change how the kart drives.

Entered in [Make the best kart racer game](https://make.fun/bounty/best-kart-racer-game-20261222-1600) on make.fun.

A complete original kart racer in vanilla Canvas 2D — no libraries, no network,
plays offline from static files in a desktop browser. All city names, art and
layouts are original; no real racing series, logos or places are copied.

## The nine cities

| City | Weather | What it does to your kart |
|---|---|---|
| VEYRA QUAY | Rain | Wet streets, long slides, drift early |
| MIRELUNE | Fog | Low visibility, follow the glowing edges |
| FROSTHOLLOW | Snow | Icy steering, soft snow banks |
| DUSTARA FLATS | Dust wind | Sideways gusts push you off line |
| SOLMARA | Heat | Sticky tires, faster straights |
| NEON VANTIS | Neon night | Dark downtown, glowing boost pads |
| GALEPORT | Storm | Hard crosswind gusts shove the kart |
| HAILMOOR | Hail | Heavy sky, slower top speed |
| AUREL CROSSING | Sunset | Golden grip, fastest lap |

Weather is physics, not paint: each city multiplies grip and top speed, and
dust, storm and hail apply real sideways wind force that gusts over time.

## The hook

Every item box asks one question: **big or tiny?**

- **GROW** — you become a giant. Rivals you touch spin out exactly once.
  You are slower to turn and cannot fit the shortcut.
- **SHRINK** — you become tiny. Wild acceleration, and the only size that
  fits the **TINY ONLY** shortcut gate in every city.

## Content

- 8 racers (you + 7 AI personalities), rubber-banding keeps the pack close
- 9 street circuits, cup of nine races or single race, keys 1-9 pick a city
- 6 comeback-weighted items: GROW, SHRINK, TURBO, SHIELD, MELON SLICK, SPRING
- 3 laps, drift boost in two tiers (blue, then gold), hits spin exactly once
- Longer city laps than a sprint: a full race runs about 40-60 seconds

## Controls

WASD / arrows drive - Shift or Space drift - E use item - M mute - P pause - R restart

## Run

Open `game/index.html` in a desktop browser, or `node serve.ts` and visit
http://localhost:8080. `?demo=1` runs an autopilot race.
