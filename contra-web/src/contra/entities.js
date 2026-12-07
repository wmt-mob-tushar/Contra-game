// Bullets, effects, enemies, pickups, bridges and the Stage 1 boss (port of Entities.kt).
import { Tint } from '../core/gfx.js';
import { Box } from './level.js';
import { GRAV } from './world.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (n) => Math.floor(Math.random() * n);
const hyp1 = (a, b) => { const l = Math.hypot(a, b); return l === 0 ? 1 : l; };
/** In-place `removeAll { pred }`. */
export function removeWhere(arr, pred) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) { const e = arr[i]; if (!pred(e)) arr[w++] = e; }
  arr.length = w;
}

// ------------------------------------------------------------------ bullets
export class Bullet {
  /** owner 'p'|'e', kind 'N'|'M'|'S'|'L'|'F'; opts {dmg=1, pierce=false, grav=0, floorY=999} */
  constructor(owner, kind, x, y, vx, vy, dmg = 1, { pierce = false, grav = 0, floorY = 999 } = {}) {
    this.owner = owner; this.kind = kind; this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.dmg = dmg; this.pierce = pierce; this.grav = grav; this.floorY = floorY;
    this.life = 0; this.dead = false;
    this.cx = 0; this.cy = 0; this.t = 0; this.spin = 1;
    this.hitSet = null;
  }
}

export class Bullets {
  constructor(g) { this.g = g; this.list = []; }
  add(b) { this.list.push(b); }
  update() {
    const g = this.g;
    for (const b of this.list) {
      b.life++;
      if (b.kind === 'F') {
        b.cx += b.vx; b.cy += b.vy; b.t += 0.32;
        const px = -b.vy, py = b.vx, l = hyp1(px, py);
        const r = Math.sin(b.t) * 9 * b.spin;
        const sp = hyp1(b.vx, b.vy);
        b.x = b.cx + px / l * r + b.vx / sp * Math.cos(b.t) * 4; b.y = b.cy + py / l * r;
      } else {
        if (b.grav !== 0) b.vy += b.grav;
        b.x += b.vx; b.y += b.vy;
      }
      const sx = b.x - g.camX;
      if (sx < -16 || sx > 272 || b.y < -16 || b.y > 250) b.dead = true;
      if (b.grav !== 0 && b.y >= b.floorY) { b.dead = true; g.fx.spawn('exp_s', b.x, b.y - 4); }
    }
    removeWhere(this.list, (b) => b.dead);
  }
  draw(gfx) {
    for (const b of this.list) {
      if (b.owner === 'e') { gfx.draw('ebullet', b.x, b.y); continue; }
      switch (b.kind) {
        case 'S': gfx.draw(`bullet_s_${Math.min(2, Math.floor(b.life / 10))}`, b.x, b.y); break;
        case 'L': gfx.draw('laser', b.x, b.y, { flip: b.vx < 0 }); break;
        case 'F': gfx.draw('bullet_f', b.x, b.y); break;
        default: gfx.draw('bullet', b.x, b.y);
      }
    }
  }
}

// ------------------------------------------------------------------ effects
const FX = {
  exp_s: { frames: ['exp_s_0', 'exp_s_1', 'exp_s_2'], dur: 5 },
  exp_b: { frames: ['exp_b_0', 'exp_b_1', 'exp_b_2'], dur: 6 },
  splash: { frames: ['splash', 'splash'], dur: 8 },
  spark: { frames: ['exp_s_0'], dur: 4 },
};
export class Effects {
  constructor() { this.list = []; }
  spawn(type, x, y, delay = 0) { this.list.push({ def: FX[type], x, y, t: -delay }); }
  update() { for (const e of this.list) e.t++; removeWhere(this.list, (e) => e.t >= e.def.frames.length * e.def.dur); }
  draw(gfx) { for (const e of this.list) if (e.t >= 0) gfx.draw(e.def.frames[Math.floor(e.t / e.def.dur)], e.x, e.y); }
}

