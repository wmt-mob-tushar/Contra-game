// Super Mario Bros. World 1-1 (port of SmbGame.kt), rebuilt on top of the original graphics, map and music.
import { Gfx, NES_W, NES_H } from '../core/gfx.js';
import { Btn } from '../core/input.js';
import { Audio } from '../core/audio.js';
import { Area, Mt, parseLevel } from './area.js';
import { SmbPlayer } from './player.js';
import { Goomba, Koopa, SmbItem, CoinPop, Fragment, ScorePop, Bump } from './entities.js';

export const St = {
  TITLE: 'TITLE', INTRO: 'INTRO', PLAY: 'PLAY', PAUSE: 'PAUSE', POWER: 'POWER', DYING: 'DYING',
  PIPE_DOWN: 'PIPE_DOWN', PIPE_SIDE: 'PIPE_SIDE', PIPE_UP: 'PIPE_UP', FLAG: 'FLAG', CLEAR: 'CLEAR', END: 'END', GAMEOVER: 'GAMEOVER',
};

const SFX = ['jump_small', 'jump_big', 'stomp', 'kick', 'bump', 'brick', 'coin', 'sprout', 'powerup', 'oneup', 'pipe', 'fireball', 'flagpole', 'tick', 'firework'];
const TRACKS = {
  overworld: { loop: 'overworld.ogg', volume: 0.55 },
  underground: { loop: 'underground.ogg', volume: 0.55 },
  star: { loop: 'star.ogg', volume: 0.55 },
  death: { intro: 'death.ogg', volume: 0.6 },
  gameover: { intro: 'gameover.ogg', volume: 0.6 },
  flag: { intro: 'flag.ogg', volume: 0.6 },
  hurry: { intro: 'hurry.ogg', volume: 0.6 },
};

const CHAIN = [100, 200, 400, 500, 800, 1000, 2000, 4000, 5000, 8000];
const OVERWORLD_SKY = 0x5c94fc;   // Color.rgb(92, 148, 252)
const BONUS_SKY = 0x000000;
const QF = [0, 0, 0, 1, 2, 1];

const min = Math.min, max = Math.max, abs = Math.abs;
const idiv = (a, b) => Math.trunc(a / b);
const pad0 = (n, w) => String(n).padStart(w, '0');

/** Removes the elements matching pred, in place (Kotlin removeAll {}). */
function removeAll(arr, pred) {
  let j = 0;
  for (let i = 0; i < arr.length; i++) if (!pred(arr[i])) arr[j++] = arr[i];
  arr.length = j;
}

export class SmbGame {
  static SFX = SFX;
  static TRACKS = TRACKS;
  static St = St;

  constructor(ctx) {
    this.ctx = ctx;
    this.host = ctx.host;
    this.store = ctx.store;
    const smb = ctx.smb;
    this.assets = parseLevel(smb.level);
    this.worldKey = smb.worldKey || 'smb-world';
    this.bonusKey = smb.bonusKey || 'smb-bonus';
    this.titleKey = smb.titleKey || 'smb-title';
    this.worldWidth = smb.worldWidth || this.texWidth(this.worldKey, smb.level.width || 3367);
    this.bonusWidth = smb.bonusWidth || this.texWidth(this.bonusKey, 256);

    this.gfx = new Gfx(ctx.renderer, smb.sheet);
    this.audio = new Audio(ctx.scene, 'assets/smb/', SFX, TRACKS);
    this.pad = { bLabel: 'RUN', aLabel: 'JUMP', key: 'smb' };

    this.state = St.TITLE;
    this.frame = 0;
    this.camX = 0;
    this.area = null;
    this.overworld = null;
    this.bonusRoom = null;
    this.player = new SmbPlayer(this);
    this.enemies = [];
    this.items = [];
    this.fireballs = [];
    this.coinPops = [];
    this.fragments = [];
    this.scores = [];
    this.bumps = [];
    this.spawned = new Array(this.assets.enemies.length).fill(false);
    this.multiCoins = new Map();

    this.lives = 3; this.score = 0; this.coins = 0; this.time = 400;
    this.hi = this.store ? this.store.getInt('smb_hi', 0) : 0;
    this.timeTick = 0;
    this.hurry = false; this.hurryWait = -1;
    this.stT = 0;
    this.powerFrom = ''; this.powerKind = 0;
    this.checkpoint = false;
    this.flagY = 0; this.flagScore = 0; this.flagDone = false;
    this.fireworks = 0; this.fireworkT = 0;
    this.musicName = 'overworld';
    this.countdownDone = false;
    this.fwX = 0; this.fwY = 0; this.fwT = -1;

    this.toTitle();
  }

