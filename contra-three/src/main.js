// CONTRA (NES) Stage 1 remake in Three.js — game flow, HUD and the fixed 60 Hz loop.
import gsap from 'gsap';
import { Renderer, SpriteBatch, pixelTexture, imagePlane, W, H } from './render.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { World, overlap } from './world.js';
import { Player } from './player.js';
import { Bullets, Effects, Soldier, Sniper, Gun, RockCannon, Pillbox, Capsule, Falcon, Bridge, Boss } from './entities.js';

const STEP = 1 / 60;
const KONAMI = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'fire', 'jump'];
const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } } };

/** Where each pose's gun barrel ends, measured from the sprite pixels (relative to the feet). */
function measureMuzzles(img, atlas) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height).data;
  const rule = (name) => {
    if (name === 'p_up' || name === 'p_swimup') return (x, y) => -y * 4 - Math.abs(x);
    if (name.startsWith('p_runup')) return (x, y) => x - y;
    if (name.startsWith('p_rundown')) return (x, y) => x + y;
    return (x, y) => x * 4 - Math.abs(y + 20) * 0.01;
  };
  const out = {};
  for (const [name, f] of Object.entries(atlas)) {
    if (!name.startsWith('p_')) continue;
    const score = rule(name); let best = null;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      if (data[((f.y + y) * img.width + f.x + x) * 4 + 3] < 128) continue;
      const lx = x - f.ax, ly = y - f.ay; const s = score(lx, ly);
      if (!best || s > best.s) best = { s, x: lx, y: ly };
    }
    if (best) out[name] = { x: best.x + 1, y: best.y + 1 };
  }
  return out;
}