// ------------------------------------------------------------------ enemies
export class Enemy {
  constructor(g) {
    this.g = g; this.x = 0; this.y = 0;
    this.alive = true; this.remove = false; this.t = 0;
    this.hp = 1; this.score = 100;
  }
  hitbox() { return null; }
  shield() { return null; }
  hit(dmg) { this.hp -= dmg; if (this.hp <= 0) this.kill(); else this.g.audio.sfx('hit'); }
  kill() { this.alive = false; this.g.addScore(this.score); }
  update() {}
  draw(_gfx) {}
  onScreen(m = 0) { const sx = this.x - this.g.camX; return sx > -m && sx < 256 + m; }
  shoot(fx, fy, speed = 1.6) {
    const p = this.g.player; const dx = p.x - fx, dy = p.y - 18 - fy, l = hyp1(dx, dy);
    this.g.bullets.add(new Bullet('e', 'N', fx, fy, dx / l * speed, dy / l * speed)); this.g.audio.sfx('enemyshot');
  }
}

export class Soldier extends Enemy {
  constructor(g, sx, sy, dir) {
    super(g); this.dir = dir;
    this.state = 'run'; this.vy = 0;
    this.willShoot = Math.random() < 0.25; this.shot = false;
    this.x = sx; this.y = sy;
  }
  hitbox() { return this.alive ? new Box(this.x - 5, this.y - 30, 10, 30) : null; }
  kill() { super.kill(); this.state = 'die'; this.vy = -2.4; this.t = 0; this.g.audio.sfx('hit'); }
  update() {
    const g = this.g, w = g.world, dir = this.dir; this.t++;
    if (this.state === 'die') {
      this.vy += GRAV; this.y += this.vy; this.x -= dir * 0.4;
      if (this.t === 28) { g.fx.spawn('exp_s', this.x, this.y - 14); g.audio.sfx('explode'); }
      if (this.t > 32) this.remove = true;
      return;
    }
    if (this.state === 'run') {
      this.x += dir * 1.1;
      const p = g.player;
      if (this.willShoot && !this.shot && Math.abs(p.x - this.x) < 110 && Math.abs(p.y - this.y) < 24 && this.t > 20) {
        this.shot = true;
        g.bullets.add(new Bullet('e', 'N', this.x + dir * 8, this.y - 22, Math.sign(p.x - this.x) * 1.8, 0)); g.audio.sfx('enemyshot');
      }
      if (!w.onFloor(this.x + dir * 3, this.y)) { this.state = 'air'; this.vy = Math.random() < 0.55 ? -2.6 : 0; }
    } else {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, 4); this.y += this.vy; this.x += dir * 1.1;
      if (this.vy > 0) { const f = w.landing(this.x, y0, this.y); if (f !== null) { this.y = f; this.state = 'run'; this.vy = 0; } }
      const water = w.waterAt(this.x);
      if (water != null && this.y >= water + 8) { g.fx.spawn('splash', this.x, water + 6); g.audio.sfx('splash'); this.remove = true; }
      if (this.y > 260) this.remove = true;
    }
    const sx = this.x - g.camX; if (sx < -40 || sx > 320) this.remove = true;
  }
  draw(gfx) {
    const flip = this.dir > 0; // art faces left
    switch (this.state) {
      case 'die': gfx.draw('soldier_die', this.x, this.y, { flip }); break;
      case 'air': gfx.draw('soldier_jump', this.x, this.y, { flip }); break;
      default: gfx.draw(`soldier_run_${Math.floor(this.t / 6) % 6}`, this.x, this.y, { flip });
    }
  }
}

export class Sniper extends Enemy {
  constructor(g, sx, sy) {
    super(g);
    this.cd = 70; this.burst = 0; this.dieT = 0; this.vy = 0; this.face = -1;
    this.x = sx; this.y = sy; this.score = 300;
  }
  hitbox() { return this.alive ? new Box(this.x - 6, this.y - 32, 12, 32) : null; }
  kill() { super.kill(); this.dieT = 0; this.vy = -2.4; this.g.audio.sfx('hit'); }
  pose() { const dy = (this.g.player.y - 16) - (this.y - 20); return dy < -28 ? 'up' : dy > 28 ? 'down' : 'fwd'; }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) {
      this.dieT++; this.vy += GRAV; this.y += this.vy;
      if (this.dieT === 26) { g.fx.spawn('exp_s', this.x, this.y - 14); g.audio.sfx('explode'); }
      if (this.dieT > 30) this.remove = true;
      return;
    }
    if (!this.onScreen(-8)) return;
    this.face = g.player.x < this.x ? -1 : 1;
    if (--this.cd <= 0) { this.burst = 2; this.cd = 110; }
    if (this.burst > 0 && this.cd % 12 === 0) {
      this.burst--;
      const p = this.pose(); const my = p === 'up' ? this.y - 44 : p === 'down' ? this.y - 14 : this.y - 24;
      this.shoot(this.x + this.face * 12, my, 1.5);
    }
  }
  draw(gfx) {
    const flip = this.face > 0;
    if (!this.alive) gfx.draw('soldier_die', this.x, this.y, { flip, tint: Tint.PINK });
    else gfx.draw('sniper_' + this.pose(), this.x, this.y, { flip });
  }
}