  texWidth(key, def) {
    try { const w = this.ctx.scene.textures.get(key).getSourceImage().width; return w || def; } catch { return def; }
  }

  get poleX() { return this.assets.flagCol * 16 + 8; }

  newOverworld() { return new Area(0, this.worldKey, this.worldWidth, this.assets.worldCols, OVERWORLD_SKY); }

  // ------------------------------------------------------------------ flow
  toTitle() {
    this.state = St.TITLE; this.stT = 0; this.audio.stopMusic();
    this.overworld = this.newOverworld(); this.area = this.overworld; this.camX = 0;
  }

  newGame() { this.lives = 3; this.score = 0; this.coins = 0; this.checkpoint = false; this.toIntro(); }

  toIntro() { this.state = St.INTRO; this.stT = 0; this.audio.stopMusic(); }

  startLevel() {
    this.overworld = this.newOverworld();
    this.bonusRoom = new Area(1, this.bonusKey, this.bonusWidth, this.assets.bonusCols, BONUS_SKY);
    this.area = this.overworld;
    this.enemies.length = 0; this.items.length = 0; this.fireballs.length = 0; this.coinPops.length = 0;
    this.fragments.length = 0; this.scores.length = 0; this.bumps.length = 0;
    this.spawned.fill(false); this.multiCoins.clear();
    const sx = this.checkpoint ? 83 * 16 + 8 : 40;
    const p = this.player;
    p.reset(sx, 208); p.big = false; p.fire = false;
    this.camX = this.checkpoint ? sx - 40 : 0;
    // enemies behind the restart point stay gone
    this.assets.enemies.forEach((e, i) => { if (e.x < this.camX + 200) this.spawned[i] = true; });
    this.time = 400; this.timeTick = 0; this.hurry = false; this.hurryWait = -1;
    this.state = St.PLAY; this.playMusic('overworld');
  }

  playMusic(name) {
    this.musicName = name;
    this.audio.play(this.player.star > 0 ? 'star' : name, this.hurry ? 1.3 : 1);
  }

  addScore(n) { this.score += n; if (this.score > this.hi) this.hi = this.score; }
  addCoin() {
    this.coins++; this.addScore(200); this.audio.sfx('coin');
    if (this.coins >= 100) { this.coins = 0; this.oneUp(this.player.x, this.player.y - 32); }
  }
  oneUp(x, y) { this.lives++; this.audio.sfx('oneup'); this.scores.push(new ScorePop(x, y, 'score_1UP')); }
  popScore(x, y, n) { this.addScore(n); this.scores.push(new ScorePop(x, y, `score_${n}`)); }
  /** Consecutive stomps / shell hits: 100, 200, 400 ... 8000, then 1UP. */
  chainScore(x, y, i) { if (i >= CHAIN.length) this.oneUp(x, y); else this.popScore(x, y, CHAIN[i]); }

