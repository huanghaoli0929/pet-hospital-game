# Paws Around the World (Pet Hospital, first release)

A mobile pet-hospital mini-game: owners bring their pets in for treatment, and you open clinics around the world. The first release only unlocks Melbourne's 3 levels; the other 5 cities on the world map stay locked.
Stack: Phaser 4 + TypeScript + Vite 8 (GSAP is used only for modals and map inertia). Node 24 runs `.ts` files directly. All UI copy comes from `src/data/ui-strings.json` (Daily's final draft, English).

## How to play

1. On the title screen, tap **Tap to start** (this also unlocks audio on iOS) → **Play** → world map → tap **Melbourne** → pick a level (L2 needs at least 1 star on L1; L3 needs L2).
2. A guest is an owner plus a pet. They queue at the door; the one at the front stands at Reception: **tap the owner** to check them in (1.2 seconds, patience paused).
3. After check-in they sit in the waiting area: **tap the guest, then tap the matching room** (or drag the guest onto the room). Checkup→Exam, Sore Paw→Treatment, Tummy Trouble→Pharmacy. Only the pet enters the room.
4. When treatment is done, the guest goes to Checkout: **tap the owner to collect** (the fee plus a tip; the tip depends on S=(OP+PM)/2, shown as a star bubble).
5. The heart bar is the owner's patience (OP); the paw bar is the pet's mood (PM). The two affect each other. **Tap the heart bar** to reassure the owner (Reassure; global cooldown; the countdown is shown on the bottom bar). From L2 there is a **Comfort Toy**: tap the toy on the bottom bar, then tap a waiting pet (or drag the toy onto them).
6. At PM=0 the pet panics and will not enter a room until PM≥20 (use the toy). At OP=0 the guest leaves and 15 coins are deducted (floor 0).
7. When time runs out (or every guest has arrived and left), results are scored: reach the goal for 1 star; average S≥60 for 2 stars; no walk-outs and average S≥70 for 3 stars.
8. Top right **Pause**: Resume / Settings / Retry / World map / sound. Switching to the background pauses the game automatically.

All numbers come from `src/data/cities/melbourne.json` (a verbatim copy of `22-melbourne-config.json`) and `src/data/rules.json` (rules from document 20, §3.3/3.8, that are not in the 22 config: star thresholds, condition→room, guide trigger lines, face thresholds).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server. Add `?debug` to expose `window.__game` and `window.__clinic` (includes `sim`); `?debug&speed=3&seed=7` speeds the sim up and fixes the random seed |
| `npm run validate` | Validates the city index, the 22-config structure, fees/pets/rooms/copy keys, and asset keys |
| `npm test` | node:test: sim (values, coupling, panic, cooldowns, toys, tips, stars, deductions, spawning, a greedy bot playing all 3 levels), save migration, data validation, copy, asset manifest, world-map layout |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build:static` | `release/static`, base `/pet-hospital-game/` (GitHub Pages) |
| `npm run build:single` | `release/single/index.html` single-file backup |
| `npm run serve:subpath` | Preview `release/static` at http://localhost:4173/pet-hospital-game/ |
| `npm run e2e` | Playwright (system Chrome). Run `build:static` first. Screenshots of title/map/play/end at four sizes go to `REVIEW_DIR`, or to `./artifacts` if that variable is unset; a real-click run of mel-1 at 390×844; pause and backgrounding; no map inertia under reduced motion; no console errors; no `$` and no Han characters in the document |

Playwright is installed separately, not in package.json; `npm install` may remove a local symlink that the e2e script needs.

Review screenshots and copy source are kept outside this repo. Set `REVIEW_DIR` to the review-screenshot folder before `npm run e2e` (otherwise screenshots go to `./artifacts`, which is gitignored). Set `COPY_SOURCE` to the Daily `ui-strings.json` path before `npm test` to run the byte-for-byte copy check; if it is unset the check is skipped.

## Layout of the repo

```
src/
  main.ts            fonts (@fontsource, local) + Phaser config
  i18n.ts            t(key, vars), reads data/ui-strings.json
  state.ts           current save + persist()
  ui.ts              buttons, modals, settings panel, portrait-column fit, reduced motion, SFX
  game/sim.ts        pure logic (no Phaser): state machine, drains, coupling, payment, stars, spawning; step(dt)
  data/              cities/index.json (map metadata for 6 cities), cities/melbourne.json, rules.json, ui-strings.json, validate.ts
  save/save.ts       save v2 (v0→v1→v2 migration)
  scenes/            Boot, Title, WorldMap (+ level-select panel), Clinic, Result
tools/               validate-data.ts, serve-subpath.ts, e2e.mjs, *.test.ts
assets-manifest.json source, licence, link and notes for each asset
```

## Layout

In a level, one 390×844 logical layout is used (top bar / door + reception / waiting seats / a row of rooms / checkout / bottom bar). It is scaled with `min(width/390, height/844)` and centred; the logical layout is not rearranged. The title and result screens fill landscape sides with Teal `#45A999` (`bg-street-melbourne`). The clinic fills those sides with the clinic-edge colour `#21626E` so they meet the official art; the street PNG itself is unchanged. The world map keeps its existing pannable wide-image layout (`world-map-layout.ts`).

## Adding a city

1. Add an entry to `src/data/cities/index.json` (`id`, `nameKey`, `country`, `mapPos` 0..1, `unlockedAtStart`); add `CITY_*` copy.
2. When the city is playable, add `src/data/cities/<id>.json` (same structure as the 22 config) and, in the `levels` section of `ui-strings.json`, add title/goal/hudGoal keys for each level.
3. `npm run validate`.

## Saves

The `localStorage` key is `pet-hospital-save` (with a `.bak` backup), `SAVE_VERSION = 2`: `levelStars` (`melbourne/mel-1`), `bestCoins`, `tutorialSeen`, `settings { sound, reduceMotion: device|on|off }`. v1 keys `m1..m3` are migrated automatically to `mel-1..mel-3`. If the save version is newer than the game, it is read but not overwritten.

## Publishing

GitHub Pages (`.github/workflows/pages.yml`). **Do not push until the design director and Friday have both signed off.** Not yet tested on a real device (the box has none); screenshots are Playwright only.