/** Rotating wall gun with 12 directions. */
export class Gun extends Enemy {
  constructor(g, sx, sy) {
    super(g);
    this.state = 'closed'; this.ang = 180; this.cd = 60;
    this.x = sx; this.y = sy; this.hp = 8; this.score = 500;
  }
  get cx() { return this.x + 16; }
  get cy() { return this.y + 16; }
  hitbox() { return this.alive && this.state === 'active' ? new Box(this.x + 4, this.y + 4, 24, 24) : null; }
  shield() { return this.alive && this.state !== 'active' ? new Box(this.x + 4, this.y + 4, 24, 24) : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.cx, this.cy); this.g.audio.sfx('big'); this.g.shake(4); }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) return;
    const sx = this.x - g.camX;
    if (this.state === 'closed' && sx < 200 && sx > -16) { this.state = 'opening'; this.t = 0; }
    if (this.state === 'opening' && this.t > 18) this.state = 'active';
    if (this.state !== 'active') return;
    const p = g.player;
    const a = (Math.atan2(-(p.y - 16 - this.cy), p.x - this.cx) * 180 / Math.PI + 360) % 360;
    const target = (Math.round(a / 30) * 30) % 360;
    if (this.t % 10 === 0 && target !== this.ang) {
      const diff = ((target - this.ang + 540) % 360) - 180;
      this.ang = (this.ang + (diff > 0 ? 30 : -30) + 360) % 360;
    }
    if (--this.cd <= 0 && target === this.ang && sx > -8 && sx < 248) {
      this.cd = 80;
      const r = this.ang * Math.PI / 180;
      g.bullets.add(new Bullet('e', 'N', this.cx + Math.cos(r) * 14, this.cy - Math.sin(r) * 14, Math.cos(r) * 1.6, -Math.sin(r) * 1.6));
      g.audio.sfx('enemyshot');
    }
  }
  draw(gfx) {
    if (!this.alive) { gfx.draw('gun_closed', this.x, this.y, { tint: Tint.DARK }); return; }
    const name = this.state === 'closed' ? 'gun_closed' : this.state === 'opening' ? (this.t < 9 ? 'gun_open1' : 'gun_180') : `gun_${this.ang}`;
    gfx.draw(name, this.x, this.y);
  }
}

/** Cannon that rises out of the cliff. */
export class RockCannon extends Enemy {
  constructor(g, sx, sy) {
    super(g);
    this.state = 'hidden'; this.cd = 50;
    this.x = sx; this.y = sy; this.hp = 10; this.score = 500;
  }
  hitbox() { return this.alive && this.state === 'active' ? new Box(this.x + 2, this.y + 6, 28, 22) : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.x + 16, this.y + 16); this.g.audio.sfx('big'); this.g.shake(4); this.t = 0; }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) return;
    const sx = this.x - g.camX;
    if (this.state === 'hidden' && sx < 210 && sx > 0) { this.state = 'rising'; this.t = 0; }
    if (this.state === 'rising' && this.t > 18) this.state = 'active';
    if (this.state === 'active' && --this.cd <= 0 && sx > 0 && sx < 250) {
      this.cd = 70;
      g.bullets.add(new Bullet('e', 'N', this.x + 2, this.y + 15, g.player.x < this.x ? -1.8 : 1.8, 0)); g.audio.sfx('enemyshot');
    }
  }
  draw(gfx) {
    const n = this.g.assets.rockFrames;
    if (!this.alive) {
      const k = Math.min(n - 1, 6 + Math.floor(this.t / 8));
      gfx.draw(`rock_${k}`, this.x, this.y, { tint: this.t > 24 ? Tint.DARK : null }); return;
    }
    switch (this.state) {
      case 'hidden': gfx.draw('rock_0', this.x, this.y); break;
      case 'rising': gfx.draw(`rock_${1 + Math.min(1, Math.floor(this.t / 9))}`, this.x, this.y); break;
      default: gfx.draw(this.g.player.y - 20 < this.y - 10 ? 'rock_4' : 'rock_3', this.x, this.y);
    }
  }
}

