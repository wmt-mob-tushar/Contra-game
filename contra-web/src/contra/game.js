// Contra Stage 1: game flow, spawning, collisions and HUD (port of Game.kt). Fixed 60 steps per second.
import { Gfx, Tint, NES_W, NES_H } from '../core/gfx.js';
import { Btn } from '../core/input.js';
import { Audio } from '../core/audio.js';
import { Box, buildAssets } from './level.js';
import { World } from './world.js';
import { Player } from './player.js';
import {
  Bullets, Effects, Boss, Bridge, Capsule, Falcon, Gun, Pillbox, RockCannon, Sniper, Soldier, Target, removeWhere,
} from './entities.js';

export const GState = { TITLE: 'TITLE', STARTING: 'STARTING', INTRO: 'INTRO', PLAY: 'PLAY', PAUSE: 'PAUSE', GAMEOVER: 'GAMEOVER', ENDING: 'ENDING' };

const SFX = ['shot', 'spread', 'laser', 'tink', 'hit', 'enemyshot', 'explode', 'big', 'splash', 'pickup', 'death', 'konami', 'pause'];
const TRACKS = {
  stage: { intro: 'stage_intro.ogg', loop: 'stage_loop.ogg', volume: 0.6 },
  title: { intro: 'title.ogg', volume: 0.6 },
  clear: { intro: 'clear.ogg', volume: 0.7 },
  gameover: { intro: 'gameover.ogg', volume: 0.7 },
};
const KONAMI = [Btn.UP, Btn.UP, Btn.DOWN, Btn.DOWN, Btn.LEFT, Btn.RIGHT, Btn.LEFT, Btn.RIGHT, Btn.B, Btn.A];
const KONAMI_BTNS = [Btn.UP, Btn.DOWN, Btn.LEFT, Btn.RIGHT, Btn.B, Btn.A];
const HI_KEY = 'contra_hi';
const CRT_KEY = 'contra_crt';

const rndInt = (n) => Math.floor(Math.random() * n);
const pad = (n, w) => String(n).padStart(w);

export class ContraGame {
  static SFX = SFX;
  static TRACKS = TRACKS;

  constructor(ctx) {
    this.ctx = ctx;
    this.scene = ctx.scene;
    this.host = ctx.host;
    this.store = ctx.store;
    this.assets = buildAssets(ctx.scene, ctx.contra);
    this.level = this.assets.level;
    this.gfx = new Gfx(ctx.renderer, ctx.contra.sheet);
    this.audio = new Audio(ctx.scene, 'assets/', SFX, TRACKS);
    this.pad = { bLabel: 'FIRE', aLabel: 'JUMP', key: 'contra' };

    this.state = GState.TITLE;
    this.camX = 0;
    this.frame = 0;
    this.world = null; this.player = null; this.bullets = null; this.fx = null; this.boss = null;
    this.enemies = [];
    this.falcons = [];
    this.bridges = [];
    this.capsules = [];   // {def, fired}

    this.lives = 3; this.score = 0; this.continues = 3; this.nextExtra = 20000;
    this.hi = this.store.getInt(HI_KEY, 20000);
    this._crt = this.store.getInt(CRT_KEY, 1) !== 0;

    this.titleX = NES_W; this.titleReady = false; this.titleMusicPending = true;
    this.konami = []; this.lives30 = false;
    this.introT = 0; this.spawnCd = 120; this.clearT = 0;
    this.fade = 1; this.fadeTarget = 1; this.fadeSpeed = 0; this.afterFade = null;
    this.shakeAmp = 0;
    this.menu = 0; this.endT = 0; this.endY = 0;

    this.targets = [];
    this.shields = [];

    this.toTitle();
  }

  get crt() { return this._crt; }
  set crt(v) { this._crt = v; this.store.putInt(HI_KEY, this.hi); this.store.putInt(CRT_KEY, v ? 1 : 0); }

  // ---------------------------------------------------------------- flow
  fadeTo(target, frames, then = null) {
    this.fadeTarget = target; this.fadeSpeed = 1 / Math.max(1, frames); this.afterFade = then;
  }

  toTitle() {
    this.state = GState.TITLE; this.camX = 0; this.titleX = NES_W; this.titleReady = false; this.konami.length = 0; this.lives30 = false;
    this.fade = 1; this.fadeTarget = 1; this.afterFade = null;
    this.audio.stopMusic(); this.titleMusicPending = true;
  }

  newGame() {
    this.lives = this.lives30 ? 30 : 3; this.score = 0; this.continues = 3; this.nextExtra = 20000;
    this.startStage();
  }

