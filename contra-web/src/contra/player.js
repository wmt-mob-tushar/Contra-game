// Bill: run 1px/frame and a ~58px somersault jump, measured from the original game (port of Player.kt).
import { Btn } from '../core/input.js';
import { Tint } from '../core/gfx.js';
import { Box } from './level.js';
import { GRAV } from './world.js';
import { Bullet, removeWhere } from './entities.js';

const RUN = 1;
const JUMP_V = -3.9;
const MAX_FALL = 4.5;

const WEAPONS = {
  N: { rate: 10, max: 4, speed: 4 }, M: { rate: 5, max: 6, speed: 4.5 }, S: { rate: 16, max: 10, speed: 3.6 },
  L: { rate: 30, max: 4, speed: 6 }, F: { rate: 18, max: 4, speed: 2.6 },
};

export const PState = { GROUND: 'GROUND', AIR: 'AIR', SWIM: 'SWIM' };
const hyp1 = (a, b) => { const l = Math.hypot(a, b); return l === 0 ? 1 : l; };

export class Player {
  constructor(g) {
    this.g = g;
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.state = PState.AIR; this.ball = false; this.facing = 1;
    this.ignore = -Infinity; this.anim = 0;
    this.invuln = 0; this.fireCd = 0; this.fireAnim = 0;
    this.dead = false; this.deadT = 0; this.sunk = false; this.pit = false;
    this.aimX = 1; this.aimY = 0;
    this.prone = false; this.dive = false; this.barrier = 0; this.auto = false;
    this.weapon = 'N'; this.rapid = false;
  }

  spawn(sx) {
    this.x = sx; this.y = -4; this.vx = 0; this.vy = 0; this.state = PState.AIR; this.ball = false; this.facing = 1;
    this.ignore = -Infinity; this.anim = 0; this.invuln = 150; this.fireCd = 0; this.fireAnim = 0;
    this.dead = false; this.deadT = 0; this.aimX = 1; this.aimY = 0; this.prone = false; this.dive = false; this.barrier = 0; this.auto = false;
    this.sunk = false; this.pit = false;
  }

  hitbox() {
    const { x, y } = this;
    if (this.dead || this.dive) return null;
    if (this.state === PState.SWIM) return new Box(x - 4, y - 24, 8, 10);
    if (this.state === PState.AIR && this.ball) return new Box(x - 6, y - 26, 12, 14);
    if (this.prone) return new Box(x - 8 + this.facing * 6, y - 9, 16, 9);
    return new Box(x - 4, y - 32, 8, 32);
  }

  get vulnerable() { return !this.dead && this.invuln <= 0 && this.barrier <= 0 && !this.dive; }

