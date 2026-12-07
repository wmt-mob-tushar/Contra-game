# NES Classics — Contra + Super Mario Bros. (native Android, Kotlin)

Native Kotlin port of the `contra-three` Stage 1 remake. No game engine and no dependencies:
a SurfaceView game thread runs the logic at a fixed 60 Hz, draws into a 256×240 NES frame,
and scales it crisp (8:7 pixel aspect) with optional CRT scanlines.

Graphics, maps and music in `app/src/main/assets` come from your own Contra / Super Mario Bros. ROMs, so this is
**local/personal use only**. Don't publish the APK or commit the assets (they're gitignored).

## Build & install
```sh
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## What's in the app (NES Classics)
- **Game picker** with Contra (Stage 1 Jungle), Super Mario Bros. (World 1-1 incl. the coin room,
  flagpole, castle, fireworks), **CONTROLS** settings and **REMOTE PAD** pairing.
- **Full NES touch pad:** stick or cross D-pad, B, A, the B+A gap, turbo TB/TA, SELECT, START, plus
  HOME / EDIT / CRT / MUTE / PAUSE. Labels follow the game (Contra B = FIRE, Mario B = RUN).
- **Fits your hands:** the ✎ button opens the layout editor (drag to move, pinch or −/+ to resize, per game).
  **Adaptive** mode slowly moves buttons to where your thumbs press. **Floating B/A** follows your right thumb.
  Size, opacity, handedness and vibration are on the Controls screen.
- **Remote pad:** pair the `contra-controller` app over Wi-Fi. The on-screen pad disappears and the game
  fills the screen. The controller can also go home, go back, pause, mute, toggle CRT and launch games.
- **Gamepads / keyboards:** D-pad or stick, A/Y/L1 = A (jump), B/X/R1 = B (fire/run), L2/R2 = turbo,
  Start, Select, and Mode/Home = game picker.

## Code map (`app/src/main/java/com/wmt/contra`)
| File | What |
|---|---|
| `MainActivity` | immersive fullscreen, lifecycle, vibration, gamepad/keyboard mapping |
| `GameView` | game thread, scaling, CRT overlay |
| `TouchControls` | on-screen stick + buttons (multi-touch) |
| `Game` | state flow, spawns, collisions, HUD |
| `Player`, `Entities`, `World` | Bill, enemies/boss/bridges, collision map |
| `Gfx`, `Assets`, `Audio`, `Input` | sprite drawing, asset loading, MediaPlayer + SoundPool, input merge |
| `Smb*` | Super Mario Bros. 1-1: game flow, Mario physics (original sub-pixel values), enemies/items, level data |
| `Menus`, `Settings` | game picker, controls and remote-pad screens, saved options, `GameCore` interface |
| `RemoteServer` | Wi-Fi remote pad host (mDNS + TCP, pairing code) |

`tools/make_sfx.py` regenerates the synthesized Contra sound effects. `tools/smb-extract/` holds the jsnes
scripts that capture the Mario assets from your own ROM (`capture`, `bonus`, `sprites`, `audio`, then `export_smb.py`).
