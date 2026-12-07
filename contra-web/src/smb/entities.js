// Port of SmbEntities.kt: enemies, items, coin pops, brick fragments, score pops, bumped blocks, fireballs.
import { Box } from './area.js';

const EGRAV = 0.25;
const EFALL = 4;
const imin = (a, b) => (a < b ? a : b);

/** Shared walker physics for enemies and items: gravity, floors and wall bounce on the block grid. */
export class SmbBody {
  constructor(g, x, y) {
    this.g = g; this.x = x; this.y = y;
    this.vx = 0; this.vy = 0; this.onGround = false;
    this.remove = false;
    this.halfW = 7;
    this.h = 16;
  }

  box() { return new Box(this.x - this.halfW, this.y - this.h, this.halfW * 2, this.h); }

  /** Move with collisions; returns true when a wall was hit. */
  physics(grav = EGRAV) {
    const a = this.g.area;
    let wall = false;
    this.x += this.vx;
    if (this.vx > 0 && (a.solidAt(this.x + this.halfW, this.y - 4) || a.solidAt(this.x + this.halfW, this.y - this.h + 4))) {
      this.x = a.col(this.x + this.halfW) * 16 - this.halfW - 0.01; wall = true;
    } else if (this.vx < 0 && (a.solidAt(this.x - this.halfW, this.y - 4) || a.solidAt(this.x - this.halfW, this.y - this.h + 4))) {
      this.x = (a.col(this.x - this.halfW) + 1) * 16 + this.halfW; wall = true;
    }
    this.vy = imin(this.vy + grav, EFALL); this.y += this.vy;
    this.onGround = false;
    if (this.vy >= 0 && (a.solidAt(this.x - 5, this.y) || a.solidAt(this.x + 5, this.y))) {
      this.y = a.tileTop(a.row(this.y)); this.vy = 0; this.onGround = true;
    } else if (this.vy < 0 && a.solidAt(this.x, this.y - this.h)) {
      this.y = a.tileTop(a.row(this.y - this.h) + 1) + this.h; this.vy = 0;
    }
    if (this.y > 280) this.remove = true;
    return wall;
  }
}

// ------------------------------------------------------------------------- enemies
export class SmbEnemy extends SmbBody {
  constructor(g, x, y) {
    super(g, x, y);
    this.alive = true;
    this.flipped = false;      // knocked out: falls off the screen upside-down
    this.anim = 0;
  }
  update() {}
  draw(_gfx) {}
  /** Fireball / star / shell / bumped block: flip and fall. */
  knockOut(dir) {
    if (!this.alive) return;
    this.alive = false; this.flipped = true; this.vy = -3; this.vx = 0.6 * dir;
  }
  updateFlipped() { this.vy = imin(this.vy + EGRAV, EFALL); this.y += this.vy; this.x += this.vx; if (this.y > 280) this.remove = true; }
  get stompable() { return true; }
  get harmful() { return this.alive; }
}

export class Goomba extends SmbEnemy {
  constructor(g, x, y) { super(g, x, y); this.flatT = 0; this.vx = -0.5; }
  update() {
    this.anim++;
    if (this.flipped) return this.updateFlipped();
    if (!this.alive) { if (++this.flatT > 30) this.remove = true; return; }
    if (this.physics()) this.vx = -this.vx;
  }
  stomp() { this.alive = false; this.flatT = 0; }
  draw(gfx) {
    if (this.flipped) gfx.draw('goomba', this.x, this.y, { vflip: true });
    else if (!this.alive) gfx.draw('goomba_flat', this.x, this.y);
    else gfx.draw('goomba', this.x, this.y, { flip: Math.trunc(this.anim / 8) % 2 === 1 });
  }
}

export class Koopa extends SmbEnemy {
  static S = { WALK: 'WALK', SHELL: 'SHELL', SLIDE: 'SLIDE' };
  constructor(g, x, y) {
    super(g, x, y);
    this.s = Koopa.S.WALK;
    this.shellT = 0;
    this.kickGrace = 0;        // frames in which a just-kicked shell can't hurt Mario
    this.chain = 0;
    this.vx = -0.5;
  }
  get harmful() { return this.alive && (this.s === Koopa.S.WALK || (this.s === Koopa.S.SLIDE && this.kickGrace === 0)); }
  update() {
    const S = Koopa.S, g = this.g;
    this.anim++;
    if (this.kickGrace > 0) this.kickGrace--;
    if (this.flipped) return this.updateFlipped();
    switch (this.s) {
      case S.WALK: if (this.physics()) this.vx = -this.vx; break;
      case S.SHELL:
        this.vx = 0; this.physics();
        if (++this.shellT > 420) { this.s = S.WALK; this.vx = g.player.x < this.x ? -0.5 : 0.5; this.y -= 0; }
        break;
      case S.SLIDE: {
        if (this.physics()) { this.vx = -this.vx; g.audio.sfx('bump'); }
        // the moving shell knocks out every enemy it touches
        for (const e of g.enemies) {
          if (e !== this && e.alive && this.box().overlaps(e.box())) {
            e.knockOut(this.vx > 0 ? 1 : -1); g.audio.sfx('kick');
            g.chainScore(e.x, e.y - 16, this.chain++);
          }
        }
        if (this.x < g.camX - 64 || this.x > g.camX + 320) this.remove = true;
        break;
      }
    }
  }
  toShell() { this.s = Koopa.S.SHELL; this.vx = 0; this.shellT = 0; this.chain = 0; }
  kick(dir) { this.s = Koopa.S.SLIDE; this.vx = 3 * dir; this.kickGrace = 12; this.chain = 0; this.g.audio.sfx('kick'); }
  draw(gfx) {
    const S = Koopa.S;
    if (this.flipped) gfx.draw('shell', this.x, this.y, { vflip: true });
    else if (this.s === S.WALK) gfx.draw(`koopa_${Math.trunc(this.anim / 8) % 2}`, this.x, this.y, { flip: this.vx < 0 });
    else if (this.s === S.SHELL && this.shellT > 300) gfx.draw(Math.trunc(this.anim / 4) % 2 === 0 ? 'shell_wake' : 'shell', this.x, this.y);
    else gfx.draw('shell', this.x, this.y);
  }
}