  update(inp) {
    const g = this.g, w = g.world;
    this.anim++;
    if (this.invuln > 0) this.invuln--;
    if (this.barrier > 0) this.barrier--;
    if (this.fireCd > 0) this.fireCd--;
    if (this.fireAnim > 0) this.fireAnim--;
    if (this.dead) return this.updateDead();
    if (this.auto) return this.autoWalk();

    const L = inp.held(Btn.LEFT), R = inp.held(Btn.RIGHT), U = inp.held(Btn.UP), D = inp.held(Btn.DOWN);
    const dir = (R ? 1 : 0) - (L ? 1 : 0);
    if (dir !== 0) this.facing = dir;
    this.prone = false; this.dive = false;

    switch (this.state) {
      case PState.GROUND:
        if (D && dir === 0) this.prone = true;
        if (inp.pressed(Btn.A)) {
          if (D && w.somethingBelow(this.x, this.y)) { this.ignore = this.y; this.state = PState.AIR; this.ball = false; this.vy = 0.5; this.prone = false; }
          else { this.state = PState.AIR; this.ball = true; this.vy = JUMP_V; this.prone = false; }
        }
        this.vx = this.prone ? 0 : dir * RUN;
        break;
      case PState.AIR: this.vx = dir * RUN; break;
      case PState.SWIM: this.vx = dir * RUN; if (D) this.dive = true; break;
    }

    // move inside the camera window (and in front of the boss wall)
    this.x += this.vx;
    const maxX = Math.min(g.camX + 246, (g.boss.alive || !this.auto) ? g.level.boss.wall - 6 : 1e9);
    this.x = Math.min(Math.max(this.x, g.camX + 10), maxX);

    switch (this.state) {
      case PState.GROUND:
        if (!w.onFloor(this.x, this.y)) { this.state = PState.AIR; this.ball = false; this.vy = 0; }
        break;
      case PState.AIR: {
        const y0 = this.y;
        this.vy = Math.min(this.vy + GRAV, MAX_FALL); this.y += this.vy;
        if (this.vy > 0) {
          const f = w.landing(this.x, y0, this.y, this.ignore);
          if (f !== null) { this.y = f; this.vy = 0; this.state = PState.GROUND; this.ball = false; this.ignore = -Infinity; }
        }
        const water = w.waterAt(this.x);
        if (this.state === PState.AIR && water != null && this.y >= water + 16) {
          this.y = water + 16; this.vy = 0; this.state = PState.SWIM; this.ball = false; this.ignore = -Infinity;
          g.fx.spawn('splash', this.x, water + 6); g.audio.sfx('splash');
        }
        if (this.y > 270) return this.die(true);
        break;
      }
      case PState.SWIM: {
        const water = w.waterAt(this.x);
        if (water == null) { this.state = PState.AIR; this.vy = 0; }
        else {
          this.y = water + 16;
          const shore = w.floorsAt(this.x).find((f) => f >= water - 34 && f <= water + 2);
          if (shore !== undefined && (dir !== 0 || inp.pressed(Btn.A))) { this.y = shore; this.state = PState.GROUND; }
        }
        break;
      }
    }

    // 8-way aim (x is facing-relative)
    let ax = 1, ay = 0;
    switch (this.state) {
      case PState.GROUND:
        if (!this.prone) {
          if (U && dir !== 0) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
          else if (D && dir !== 0) { ax = 1; ay = 1; }
        }
        break;
      case PState.AIR:
        if (U && dir !== 0) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
        else if (D && dir !== 0) { ax = 1; ay = 1; } else if (D) { ax = 0; ay = 1; }
        break;
      case PState.SWIM:
        if (U && dir !== 0) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
        break;
    }
    this.aimX = ax; this.aimY = ay;

    const wpn = WEAPONS[this.weapon];
    const wantFire = inp.pressed(Btn.B) || (inp.held(Btn.B) && (this.weapon === 'M' || this.fireCd <= 0));
    if (wantFire && !this.dive && this.fireCd <= 0) this.fire(wpn);
  }

  /** Sprite for the current pose. */
  pose() {
    const a = this.anim;
    if (this.dead) return this.state === PState.GROUND ? 'p_dead' : `p_die_${(a >> 3) & 1}`;
    if (this.state === PState.SWIM) {
      if (this.dive) return `p_dive_${(a >> 4) & 1}`;
      if (this.aimY < 0) return 'p_swimup';
      if (this.fireAnim > 0) return 'p_swimfwd';
      return `p_swim_${(a >> 4) & 1}`;
    }
    if (this.state === PState.AIR) return this.ball ? `p_jump_${(a >> 2) & 3}` : 'p_run_2';
    if (this.prone) return 'p_prone';
    if (this.vx !== 0) {
      if (this.aimY < 0) return `p_runup_${Math.floor(a / 8) % 3}`;
      if (this.aimY > 0) return `p_rundown_${Math.floor(a / 8) % 3}`;
      if (this.fireAnim > 0) return `p_runfire_${Math.floor(a / 6) % this.g.assets.runFireFrames}`;
      return `p_run_${Math.floor(a / 7) % 5}`;
    }
    if (this.aimY < 0 && this.aimX === 0) return 'p_up';
    if (this.aimY < 0) return 'p_runup_0';
    if (this.aimY > 0) return 'p_rundown_0';
    return this.fireAnim > 0 ? 'p_fire' : 'p_stand';
  }

