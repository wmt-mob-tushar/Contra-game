# Contra Pad — Wi-Fi controller for NES Classics

Turns any Android phone into a controller for the **NES Classics** game app (`../contra-android`).
Both phones must be on the same Wi-Fi. Pure Kotlin, no dependencies.

## Use it
1. On the game phone: **NES Classics → REMOTE PAD** (Wi-Fi controller ON). It shows a code and the IP.
2. On this phone: open **Contra Pad**. The console appears in the list (mDNS). Tap it and enter the code.
   No discovery on your network? Use **ENTER IP**. Next time just tap **RECONNECT**.
3. Play. The game phone switches to a full-screen picture with no on-screen buttons.

## The pad changes with the game
| Game on the console | Layout | Theme |
|---|---|---|
| Launcher / menus | cross D-pad, A = OK, B = BACK, **CONTRA / MARIO launch cards** | NES console grey |
| Contra | floating 8-way aim stick, B = FIRE, A = JUMP, turbo | jungle, swaying palms, red eagle, muzzle sparks |
| Super Mario Bros. | cross D-pad, B = RUN, A = JUMP, turbo | sky, drifting clouds, bricks, coins pop on jump |

Everything on the console can be run from the phone. The header has **HOME** (game picker),
**BACK**, **PAUSE**, **MUTE** and **CRT**, and their state stays in sync with the console.
The pad also has SELECT, START, turbo TA / TB, and a "both" zone between B and A.
The console sends rumble events, so the phone vibrates and flashes when you die or power up.
Latency is shown live in the corner, and both apps hold a low-latency Wi-Fi lock.

## Code
| File | What |
|---|---|
| `PadActivity` | fullscreen activity, screens, saved consoles/codes, vibration |
| `PadLink` | NSD discovery, TCP link, keep-alive, ping, commands |
| `PadView` | console list, code keypad, themed controller (all drawn on a canvas) |
