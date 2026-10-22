// Bullets, effects, pickups, enemies, bridges and the Stage 1 Defense Wall boss.
import { GRAV, overlap } from './world.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const DARK = [0.32, 0.32, 0.36];

// ------------------------------------------------------------------ bullets
export class Bullets {
  constructor(g) { this.g = g; this.list = []; }
  add(b) { b.life = 0; this.list.push(b); }
  update() {
    const g = this.g;
    for (const b of this.list) {
      b.life++;
      if (b.kind === 'F') {
        b.cx += b.vx; b.cy += b.vy; b.t += 0.32;
        const px = -b.vy, py = b.vx, l = Math.hypot(px, py) || 1;
        const r = Math.sin(b.t) * 9 * b.spin;
        b.x = b.cx + (px / l) * r + (b.vx / (Math.hypot(b.vx, b.vy) || 1)) * Math.cos(b.t) * 4; b.y = b.cy + (py / l) * r;
      } else {
        if (b.grav) b.vy += b.grav;
        b.x += b.vx; b.y += b.vy;
      }
      const sx = b.x - g.camX;
      if (sx < -16 || sx > 272 || b.y < -16 || b.y > 250) b.dead = true;
      if (b.grav && b.y >= b.floorY) { b.dead = true; g.fx.spawn('exp_s', b.x, b.y - 4); }
    }
    this.list = this.list.filter((b) => !b.dead);
  }
  draw(batch) {
    for (const b of this.list) {
      if (b.owner === 'e') { batch.draw('ebullet', b.x, b.y, 5); continue; }
      switch (b.kind) {
        case 'S': batch.draw(`bullet_s_${Math.min(2, (b.life / 10) | 0)}`, b.x, b.y, 5); break;
        case 'L': batch.draw('laser', b.x, b.y, 5, { flip: b.vx < 0 }); break;
        case 'F': batch.draw('bullet_f', b.x, b.y, 5); break;
        default: batch.draw('bullet', b.x, b.y, 5);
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
  spawn(type, x, y, delay = 0) { this.list.push({ type, x, y, t: -delay }); }
  update() { for (const e of this.list) e.t++; this.list = this.list.filter((e) => e.t < FX[e.type].frames.length * FX[e.type].dur); }
  draw(batch) {
    for (const e of this.list) {
      if (e.t < 0) continue;
      const d = FX[e.type]; batch.draw(d.frames[Math.floor(e.t / d.dur)], e.x, e.y, 6);
    }
  }
}

// ------------------------------------------------------------------ base enemy
class Enemy {
  constructor(g) { this.g = g; this.alive = true; this.remove = false; this.t = 0; this.score = 100; }
  hitbox() { return null; }
  /** returns true if the bullet was consumed */
  hit(dmg) { this.hp -= dmg; if (this.hp <= 0) { this.kill(); } else this.g.audio.sfx('hit'); return true; }
  kill() { this.alive = false; this.g.addScore(this.score); }
  onScreen(m = 0) { const sx = this.x - this.g.camX; return sx > -m && sx < 256 + m; }
  aimAt(fromX, fromY, speed) {
    const p = this.g.player; const dx = p.x - fromX, dy = p.y - 18 - fromY; const l = Math.hypot(dx, dy) || 1;
    return { vx: (dx / l) * speed, vy: (dy / l) * speed };
  }
  shoot(x, y, speed = 1.6) {
    const v = this.aimAt(x, y, speed); this.g.bullets.add({ owner: 'e', x, y, ...v }); this.g.audio.sfx('enemyshot');
  }
}

// ------------------------------------------------------------------ running soldier
export class Soldier extends Enemy {
  constructor(g, x, y, dir) {
    super(g); this.x = x; this.y = y; this.dir = dir; this.hp = 1; this.state = 'run'; this.vy = 0;
    this.willShoot = Math.random() < 0.25; this.shot = false;
  }
  hitbox() { return this.alive ? { x: this.x - 5, y: this.y - 30, w: 10, h: 30 } : null; }
  kill() { super.kill(); this.state = 'die'; this.vy = -2.4; this.t = 0; this.g.audio.sfx('hit'); }
  update() {
    const g = this.g, w = g.world; this.t++;
    if (this.state === 'die') {
      this.vy += GRAV; this.y += this.vy; this.x -= this.dir * 0.4;
      if (this.t === 28) { g.fx.spawn('exp_s', this.x, this.y - 14); g.audio.sfx('explode'); }
      if (this.t > 32) this.remove = true; return;
    }
    if (this.state === 'run') {
      this.x += this.dir * 1.1;
      if (this.willShoot && !this.shot && Math.abs(g.player.x - this.x) < 110 && Math.abs(g.player.y - this.y) < 24 && this.t > 20) {
        this.shot = true; g.bullets.add({ owner: 'e', x: this.x + this.dir * 8, y: this.y - 22, vx: Math.sign(g.player.x - this.x) * 1.8, vy: 0 }); g.audio.sfx('enemyshot');
      }
      if (!w.onFloor(this.x + this.dir * 3, this.y)) {
        this.state = 'air';
        this.vy = Math.random() < 0.55 ? -2.6 : 0;
      }
    } else if (this.state === 'air') {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, 4); this.y += this.vy; this.x += this.dir * 1.1;
      if (this.vy > 0) { const f = w.landing(this.x, y0, this.y); if (f !== null) { this.y = f; this.state = 'run'; this.vy = 0; } }
      const water = w.waterAt(this.x);
      if (water !== null && this.y >= water + 8) { g.fx.spawn('splash', this.x, water + 6); g.audio.sfx('splash'); this.remove = true; }
      if (this.y > 260) this.remove = true;
    }
    const sx = this.x - g.camX; if (sx < -40 || sx > 320) this.remove = true;
  }
  draw(b) {
    const flip = this.dir > 0; // art faces left
    if (this.state === 'die') return b.draw('soldier_die', this.x, this.y, 3, { flip });
    if (this.state === 'air') return b.draw('soldier_jump', this.x, this.y, 3, { flip });
    b.draw(`soldier_run_${((this.t / 6) | 0) % 6}`, this.x, this.y, 3, { flip });
  }
}

// ------------------------------------------------------------------ rifleman
export class Sniper extends Enemy {
  constructor(g, x, y, respawning = false) { super(g); this.x = x; this.y = y; this.hp = 1; this.score = 300; this.cd = 70; this.burst = 0; this.respawning = respawning; this.dieT = 0; }
  hitbox() { return this.alive ? { x: this.x - 6, y: this.y - 32, w: 12, h: 32 } : null; }
  kill() { super.kill(); this.dieT = 0; this.vy = -2.4; this.g.audio.sfx('hit'); }
  pose() {
    const p = this.g.player; const dy = (p.y - 16) - (this.y - 20);
    if (dy < -28) return 'up'; if (dy > 28) return 'down'; return 'fwd';
  }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) {
      this.dieT++; this.vy += GRAV; this.y += this.vy;
      if (this.dieT === 26) { g.fx.spawn('exp_s', this.x, this.y - 14); g.audio.sfx('explode'); }
      if (this.dieT > 30) this.remove = true; return;
    }
    if (!this.onScreen(-8)) return;
    this.face = g.player.x < this.x ? -1 : 1;
    if (--this.cd <= 0) { this.burst = 2; this.cd = 110; }
    if (this.burst > 0 && this.cd % 12 === 0) {
      this.burst--;
      const pose = this.pose(); const mx = this.x + this.face * 12; const my = pose === 'up' ? this.y - 44 : pose === 'down' ? this.y - 14 : this.y - 24;
      this.shoot(mx, my, 1.5);
    }
  }
  draw(b) {
    const flip = (this.face || -1) > 0;
    if (!this.alive) return b.draw('soldier_die', this.x, this.y, 3, { flip, tint: [1, 0.7, 0.7] });
    b.draw('sniper_' + this.pose(), this.x, this.y, 3, { flip });
  }
}