/** Pillbox sensor: opens and closes; only vulnerable while open; drops a falcon. */
export class Pillbox extends Enemy {
  constructor(g, sx, sy, drop) {
    super(g); this.drop = drop;
    this.x = sx; this.y = sy; this.hp = 6; this.score = 500; this.t = rndInt(80);
  }
  phase() { const c = this.t % 240; return c < 100 ? 0 : c < 110 ? 1 : c < 230 ? 2 : 1; }
  hitbox() { return this.alive && this.phase() === 2 ? new Box(this.x + 4, this.y + 4, 24, 24) : null; }
  shield() { return this.alive && this.phase() !== 2 ? new Box(this.x + 4, this.y + 4, 24, 24) : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.x + 16, this.y + 16); this.g.audio.sfx('big'); this.g.spawnFalcon(this.x + 16, this.y + 20, this.drop); }
  update() { if (this.alive && this.onScreen(16)) this.t++; }
  draw(gfx) { if (!this.alive) gfx.draw('pill_0', this.x, this.y, { tint: Tint.DARK }); else gfx.draw(`pill_${this.phase()}`, this.x, this.y); }
}

/** Flying weapon capsule. */
export class Capsule extends Enemy {
  constructor(g, sx, baseY, drop) {
    super(g); this.baseY = baseY; this.drop = drop;
    this.x = sx; this.y = baseY; this.score = 300;
  }
  hitbox() { return this.alive ? new Box(this.x - 11, this.y - 14, 22, 14) : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_s', this.x, this.y - 8); this.g.audio.sfx('explode'); this.g.spawnFalcon(this.x, this.y, this.drop); this.remove = true; }
  update() { this.t++; this.x += 1.5; this.y = this.baseY + Math.sin(this.t * 0.055) * 26; if (this.x - this.g.camX > 280) this.remove = true; }
  draw(gfx) { gfx.draw('capsule', this.x, this.y); }
}

// ------------------------------------------------------------------ falcon pickup
export class Falcon {
  constructor(g, x, y, letter) {
    this.g = g; this.x = x; this.y = y; this.letter = letter;
    this.vy = -3.2; this.vx = 0.5; this.resting = false; this.remove = false;
  }
  update() {
    const g = this.g, w = g.world;
    if (!this.resting) {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, 3); this.y += this.vy; this.x += this.vx;
      if (this.vy > 0) { const f = w.landing(this.x, y0, this.y); if (f !== null) { this.y = f; this.resting = true; } }
      const water = w.waterAt(this.x); if (water != null && this.y > water + 4) { g.fx.spawn('splash', this.x, water + 6); this.remove = true; }
      if (this.y > 260) this.remove = true;
    } else if (!w.onFloor(this.x, this.y)) { this.resting = false; this.vy = 0; }
    if (this.x - g.camX < -24) this.remove = true;
    const hb = g.player.hitbox();
    if (hb != null && hb.overlaps(new Box(this.x - 10, this.y - 14, 20, 14))) {
      g.player.giveWeapon(this.letter); g.audio.sfx('pickup'); g.addScore(1000); g.haptic(30); this.remove = true;
    }
  }
  draw(gfx) { gfx.draw(`falcon_${this.letter}`, this.x, this.y); }
}