  startStage() {
    const level = this.level;
    this.state = GState.INTRO; this.introT = 0; this.camX = 0;
    this.audio.stopMusic();
    this.world = new World(level); this.player = new Player(this); this.bullets = new Bullets(this); this.fx = new Effects();
    this.enemies.length = 0; this.falcons.length = 0; this.bridges.length = 0; this.capsules.length = 0;
    for (const s of level.snipers) this.enemies.push(new Sniper(this, s.x, s.y));
    for (const s of level.guns) this.enemies.push(new Gun(this, s.x, s.y));
    for (const s of level.rocks) this.enemies.push(new RockCannon(this, s.x, s.y));
    for (const s of level.pillboxes) this.enemies.push(new Pillbox(this, s.x, s.y, s.drop[0]));
    for (const b of level.bridges) this.bridges.push(new Bridge(this, b));
    for (const c of level.capsules) this.capsules.push({ def: c, fired: false });
    this.boss = new Boss(this, level.boss);
    this.spawnCd = 120; this.clearT = 0; this.fade = 1;
  }

  beginPlay() {
    this.state = GState.PLAY;
    this.player.spawn(this.level.startX);
    this.fade = 0; this.fadeTo(1, 21);
    this.audio.play('stage');
  }

  onPlayerDeath() { this.shake(2); this.host.vibrate(120); }

  respawnPlayer() {
    this.lives--;
    if (this.lives <= 0) return this.gameOver();
    this.player.spawn(this.camX + 40);
  }

  gameOver() {
    this.state = GState.GAMEOVER; this.menu = 0;
    this.saveHi(); this.audio.play('gameover');
  }

  onBossDefeated() { this.audio.stopMusic(); this.clearT = 1; this.host.vibrate(300); }

  toEnding() {
    this.state = GState.ENDING; this.endT = 0; this.saveHi();
    this.fade = 0; this.fadeTo(1, 60); this.endY = NES_H + 8;
  }

  saveHi() { if (this.score > this.hi) this.hi = this.score; this.store.putInt(HI_KEY, this.hi); }

  addScore(n) {
    this.score += n;
    if (this.score >= this.nextExtra) { this.lives++; this.nextExtra += this.nextExtra === 20000 ? 50000 : 70000; this.audio.sfx('pickup'); }
    if (this.score > this.hi) this.hi = this.score;
  }

  shake(amp) { this.shakeAmp = Math.max(this.shakeAmp, amp); }
  haptic(ms) { this.host.vibrate(ms); }
  spawnFalcon(x, y, letter) { this.falcons.push(new Falcon(this, x, y, letter)); }

  /** Back button / app sent to background. */
  requestPause() {
    if (this.state === GState.PLAY) { this.state = GState.PAUSE; this.audio.pauseMusic(true); return true; }
    return false;
  }
  togglePause() {
    if (this.state === GState.PLAY) { this.state = GState.PAUSE; this.audio.pauseMusic(true); this.audio.sfx('pause'); }
    else if (this.state === GState.PAUSE) { this.state = GState.PLAY; this.audio.pauseMusic(false); }
  }
  get isPaused() { return this.state === GState.PAUSE; }

  onBack() {
    switch (this.state) {
      case GState.PLAY: case GState.PAUSE: this.togglePause(); break;
      case GState.TITLE: this.host.exitToMenu(); break;
      default: this.toTitle();
    }
  }
  onAppPause() { this.requestPause(); }
  release() { this.audio.release(); }
  get inGameplay() { return this.state === GState.PLAY || this.state === GState.PAUSE; }

  // ---------------------------------------------------------------- fixed step
  step(inp) {
    inp.poll(); this.frame++;
    const tap = inp.consumeTap();
    // fades
    if (this.fade !== this.fadeTarget) {
      this.fade = this.fade < this.fadeTarget ? Math.min(this.fadeTarget, this.fade + this.fadeSpeed) : Math.max(this.fadeTarget, this.fade - this.fadeSpeed);
      if (this.fade === this.fadeTarget) { const cb = this.afterFade; this.afterFade = null; cb?.(); }
    }
    // screen shake
    const gfx = this.gfx;
    if (this.shakeAmp > 0.05) {
      gfx.shakeX = Math.trunc((Math.random() * 2 - 1) * this.shakeAmp); gfx.shakeY = Math.trunc((Math.random() * 2 - 1) * this.shakeAmp * 0.6);
      this.shakeAmp *= 0.86;
    } else { this.shakeAmp = 0; gfx.shakeX = 0; gfx.shakeY = 0; }

    const confirm = inp.pressed(Btn.START) || tap != null;
    switch (this.state) {
      case GState.TITLE: this.stepTitle(inp, confirm); break;
      case GState.STARTING: break;
      case GState.INTRO: if (++this.introT > 170) this.beginPlay(); break;
      case GState.PLAY: this.stepPlay(inp); break;
      case GState.PAUSE: if (inp.pressed(Btn.START)) this.togglePause(); break;
      case GState.GAMEOVER: this.stepGameOver(inp, tap); break;
      case GState.ENDING:
        this.endT++; this.endY = Math.max(28, this.endY - (NES_H + 8 - 28) / 420);
        if (this.endT > 480 && (confirm || inp.pressed(Btn.A))) this.toTitle();
        break;
    }
  }

