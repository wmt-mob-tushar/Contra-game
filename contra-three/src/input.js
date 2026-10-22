// Keyboard + mouse + gamepad input sampled once per fixed game frame.
// Mouse: aim with the cursor, left button fires, right button jumps.
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  KeyZ: 'jump', KeyK: 'jump', Space: 'jump',
  KeyX: 'fire', KeyJ: 'fire',
  Enter: 'start', KeyP: 'start', Escape: 'start',
  KeyM: 'mute', KeyC: 'crt',
};
const BUTTONS = ['left', 'right', 'up', 'down', 'jump', 'fire', 'start', 'mute', 'crt', 'click'];

export class Input {
  constructor() {
    this.keys = new Set(); this.tapped = new Set();
    this.held = {}; this.pressed = {}; this.prev = {};
    this.listeners = [];
    addEventListener('keydown', (e) => {
      const k = KEYMAP[e.code];
      if (k) { if (!e.repeat) this.tapped.add(k); this.keys.add(k); e.preventDefault(); }
      this.listeners.forEach((fn) => fn());
    });
    addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) this.keys.delete(k); });
    addEventListener('blur', () => { this.keys.clear(); this.mouseButtons.clear(); });

    // mouse: position is mapped to NES screen pixels (0..256, 0..240) by the renderer
    this.mouse = { active: false, gx: 128, gy: 120 };
    this.mouseButtons = new Set();
    this.mapper = null;
    addEventListener('pointermove', (e) => this.moveMouse(e));
    addEventListener('pointerdown', (e) => {
      this.listeners.forEach((fn) => fn());
      if (e.pointerType !== 'mouse') return;
      this.moveMouse(e);
      const k = e.button === 0 ? 'fire' : e.button === 2 ? 'jump' : null;
      if (k) { this.mouseButtons.add(k); this.tapped.add(k); }
      if (e.button === 0) this.tapped.add('click');
      e.preventDefault();
    });
    addEventListener('pointerup', (e) => { const k = e.button === 0 ? 'fire' : e.button === 2 ? 'jump' : null; if (k) this.mouseButtons.delete(k); });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  setMapper(fn) { this.mapper = fn; }
  moveMouse(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (!this.mapper) return;
    const p = this.mapper(e.clientX, e.clientY);
    this.mouse.gx = p.x; this.mouse.gy = p.y; this.mouse.active = true;
  }
  onAny(fn) { this.listeners.push(fn); }
  poll() {
    const gp = {};
    for (const p of navigator.getGamepads ? navigator.getGamepads() : []) {
      if (!p) continue;
      const b = (i) => p.buttons[i] && p.buttons[i].pressed;
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      if (b(14) || ax < -0.5) gp.left = 1;
      if (b(15) || ax > 0.5) gp.right = 1;
      if (b(12) || ay < -0.5) gp.up = 1;
      if (b(13) || ay > 0.5) gp.down = 1;
      if (b(0)) gp.jump = 1;
      if (b(2) || b(1)) gp.fire = 1;
      if (b(9)) gp.start = 1;
      if (b(14) || b(15) || b(12) || b(13) || Math.abs(ax) > 0.5 || Math.abs(ay) > 0.5) this.mouse.active = false;
    }
    for (const k of BUTTONS) {
      const h = this.keys.has(k) || this.mouseButtons.has(k) || !!gp[k];
      this.pressed[k] = (h && !this.prev[k]) || this.tapped.has(k);
      this.held[k] = h || this.tapped.has(k);
      this.prev[k] = h;
    }
    this.tapped.clear();
  }
}