class Game {
  async init() {
    const [atlasImg, atlas, level, stageImg, titleImg] = await Promise.all([
      loadImage('assets/atlas.png'), fetch('assets/atlas.json').then((r) => r.json()),
      fetch('assets/level1.json').then((r) => r.json()), loadImage('assets/stage1.png'), loadImage('assets/title.png'),
    ]);
    this.atlas = atlas; this.level = level;
    this.muzzles = measureMuzzles(atlasImg, atlas);
    this.runFireFrames = Object.keys(atlas).filter((k) => k.startsWith('p_runfire_')).length;
    this.rockFrames = Object.keys(atlas).filter((k) => k.startsWith('rock_')).length;

    this.r = new Renderer(document.getElementById('game'));
    this.batch = new SpriteBatch(pixelTexture(atlasImg), atlas);
    this.r.scene.add(this.batch.mesh);
    this.stageMesh = imagePlane(stageImg, 0); this.r.scene.add(this.stageMesh);
    this.titleMesh = imagePlane(titleImg, 8.5); this.r.scene.add(this.titleMesh);

    this.input = new Input(); this.audio = new Audio();
    this.input.onAny(() => this.audio.unlock());
    // map the mouse from window pixels to NES screen pixels (the game quad is letterboxed)
    this.input.setMapper((cx, cy) => {
      const nx = (cx / innerWidth) * 2 - 1, ny = 1 - (cy / innerHeight) * 2;
      const q = this.r.quad.scale;
      return { x: ((nx / q.x + 1) / 2) * W, y: ((1 - ny / q.y) / 2) * H };
    });
    this.crt = store.get('contra.crt', true); this.r.setCrt(this.crt);
    this.hi = store.get('contra.hi', 20000);
    this.camX = 0; this.frame = 0;
    this.toTitle();
    document.getElementById('loading')?.remove();
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
      let steps = 0;
      while (acc >= STEP && steps < 4) { this.step(); acc -= STEP; steps++; }
      if (steps === 4) acc = 0;
      this.drawFrame();
      this.r.render(this.camX, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.__contra = this; // handy for debugging in the console
  }

  // ---------------------------------------------------------------- flow
  toTitle() {
    this.state = 'title'; this.camX = 0; this.titleX = W; this.konami = []; this.lives30 = false; this.titleReady = false;
    this.stageMesh.visible = false; this.titleMesh.visible = true;
    gsap.killTweensOf(this);
    gsap.to(this, { titleX: 0, duration: 3.2, ease: 'none', onComplete: () => { this.titleReady = true; } });
    this.audio.stopMusic();
    this.titleMusicPending = true;
  }
  newGame() {
    this.lives = this.lives30 ? 30 : 3; this.score = 0; this.continues = 3; this.nextExtra = 20000;
    this.startStage();
  }
  startStage() {
    this.state = 'intro'; this.introT = 0; this.camX = 0;
    this.titleMesh.visible = false; this.stageMesh.visible = false;
    this.audio.stopMusic();
    this.world = new World(this.level);
    this.player = new Player(this);
    this.bullets = new Bullets(this); this.fx = new Effects();
    const L = this.level;
    this.enemies = [
      ...L.snipers.map((s) => new Sniper(this, s.x, s.y)),
      ...L.guns.map((s) => new Gun(this, s.x, s.y)),
      ...L.rocks.map((s) => new RockCannon(this, s.x, s.y)),
      ...L.pillboxes.map((s) => new Pillbox(this, s.x, s.y, s.drop)),
    ];
    this.falcons = []; this.bridges = L.bridges.map((b) => new Bridge(this, b));
    this.capsules = L.capsules.map((c) => ({ ...c, fired: false }));
    this.boss = new Boss(this, L.boss);
    this.spawnCd = 120; this.clearT = 0; this.cleared = false;
  }
  beginPlay() {
    this.state = 'play'; this.stageMesh.visible = true;
    this.player.spawn(this.level.start.x);
    this.r.fade.value = 0; gsap.to(this.r.fade, { value: 1, duration: 0.35 });
    this.audio.play('stage');
  }
  onPlayerDeath() { this.shake(2); }
  respawnPlayer() {
    this.lives--;
    if (this.lives <= 0) return this.gameOver();
    const p = this.player; const x = this.camX + 40;
    p.spawn(x, true);
  }
  gameOver() {
    this.state = 'gameover'; this.menu = 0; this.stageMesh.visible = false;
    this.saveHi(); this.audio.play('gameover');
  }
  onBossDefeated() {
    this.audio.stopMusic(); this.clearT = 1;
  }
  toEnding() {
    this.state = 'ending'; this.endT = 0; this.stageMesh.visible = false; this.saveHi();
    this.r.fade.value = 0; gsap.to(this.r.fade, { value: 1, duration: 1 });
    this.endY = H + 8; gsap.to(this, { endY: 28, duration: 7, ease: 'none' });
  }
  saveHi() { if (this.score > this.hi) { this.hi = this.score; store.set('contra.hi', this.hi); } }
  addScore(n) {
    this.score += n;
    if (this.score >= this.nextExtra) { this.lives++; this.nextExtra += this.nextExtra === 20000 ? 50000 : 70000; this.audio.sfx('pickup'); }
    if (this.score > this.hi) this.hi = this.score;
  }
  shake(amp) {
    const s = this.r.shake; gsap.killTweensOf(s);
    const st = { a: amp };
    gsap.to(st, { a: 0, duration: 0.28, ease: 'power2.out', onUpdate: () => { s.x = (Math.random() * 2 - 1) * st.a; s.y = (Math.random() * 2 - 1) * st.a * 0.6; }, onComplete: () => { s.x = 0; s.y = 0; } });
  }
  spawnFalcon(x, y, letter) { this.falcons.push(new Falcon(this, x, y, letter)); }

  // ---------------------------------------------------------------- fixed step
  step() {
    const inp = this.input; inp.poll(); this.frame++;
    if (inp.pressed.mute) this.audio.toggleMute();
    if (inp.pressed.crt) { this.crt = !this.crt; this.r.setCrt(this.crt); store.set('contra.crt', this.crt); }
    switch (this.state) {
      case 'title': return this.stepTitle(inp);
      case 'intro': if (++this.introT > 170) this.beginPlay(); return;
      case 'play': return this.stepPlay(inp);
      case 'pause': if (inp.pressed.start || inp.pressed.click) { this.state = 'play'; this.audio.pauseMusic(false); } return;
      case 'gameover': return this.stepGameOver(inp);
      case 'ending': this.endT++; if (this.endT > 480 && (inp.pressed.start || inp.pressed.click)) this.toTitle(); return;
    }
  }
  stepTitle(inp) {
    if (this.titleMusicPending && this.audio.ready) { this.audio.play('title'); this.titleMusicPending = false; }
    for (const k of ['up', 'down', 'left', 'right', 'fire', 'jump']) if (inp.pressed[k]) {
      this.konami.push(k); if (this.konami.length > 10) this.konami.shift();
      if (this.konami.join() === KONAMI.join() && !this.lives30) { this.lives30 = true; this.audio.sfx('konami'); }
    }
    if (inp.pressed.start || inp.pressed.click) {
      if (!this.titleReady) { gsap.killTweensOf(this); this.titleX = 0; this.titleReady = true; return; }
      this.audio.unlock(); this.audio.stopMusic(); this.audio.sfx('pause');
      gsap.to(this.r.fade, { value: 0, duration: 0.4, onComplete: () => { this.r.fade.value = 1; this.newGame(); } });
      this.state = 'starting';
    }
  }
  stepGameOver(inp) {
    if (inp.pressed.up || inp.pressed.down) this.menu ^= 1;
    if (inp.mouse.active) { const y = inp.mouse.gy; if (y > 148 && y < 166) this.menu = 0; else if (y > 166 && y < 184) this.menu = 1; }
    if (inp.pressed.start || inp.pressed.click) {
      if (this.menu === 0 && this.continues > 0) { this.continues--; this.lives = 3; this.score = 0; this.nextExtra = 20000; this.startStage(); }
      else this.toTitle();
    }
  }
  stepPlay(inp) {
    if (inp.pressed.start) { this.state = 'pause'; this.audio.pauseMusic(true); this.audio.sfx('pause'); return; }
    const p = this.player, L = this.level;
    p.update(inp);

    // camera only scrolls forward, like the original
    if (!p.dead) { // two-way camera (locks on the boss once it wakes up)
      let c = this.camX; if (p.x - c > 128) c = p.x - 128; else if (p.x - c < 96) c = p.x - 96;
      this.camX = this.boss?.active ? L.camEnd : Math.max(0, Math.min(L.camEnd, c));
    }

    // spawns
    if (!this.boss.active && --this.spawnCd <= 0) { this.spawnSoldier(); this.spawnCd = 50 + Math.random() * 90; }
    for (const c of this.capsules) if (!c.fired && this.camX >= c.trigger) { c.fired = true; this.enemies.push(new Capsule(this, this.camX - 16, c.y, c.drop)); }

    for (const b of this.bridges) b.update();
    for (const e of this.enemies) e.update();
    for (const f of this.falcons) f.update();
    this.boss.update();
    this.bullets.update(); this.fx.update();
    this.collide();
    this.enemies = this.enemies.filter((e) => !e.remove);
    this.falcons = this.falcons.filter((f) => !f.remove);

    if (this.clearT) {
      this.clearT++;
      if (this.clearT === 150) { this.audio.play('clear'); p.auto = !p.dead; }
      if (this.clearT > 150 && p.dead === false) p.auto = true;
      if (this.clearT === 430) gsap.to(this.r.fade, { value: 0, duration: 0.8, onComplete: () => this.toEnding() });
    }
  }
  spawnSoldier() {
    const live = this.enemies.filter((e) => e instanceof Soldier).length;
    if (live >= 4) return;
    const fromLeft = Math.random() < 0.18 && this.camX > 64;
    const x = fromLeft ? this.camX - 12 : this.camX + 268;
    const floors = this.world.floorsAt(x).filter((y) => y > 40 && y < 236);
    if (!floors.length) return;
    const y = floors[Math.floor(Math.random() * floors.length)];
    this.enemies.push(new Soldier(this, x, y, fromLeft ? 1 : -1));
  }
  collide() {
    const p = this.player;
    const targets = [];
    for (const e of this.enemies) { const hb = e.alive && e.hitbox(); if (hb) targets.push({ box: hb, hit: (d) => e.hit(d) }); }
    targets.push(...this.boss.targets());
    const shields = this.enemies.map((e) => e.shield && e.shield()).filter(Boolean);
    for (const b of this.bullets.list) {
      if (b.owner !== 'p' || b.dead) continue;
      const bb = { x: b.x - 2, y: b.y - 2, w: 4, h: 4 };
      let used = false;
      for (const t of targets) {
        if (t.done || !overlap(bb, t.box)) continue;
        if (b.hitSet && b.hitSet.has(t)) continue;
        t.hit(b.dmg);
        this.fx.spawn('spark', b.x, b.y);
        if (b.pierce) { (b.hitSet ||= new Set()).add(t); } else { used = true; break; }
      }
      if (!used && !b.pierce) for (const s of shields) if (overlap(bb, s)) { used = true; this.audio.sfx('tink'); this.fx.spawn('spark', b.x, b.y); break; }
      if (used) b.dead = true;
    }
    if (p.vulnerable) {
      const hb = p.hitbox;
      if (hb) {
        for (const b of this.bullets.list) if (b.owner === 'e' && overlap(hb, { x: b.x - 2, y: b.y - 2, w: 4, h: 4 })) { b.dead = true; p.die(); break; }
        if (!p.dead) for (const e of this.enemies) if ((e instanceof Soldier || e instanceof Capsule) && e.alive) { const eh = e.hitbox(); if (eh && overlap(hb, eh)) { p.die(); break; } }
      }
    } else if (p.barrier > 0) {
      const hb = p.hitbox;
      if (hb) for (const e of this.enemies) if (e instanceof Soldier && e.alive) { const eh = e.hitbox(); if (eh && overlap(hb, eh)) e.hit(9); }
    }
    this.bullets.list = this.bullets.list.filter((b) => !b.dead);
  }

  // ---------------------------------------------------------------- drawing
  text(str, x, y, tint) {
    let cx = x;
    for (const ch of str.toUpperCase()) {
      if (this.atlas['font_' + ch]) this.batch.draw('font_' + ch, this.camX + cx, y, 9, { tint });
      cx += 8;
    }
  }
  drawFrame() {
    const b = this.batch; b.begin();
    const st = this.state;
    this.titleMesh.position.x = this.camX + this.titleX + W / 2;
    if (st === 'title' || st === 'starting') {
      if (this.titleReady && (this.frame >> 4) % 2) this.text('PUSH START', 88, 222, [0.99, 0.99, 0.99]);
      if (this.lives30) this.text('30 LIVES', 160, 104, [0.99, 0.6, 0.35]);
    } else if (st === 'intro') {
      this.drawRecap(true);
    } else if (st === 'play' || st === 'pause') {
      this.stageMesh.position.x = this.stageMesh.userData.w / 2;
      for (const br of this.bridges) br.draw(b);
      this.boss.draw(b);
      for (const e of this.enemies) e.draw(b);
      for (const f of this.falcons) f.draw(b);
      this.player.draw(b);
      this.bullets.draw(b); this.fx.draw(b);
      for (let i = 0; i < Math.min(this.lives - 1, 6); i++) b.draw('medal', this.camX + 16 + i * 12, 12, 9);
      if (st === 'pause') this.text('PAUSE', 108, 108);
    } else if (st === 'gameover') {
      this.drawRecap(false);
      this.text('GAME OVER', 92, 136);
      this.text('CONTINUE', 104, 156, this.continues ? null : [0.5, 0.5, 0.5]);
      this.text('END', 104, 172);
      b.draw('medal', this.camX + 88, this.menu ? 168 : 152, 9);
      this.text(`CONTINUE ${this.continues}`, 92, 196, [0.6, 0.6, 0.6]);
    } else if (st === 'ending') {
      const lines = ['CONGRATULATIONS.', '', 'BILL BROKE THROUGH THE', 'DEFENSE WALL OF THE', 'JUNGLE BASE.', '', 'THE RED FALCON STILL', 'WAITS DEEPER INSIDE.', '', `SCORE ${String(this.score).padStart(7, ' ')}`, `HI    ${String(this.hi).padStart(7, ' ')}`, '', 'THANK YOU FOR PLAYING'];
      lines.forEach((l, i) => { const y = Math.round(this.endY + i * 14); if (y > -8 && y < H) this.text(l, Math.round((W - l.length * 8) / 2), y); });
      if (this.endT > 480 && (this.frame >> 4) % 2) this.text('PUSH START', 88, 212);
    }
    b.end();
  }
  drawRecap(stageCard) {
    this.text('1P', 24, 40); this.text(String(this.score).padStart(8, ' '), 72, 40);
    this.text(`REST ${Math.max(0, this.lives)}`, 24, 56);
    this.text('HI', 88, 80); this.text(String(this.hi).padStart(8, ' '), 120, 80);
    if (stageCard) { this.text('STAGE 1', 104, 128); this.text('JUNGLE', 104, 144); }
  }
}

new Game().init().catch((e) => { console.error(e); const l = document.getElementById('loading'); if (l) l.textContent = 'FAILED TO LOAD: ' + e.message; });