// ------------------------------------------------------------------ rotating wall gun (12 directions)
export class Gun extends Enemy {
  constructor(g, x, y) { super(g); this.x = x; this.y = y; this.hp = 8; this.score = 500; this.state = 'closed'; this.ang = 180; this.cd = 60; }
  get cx() { return this.x + 16; } get cy() { return this.y + 16; }
  hitbox() { return this.alive && this.state === 'active' ? { x: this.x + 4, y: this.y + 4, w: 24, h: 24 } : null; }
  shield() { return this.alive && this.state !== 'active' ? { x: this.x + 4, y: this.y + 4, w: 24, h: 24 } : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.cx, this.cy); this.g.audio.sfx('big'); this.g.shake(4); }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) return;
    const sx = this.x - g.camX;
    if (this.state === 'closed' && sx < 200 && sx > -16) { this.state = 'opening'; this.t = 0; }
    if (this.state === 'opening' && this.t > 18) this.state = 'active';
    if (this.state !== 'active') return;
    const p = g.player; const a = (Math.atan2(-(p.y - 16 - this.cy), p.x - this.cx) * 180 / Math.PI + 360) % 360;
    const target = Math.round(a / 30) * 30 % 360;
    if (this.t % 10 === 0 && target !== this.ang) {
      const diff = ((target - this.ang + 540) % 360) - 180;
      this.ang = (this.ang + (diff > 0 ? 30 : -30) + 360) % 360;
    }
    if (--this.cd <= 0 && target === this.ang && sx > -8 && sx < 248) {
      this.cd = 80;
      const r = this.ang * Math.PI / 180;
      g.bullets.add({ owner: 'e', x: this.cx + Math.cos(r) * 14, y: this.cy - Math.sin(r) * 14, vx: Math.cos(r) * 1.6, vy: -Math.sin(r) * 1.6 });
      g.audio.sfx('enemyshot');
    }
  }
  draw(b) {
    if (!this.alive) return b.draw('gun_closed', this.x, this.y, 1, { tint: DARK });
    const name = this.state === 'closed' ? 'gun_closed' : this.state === 'opening' ? (this.t < 9 ? 'gun_open1' : 'gun_180') : `gun_${this.ang}`;
    b.draw(name, this.x, this.y, 1);
  }
}

