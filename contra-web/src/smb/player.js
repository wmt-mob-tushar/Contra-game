// Port of SmbPlayer.kt: walk/run momentum, skids, variable-height jumps, crouch, fireballs, star power.
import { Btn } from '../core/input.js';
import { Box, Mt } from './area.js';
import { SmbFireball } from './entities.js';

// Physics constants of the original game, in pixels per frame (from its sub-pixel tables).
const MIN_WALK = 0.0742;
const WALK_ACC = 0.0371;
const RUN_ACC = 0.0557;
const RELEASE_DEC = 0.0508;
const SKID_DEC = 0.1016;
const MAX_WALK = 1.5625;
const MAX_RUN = 2.5625;
const SKID_TURN = 0.5625;
const MAX_FALL = 4.0;

const abs = Math.abs;
const sign = Math.sign;

export class SmbPlayer {
  constructor(g) {
    this.g = g;
    this.x = 40; this.y = 208; this.vx = 0; this.vy = 0;
    this.big = false; this.fire = false;
    this.onGround = true; this.facing = 1;
    this.crouch = false; this.skid = false; this.jumped = false;
    this.holdG = 0.125; this.fallG = 0.4375; this.airMax = MAX_WALK; this.takeoff = 0;
    this.runTimer = 0;
    this.animT = 0; this.walkFrame = 0;
    this.invuln = 0; this.star = 0; this.throwT = 0;
    this.dead = false;
    this.stompChain = 0;
    this.halfW = 6;
  }

  get height() { return this.big && !this.crouch ? 32 : 16; }

  reset(px, py) {
    this.x = px; this.y = py; this.vx = 0; this.vy = 0; this.onGround = true; this.facing = 1; this.crouch = false; this.skid = false; this.jumped = false;
    this.runTimer = 0; this.invuln = 0; this.star = 0; this.throwT = 0; this.dead = false; this.stompChain = 0;
  }

  update(inp) {
    const g = this.g, a = g.area;
    if (this.invuln > 0) this.invuln--;
    if (this.star > 0) this.star--;
    if (this.throwT > 0) this.throwT--;
    const L = inp.held(Btn.LEFT), R = inp.held(Btn.RIGHT), D = inp.held(Btn.DOWN);
    if (inp.held(Btn.B)) this.runTimer = 10; else if (this.runTimer > 0) this.runTimer--;
    const running = this.runTimer > 0;
    let dir = (R ? 1 : 0) - (L ? 1 : 0);

    if (this.onGround) {
      this.crouch = this.big && D;
      if (this.crouch) dir = 0;
      this.skid = dir !== 0 && this.vx !== 0 && sign(this.vx) !== dir;
      if (this.skid) {
        this.vx += dir * SKID_DEC;
        if (abs(this.vx) < SKID_TURN && sign(this.vx) !== dir) { /* still sliding */ }
        if (sign(this.vx) === dir || this.vx === 0) { this.facing = dir; this.skid = false; }
      } else if (dir !== 0) {
        this.facing = dir;
        this.vx += dir * (running ? RUN_ACC : WALK_ACC);
        if (abs(this.vx) < MIN_WALK) this.vx = dir * MIN_WALK;
        const max = running ? MAX_RUN : MAX_WALK;
        if (abs(this.vx) > max) this.vx = sign(this.vx) * Math.max(max, abs(this.vx) - RELEASE_DEC);
      } else {
        this.vx = abs(this.vx) <= RELEASE_DEC ? 0 : this.vx - sign(this.vx) * RELEASE_DEC;
      }
      if (inp.pressed(Btn.A)) this.jump();
    } else {
      if (dir !== 0) {
        const forward = this.vx === 0 || sign(this.vx) === dir;
        if (forward) {
          this.vx += dir * (abs(this.vx) < MAX_WALK ? WALK_ACC : RUN_ACC);
          if (abs(this.vx) > this.airMax) this.vx = sign(this.vx) * this.airMax;
        } else {
          this.vx += dir * (abs(this.vx) >= MAX_WALK ? RUN_ACC : this.takeoff >= 1.8125 ? RELEASE_DEC : WALK_ACC);
        }
      }
      this.vy += inp.held(Btn.A) && this.vy < 0 && this.jumped ? this.holdG : this.fallG;
      if (this.vy > MAX_FALL) this.vy = MAX_FALL;
    }

    // fireballs
    if (this.fire && !this.crouch && inp.pressed(Btn.B) && g.fireballs.filter((f) => !f.done).length < 2) {
      g.fireballs.push(new SmbFireball(g, this.x + this.facing * 6, this.y - (this.big ? 22 : 10), this.facing));
      this.throwT = 10; g.audio.sfx('fireball');
    }

    // horizontal move + walls
    this.x += this.vx;
    const minX = g.camX + this.halfW;
    if (this.x < minX) { this.x = minX; if (this.vx < 0) this.vx = 0; }
    this.sideCollide(a);

    // vertical move
    if (!this.onGround) {
      this.y += this.vy;
      if (this.vy > 0) {
        if (a.solidAt(this.x - 5, this.y) || a.solidAt(this.x + 5, this.y)) {
          const r = a.row(this.y); this.y = a.tileTop(r); this.vy = 0; this.land();
        }
      } else if (this.vy < 0) {
        const hy = this.y - this.height;
        const c = a.col(this.x), r = a.row(hy);
        const t = a.tile(c, r);
        if (Mt.solid(t) || (t === Mt.HIDDEN_1UP && hy > 32)) {
          this.y = a.tileTop(r + 1) + this.height; this.vy = 1;
          g.hitBlock(c, r);
        }
      }
    } else if (!a.solidAt(this.x - 5, this.y) && !a.solidAt(this.x + 5, this.y)) {
      // walked off a ledge: fall with the gravity of the current speed bracket
      this.onGround = false; this.jumped = false; this.vy = 0;
      this.setGravity(abs(this.vx));
    }

    // coins in the coin room are tiles
    this.collectCoins(a);

    // animation
    const s = abs(this.vx);
    if (this.onGround && s > 0) {
      this.animT += 1;
      const per = s < 0.9 ? 7 : s < 1.6 ? 5 : s < 2.3 ? 3 : 2;
      if (this.animT >= per) { this.animT = 0; this.walkFrame = (this.walkFrame + 1) % 3; }
    }
  }