  // ------------------------------------------------------------------ fixed step (60 Hz)
  step(inp) {
    inp.poll(); this.frame++; this.stT++;
    const tap = inp.consumeTap();
    switch (this.state) {
      case St.TITLE: if (inp.pressed(Btn.START) || inp.pressed(Btn.A) || tap != null) this.newGame(); break;
      case St.INTRO: if (this.stT > 150) this.startLevel(); break;
      case St.PLAY: this.stepPlay(inp); break;
      case St.PAUSE: if (inp.pressed(Btn.START)) { this.state = St.PLAY; this.audio.pauseMusic(false); } break;
      case St.POWER: if (this.stT > 60) { this.state = St.PLAY; if (this.powerKind === 2) this.player.invuln = 120; } break;
      case St.DYING: this.stepDying(); break;
      case St.PIPE_DOWN: this.stepPipeDown(); break;
      case St.PIPE_SIDE: this.stepPipeSide(); break;
      case St.PIPE_UP: this.player.y -= 0.5; if (this.stT >= 64) this.state = St.PLAY; break;
      case St.FLAG: this.stepFlag(); break;
      case St.CLEAR: this.stepClear(); break;
      case St.END:
        if (this.stT > 360 || (this.stT > 90 && (inp.pressed(Btn.START) || inp.pressed(Btn.A) || tap != null))) this.toTitle();
        break;
      case St.GAMEOVER:
        if (this.stT > 300 || (this.stT > 90 && (inp.pressed(Btn.START) || tap != null))) this.toTitle();
        break;
    }
    for (const s of this.scores) s.update();
    removeAll(this.scores, (s) => s.remove);
  }

  stepPlay(inp) {
    if (inp.pressed(Btn.START)) { this.state = St.PAUSE; this.audio.pauseMusic(true); return; }
    const p = this.player;
    const wasStar = p.star > 0;
    p.update(inp);
    if (wasStar && p.star === 0) this.playMusic(this.musicName);

    // camera: only scrolls right, Mario stays slightly left of centre
    // two-way camera: Mario can walk back through the level (the coin room is one fixed screen)
    if (this.area.id === 0) {
      let c = this.camX;
      if (p.x - c > 112) c = p.x - 112; else if (p.x - c < 80) c = p.x - 80;
      this.camX = max(0, min(c, this.area.pxWidth - NES_W));
    } else this.camX = 0;

    // spawn enemies as the right edge of the screen reaches them
    if (this.area.id === 0) {
      this.assets.enemies.forEach((d, i) => {
        if (!this.spawned[i] && d.x <= this.camX + NES_W + 16) {
          this.spawned[i] = true;
          this.enemies.push(d.type === 'koopa' ? new Koopa(this, d.x + 8, d.y) : new Goomba(this, d.x + 8, d.y));
        }
      });
    }
    const n = this.enemies.length;
    for (let i = 0; i < n; i++) this.enemies[i].update();
    for (const it of this.items) it.update();
    for (const f of this.fireballs) f.update();
    for (const c of this.coinPops) c.update();
    for (const f of this.fragments) f.update();
    for (const b of this.bumps) b.update();
    this.collide();
    removeAll(this.enemies, (e) => e.remove || e.x < this.camX - 48);
    removeAll(this.items, (o) => o.remove); removeAll(this.fireballs, (o) => o.remove); removeAll(this.coinPops, (o) => o.remove);
    removeAll(this.fragments, (o) => o.remove); removeAll(this.bumps, (o) => o.remove);

    // timer: one unit every 24 frames
    if (++this.timeTick >= 24) {
      this.timeTick = 0; this.time--;
      if (this.time === 100 && !this.hurry) { this.hurry = true; this.audio.play('hurry'); this.hurryWait = 175; }
      if (this.time <= 0) { this.time = 0; this.die(); return; }
    }
    if (this.hurryWait > 0 && --this.hurryWait === 0) this.playMusic(this.musicName);

    if (p.y > 240 + 48) { this.die(); return; }
    if (this.area.id === 0 && p.x + p.halfW >= this.poleX - 2 && p.y <= 208) { this.grabFlag(); return; }
    // pipes
    if (this.area.id === 0 && p.onGround && inp.held(Btn.DOWN)) {
      const px = this.assets.warpCol * 16;
      if (p.x >= px + 4 && p.x <= px + 28 && p.y === this.area.tileTop(7)) this.enterPipe();
    }
    if (this.area.id === 1 && p.onGround && inp.held(Btn.RIGHT) && p.x + p.halfW >= 13 * 16 - 1 && p.y === 208) {
      this.state = St.PIPE_SIDE; this.stT = 0; this.audio.sfx('pipe');
    }
  }