// ------------------------------------------------------------------ cannon that rises out of the cliff
export class RockCannon extends Enemy {
  constructor(g, x, y) { super(g); this.x = x; this.y = y; this.hp = 10; this.score = 500; this.state = 'hidden'; this.cd = 50; }
  hitbox() { return this.alive && this.state === 'active' ? { x: this.x + 2, y: this.y + 6, w: 28, h: 22 } : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.x + 16, this.y + 16); this.g.audio.sfx('big'); this.g.shake(4); this.t = 0; }
  update() {
    const g = this.g; this.t++;
    if (!this.alive) return;
    const sx = this.x - g.camX;
    if (this.state === 'hidden' && sx < 210 && sx > 0) { this.state = 'rising'; this.t = 0; }
    if (this.state === 'rising' && this.t > 18) this.state = 'active';
    if (this.state === 'active' && --this.cd <= 0 && sx > 0 && sx < 250) {
      this.cd = 70;
      g.bullets.add({ owner: 'e', x: this.x + 2, y: this.y + 15, vx: g.player.x < this.x ? -1.8 : 1.8, vy: 0 }); g.audio.sfx('enemyshot');
    }
  }
  draw(b) {
    const n = this.g.rockFrames;
    if (!this.alive) { const k = Math.min(n - 1, 6 + ((this.t / 8) | 0)); return b.draw(`rock_${k}`, this.x, this.y, 1, { tint: this.t > 24 ? DARK : null }); }
    if (this.state === 'hidden') return b.draw('rock_0', this.x, this.y, 1);
    if (this.state === 'rising') return b.draw(`rock_${1 + Math.min(1, (this.t / 9) | 0)}`, this.x, this.y, 1);
    const p = this.g.player; const up = p.y - 20 < this.y - 10;
    b.draw(up ? 'rock_4' : 'rock_3', this.x, this.y, 1);
  }
}