  muzzle() {
    const pose = this.pose();
    if (pose.startsWith('p_jump') || pose === 'p_run_2') {
      const len = hyp1(this.aimX, this.aimY);
      return [this.x + this.aimX / len * 10 * this.facing, this.y - 19 + this.aimY / len * 10];
    }
    const m = this.g.assets.muzzles[pose] ?? [14, -21];
    return [this.x + m[0] * this.facing, this.y + m[1]];
  }

  fire(wpn) {
    const g = this.g;
    const mine = g.bullets.list.filter((b) => b.owner === 'p').length;
    if (this.weapon !== 'L' && mine >= wpn.max) return;
    const [mx, my] = this.muzzle();
    const len = hyp1(this.aimX, this.aimY);
    const dx = this.aimX / len * this.facing, dy = this.aimY / len;
    const sp = wpn.speed * (this.rapid ? 1.35 : 1);
    this.fireCd = Math.round(wpn.rate * (this.rapid ? 0.75 : 1));
    this.fireAnim = 14;
    switch (this.weapon) {
      case 'S': {
        const base = Math.atan2(dy, dx);
        for (const off of [-0.36, -0.18, 0, 0.18, 0.36])
          g.bullets.add(new Bullet('p', 'S', mx, my, Math.cos(base + off) * sp, Math.sin(base + off) * sp, 1));
        g.audio.sfx('spread');
        break;
      }
      case 'L':
        removeWhere(g.bullets.list, (b) => b.owner === 'p' && b.kind === 'L');
        for (let i = 0; i < 4; i++) g.bullets.add(new Bullet('p', 'L', mx - dx * i * 12, my - dy * i * 12, dx * sp, dy * sp, 2, { pierce: true }));
        g.audio.sfx('laser');
        break;
      case 'F': {
        const b = new Bullet('p', 'F', mx, my, dx * sp, dy * sp, 2);
        b.cx = mx; b.cy = my; b.spin = this.facing;
        g.bullets.add(b);
        g.audio.sfx('shot');
        break;
      }
      default: g.bullets.add(new Bullet('p', 'N', mx, my, dx * sp, dy * sp, 1)); g.audio.sfx('shot');
    }
  }

  giveWeapon(letter) {
    if (letter === 'R') this.rapid = true;
    else if (letter === 'B') this.barrier = 600;
    else this.weapon = letter;
  }

  die(fellInPit = false) {
    if (this.dead) return;
    this.dead = true; this.deadT = 0; this.pit = fellInPit;
    this.state = PState.AIR; this.ball = false; this.vy = -3; this.vx = -this.facing * 1;
    this.weapon = 'N'; this.rapid = false;
    this.g.audio.sfx('death'); this.g.onPlayerDeath();
  }

  updateDead() {
    const g = this.g, w = g.world;
    this.deadT++;
    if (!this.pit && this.state !== PState.GROUND) {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, MAX_FALL); this.y += this.vy; this.x += this.vx;
      this.x = Math.max(g.camX + 8, this.x);
      if (this.vy > 0) {
        const f = w.landing(this.x, y0, this.y);
        if (f !== null) { this.y = f; this.state = PState.GROUND; }
        const water = w.waterAt(this.x);
        if (water != null && this.y >= water + 10) { this.state = PState.GROUND; this.sunk = true; this.y = water + 10; }
      }
    }
    if (this.deadT > 130) g.respawnPlayer();
  }

  /** Stage clear: Bill marches into the destroyed base. */
  autoWalk() {
    this.facing = 1; this.vx = RUN; this.x += RUN; this.prone = false; this.ball = false;
    const fy = this.g.level.boss.floorY;
    if (this.state !== PState.GROUND) {
      this.vy = Math.min(this.vy + GRAV, MAX_FALL); this.y = Math.min(this.y + this.vy, fy);
      if (this.y >= fy) this.state = PState.GROUND;
    }
  }

  draw(gfx) {
    if (!this.dead && this.invuln > 0 && (this.anim >> 2) % 2 === 1) return;
    if (this.dead && this.sunk) return;
    const flash = this.barrier > 0 && (this.anim >> 2) % 2 === 1;
    gfx.draw(this.pose(), this.x, this.y, { flip: this.facing < 0, tint: flash ? Tint.FLASH : null });
  }
}