  stepTitle(inp, confirm) {
    if (this.titleMusicPending) { this.audio.play('title'); this.titleMusicPending = false; }
    if (!this.titleReady) { this.titleX -= NES_W / 192; if (this.titleX <= 0) { this.titleX = 0; this.titleReady = true; } }
    for (const b of KONAMI_BTNS) if (inp.pressed(b)) {
      this.konami.push(b); if (this.konami.length > 10) this.konami.shift();
      if (!this.lives30 && this.konami.length === KONAMI.length && this.konami.every((v, i) => v === KONAMI[i])) {
        this.lives30 = true; this.audio.sfx('konami'); this.host.vibrate(60);
      }
    }
    if (confirm) {
      if (!this.titleReady) { this.titleX = 0; this.titleReady = true; return; }
      this.audio.stopMusic(); this.audio.sfx('pause');
      this.state = GState.STARTING;
      this.fadeTo(0, 24, () => { this.newGame(); this.fade = 1; this.fadeTarget = 1; });
    }
  }

  stepGameOver(inp, tap) {
    if (inp.pressed(Btn.UP) || inp.pressed(Btn.DOWN)) this.menu ^= 1;
    let go = inp.pressed(Btn.START) || inp.pressed(Btn.A);
    if (tap != null) {
      if (tap.y >= 146 && tap.y <= 166) { this.menu = 0; go = true; }
      else if (tap.y >= 166 && tap.y <= 186) { this.menu = 1; go = true; }
    }
    if (go) {
      if (this.menu === 0 && this.continues > 0) { this.continues--; this.lives = 3; this.score = 0; this.nextExtra = 20000; this.startStage(); }
      else this.toTitle();
    }
  }

  stepPlay(inp) {
    if (inp.pressed(Btn.START)) { this.togglePause(); return; }
    const p = this.player, level = this.level;
    p.update(inp);
    // two-way camera: Bill can walk back to earlier parts of the stage; locks on the boss once it wakes up
    if (!p.dead) {
      let c = this.camX;
      if (p.x - c > 128) c = p.x - 128; else if (p.x - c < 96) c = p.x - 96;
      this.camX = this.boss.active ? level.camEnd : Math.max(0, Math.min(level.camEnd, c));
    }

    if (!this.boss.active && --this.spawnCd <= 0) { this.spawnSoldier(); this.spawnCd = 50 + rndInt(90); }
    for (const c of this.capsules) if (!c.fired && this.camX >= c.def.trigger) {
      c.fired = true; this.enemies.push(new Capsule(this, this.camX - 16, c.def.y, c.def.drop[0]));
    }

    for (const b of this.bridges) b.update();
    for (let i = 0, n = this.enemies.length; i < n; i++) this.enemies[i].update();
    for (const f of this.falcons) f.update();
    this.boss.update();
    this.bullets.update(); this.fx.update();
    this.collide();
    removeWhere(this.enemies, (e) => e.remove);
    removeWhere(this.falcons, (f) => f.remove);

    if (this.clearT > 0) {
      this.clearT++;
      if (this.clearT === 150) { this.audio.play('clear'); p.auto = !p.dead; }
      if (this.clearT > 150 && !p.dead) p.auto = true;
      if (this.clearT === 430) this.fadeTo(0, 48, () => this.toEnding());
    }
  }

  spawnSoldier() {
    if (this.enemies.filter((e) => e instanceof Soldier).length >= 4) return;
    const camX = this.camX;
    const fromLeft = Math.random() < 0.18 && camX > 64;
    const x = fromLeft ? camX - 12 : camX + 268;
    const floors = this.world.floorsAt(x).filter((f) => f >= 41 && f <= 235);
    if (floors.length === 0) return;
    this.enemies.push(new Soldier(this, x, floors[rndInt(floors.length)], fromLeft ? 1 : -1));
  }