  setGravity(s) {
    if (s < 1) { this.holdG = 0.125; this.fallG = 0.4375; }
    else if (s < 2.3125) { this.holdG = 0.1172; this.fallG = 0.375; }
    else { this.holdG = 0.15625; this.fallG = 0.5625; }
    this.airMax = s >= MAX_WALK ? MAX_RUN : MAX_WALK;
    this.takeoff = s;
  }

  jump() {
    const s = abs(this.vx);
    this.setGravity(s);
    this.vy = s < 2.3125 ? -4 : -5;
    this.onGround = false; this.jumped = true; this.crouch = this.crouch && this.big;
    this.g.audio.sfx(this.big ? 'jump_big' : 'jump_small');
  }

  /** Bounce after stomping an enemy (hold A to bounce higher). */
  bounce() { this.vy = -4; this.jumped = true; this.onGround = false; this.holdG = 0.125; this.fallG = 0.4375; }

  land() { this.onGround = true; this.jumped = false; this.stompChain = 0; }

  sideCollide(a) {
    const h = this.height;
    const probes = h > 16 ? [this.y - 4, this.y - 16, this.y - h + 6] : [this.y - 4, this.y - h + 6];
    for (const py of probes) {
      if (this.vx >= 0 && a.solidAt(this.x + this.halfW, py)) { this.x = a.col(this.x + this.halfW) * 16 - this.halfW - 0.01; this.vx = 0; }
      else if (this.vx <= 0 && a.solidAt(this.x - this.halfW, py)) { this.x = (a.col(this.x - this.halfW) + 1) * 16 + this.halfW; this.vx = 0; }
    }
  }

  collectCoins(a) {
    const c0 = a.col(this.x - this.halfW), c1 = a.col(this.x + this.halfW);
    const r0 = a.row(this.y - this.height + 1), r1 = a.row(this.y - 1);
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) if (a.tile(c, r) === Mt.COIN) { a.set(c, r, Mt.EMPTY); this.g.addCoin(); }
  }

  box() { return new Box(this.x - this.halfW, this.y - this.height + 2, this.halfW * 2, this.height - 2); }

  // ------------------------------------------------------------- drawing
  spriteName() {
    const g = this.g;
    let pal;
    if (this.star > 0) pal = [this.fire ? 'f' : 'n', 's1', 's2', 's3'][Math.trunc(g.frame / (this.star < 120 ? 4 : 2)) % 4];
    else if (this.fire) pal = 'f';
    else pal = 'n';
    const pal2 = !this.big && pal === 'f' ? 'n' : pal;
    const pre = this.big ? 'mb_' : 'ms_';
    let f;
    if (this.dead) f = 'dead';
    else if (this.crouch && this.big) f = 'crouch';
    else if (!this.onGround && this.jumped) f = 'jump';
    else if (!this.onGround) f = `walk${this.walkFrame}`;
    else if (this.throwT > 0 && this.big) f = 'fire';
    else if (this.skid) f = 'skid';
    else if (abs(this.vx) > 0) f = `walk${this.walkFrame}`;
    else f = 'stand';
    return `${pre}${f}_${pal2}`;
  }

  draw(gfx, name = this.spriteName()) {
    if (this.invuln > 0 && !this.dead && Math.trunc(this.g.frame / 2) % 2 === 1) return;
    gfx.draw(name, this.x, this.y, { flip: this.facing < 0 });
  }
}