// ------------------------------------------------------------------ pillbox weapon sensor
export class Pillbox extends Enemy {
  constructor(g, x, y, drop) { super(g); this.x = x; this.y = y; this.drop = drop; this.hp = 6; this.score = 500; this.t = Math.floor(Math.random() * 80); }
  phase() { const c = this.t % 240; return c < 100 ? 0 : c < 110 ? 1 : c < 230 ? 2 : 1; }
  hitbox() { return this.alive && this.phase() === 2 ? { x: this.x + 4, y: this.y + 4, w: 24, h: 24 } : null; }
  shield() { return this.alive && this.phase() !== 2 ? { x: this.x + 4, y: this.y + 4, w: 24, h: 24 } : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_b', this.x + 16, this.y + 16); this.g.audio.sfx('big'); this.g.spawnFalcon(this.x + 16, this.y + 20, this.drop); }
  update() { if (this.alive && this.onScreen(16)) this.t++; }
  draw(b) {
    if (!this.alive) return b.draw('pill_0', this.x, this.y, 1, { tint: DARK });
    b.draw(`pill_${this.phase()}`, this.x, this.y, 1);
  }
}

// ------------------------------------------------------------------ flying weapon capsule
export class Capsule extends Enemy {
  constructor(g, x, y, drop) { super(g); this.x = x; this.baseY = y; this.y = y; this.drop = drop; this.hp = 1; this.score = 300; }
  hitbox() { return this.alive ? { x: this.x - 11, y: this.y - 14, w: 22, h: 14 } : null; }
  kill() { super.kill(); this.g.fx.spawn('exp_s', this.x, this.y - 8); this.g.audio.sfx('explode'); this.g.spawnFalcon(this.x, this.y, this.drop); this.remove = true; }
  update() { this.t++; this.x += 1.5; this.y = this.baseY + Math.sin(this.t * 0.055) * 26; if (this.x - this.g.camX > 280) this.remove = true; }
  draw(b) { b.draw('capsule', this.x, this.y, 3); }
}

// ------------------------------------------------------------------ falcon pickup
export class Falcon {
  constructor(g, x, y, letter) { this.g = g; this.x = x; this.y = y; this.letter = letter; this.vy = -3.2; this.vx = 0.5; this.state = 'air'; this.remove = false; }
  update() {
    const g = this.g, w = g.world;
    if (this.state === 'air') {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, 3); this.y += this.vy; this.x += this.vx;
      if (this.vy > 0) { const f = w.landing(this.x, y0, this.y); if (f !== null) { this.y = f; this.state = 'rest'; } }
      const water = w.waterAt(this.x); if (water !== null && this.y > water + 4) { g.fx.spawn('splash', this.x, water + 6); this.remove = true; }
      if (this.y > 260) this.remove = true;
    } else if (!w.onFloor(this.x, this.y)) { this.state = 'air'; this.vy = 0; }
    if (this.x - g.camX < -24) this.remove = true;
    const hb = g.player.hitbox;
    if (hb && overlap(hb, { x: this.x - 10, y: this.y - 14, w: 20, h: 14 })) {
      g.player.giveWeapon(this.letter); g.audio.sfx('pickup'); g.addScore(1000); this.remove = true;
    }
  }
  draw(b) { b.draw('falcon_' + this.letter, this.x, this.y, 3.5); }
}

// ------------------------------------------------------------------ exploding bridges
export class Bridge {
  constructor(g, def) { this.g = g; Object.assign(this, def); this.trigger = -1; this.gone = 0; }
  update() {
    const g = this.g;
    if (this.trigger < 0) {
      // the bridge starts blowing up as soon as Bill reaches it (anyone standing near it)
      if (g.player.x >= this.x - 6 && Math.abs(g.player.y - this.y) < 40) this.trigger = 0;
      return;
    }
    this.trigger++;
    while (this.gone < this.segs && this.trigger >= this.gone * 30 + 10) {
      const sx = this.x + this.gone * this.segW;
      g.world.removeFloor(sx, sx + this.segW, this.y);
      g.fx.spawn('exp_b', sx + 16, this.y - 2); g.fx.spawn('exp_s', sx + 6, this.y + 10, 4); g.fx.spawn('exp_s', sx + 26, this.y + 4, 8);
      g.audio.sfx('big'); g.shake(3);
      this.gone++;
    }
  }
  draw(b) { for (let i = 0; i < this.gone; i++) b.draw(`bridge_gone_${i}`, this.x + i * this.segW, this.y, 0.5); }
}