  collide() {
    const p = this.player, targets = this.targets, shields = this.shields;
    targets.length = 0; shields.length = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const hb = e.hitbox(); if (hb != null) targets.push(new Target(hb, e, (d) => e.hit(d)));
      const sh = e.shield(); if (sh != null) shields.push(sh);
    }
    this.boss.targets(targets);
    for (const b of this.bullets.list) {   // Boss.destroy() swaps in a new list; this loop keeps the old one
      if (b.owner !== 'p' || b.dead) continue;
      const bb = new Box(b.x - 2, b.y - 2, 4, 4);
      let used = false;
      for (const t of targets) {
        if (!bb.overlaps(t.box)) continue;
        if (b.hitSet?.has(t.key)) continue;
        t.hit(b.dmg); this.fx.spawn('spark', b.x, b.y);
        if (b.pierce) { (b.hitSet ??= new Set()).add(t.key); } else { used = true; break; }
      }
      if (!used && !b.pierce) for (const s of shields) if (bb.overlaps(s)) { used = true; this.audio.sfx('tink'); this.fx.spawn('spark', b.x, b.y); break; }
      if (used) b.dead = true;
    }
    if (p.vulnerable) {
      const hb = p.hitbox();
      if (hb != null) {
        for (const b of this.bullets.list) if (b.owner === 'e' && hb.overlaps(new Box(b.x - 2, b.y - 2, 4, 4))) { b.dead = true; p.die(); break; }
        if (!p.dead) for (const e of this.enemies) if ((e instanceof Soldier || e instanceof Capsule) && e.alive) {
          const eh = e.hitbox(); if (eh != null && hb.overlaps(eh)) { p.die(); break; }
        }
      }
    } else if (p.barrier > 0) {
      const hb = p.hitbox();
      if (hb != null) for (const e of this.enemies) if (e instanceof Soldier && e.alive) { const eh = e.hitbox(); if (eh != null && hb.overlaps(eh)) e.hit(9); }
    }
    removeWhere(this.bullets.list, (b) => b.dead);
  }

  // ---------------------------------------------------------------- drawing (into the 256x240 frame)
  render() {
    const g = this.gfx; g.camX = this.camX; g.clear();
    switch (this.state) {
      case GState.TITLE: case GState.STARTING:
        g.image(this.assets.titleKey, Math.trunc(this.titleX), 0);
        if (this.titleReady && (this.frame >> 4) % 2 === 1) g.text('TAP TO START', 80, 231);
        if (this.lives30) g.text('30 LIVES', 160, 104, Tint.ORANGE);
        break;
      case GState.INTRO: this.drawRecap(true); break;
      case GState.PLAY: case GState.PAUSE: {
        g.stage(this.assets.stageKey);
        for (const b of this.bridges) b.draw(g);
        this.boss.draw(g);
        for (const e of this.enemies) e.draw(g);
        for (const f of this.falcons) f.draw(g);
        this.player.draw(g);
        this.bullets.draw(g); this.fx.draw(g);
        for (let i = 0; i < Math.min(this.lives - 1, 6); i++) g.draw('medal', 16 + i * 12, 12, { screen: true });
        if (this.state === GState.PAUSE) g.text('PAUSE', 108, 108);
        break;
      }
      case GState.GAMEOVER:
        this.drawRecap(false);
        g.text('GAME OVER', 92, 136);
        g.text('CONTINUE', 104, 156, this.continues > 0 ? null : Tint.GREY);
        g.text('END', 104, 172);
        g.draw('medal', 88, this.menu === 1 ? 168 : 152, { screen: true });
        g.text(`CONTINUE ${this.continues}`, 92, 196, Tint.LIGHT_GREY);
        break;
      case GState.ENDING: {
        const lines = [
          'CONGRATULATIONS.', '', 'BILL BROKE THROUGH THE', 'DEFENSE WALL OF THE', 'JUNGLE BASE.', '',
          'THE RED FALCON STILL', 'WAITS DEEPER INSIDE.', '', 'SCORE ' + pad(this.score, 7),
          'HI    ' + pad(this.hi, 7), '', 'THANK YOU FOR PLAYING',
        ];
        lines.forEach((l, i) => { const y = Math.trunc(this.endY + i * 14); if (y >= -8 && y < NES_H) g.text(l, Math.trunc((NES_W - l.length * 8) / 2), y); });
        if (this.endT > 480 && (this.frame >> 4) % 2 === 1) g.text('TAP TO CONTINUE', 68, 212);
        break;
      }
    }
    g.fade(this.fade);
  }

  drawRecap(stageCard) {
    const g = this.gfx;
    g.text('1P', 24, 40); g.text(pad(this.score, 8), 72, 40);
    g.text(`REST ${Math.max(0, this.lives)}`, 24, 56);
    g.text('HI', 88, 80); g.text(pad(this.hi, 8), 120, 80);
    if (stageCard) { g.text('STAGE 1', 104, 128); g.text('JUNGLE', 104, 144); }
  }
}

export default ContraGame;
