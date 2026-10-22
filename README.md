# Contra — NES classics remakes + Wi-Fi controller

Three projects that work together:

| Folder | What | Stack |
|---|---|---|
| [`contra-three/`](contra-three) | Contra Stage 1 remake for the browser | Vite, Three.js, postprocessing, GSAP, Howler, Tone.js |
| [`contra-android/`](contra-android) | **NES Classics** game app: Contra Stage 1 + Super Mario Bros. World 1-1, full NES touch pad, gamepad support, Wi-Fi remote pad host | Kotlin, no dependencies |
| [`contra-controller/`](contra-controller) | **Contra Pad**: turns a second phone into a Wi-Fi controller for NES Classics | Kotlin, no dependencies |

## How they connect
```
 phone 1: NES Classics (console)            phone 2: Contra Pad (controller)
 ───────────────────────────────            ────────────────────────────────
 REMOTE PAD screen shows code + IP   ◀─mDNS─  finds "_nespad._tcp" consoles
 TCP :47800  ◀───── HELLO <code> ───────────  pairs with the 4-digit code
             ◀───── S <buttons> <turbo> ────  button state on every change (+ keep-alive)
             ◀───── CMD home|back|pause|mute|crt|contra|smb
             ─────▶ GAME contra|smb|menu      pad switches layout + theme
             ─────▶ OPT <muted> <crt>         console toggles stay in sync
             ─────▶ RUMBLE <ms>               controller vibrates (death, power-ups...)
```
While a remote pad is connected the console hides its on-screen controls and shows the
game full screen (4:3 TV shape); it comes back as soon as the pad disconnects.

## Build
```sh
cd contra-android     && ./gradlew assembleDebug   # NES Classics
cd contra-controller  && ./gradlew assembleDebug   # Contra Pad
cd contra-three       && bun install && bun run dev
```

## Game assets are not in git
Graphics, maps and music were extracted locally from the owner's own ROM files with the
scripts in `contra-three/tools/extract` and `contra-android/tools/smb-extract`. They are
copyrighted (Konami / Nintendo), so they are **gitignored and must not be committed or
published**. To run the games, point the extraction scripts at your own ROMs; the output
goes to `contra-three/public/assets` and `contra-android/app/src/main/assets`.
For personal, non-commercial testing only.
