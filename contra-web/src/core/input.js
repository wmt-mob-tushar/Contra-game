// NES pad state merged from keyboard, browser gamepads and the Contra Pad phone (via the server).
// Same semantics as the Android Input: poll() once per 60 Hz step, then held()/pressed().
export const Btn = { LEFT: 0, RIGHT: 1, UP: 2, DOWN: 3, A: 4, B: 5, START: 6, SELECT: 7 };
const N = 8;

const KEYS = {
  ArrowLeft: Btn.LEFT, KeyA: Btn.LEFT, ArrowRight: Btn.RIGHT, KeyD: Btn.RIGHT,
  ArrowUp: Btn.UP, KeyW: Btn.UP, ArrowDown: Btn.DOWN, KeyS: Btn.DOWN,
  KeyZ: Btn.A, KeyK: Btn.A, Space: Btn.A,
  KeyX: Btn.B, KeyJ: Btn.B, ShiftLeft: Btn.B, ShiftRight: Btn.B,
  Enter: Btn.START, KeyP: Btn.START, Tab: Btn.SELECT, Backspace: Btn.SELECT,
};

export class Input {
  constructor() {
    this.keys = new Array(N).fill(false);
    this.pad = new Array(N).fill(false);
    this.padTurbo = new Array(N).fill(false);
    this.remote = new Array(N).fill(false);
    this.remoteTurbo = new Array(N).fill(false);
    this.tapped = new Array(N).fill(false);
    this.prev = new Array(N).fill(false);
    this._held = new Array(N).fill(false);
    this._pressed = new Array(N).fill(false);
    this.tick = 0;
    this.tap = null;              // {x, y} in NES pixels, consumed by menus
    this.onBack = null;           // Escape / gamepad Back
    this.onHome = null;           // gamepad Home
    this.onKeyboard = null;       // any keyboard/gamepad use (hides hints)
    this.padHome = false; this.padBack = false;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') { e.preventDefault(); this.onBack?.(); return; }
      const b = KEYS[e.code]; if (b === undefined) return;
      e.preventDefault();
      if (!this.keys[b]) this.tapped[b] = true;
      this.keys[b] = true; this.onKeyboard?.();
    });
    window.addEventListener('keyup', (e) => { const b = KEYS[e.code]; if (b !== undefined) { this.keys[b] = false; e.preventDefault(); } });
    window.addEventListener('blur', () => this.releaseAll());
  }

  releaseAll() { this.keys.fill(false); this.pad.fill(false); this.padTurbo.fill(false); this.remote.fill(false); this.remoteTurbo.fill(false); }

  /** Remote phone state: bit i = button i, turbo bits auto-repeat. */
  setRemote(mask, turbo) {
    for (let i = 0; i < N; i++) {
      const d = ((mask >> i) & 1) === 1;
      if (d && !this.remote[i]) this.tapped[i] = true;
      this.remote[i] = d; this.remoteTurbo[i] = ((turbo >> i) & 1) === 1;
    }
  }
  clearRemote() { this.remote.fill(false); this.remoteTurbo.fill(false); }
  pulse(b) { this.tapped[b] = true; }

  /** Browser Gamepad API, standard mapping. NES A = south/north/L1, B = east/west/R1, L2/R2 = turbo B/A. */
  pollGamepads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const st = new Array(N).fill(false); const tb = new Array(N).fill(false);
    let home = false, back = false, any = false;
    for (const gp of pads) {
      if (!gp) continue;
      const p = (i) => !!gp.buttons[i]?.pressed;
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (p(14) || ax < -0.45) st[Btn.LEFT] = true;
      if (p(15) || ax > 0.45) st[Btn.RIGHT] = true;
      if (p(12) || ay < -0.45) st[Btn.UP] = true;
      if (p(13) || ay > 0.45) st[Btn.DOWN] = true;
      if (p(0) || p(3) || p(4)) st[Btn.A] = true;
      if (p(1) || p(2) || p(5)) st[Btn.B] = true;
      if (p(9)) st[Btn.START] = true;
      if (p(8)) { st[Btn.SELECT] = true; }
      if (p(6)) tb[Btn.B] = true;
      if (p(7)) tb[Btn.A] = true;
      if (p(16)) home = true;
      if (p(8) && p(9)) back = true;
      if (gp.buttons.some((b) => b.pressed)) any = true;
    }
    for (let i = 0; i < N; i++) { if (st[i] && !this.pad[i]) this.tapped[i] = true; this.pad[i] = st[i]; this.padTurbo[i] = tb[i]; }
    if (home && !this.padHome) this.onHome?.();
    this.padHome = home;
    if (any) this.onKeyboard?.();
  }

  poll() {
    this.pollGamepads();
    this.tick++;
    const turboOn = this.tick % 6 < 3;   // ~10 presses per second
    for (let i = 0; i < N; i++) {
      const h = this.keys[i] || this.pad[i] || this.remote[i] || ((this.padTurbo[i] || this.remoteTurbo[i]) && turboOn);
      this._pressed[i] = (h && !this.prev[i]) || this.tapped[i];
      this._held[i] = h || this.tapped[i];
      this.prev[i] = h; this.tapped[i] = false;
    }
  }
  held(b) { return this._held[b]; }
  pressed(b) { return this._pressed[b]; }
  consumeTap() { const t = this.tap; this.tap = null; return t; }
}
