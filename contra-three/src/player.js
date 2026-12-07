// Bill Rizer: movement, 8-way aim, weapons, swimming, death and respawn.
// Speeds are measured from the original game: run 1px/frame, jump apex ~58px.
import { GRAV } from './world.js';

const RUN = 1, JUMP_V = -3.9, MAX_FALL = 4.5;
const WEAPON = {
  N: { rate: 10, max: 4, speed: 4 },
  M: { rate: 5, max: 6, speed: 4.5 },
  S: { rate: 16, max: 10, speed: 3.6 },
  L: { rate: 30, max: 4, speed: 6 },
  F: { rate: 18, max: 4, speed: 2.6 },
};

export class Player {
  constructor(game) { this.g = game; this.weapon = 'N'; this.rapid = false; }

  spawn(x, fromSky = true) {
    this.x = x; this.y = fromSky ? -4 : this.y;
    this.vx = 0; this.vy = 0; this.state = 'air'; this.ball = false;
    this.facing = 1; this.ignore = -Infinity; this.anim = 0;
    this.invuln = 150; this.fireCd = 0; this.fireAnim = 0; this.dead = false; this.deadT = 0;
    this.aim = { x: 1, y: 0 }; this.prone = false; this.dive = false; this.barrier = 0; this.auto = false;
    this.sunk = false; this.pit = false;
  }

  get hitbox() {
    if (this.dead || this.dive) return null;
    if (this.state === 'swim') return { x: this.x - 4, y: this.y - 24, w: 8, h: 10 };
    if (this.state === 'air' && this.ball) return { x: this.x - 6, y: this.y - 26, w: 12, h: 14 };
    if (this.prone) return { x: this.x - 8 + this.facing * 6, y: this.y - 9, w: 16, h: 9 };
    return { x: this.x - 4, y: this.y - 32, w: 8, h: 32 };
  }
  get vulnerable() { return !this.dead && this.invuln <= 0 && this.barrier <= 0 && !this.dive && !this.g.cheatGod; }