  // ------------------------------------------------------------------ blocks
  hitBlock(c, r) {
    const a = this.area, id = a.tile(c, r);
    const bx = c * 16 + 8, top = a.tileTop(r);
    switch (id) {
      case Mt.BRICK:
        if (this.player.big) {
          a.set(c, r, Mt.EMPTY); this.audio.sfx('brick'); this.addScore(50);
          this.fragments.push(new Fragment(bx - 4, top + 4, -1, -6), new Fragment(bx + 4, top + 4, 1, -6));
          this.fragments.push(new Fragment(bx - 4, top + 12, -1, -4), new Fragment(bx + 4, top + 12, 1, -4));
        } else this.bumpBlock(c, r, a.id === 1 ? 'bbrick' : 'brick');
        this.knockAbove(c, top);
        break;
      case Mt.Q_COIN:
        a.set(c, r, Mt.USED); this.bumpBlock(c, r, 'used'); this.coinPops.push(new CoinPop(this, bx, top)); this.addCoinNoPop(); this.knockAbove(c, top);
        break;
      case Mt.BRICK_COINS: {
        const k = c * 16 + r;
        const n = (this.multiCoins.get(k) ?? 0) + 1; this.multiCoins.set(k, n);
        if (n >= 10) a.set(c, r, Mt.USED);
        this.bumpBlock(c, r, n >= 10 ? 'used' : 'brick'); this.coinPops.push(new CoinPop(this, bx, top)); this.addCoinNoPop(); this.knockAbove(c, top);
        break;
      }
      case Mt.Q_POWER: case Mt.BRICK_STAR: case Mt.HIDDEN_1UP: {
        a.set(c, r, Mt.USED); this.bumpBlock(c, r, 'used'); this.audio.sfx('sprout');
        const K = SmbItem.Kind;
        const kind = id === Mt.BRICK_STAR ? K.STAR : id === Mt.HIDDEN_1UP ? K.ONEUP : (this.player.big ? K.FLOWER : K.MUSHROOM);
        this.items.push(new SmbItem(this, bx, top + 16, kind));
        this.knockAbove(c, top);
        break;
      }
      default: this.audio.sfx('bump');
    }
  }
  addCoinNoPop() { this.coins++; this.audio.sfx('coin'); if (this.coins >= 100) { this.coins = 0; this.oneUp(this.player.x, this.player.y - 32); } }
  bumpBlock(c, r, sprite) { removeAll(this.bumps, (b) => b.c === c && b.r === r); this.bumps.push(new Bump(c, r, sprite)); this.audio.sfx('bump'); }
  /** Enemies and items standing on a bumped block get knocked. */
  knockAbove(c, top) {
    const x0 = c * 16 - 4, x1 = c * 16 + 20;
    for (const e of this.enemies) {
      if (e.alive && e.x >= x0 && e.x <= x1 && abs(e.y - top) < 4) { e.knockOut(e.x < c * 16 + 8 ? -1 : 1); this.popScore(e.x, e.y - 16, 100); }
    }
    for (const it of this.items) if (it.x >= x0 && it.x <= x1 && abs(it.y - top) < 4) it.hop();
    const r = this.area.row(top - 8);
    if (this.area.tile(c, r) === Mt.COIN) { this.area.set(c, r, Mt.EMPTY); this.coinPops.push(new CoinPop(this, c * 16 + 8, top - 16)); this.addCoinNoPop(); }
  }