// ------------------------------------------------------------------ Stage 1 boss: the Defense Wall
export class Boss {
  constructor(g, def) {
    this.g = g; this.def = def; this.alive = true; this.active = false; this.dying = 0; this.t = 0;
    this.coreHp = 48; this.coreFlash = 0;
    this.cannons = def.cannons.map((c) => ({ ...c, hp: 14, alive: true, cd: 60 + Math.random() * 60 }));
    this.sniper = null; this.sniperCd = 0;
  }
  get destroyedCannons() { return this.cannons.filter((c) => !c.alive).length; }
  targets() {
    const out = [];
    if (!this.alive || !this.active) return out;
    out.push({ box: { ...this.def.core }, hit: (d) => this.hitCore(d) });
    for (const c of this.cannons) if (c.alive) out.push({ box: { x: c.x - 4, y: c.y - 8, w: 18, h: 14 }, hit: (d) => this.hitCannon(c, d) });
    return out;
  }
  hitCore(d) {
    this.coreHp -= d; this.coreFlash = 4; this.g.audio.sfx('hit');
    if (this.coreHp <= 0) this.destroy();
  }
  hitCannon(c, d) {
    c.hp -= d; this.g.audio.sfx('hit');
    if (c.hp <= 0) { c.alive = false; this.g.fx.spawn('exp_b', c.x + 4, c.y); this.g.audio.sfx('big'); this.g.addScore(1000); this.g.shake(3); }
  }
  destroy() {
    const g = this.g; this.alive = false; this.dying = 1; g.addScore(10000);
    for (const e of g.enemies) if (e.alive && e.kill) { e.alive = false; e.remove = true; }
    g.bullets.list = g.bullets.list.filter((b) => b.owner === 'p');
    g.onBossDefeated();
  }
  update() {
    const g = this.g; this.t++;
    if (!this.active) { if (g.camX >= g.level.camEnd - 1) this.active = true; else return; }
    if (this.coreFlash > 0) this.coreFlash--;
    if (this.dying) {
      this.dying++;
      if (this.dying < 150 && this.dying % 6 === 0) {
        g.fx.spawn('exp_b', rnd(this.def.x + 8, this.def.x + 120), rnd(40, 210)); g.audio.sfx('big'); g.shake(5);
      }
      return;
    }
    for (const c of this.cannons) {
      if (!c.alive) continue;
      if (--c.cd <= 0) {
        c.cd = rnd(90, 150);
        g.bullets.add({ owner: 'e', x: c.x - 4, y: c.y, vx: -rnd(0.7, 1.9), vy: -rnd(1.0, 2.2), grav: 0.05, floorY: 208 });
        g.audio.sfx('enemyshot');
      }
    }
    // rifleman on top of the wall keeps coming back
    if (!this.sniper || this.sniper.remove) {
      if (--this.sniperCd <= 0) { this.sniper = new Sniper(g, this.def.sniper.x, this.def.sniper.y, true); g.enemies.push(this.sniper); this.sniperCd = 240; }
    }
  }
  draw(b) {
    if (this.dying > 50) b.draw('boss_dead', this.def.x, 0, 0.6);
    else b.draw(`bosscannon_${Math.min(2, this.destroyedCannons)}`, this.def.x, this.def.cannonY, 0.6);
    if (this.alive && this.coreFlash > 0) {
      const c = this.def.core; b.draw('exp_s_0', c.x + c.w / 2 + rnd(-6, 6), c.y + c.h / 2 + rnd(-8, 8), 6);
    }
  }
}