  update(inp) {
    const g = this.g, w = g.world;
    this.anim++;
    if (this.invuln > 0) this.invuln--;
    if (this.barrier > 0) this.barrier--;
    if (this.fireCd > 0) this.fireCd--;
    if (this.fireAnim > 0) this.fireAnim--;
    if (this.dead) return this.updateDead();
    if (this.auto) return this.autoWalk();

    const L = inp.held.left, R = inp.held.right, U = inp.held.up, D = inp.held.down;
    const dir = (R ? 1 : 0) - (L ? 1 : 0);
    if (dir) this.facing = dir;
    this.prone = false; this.dive = false;

    if (this.state === 'ground') {
      if (D && !dir) this.prone = true;
      if (inp.pressed.jump) {
        if (D && w.somethingBelow(this.x, this.y)) { this.ignore = this.y; this.state = 'air'; this.ball = false; this.vy = 0.5; this.prone = false; }
        else { this.state = 'air'; this.ball = true; this.vy = JUMP_V; this.prone = false; }
      }
      this.vx = this.prone ? 0 : dir * RUN;
    } else if (this.state === 'air') {
      this.vx = dir * RUN;
    } else if (this.state === 'swim') {
      this.vx = dir * RUN;
      if (D) this.dive = true;
    }

    // move horizontally inside the camera window (and in front of the boss wall)
    this.x += this.vx;
    const minX = g.camX + 10, maxX = Math.min(g.camX + 246, g.boss && (g.boss.alive || !this.auto) ? g.level.boss.wall - 6 : 1e9);
    this.x = Math.max(minX, Math.min(maxX, this.x));

    if (this.state === 'ground') {
      if (!w.onFloor(this.x, this.y)) { this.state = 'air'; this.ball = false; this.vy = 0; }
    } else if (this.state === 'air') {
      const y0 = this.y;
      this.vy = Math.min(this.vy + GRAV, MAX_FALL);
      this.y += this.vy;
      if (this.vy > 0) {
        const f = w.landing(this.x, y0, this.y, this.ignore);
        if (f !== null) { this.y = f; this.vy = 0; this.state = 'ground'; this.ball = false; this.ignore = -Infinity; }
      }
      const water = w.waterAt(this.x);
      if (this.state === 'air' && water !== null && this.y >= water + 16) {
        this.y = water + 16; this.vy = 0; this.state = 'swim'; this.ball = false; this.ignore = -Infinity;
        g.fx.spawn('splash', this.x, water + 6); g.audio.sfx('splash');
      }
      if (this.y > 270) return this.die(true);
    } else if (this.state === 'swim') {
      const water = w.waterAt(this.x);
      if (water === null) { this.state = 'air'; this.vy = 0; }
      else {
        this.y = water + 16;
        // climb onto a low shore floor
        const shore = w.floorsAt(this.x).find((f) => f >= water - 34 && f <= water + 2);
        if (shore !== undefined && (dir || inp.pressed.jump)) { this.y = shore; this.state = 'ground'; }
      }
    }

    // aim (facing-relative x, screen y)
    let ax = 1, ay = 0;
    if (this.state === 'ground') {
      if (this.prone) { ax = 1; ay = 0; }
      else if (U && dir) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
      else if (D && dir) { ax = 1; ay = 1; }
    } else if (this.state === 'air') {
      if (U && dir) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
      else if (D && dir) { ax = 1; ay = 1; } else if (D) { ax = 0; ay = 1; }
    } else {
      if (U && dir) { ax = 1; ay = -1; } else if (U) { ax = 0; ay = -1; }
    }
    // mouse aim: point Bill's gun at the cursor, snapped to Contra's 8 directions.
    // Holding Up/Down on the keyboard still overrides it.
    const m = inp.mouse;
    if (m && m.active && !U && !D) {
      const dx = m.gx - (this.x - g.camX), dy = m.gy - (this.y - 18);
      if (Math.abs(dx) > 3) this.facing = dx > 0 ? 1 : -1;
      const deg = Math.atan2(-dy, Math.abs(dx)) * 180 / Math.PI;   // +90 up … -90 down
      if (deg > 67.5) { ax = 0; ay = -1; } else if (deg > 22.5) { ax = 1; ay = -1; }
      else if (deg > -22.5) { ax = 1; ay = 0; } else if (deg > -67.5) { ax = 1; ay = 1; } else { ax = 0; ay = 1; }
      if (this.state === 'ground') {
        if (this.prone) { ax = 1; ay = 0; }
        else if (ay > 0) { ax = 1; ay = 1; }          // no straight-down shot on the ground
      } else if (this.state === 'swim' && ay > 0) { ax = 1; ay = 0; }
    }
    this.aim = { x: ax, y: ay };

    const wpn = WEAPON[this.weapon];
    const wantFire = inp.pressed.fire || (inp.held.fire && (this.weapon === 'M' || this.fireCd <= 0));
    if (wantFire && !this.dive && this.fireCd <= 0) this.fire(wpn);
  }

  /** Sprite name for the current pose. */
  pose() {
    const a = this.anim;
    if (this.dead) return this.state === 'ground' ? 'p_dead' : `p_die_${(a >> 3) & 1}`;
    if (this.state === 'swim') {
      if (this.dive) return `p_dive_${(a >> 4) & 1}`;
      if (this.aim.y < 0) return 'p_swimup';
      if (this.fireAnim > 0) return 'p_swimfwd';
      return `p_swim_${(a >> 4) & 1}`;
    }
    if (this.state === 'air') return this.ball ? `p_jump_${(a >> 2) & 3}` : 'p_run_2';
    if (this.prone) return 'p_prone';
    const moving = this.vx !== 0;
    if (moving) {
      if (this.aim.y < 0) return `p_runup_${((a / 8) | 0) % 3}`;
      if (this.aim.y > 0) return `p_rundown_${((a / 8) | 0) % 3}`;
      if (this.fireAnim > 0) return `p_runfire_${((a / 6) | 0) % this.g.runFireFrames}`;
      return `p_run_${((a / 7) | 0) % 5}`;
    }
    if (this.aim.y < 0 && this.aim.x === 0) return 'p_up';
    if (this.aim.y < 0) return 'p_runup_0';      // standing diagonal aim (mouse)
    if (this.aim.y > 0) return 'p_rundown_0';
    return this.fireAnim > 0 ? 'p_fire' : 'p_stand';
  }