  // ------------------------------------------------------------------ collisions
  collide() {
    const p = this.player, pb = p.box();
    // fireballs vs enemies
    for (const f of this.fireballs) {
      if (f.done) continue;
      for (const e of this.enemies) {
        if (e.alive && f.box().overlaps(e.box())) {
          e.knockOut(f.x < e.x ? 1 : -1); f.explode(); this.popScore(e.x, e.y - 16, 200); this.audio.sfx('kick'); break;
        }
      }
    }
    // items
    for (const it of this.items) if (it.ready && pb.overlaps(it.box())) { it.remove = true; this.collect(it); }
    // enemies vs Mario
    for (const e of this.enemies) {
      const isKoopa = e instanceof Koopa;
      if (!e.alive && !(isKoopa && e.s !== Koopa.S.WALK && !e.flipped)) continue;
      if (e.flipped) continue;
      if (!pb.overlaps(e.box())) continue;
      if (p.star > 0) { e.knockOut(p.x < e.x ? 1 : -1); this.chainScore(e.x, e.y - 16, p.stompChain++); this.audio.sfx('kick'); continue; }
      const stomp = p.vy > 0 && p.y - (e.y - e.h) < 10;
      if (isKoopa && e.s === Koopa.S.SHELL) {
        // touching a resting shell kicks it; stomping it does too
        e.kick(p.x < e.x ? 1 : -1); this.popScore(e.x, e.y - 16, 400);
        if (stomp) p.bounce();
        continue;
      }
      if (stomp) {
        if (e instanceof Goomba) e.stomp();
        else if (isKoopa) e.toShell();
        this.chainScore(e.x, e.y - 16, p.stompChain++); this.audio.sfx('stomp'); p.bounce();
        continue;
      }
      if (e.harmful && p.invuln === 0) this.hurt();
    }
  }

  collect(it) {
    const p = this.player, K = SmbItem.Kind;
    switch (it.kind) {
      case K.MUSHROOM: this.popScore(it.x, it.y - 16, 1000); if (!p.big) this.powerUp(1); else this.audio.sfx('powerup'); break;
      case K.FLOWER:
        this.popScore(it.x, it.y - 16, 1000);
        if (!p.big) this.powerUp(1); else if (!p.fire) this.powerUp(3); else this.audio.sfx('powerup');
        break;
      case K.STAR: this.popScore(it.x, it.y - 16, 1000); p.star = 720; this.audio.sfx('powerup'); this.audio.play('star'); break;
      case K.ONEUP: this.oneUp(it.x, it.y - 16); break;
    }
    this.host?.vibrate?.(25);
  }

  /** 1 = grow, 2 = shrink, 3 = fire. The game freezes while Mario changes. */
  powerUp(kind) {
    const p = this.player;
    this.state = St.POWER; this.stT = 0; this.powerKind = kind; this.powerFrom = p.spriteName();
    switch (kind) {
      case 1: p.big = true; this.audio.sfx('powerup'); break;
      case 2: p.big = false; p.fire = false; p.crouch = false; this.audio.sfx('pipe'); break;
      case 3: p.fire = true; this.audio.sfx('powerup'); break;
    }
  }

  hurt() {
    if (this.player.big) { this.powerUp(2); this.host?.vibrate?.(60); } else this.die();
  }

  die() {
    const p = this.player;
    this.state = St.DYING; this.stT = 0; p.dead = true; p.vx = 0; p.vy = 0;
    p.big = false; p.fire = false;
    this.audio.play('death'); this.host?.vibrate?.(150);
  }

  stepDying() {
    const p = this.player;
    if (this.stT === 30 && p.y < 240) p.vy = -4;
    if (this.stT > 30) { p.vy = min(p.vy + 0.25, 4); p.y += p.vy; }
    if (this.stT > 190) {
      if (this.camX > 83 * 16 - 120) this.checkpoint = true;
      this.lives--; this.saveHi();
      if (this.lives <= 0) { this.state = St.GAMEOVER; this.stT = 0; this.audio.play('gameover'); } else this.toIntro();
    }
  }

  // ------------------------------------------------------------------ pipes
  enterPipe() { this.state = St.PIPE_DOWN; this.stT = 0; this.player.vx = 0; this.audio.sfx('pipe'); this.audio.stopMusic(); }

