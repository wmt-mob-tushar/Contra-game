# NES Classics — web console for the big screen

The NES Classics app (Contra Stage 1 + Super Mario Bros. World 1-1) running in a browser on a TV / monitor,
built on the **Phaser 3** game engine. The **Contra Pad** phone app (`../contra-controller`) connects to it
over Wi-Fi exactly like it connects to the Android console.

```
 Contra Pad (phone) ──TCP :47800 / mDNS──▶ server.js (Bun) ──WebSocket /ws──▶ browser (Phaser game)
                     ◀── GAME / OPT / RUMBLE ──────────────◀─────────────────
```

## Run
```sh
bun install
bun start            # builds, then serves http://<lan-ip>:8080 and hosts the pad (code printed + shown on screen)
```
Open the URL on the big screen (press **F** for full screen). For sound without a click and a clean TV view:
`google-chrome --autoplay-policy=no-user-gesture-required --start-fullscreen --app=http://localhost:8080`

On the phone open **Contra Pad**, pick "NES Classics <computer>" and enter the code from the corner badge
or the REMOTE PAD screen. The phone's pad switches between menu, Contra and Mario layouts, and its header can
go home, go back, pause, mute, toggle CRT and launch games.

## Controls on the computer
Keyboard: arrows/WASD move, Z/Space jump (A), X/Shift fire-run (B), Enter start, Tab select, Esc back, F full screen.
Gamepads (standard mapping): A/Y/L1 = A, B/X/R1 = B, L2/R2 = turbo, Start, Select, Home = game picker.

## Code
| Path | What |
|---|---|
| `src/core/gfx.js` | immediate-mode NES renderer on Phaser (sprite pool, clip, tints, font) |
| `src/core/input.js`, `audio.js`, `net.js` | keyboard + Gamepad API + phone input · music/sfx · WebSocket link |
| `src/contra/`, `src/smb/` | the two games, 1:1 ports of the Android logic |
| `src/menus.js`, `src/main.js` | game picker, controls, remote-pad screen · Phaser boot, 60 Hz loop, CRT/scaling |
| `server.js` | static server + Contra Pad host (mDNS via avahi, pairing code, relay) |

Game graphics/maps/music go in `public/assets` (copy of `contra-android/app/src/main/assets`, extracted from your
own ROMs). They are gitignored — local, non-commercial use only.
