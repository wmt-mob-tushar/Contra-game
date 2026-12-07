// Launcher, controls/settings screen and remote-pad pairing screen (drawn at NES resolution).
import { Gfx } from './core/gfx.js';
import { Btn } from './core/input.js';

const BG = 0x0c0c1c;
const MENU_PAD = { bLabel: 'BACK', aLabel: 'OK', key: 'menu', menu: true };

/** Game picker: Contra, Super Mario Bros., Controls, Remote pad. D-pad / A / START, mouse, or the phone. */
export class Launcher {
  constructor(ctx, onPick, remoteStatus) {
    this.gfx = new Gfx(ctx.renderer, ctx.smb.sheet);
    this.audio = null; this.pad = MENU_PAD;
    this.onPick = onPick; this.remoteStatus = remoteStatus;
    this.sel = 0; this.frame = 0;
    this.cards = [{ x: 10, y: 40, w: 112, h: 105, key: 'contra-title', name: ['CONTRA', ''] },
      { x: 134, y: 40, w: 112, h: 105, key: 'smb-title', name: ['SUPER MARIO', 'BROS'] }];
  }
  step(inp) {
    inp.poll(); this.frame++;
    if (inp.pressed(Btn.LEFT) && this.sel < 2) this.sel = 0;
    if (inp.pressed(Btn.RIGHT) && this.sel < 2) this.sel = 1;
    if (inp.pressed(Btn.SELECT)) this.sel = (this.sel + 1) % 4;
    if (inp.pressed(Btn.DOWN)) this.sel = this.sel < 2 ? 2 : 3;
    if (inp.pressed(Btn.UP)) this.sel = this.sel === 3 ? 2 : this.sel === 2 ? 0 : this.sel;
    if (inp.pressed(Btn.A) || inp.pressed(Btn.START)) this.onPick(this.sel);
    if (inp.pressed(Btn.B) && this.sel >= 2) this.sel = 0;
    const t = inp.consumeTap();
    if (t) {
      let hit = -1;
      this.cards.forEach((c, i) => { if (t.x >= c.x && t.x < c.x + c.w && t.y >= c.y && t.y < c.y + 32 + c.h) hit = i; });
      if (t.y >= 176 && t.y < 193) hit = 2; else if (t.y >= 193 && t.y < 210) hit = 3;
      if (hit >= 0) { this.sel = hit; this.onPick(hit); }
    }
  }
  render() {
    const g = this.gfx; g.camX = 0; g.clear(BG);
    g.text('SELECT GAME', 84, 16);
    this.cards.forEach((c, i) => {
      const on = this.sel === i;
      if (on && (this.frame >> 4) % 2 === 0) g.rect(c.x - 2, c.y - 2, c.w + 4, c.h + 4, 0xffffff);
      else g.rect(c.x - 1, c.y - 1, c.w + 2, c.h + 2, 0x46465a);
      g.imageScaled(c.key, c.x, c.y, c.w, c.h);
      if (!on) g.rect(c.x, c.y, c.w, c.h, 0x000000, 0.43);
      c.name.forEach((s, k) => { if (s) g.text(s, c.x + c.w / 2 - s.length * 4, 150 + k * 10); });
    });
    if (this.sel === 2) g.draw('cursor', 72, 182, { screen: true });
    g.text('CONTROLS', 88, 182);
    if (this.sel === 3) g.draw('cursor', 72, 198, { screen: true });
    g.text('REMOTE PAD', 88, 198);
    const rs = this.remoteStatus();
    if (rs) g.text(rs, 128 - rs.length * 4, 28);
    g.text('PRESS START', 84, 224);
  }
  onBack() {} onAppPause() {} release() {}
}