  stepPipeDown() {
    const p = this.player;
    p.y += 0.5;
    if (this.stT >= 70) {
      this.area = this.bonusRoom; this.camX = 0;
      this.enemies.length = 0; this.items.length = 0; this.fireballs.length = 0;
      p.x = 40; p.y = 64; p.onGround = false; p.vy = 0; p.vx = 0; p.jumped = false;
      this.state = St.PLAY; this.playMusic('underground');
    }
  }

  stepPipeSide() {
    const p = this.player;
    p.x += 0.5; p.facing = 1; p.walkFrame = idiv(this.stT, 6) % 3; p.vx = 0.5;
    if (this.stT >= 50) {
      this.area = this.overworld; this.enemies.length = 0; this.items.length = 0; this.fireballs.length = 0;
      const ex = this.assets.exitCol * 16 + 16;
      p.x = ex; p.y = this.area.tileTop(9) + p.height; p.vx = 0; p.vy = 0; p.onGround = true;
      this.camX = min(max(ex - 80, 0), this.area.pxWidth - NES_W);
      this.assets.enemies.forEach((e, i) => { if (e.x < this.camX + NES_W) this.spawned[i] = true; });
      this.state = St.PIPE_UP; this.stT = 0; this.audio.sfx('pipe'); this.playMusic('overworld');
    }
  }

  // ------------------------------------------------------------------ flagpole + castle
  grabFlag() {
    const p = this.player;
    this.flagScore = p.y <= 72 ? 5000 : p.y <= 104 ? 2000 : p.y <= 136 ? 800 : p.y <= 168 ? 400 : 100;
    this.popScore(this.poleX + 8, p.y - 16, this.flagScore);
    const t10 = this.time % 10;
    this.fireworks = t10 === 1 ? 1 : t10 === 3 ? 3 : t10 === 6 ? 6 : 0;
    p.x = this.poleX - 6; p.vx = 0; p.vy = 0; p.facing = 1; p.star = 0;
    this.flagY = 48; this.flagDone = false;
    this.state = St.FLAG; this.stT = 0; this.audio.stopMusic(); this.audio.sfx('flagpole'); this.host?.vibrate?.(40);
  }

  stepFlag() {
    const p = this.player;
    if (this.flagY < 176) this.flagY = min(176, this.flagY + 2);
    if (p.y < 192) { p.y = min(192, p.y + 2); p.walkFrame = idiv(this.stT, 4) % 2; }
    if (this.flagY >= 176 && p.y >= 192) {
      if (!this.flagDone) { this.flagDone = true; this.stT = 0; p.x = this.poleX + 7; p.facing = -1; }
      if (this.stT > 24) {
        this.state = St.CLEAR; this.stT = 0; this.audio.play('flag');
        p.facing = 1; p.onGround = false; p.jumped = false; p.vy = 0;
      }
    }
  }

  stepClear() {
    const p = this.player;
    if (p.x < this.assets.castleDoorX) {
      p.x += 1.25; p.vx = 1.25;
      p.vy = min(p.vy + 0.4, 4); p.y = min(208, p.y + p.vy); p.onGround = p.y >= 208;
      p.animT++; if (p.animT >= 5) { p.animT = 0; p.walkFrame = (p.walkFrame + 1) % 3; }
      this.camX = min(max(this.camX, p.x - 112), this.area.pxWidth - NES_W);
      this.countdownDone = false;
    } else {
      p.vx = 0;
      if (this.stT > 340 || !this.audio.isPlaying()) {
        if (this.time > 0) {
          const n = min(this.time, 2); this.time -= n; this.addScore(50 * n);
          if (this.frame % 4 === 0) this.audio.sfx('tick');
        } else if (this.fireworks > 0) {
          if (++this.fireworkT % 32 === 1) {
            this.fwX = this.assets.castleDoorX - 48 + Math.floor(Math.random() * 96);
            this.fwY = 48 + Math.floor(Math.random() * 60); this.fwT = 0;
            this.addScore(500); this.audio.sfx('firework'); this.fireworks--;
          }
        } else if (!this.countdownDone) { this.countdownDone = true; this.stT = 0; this.saveHi(); }
        else if (this.stT > 120) { this.state = St.END; this.stT = 0; }
      }
    }
    if (this.fwT >= 0) { this.fwT++; if (this.fwT > 12) this.fwT = -1; }
  }