// ------------------------------------------------------------------ exploding bridges
export class Bridge {
  constructor(g, d) { this.g = g; this.d = d; this.trigger = -1; this.gone = 0; }
  update() {
    const g = this.g, d = this.d;
    if (this.trigger < 0) {
      if (g.player.x >= d.x - 6 && Math.abs(g.player.y - d.y) < 40) this.trigger = 0;
      return;
    }
    this.trigger++;
    while (this.gone < d.segs && this.trigger >= this.gone * 30 + 10) {
      const sx = d.x + this.gone * d.segW;
      g.world.removeFloor(sx, sx + d.segW, d.y);
      g.fx.spawn('exp_b', sx + 16, d.y - 2); g.fx.spawn('exp_s', sx + 6, d.y + 10, 4); g.fx.spawn('exp_s', sx + 26, d.y + 4, 8);
      g.audio.sfx('big'); g.shake(3);
      this.gone++;
    }
  }
  draw(gfx) { for (let i = 0; i < this.gone; i++) gfx.draw(`bridge_gone_${i}`, this.d.x + i * this.d.segW, this.d.y); }
}

// ------------------------------------------------------------------ Stage 1 boss: the Defense Wall
export class Target {
  constructor(box, key, hit) { this.box = box; this.key = key; this.hit = hit; }
}

export class Boss {
  constructor(g, d) {
    this.g = g; this.d = d;
    this.alive = true; this.active = false; this.dying = 0;
    this.coreHp = 48; this.coreFlash = 0;
    this.cannons = d.cannons.map((c) => ({ x: c.x, y: c.y, hp: 14, alive: true, cd: 60 + Math.random() * 60 }));
    this.sniper = null; this.sniperCd = 0;
  }
  get destroyedCannons() { return this.cannons.filter((c) => !c.alive).length; }

  targets(out) {
    if (!this.alive || !this.active) return;
    out.push(new Target(this.d.core, this, (dmg) => this.hitCore(dmg)));
    for (const c of this.cannons) if (c.alive) out.push(new Target(new Box(c.x - 4, c.y - 8, 18, 14), c, (dmg) => this.hitCannon(c, dmg)));
  }
  hitCore(dmg) { this.coreHp -= dmg; this.coreFlash = 4; this.g.audio.sfx('hit'); if (this.coreHp <= 0) this.destroy(); }
  hitCannon(c, dmg) {
    const g = this.g;
    c.hp -= dmg; g.audio.sfx('hit');
    if (c.hp <= 0 && c.alive) { c.alive = false; g.fx.spawn('exp_b', c.x + 4, c.y); g.audio.sfx('big'); g.addScore(1000); g.shake(3); }
  }
  destroy() {
    const g = this.g;
    this.alive = false; this.dying = 1; g.addScore(10000);
    for (const e of g.enemies) if (e.alive) { e.alive = false; e.remove = true; }
    // new array: Game.collide() may be iterating the old one right now
    g.bullets.list = g.bullets.list.filter((b) => b.owner !== 'e');
    g.onBossDefeated();
  }
  update() {
    const g = this.g, d = this.d;
    if (!this.active) { if (g.camX >= g.level.camEnd - 1) this.active = true; else return; }
    if (this.coreFlash > 0) this.coreFlash--;
    if (this.dying > 0) {
      this.dying++;
      if (this.dying < 150 && this.dying % 6 === 0) { g.fx.spawn('exp_b', rnd(d.x + 8, d.x + 120), rnd(40, 210)); g.audio.sfx('big'); g.shake(5); }
      return;
    }
    for (const c of this.cannons) {
      if (!c.alive) continue;
      c.cd -= 1;
      if (c.cd <= 0) {
        c.cd = rnd(90, 150);
        g.bullets.add(new Bullet('e', 'N', c.x - 4, c.y, -rnd(0.7, 1.9), -rnd(1.0, 2.2), 1, { grav: 0.05, floorY: 208 }));
        g.audio.sfx('enemyshot');
      }
    }
    // the rifleman on top of the wall keeps coming back
    const s = this.sniper;
    if (s == null || s.remove) {
      if (--this.sniperCd <= 0) { const ns = new Sniper(g, d.sniper.x, d.sniper.y); this.sniper = ns; g.enemies.push(ns); this.sniperCd = 240; }
    }
  }
  draw(gfx) {
    const d = this.d;
    if (this.dying > 50) gfx.draw('boss_dead', d.x, 0);
    else gfx.draw(`bosscannon_${Math.min(2, this.destroyedCannons)}`, d.x, d.cannonY);
    if (this.alive && this.coreFlash > 0) gfx.draw('exp_s_0', d.core.x + d.core.w / 2 + rnd(-6, 6), d.core.y + d.core.h / 2 + rnd(-8, 8));
  }
}