// ------------------------------------------------------------------------- items
export class SmbItem extends SmbBody {
  static Kind = { MUSHROOM: 'MUSHROOM', FLOWER: 'FLOWER', STAR: 'STAR', ONEUP: 'ONEUP' };
  constructor(g, x, y, kind) {
    super(g, x, y);
    this.kind = kind;
    this.emerge = 32;      // rises out of the block over 32 frames
    this.t = 0;
  }
  update() {
    const K = SmbItem.Kind;
    this.t++;
    if (this.emerge > 0) { this.emerge--; this.y -= 0.5; if (this.emerge === 0 && this.kind !== K.FLOWER) this.vx = 1; return; }
    switch (this.kind) {
      case K.FLOWER: break;
      case K.STAR: if (this.physics(0.2)) this.vx = -this.vx; if (this.onGround) this.vy = -4.2; break;
      default: if (this.physics()) this.vx = -this.vx;
    }
    if (this.x < this.g.camX - 32 || this.x > this.g.camX + 300) this.remove = true;
  }
  get ready() { return this.emerge < 16; }
  hop() { if (this.emerge === 0) { this.vy = -3; this.onGround = false; } }
  draw(gfx) {
    const K = SmbItem.Kind;
    const f = Math.trunc(this.t / 2) % 4;
    let n;
    switch (this.kind) {
      case K.MUSHROOM: n = 'mushroom'; break;
      case K.ONEUP: n = 'oneup'; break;
      case K.FLOWER: n = `flower_${f}`; break;
      default: n = `star_${f}`;
    }
    gfx.draw(n, this.x, this.y);
  }
}

/** Spinning coin that pops out of a block. */
export class CoinPop {
  constructor(g, x, y) { this.g = g; this.x = x; this.y = y; this.vy = -5; this.t = 0; this.y0 = y; this.remove = false; }
  update() {
    this.t++; this.vy += 0.3; this.y += this.vy;
    if (this.vy > 0 && this.y > this.y0 - 20) { this.remove = true; this.g.popScore(this.x, this.y - 8, 200); }
  }
  draw(gfx) { gfx.draw(`coinspin_${Math.trunc(this.t / 2) % 4}`, this.x, this.y); }
}

export class Fragment {
  constructor(x, y, vx, vy) { this.x = x; this.y = y; this.vx = vx; this.vy = vy; this.remove = false; this.t = 0; }
  update() { this.t++; this.vy = imin(this.vy + 0.3, 5); this.x += this.vx; this.y += this.vy; if (this.y > 260) this.remove = true; }
  draw(gfx) { gfx.draw('fragment', this.x, this.y, { flip: Math.trunc(this.t / 4) % 2 === 1 }); }
}

export class ScorePop {
  constructor(x, y, name) { this.x = x; this.y = y; this.name = name; this.remove = false; this.t = 0; }
  update() { if (++this.t > 44) this.remove = true; if (this.t < 32) this.y -= 1; }
  draw(gfx) { gfx.draw(this.name, this.x, this.y); }
}

const BUMP_OFF = [0, -2, -4, -5, -6, -6, -5, -4, -2, -1, 0];

/** A bumped block bouncing up and down (drawn instead of the tile while it moves). */
export class Bump {
  constructor(c, r, sprite) { this.c = c; this.r = r; this.sprite = sprite; this.t = 0; this.remove = false; }
  update() { if (++this.t >= BUMP_OFF.length) this.remove = true; }
  draw(gfx, area) {
    gfx.draw(this.sprite, this.c * 16, area.tileTop(this.r) + BUMP_OFF[imin(this.t, BUMP_OFF.length - 1)]);
  }
}

export class SmbFireball {
  constructor(g, x, y, dir) {
    this.g = g; this.x = x; this.y = y;
    this.vx = 3.75 * dir; this.vy = 2; this.t = 0;
    this.done = false; this.boomT = -1;
    this.remove = false;
  }
  update() {
    this.t++;
    if (this.boomT >= 0) { if (++this.boomT > 11) this.remove = true; return; }
    const a = this.g.area;
    this.x += this.vx;
    if (a.solidAt(this.x, this.y)) { this.explode(); return; }
    this.vy = imin(this.vy + 0.35, 4); this.y += this.vy;
    if (a.solidAt(this.x, this.y + 4)) { this.y = a.tileTop(a.row(this.y + 4)) - 4; this.vy = -2.6; }
    if (this.x < this.g.camX - 8 || this.x > this.g.camX + 264 || this.y > 250) this.remove = true;
  }
  explode() { if (this.boomT < 0) { this.boomT = 0; this.done = true; this.g.audio.sfx('bump'); } }
  box() { return new Box(this.x - 4, this.y - 4, 8, 8); }
  draw(gfx) {
    if (this.boomT >= 0) gfx.draw(`boom_${imin(Math.trunc(this.boomT / 4), 2)}`, this.x, this.y);
    else gfx.draw(`fireball_${Math.trunc(this.t / 3) % 4}`, this.x, this.y);
  }
}