  saveHi() { if (this.score > this.hi) this.hi = this.score; try { this.store?.putInt('smb_hi', this.hi); } catch {} }

  // ------------------------------------------------------------------ host hooks
  onBack() {
    switch (this.state) {
      case St.PLAY: this.state = St.PAUSE; this.audio.pauseMusic(true); break;
      case St.PAUSE: this.state = St.PLAY; this.audio.pauseMusic(false); break;
      case St.TITLE: this.host?.exitToMenu?.(); break;
      default: this.toTitle();
    }
  }
  onAppPause() { if (this.state === St.PLAY) { this.state = St.PAUSE; this.audio.pauseMusic(true); } }
  release() { this.saveHi(); this.audio.release(); }

  // ------------------------------------------------------------------ drawing
  render() {
    const g = this.gfx; g.camX = this.camX;
    switch (this.state) {
      case St.TITLE:
        g.clear(); g.image(this.titleKey, 0, 0);
        g.draw('ms_stand_n', 40, 208, { screen: true });
        g.draw('cursor', 72, 144, { screen: true }); g.text('1 PLAYER GAME', 88, 144);
        g.text('TOP- ' + pad0(this.hi, 6), 96, 184);
        if ((this.frame >> 4) % 2 === 1) g.text('TAP TO START', 80, 200);
        this.hud(false);
        break;
      case St.INTRO:
        g.clear(0x000000); this.hud(false);
        g.text('WORLD 1-1', 88, 80);
        g.draw('ms_stand_n', 104, 128, { screen: true });
        g.draw('font_x', 120, 116, { screen: true }); g.text(String(this.lives).padStart(2, ' '), 136, 116);
        break;
      case St.GAMEOVER: g.clear(0x000000); this.hud(false); g.text('GAME OVER', 88, 128); break;
      case St.END:
        g.clear(0x000000); this.hud(true);
        g.text('COURSE CLEAR', 80, 80);
        g.text('THANK YOU MARIO!', 64, 104);
        g.text('SCORE ' + pad0(this.score, 6), 72, 136);
        g.text('TOP   ' + pad0(this.hi, 6), 72, 152);
        if (this.stT > 90 && (this.frame >> 4) % 2 === 1) g.text('TAP TO CONTINUE', 68, 200);
        break;
      default: this.drawLevel();
    }
  }

  drawLevel() {
    const g = this.gfx, a = this.area;
    g.clear(a.sky); g.stage(a.key);
    for (const it of this.items) it.draw(g);
    this.drawTiles();
    for (const b of this.bumps) b.draw(g, a);
    // flag on the pole
    if (a.id === 0) {
      const fy = this.state === St.FLAG || this.state === St.CLEAR || this.state === St.END ? this.flagY : 48;
      g.draw('flag', this.poleX - 16, fy);
    }
    for (const e of this.enemies) e.draw(g);
    for (const c of this.coinPops) c.draw(g);
    for (const f of this.fragments) f.draw(g);
    for (const f of this.fireballs) f.draw(g);
    this.drawPlayer();
    for (const s of this.scores) s.draw(g);
    if (this.fwT >= 0) g.draw(`boom_${min(idiv(this.fwT, 4), 2)}`, this.fwX, this.fwY);
    this.hud(true);
    if (this.state === St.PAUSE) g.text('PAUSE', 108, 120);
  }