  muzzle() {
    const pose = this.pose();
    if (pose.startsWith('p_jump') || pose === 'p_run_2') {
      const len = Math.hypot(this.aim.x, this.aim.y) || 1;
      return { x: this.x + (this.aim.x / len) * 10 * this.facing, y: this.y - 19 + (this.aim.y / len) * 10 };
    }
    const m = this.g.muzzles[pose] || { x: 14, y: -21 };
    return { x: this.x + m.x * this.facing, y: this.y + m.y };
  }

  fire(wpn) {
    const g = this.g;
    const mine = g.bullets.list.filter((b) => b.owner === 'p');
    if (this.weapon !== 'L' && mine.length >= wpn.max) return;
    const m = this.muzzle();
    const len = Math.hypot(this.aim.x, this.aim.y) || 1;
    const dx = (this.aim.x / len) * this.facing, dy = this.aim.y / len;
    const sp = wpn.speed * (this.rapid ? 1.35 : 1);
    this.fireCd = Math.round(wpn.rate * (this.rapid ? 0.75 : 1));
    this.fireAnim = 14;
    switch (this.weapon) {
      case 'S': {
        const base = Math.atan2(dy, dx);
        for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) g.bullets.add({ owner: 'p', kind: 'S', x: m.x, y: m.y, vx: Math.cos(base + off) * sp, vy: Math.sin(base + off) * sp, dmg: 1 });
        g.audio.sfx('spread'); break;
      }
      case 'L': {
        g.bullets.list = g.bullets.list.filter((b) => !(b.owner === 'p' && b.kind === 'L'));
        for (let i = 0; i < 4; i++) g.bullets.add({ owner: 'p', kind: 'L', x: m.x - dx * i * 12, y: m.y - dy * i * 12, vx: dx * sp, vy: dy * sp, dmg: 2, pierce: true, angle: Math.atan2(dy, dx) });
        g.audio.sfx('laser'); break;
      }
      case 'F':
        g.bullets.add({ owner: 'p', kind: 'F', x: m.x, y: m.y, cx: m.x, cy: m.y, vx: dx * sp, vy: dy * sp, dmg: 2, t: 0, spin: this.facing });
        g.audio.sfx('shot'); break;
      default:
        g.bullets.add({ owner: 'p', kind: 'N', x: m.x, y: m.y, vx: dx * sp, vy: dy * sp, dmg: 1 });
        g.audio.sfx('shot');
    }
  }

  giveWeapon(L) {
    if (L === 'R') this.rapid = true;
    else if (L === 'B') { this.barrier = 600; }
    else { this.weapon = L; }
  }

  die(pit = false) {
    if (this.dead) return;
    this.dead = true; this.deadT = 0; this.pit = pit;
    this.state = 'air'; this.ball = false; this.vy = -3; this.vx = -this.facing * 1;
    this.weapon = 'N'; this.rapid = false;
    this.g.audio.sfx('death');
    this.g.onPlayerDeath();
  }

  updateDead() {
    const g = this.g, w = g.world;
    this.deadT++;
    if (!this.pit && this.state !== 'ground') {
      const y0 = this.y; this.vy = Math.min(this.vy + GRAV, MAX_FALL); this.y += this.vy; this.x += this.vx;
      this.x = Math.max(g.camX + 8, this.x);
      if (this.vy > 0) {
        const f = w.landing(this.x, y0, this.y);
        if (f !== null) { this.y = f; this.state = 'ground'; }
        const water = w.waterAt(this.x);
        if (water !== null && this.y >= water + 10) { this.state = 'ground'; this.sunk = true; this.y = water + 10; }
      }
    }
    if (this.deadT > 130) g.respawnPlayer();
  }

  autoWalk() {
    // stage clear: Bill marches into the destroyed base (no collision needed past the wall)
    this.facing = 1; this.vx = RUN; this.x += RUN; this.prone = false; this.ball = false;
    if (this.state !== 'ground') { this.vy = Math.min(this.vy + GRAV, MAX_FALL); this.y = Math.min(this.y + this.vy, this.g.level.boss.floorY); if (this.y >= this.g.level.boss.floorY) this.state = 'ground'; }
  }

  draw(batch) {
    if (!this.dead && this.invuln > 0 && (this.anim >> 2) % 2) return;
    if (this.dead && this.sunk) return;
    const flash = this.barrier > 0 && (this.anim >> 2) % 2 ? 0.6 : 0;
    batch.draw(this.pose(), this.x, this.y, 4, { flip: this.facing < 0, flash });
  }
}
