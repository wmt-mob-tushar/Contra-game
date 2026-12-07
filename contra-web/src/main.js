// NES Classics for the big screen: Phaser 3 runs the loop, loading and rendering; the games are
// fixed-60Hz cores (same logic as the Android app) drawn at 256x240 and scaled crisp to the TV.
import Phaser from 'phaser';
import { Renderer, Sheet, NES_W, NES_H } from './core/gfx.js';
import { Input, Btn } from './core/input.js';
import { Net } from './core/net.js';
import { Launcher, ControlsScreen, RemoteScreen } from './menus.js';
import { ContraGame } from './contra/game.js';
import { SmbGame } from './smb/game.js';

const STEP = 1000 / 60;

const settings = {
  crt: true, aspect: 'tv', muted: false,
  load() { try { Object.assign(this, JSON.parse(localStorage.getItem('nes-settings') || '{}')); } catch {} },
  save() { try { localStorage.setItem('nes-settings', JSON.stringify({ crt: this.crt, aspect: this.aspect, muted: this.muted })); } catch {} },
};
settings.load();

const store = {
  getInt(k, d) { const v = parseInt(localStorage.getItem(k) ?? '', 10); return Number.isFinite(v) ? v : d; },
  putInt(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
};

class Boot extends Phaser.Scene {
  constructor() { super('boot'); }
  preload() {
    const L = this.load;
    const bar = this.add.rectangle(28, 118, 0, 4, 0xffd640).setOrigin(0, 0.5);
    L.on('progress', (p) => bar.setSize(200 * p, 4));
    L.image('contra-atlas', 'assets/atlas.png'); L.json('contra-atlas-json', 'assets/atlas.json');
    L.image('contra-stage', 'assets/stage1.png'); L.image('contra-title', 'assets/title.png');
    L.json('contra-level', 'assets/level1.json');
    for (const n of ContraGame.SFX) L.audio(`assets/sfx/${n}`, `assets/sfx/${n}.wav`);
    L.image('smb-atlas', 'assets/smb/atlas.png'); L.json('smb-atlas-json', 'assets/smb/atlas.json');
    L.image('smb-world', 'assets/smb/world11.png'); L.image('smb-bonus', 'assets/smb/bonus.png'); L.image('smb-title', 'assets/smb/title.png');
    L.json('smb-level', 'assets/smb/level.json');
    for (const n of SmbGame.SFX) L.audio(`assets/smb/sfx/${n}`, `assets/smb/sfx/${n}.wav`);
  }
  create() { this.scene.start('main'); }
}

class Main extends Phaser.Scene {
  constructor() { super('main'); }

  create() {
    const c = this.cache.json;
    this.renderer2 = new Renderer(this);
    this.ctx = {
      scene: this, renderer: this.renderer2, store,
      host: { vibrate: (ms) => this.net.rumble(ms), exitToMenu: () => this.swap(this.launcher) },
      contra: { sheet: new Sheet(this, 'contra-atlas', c.get('contra-atlas-json')), level: c.get('contra-level'), stageKey: 'contra-stage', titleKey: 'contra-title', atlasKey: 'contra-atlas' },
      smb: { sheet: new Sheet(this, 'smb-atlas', c.get('smb-atlas-json')), level: c.get('smb-level'), worldKey: 'smb-world', bonusKey: 'smb-bonus', titleKey: 'smb-title', worldWidth: this.textures.get('smb-world').getSourceImage().width },
    };
    this.inp = new Input();
    this.inp.onBack = () => this.core?.onBack();
    this.inp.onHome = () => { if (this.core !== this.launcher) this.swap(this.launcher); };
    this.input.on('pointerdown', (p) => { this.inp.tap = { x: p.x, y: p.y }; });
    this.net = new Net({
      onState: (m, t) => this.inp.setRemote(m, t),
      onCmd: (cmd) => this.command(cmd),
      onStatus: (s) => { toast(s.connected ? `Contra Pad connected · ${s.name}` : 'Contra Pad disconnected'); updateBadge(s); this.sendOptions(); },
    });
    this.launcher = new Launcher(this.ctx, (i) => this.pick(i), () => (this.net.status.connected ? 'REMOTE PAD CONNECTED' : null));
    this.core = null; this.acc = 0;
    this.swap(this.launcher);
    applyDisplay();
  }

  pick(i) {
    if (i === 0) this.swap(new ContraGame(this.ctx));
    else if (i === 1) this.swap(new SmbGame(this.ctx));
    else if (i === 2) this.swap(new ControlsScreen(this.ctx, settings, () => { applyDisplay(); this.core?.audio?.setMuted(settings.muted); this.sendOptions(); }, () => this.swap(this.launcher)));
    else this.swap(new RemoteScreen(this.ctx, this.net, () => this.swap(this.launcher)));
  }

  swap(next) {
    if (this.core === next) return;
    this.core?.release?.();
    this.inp.releaseAll();
    this.core = next;
    next.audio?.setMuted(settings.muted);
    this.net.game(next.pad?.key === 'contra' ? 'contra' : next.pad?.key === 'smb' ? 'smb' : 'menu');
  }

  /** Console commands from the phone. */
  command(c) {
    if (c === 'home') { if (this.core !== this.launcher) this.swap(this.launcher); }
    else if (c === 'back') this.core?.onBack();
    else if (c === 'pause') this.inp.pulse(Btn.START);
    else if (c === 'mute') { settings.muted = !settings.muted; settings.save(); this.core?.audio?.setMuted(settings.muted); }
    else if (c === 'crt') { settings.crt = !settings.crt; settings.save(); applyDisplay(); }
    else if (c === 'contra' && !(this.core instanceof ContraGame)) this.pick(0);
    else if (c === 'smb' && !(this.core instanceof SmbGame)) this.pick(1);
    if (c === 'mute' || c === 'crt') this.sendOptions();
  }
  sendOptions() { this.net.options(settings.muted, settings.crt); }

  update(time, delta) {
    this.acc = Math.min(this.acc + delta, STEP * 5);
    let steps = 0;
    while (this.acc >= STEP && steps < 5) { this.core.step(this.inp); this.acc -= STEP; steps++; }
    this.renderer2.begin();
    this.core.render();
    this.renderer2.end();
  }
}

// ---------------------------------------------------------------- page: scaling, CRT, toasts
function applyDisplay() {
  const ratio = settings.aspect === 'tv' ? 4 / 3 : (NES_W * 8 / 7) / NES_H;
  let h = window.innerHeight, w = h * ratio;
  if (w > window.innerWidth) { w = window.innerWidth; h = w / ratio; }
  const frame = document.getElementById('frame');
  frame.style.width = `${Math.round(w)}px`; frame.style.height = `${Math.round(h)}px`;
  frame.classList.toggle('crt', settings.crt);
  document.documentElement.style.setProperty('--line', `${Math.max(2, h / NES_H)}px`);
}
window.addEventListener('resize', applyDisplay);

let toastT = 0;
function toast(msg) {
  const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3500);
}
function updateBadge(s) {
  const el = document.getElementById('badge');
  el.textContent = s.connected ? `🎮 ${s.name}` : `📱 Contra Pad · code ${s.code} · ${s.ip}`;
  el.classList.toggle('on', !!s.connected);
}
// show the mouse arrow while it moves, hide it again after 2.5 s of no movement
let mouseT = 0;
window.addEventListener('mousemove', () => {
  document.body.classList.add('mouse');
  clearTimeout(mouseT); mouseT = setTimeout(() => document.body.classList.remove('mouse'), 2500);
});
window.addEventListener('keydown', (e) => { if (e.code === 'KeyF') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); } });

new Phaser.Game({
  type: Phaser.WEBGL,
  parent: 'frame',
  width: NES_W, height: NES_H,
  pixelArt: true, antialias: false, roundPixels: true,
  backgroundColor: '#000000',
  scale: { mode: Phaser.Scale.NONE },
  fps: { target: 60 },
  audio: { disableWebAudio: false },
  banner: false,
  scene: [Boot, Main],
});