  drawTiles() {
    const g = this.gfx, a = this.area;
    const c0 = Math.trunc(this.camX / 16), c1 = c0 + 17;
    const qf = QF[idiv(this.frame, 8) % 6];
    for (let c = c0; c <= c1; c++) {
      for (let r = 0; r < 13; r++) {
        const id = a.tile(c, r);
        let name = null;
        switch (id) {
          case Mt.BRICK: case Mt.BRICK_STAR: case Mt.BRICK_COINS: name = a.id === 1 ? 'bbrick' : 'brick'; break;
          case Mt.BRICK_WALL: name = 'bbrick'; break;
          case Mt.Q_COIN: case Mt.Q_POWER: name = `qblock_${qf}`; break;
          case Mt.USED: name = 'used'; break;
          case Mt.COIN: name = `coin_${qf}`; break;
        }
        if (name == null) continue;
        if (this.bumps.some((b) => b.c === c && b.r === r)) continue;
        g.draw(name, c * 16, a.tileTop(r));
      }
    }
  }

  drawPlayer() {
    const g = this.gfx, p = this.player;
    switch (this.state) {
      case St.POWER: {
        // flicker between the old and new forms like the original
        const big = p.big;
        const seq = idiv(this.stT, 4) % 2 === 0;
        let name;
        if (this.powerKind === 1) name = seq ? 'ms_stand_n' : (idiv(this.stT, 8) % 2 === 0 ? 'mb_grow_n' : 'mb_stand_n');
        else if (this.powerKind === 2) name = seq ? 'mb_stand_n' : 'ms_stand_n';
        else name = seq ? 'mb_stand_n' : 'mb_stand_f';
        if (!big && this.powerKind === 1) return;
        g.draw(name, p.x, p.y, { flip: p.facing < 0 });
        break;
      }
      case St.DYING: g.draw('ms_dead_n', p.x, p.y); break;
      case St.PIPE_DOWN:
        this.clipDraw(p.spriteName().replace(/_(walk\d|skid|jump)_/g, '_stand_'), p.x, p.y, { bottom: this.area.tileTop(7) });
        break;
      case St.PIPE_UP:
        this.clipDraw((p.big ? 'mb_stand_' : 'ms_stand_') + (p.fire ? 'f' : 'n'), p.x, p.y, { bottom: this.area.tileTop(9) });
        break;
      case St.PIPE_SIDE: this.clipDraw(p.spriteName(), p.x, p.y, { right: 13 * 16 }); break;
      case St.FLAG:
        g.draw((p.big ? 'mb_climb' : 'ms_climb') + `${p.walkFrame % 2}_` + (p.fire ? 'f' : 'n'), p.x, p.y, { flip: p.facing < 0 });
        break;
      case St.CLEAR: case St.END:
        if (p.x < this.assets.castleDoorX) g.draw((p.big ? 'mb_walk' : 'ms_walk') + `${p.walkFrame}_` + (p.fire ? 'f' : 'n'), p.x, p.y);
        break;
      default: p.draw(g);
    }
  }

  /** Kotlin canvas.clipRect(0, 0, min(W, right - camX), min(H, bottom)) around one sprite. */
  clipDraw(name, x, y, { bottom = 999, right = 9999 } = {}) {
    const g = this.gfx;
    g.setClip(0, 0, min(NES_W, right - this.camX), min(NES_H, bottom));
    g.draw(name, x, y, { flip: this.player.facing < 0 });
    g.clearClip();
  }

  hud(withTime) {
    const g = this.gfx;
    g.text('MARIO', 24, 16); g.text(pad0(this.score, 6), 24, 24);
    g.draw(`hudcoin_${QF[idiv(this.frame, 8) % 6]}`, 88, 24, { screen: true });
    g.draw('font_x', 96, 24, { screen: true }); g.text(pad0(this.coins, 2), 104, 24);
    g.text('WORLD', 144, 16); g.text('1-1', 152, 24);
    g.text('TIME', 200, 16);
    if (withTime) g.text(pad0(this.time, 3), 208, 24);
  }
}

export default SmbGame;