/** Controls + display options for the big screen. */
export class ControlsScreen {
  constructor(ctx, settings, onChanged, onDone) {
    this.gfx = new Gfx(ctx.renderer, ctx.smb.sheet);
    this.audio = null; this.pad = MENU_PAD;
    this.s = settings; this.onChanged = onChanged; this.onDone = onDone;
    this.sel = 0; this.rows = ['CRT FILTER', 'SHAPE', 'SOUND', 'FULL SCREEN', 'BACK'];
  }
  value(i) {
    const s = this.s;
    return [s.crt ? 'ON' : 'OFF', s.aspect === 'tv' ? 'TV 4-3' : 'PIXEL 8-7', s.muted ? 'OFF' : 'ON', document.fullscreenElement ? 'ON' : 'OFF', ''][i];
  }
  act(i) {
    const s = this.s;
    if (i === 0) s.crt = !s.crt;
    else if (i === 1) s.aspect = s.aspect === 'tv' ? 'pixel' : 'tv';
    else if (i === 2) s.muted = !s.muted;
    else if (i === 3) { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }
    else return this.onDone();
    s.save(); this.onChanged();
  }
  step(inp) {
    inp.poll();
    if (inp.pressed(Btn.UP)) this.sel = (this.sel + this.rows.length - 1) % this.rows.length;
    if (inp.pressed(Btn.DOWN) || inp.pressed(Btn.SELECT)) this.sel = (this.sel + 1) % this.rows.length;
    if (inp.pressed(Btn.A) || inp.pressed(Btn.START) || inp.pressed(Btn.RIGHT) || inp.pressed(Btn.LEFT)) this.act(this.sel);
    if (inp.pressed(Btn.B)) this.onDone();
    const t = inp.consumeTap();
    if (t) { const i = Math.floor((t.y - 30) / 14); if (i >= 0 && i < this.rows.length) { this.sel = i; this.act(i); } }
  }
  render() {
    const g = this.gfx; g.camX = 0; g.clear(BG);
    g.text('CONTROLS', 96, 12);
    this.rows.forEach((r, i) => {
      const y = 34 + i * 14;
      if (i === this.sel) g.draw('cursor', 24, y, { screen: true });
      g.text(r, 40, y);
      const v = this.value(i); if (v) g.text(v, 232 - v.length * 8, y);
    });
    const lines = [
      ['KEYBOARD', 'ARROWS MOVE  Z JUMP  X FIRE'], ['', 'ENTER START  TAB SELECT  ESC BACK'],
      ['GAMEPAD', 'A JUMP  B FIRE  START  SELECT'], ['', 'TRIGGERS TURBO  HOME MENU'],
      ['PHONE', 'CONTRA PAD APP  SEE REMOTE PAD'],
    ];
    // headers on their own line, details indented
    let y = 116;
    for (const [h, l] of lines) { if (h) { g.text(h, 16, y); y += 10; } g.text(l, 24, y); y += 12; }
  }
  onBack() { this.onDone(); } onAppPause() {} release() {}
}

/** Pairing screen for the Contra Pad phone app. */
export class RemoteScreen {
  constructor(ctx, net, onDone) {
    this.gfx = new Gfx(ctx.renderer, ctx.smb.sheet);
    this.audio = null; this.pad = MENU_PAD; this.net = net; this.onDone = onDone; this.frame = 0;
  }
  step(inp) {
    inp.poll(); this.frame++;
    if (inp.pressed(Btn.A) || inp.pressed(Btn.B) || inp.pressed(Btn.START) || inp.consumeTap()) this.onDone();
  }
  render() {
    const g = this.gfx; g.camX = 0; g.clear(BG);
    const st = this.net.status;
    g.text('REMOTE PAD', 88, 16);
    g.text('OPEN THE CONTRA PAD APP', 36, 44);
    g.text('ON A PHONE ON THIS WIFI', 36, 56);
    g.text('PICK THIS CONSOLE AND', 44, 68);
    g.text('ENTER THE CODE', 72, 80);
    g.text('CODE', 48, 108); g.text(st.code || '----', 112, 108);
    g.text('IP', 48, 124); g.text(st.ip || '', 112, 124);
    const blink = (this.frame >> 5) % 2 === 0;
    g.text('STATUS', 48, 140); g.text(st.connected ? 'CONNECTED' : blink ? 'WAITING' : '', 112, 140);
    if (st.connected && st.name) { const n = String(st.name).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 24); g.text(n, 128 - n.length * 4, 156); }
    g.text('THE PHONE CAN ALSO GO HOME', 24, 184);
    g.text('PAUSE MUTE AND PICK GAMES', 28, 196);
    g.draw('cursor', 24, 220, { screen: true }); g.text('BACK', 40, 220);
  }
  onBack() { this.onDone(); } onAppPause() {} release() {}
}
