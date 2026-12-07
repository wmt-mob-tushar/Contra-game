# Contra Three — NES Contra Stage 1 in Three.js

Personal, non-commercial fan remake for local testing. All graphics, the Stage 1 map
and the music in `public/assets/` were extracted from a Contra (USA) ROM file you supplied,
so they are **local only**: don't commit, publish or share them (`.gitignore` excludes them).

## Run
```sh
bun install
bun run dev        # http://localhost:5173
```

## Controls
| Key | Action |
|---|---|
| Arrows / WASD | move, aim 8 ways (Down = prone) |
| Z / K / Space | jump (somersault) |
| X / J | fire (hold for auto-fire) |
| Down + Jump | drop through a ledge |
| Enter / P | start, pause |
| C | toggle CRT effect · M mute |

Konami code on the title screen (↑↑↓↓←→←→ X Z) gives 30 lives. Gamepads work too.

## What's in it
- Real Stage 1 map stitched from the emulator, with collision taken from the original background tiles
  (one-way ledges, river, pits) and the original object positions.
- Bill's real animation frames (run, somersault, prone, aim up and diagonals, swim, dive, death),
  enemy soldiers, riflemen, rotating wall guns, rock cannons, pillbox sensors, flying capsules,
  falcons (M S L F R B), exploding bridges, and the Defense Wall boss (2 cannons, core, roof sniper).
- Original title music, jungle theme (looped), stage clear and game over jingles.
  Sound effects are synthesized.
- Full flow: title → stage card → play → boss → ending, plus game over with 3 continues.

## Stack
three.js (instanced sprite batch on a 256×240 render target), postprocessing (bloom, vignette,
chromatic aberration, grain) over a CRT shader, GSAP (title scroll, fades, screen shake),
howler.js (music), Tone.js (SFX), Vite.

## Re-extracting assets
`tools/extract/` holds the scripts used. They run the ROM headless in `jsnes`, auto-play Stage 1,
stitch the scrolling background, catalog sprites and animated tiles, record APU audio, and build
`public/assets` with `export.py`. Paths inside point at a scratch folder; adjust before reuse.
