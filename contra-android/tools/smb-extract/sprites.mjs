// Plays scripted scenarios in 1-1 and catalogs every sprite cluster (indexed pixels + palette).
import { boot, savePNG, C, bgr } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes, st } = boot(rom);
const S0 = JSON.parse(fs.readFileSync(`${out}/state_start.json`, 'utf8'));
let p, m;
const reset = () => { nes.fromJSON(JSON.parse(JSON.stringify(S0))); p = nes.ppu; m = nes.cpu.mem; };
const KEYS = { L: C.BUTTON_LEFT, R: C.BUTTON_RIGHT, D: C.BUTTON_DOWN, U: C.BUTTON_UP, A: C.BUTTON_A, B: C.BUTTON_B };
const btn = (s) => { for (const [k, b] of Object.entries(KEYS)) s.includes(k) ? nes.buttonDown(1, b) : nes.buttonUp(1, b); };
const mx = () => m[0x6d] * 256 + m[0x86]; const cam = () => m[0x71a] * 256 + m[0x71c];
let enemiesOff = true, keepIds = new Set(), scen = '';
const clusters = new Map();
function grab(off, n, tag, ex, ey, onlyRight) {
  const sp = [];
  for (let k = 0; k < n; k++) { const i = (off >> 2) + k; if (i >= 64) break; const y = p.spriteMem[i * 4]; if (y >= 0xef) continue; sp.push({ i, y, t: p.spriteMem[i * 4 + 1], a: p.spriteMem[i * 4 + 2], x: p.spriteMem[i * 4 + 3] }); }
  if (!sp.length) return;
  if (onlyRight && sp.every((s) => s.a & 0x40)) return;
  const x0 = Math.min(...sp.map((s) => s.x)), y0 = Math.min(...sp.map((s) => s.y));
  const sig = tag.split(':')[0] + '#' + sp.map((s) => `${s.x - x0},${s.y - y0},${s.t},${s.a & 0xc3}`).sort().join('|');
  if (clusters.has(sig)) { clusters.get(sig).count++; return; }
  const w = Math.max(...sp.map((s) => s.x)) + 8 - x0, h = Math.max(...sp.map((s) => s.y)) + 8 - y0;
  if (w > 40 || h > 48) return;
  const idx = new Uint8Array(w * h);
  for (const s of [...sp].sort((a, b) => b.i - a.i)) for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) {
    const rr = s.a & 0x80 ? 7 - r : r, qq = s.a & 0x40 ? 7 - q : q;
    const v = p.ptTile[p.f_spPatternTable * 256 + s.t].pix[rr * 8 + qq]; if (!v) continue;
    idx[(s.y - y0 + r) * w + s.x - x0 + q] = ((s.a & 3) << 2) | v;
  }
  clusters.set(sig, { id: clusters.size, scen, tag, w, h, idx, pal: Array.from(p.sprPalette), count: 1, ax: ex - x0, ay: ey - y0 });
}
function capture(f) {
  const c = cam();
  grab(m[0x6e4], 8, `mario:${m[0x754]}:${m[0x756]}:${m[0x1d]}:${m[0x0e]}`, mx() - c + 8, m[0xce] + 32, true);
  for (let s = 0; s < 6; s++) if (m[0x0f + s]) grab(m[0x6e5 + s], s === 5 ? 4 : 6, `${s === 5 ? 'pow' : 'en'}${m[0x16 + s].toString(16)}:${m[0x1e + s].toString(16)}`, m[0x6e + s] * 256 + m[0x87 + s] - c + 8, m[0xcf + s] + 24);
  for (let b = 0; b < 2; b++) if (m[0x26 + b]) grab(m[0x6ec + b], 4, 'block', 0, 0);
  for (let b = 0; b < 2; b++) if (m[0x24 + b]) grab(m[0x6f1 + b], 1, 'fireball', 0, 0);
  for (let k = 0; k < 9; k++) grab(m[0x6f3 + k], 4, 'misc' + k, 0, 0);
}
function frame(f, keys) {
  m[0x75a] = 2; m[0x7f8] = 4; m[0x7f9] = 0; m[0x7fa] = 0;
  if (enemiesOff) for (let s = 0; s < 5; s++) if (m[0x0f + s] && !keepIds.has(m[0x16 + s])) m[0x0f + s] = 0;
  if (m[0xce] > 186 && m[0xb5] === 1 && m[0x1d] !== 0) { m[0xce] = 110; m[0x9f] = 0xfb; }
  btn(keys); nes.frame(); capture(f);
}
const bot = (f) => 'RB' + (f % 56 < 32 ? 'A' : '');
function goto(target, f0, maxF = 600) { // walk to an exact x
  let f = f0;
  for (; f < f0 + maxF; f++) { const d = target - mx(); if (Math.abs(d) <= 1 && m[0x57] === 0) break; frame(f, Math.abs(m[0x57]) > 0 && Math.abs(d) < 12 ? '' : d > 0 ? 'R' : 'L'); }
  return f;
}
// 1) basic moves, small
reset(); scen = 'small';
for (let f = 0; f < 600; f++) frame(f, f < 120 ? 'R' : f < 200 ? 'RB' : f < 216 ? 'L' : f < 260 ? '' : f < 290 ? 'A' : f < 360 ? '' : f < 400 ? 'LB' : f < 420 ? 'R' : '');
// 2) coin block, mushroom, grow, break brick, crouch, big moves
reset(); scen = 'grow';
let f = goto(16 * 16 + 4, 0); for (let i = 0; i < 50; i++) frame(f++, i < 25 ? 'A' : '');
f = goto(21 * 16 + 4, f); for (let i = 0; i < 40; i++) frame(f++, i < 25 ? 'A' : '');
for (let i = 0; i < 260; i++) { frame(f++, m[0x754] === 0 ? '' : 'R'); }
console.log('size after mushroom', m[0x754], m[0x756]);
f = goto(20 * 16 + 4, f); for (let i = 0; i < 60; i++) frame(f++, i < 25 ? 'A' : '');
for (let i = 0; i < 400; i++) frame(f++, i < 60 ? 'D' : i < 160 ? 'R' : i < 240 ? 'RB' : i < 256 ? 'L' : i < 300 ? 'A' : i < 340 ? 'LB' : 'R');
// 3) fire mario
scen = 'fire'; m[0x756] = 2;
for (let i = 0; i < 300; i++) frame(f++, (i % 20 < 3 ? 'B' : '') + (i < 150 ? 'R' : i < 200 ? 'L' : '') + (i > 220 && i < 240 ? 'A' : ''));
// 4) goomba stomp (small)
reset(); scen = 'goomba'; enemiesOff = false;
f = 0; for (; f < 200 && cam() < 110; f++) frame(f, 'R');
for (let i = 0; i < 400; i++) { let k = ''; for (let s = 0; s < 5; s++) if (m[0x0f + s] && m[0x16 + s] === 6) { const d = m[0x6e + s] * 256 + m[0x87 + s] - mx(); if (d > 0 && d < 30) k = 'A'; } if (m[0x1d] !== 0 && m[0x9f] >= 0x80) k = 'A'; frame(f++, k); }
// 5) koopa: run there with enemies off except koopa (id 0)
reset(); scen = 'koopa'; enemiesOff = true; keepIds = new Set([0]);
f = 0; for (; f < 3000 && mx() < 1560; f++) frame(f, bot(f));
f = goto(1600, f);
for (let i = 0; i < 900; i++) {
  let k = ''; let kx = null;
  for (let s = 0; s < 5; s++) if (m[0x0f + s] && m[0x16 + s] === 0) kx = m[0x6e + s] * 256 + m[0x87 + s];
  if (kx !== null) { const d = kx - mx(); if (i < 300 && d > 0 && d < 28) k = 'A'; if (i >= 500 && i < 520) k = 'A'; if (i > 700) k = d > 0 ? 'R' : 'L'; }
  frame(f++, k);
}
// 6) star brick (col 101) and hidden 1-up (col 64)
reset(); scen = 'items'; enemiesOff = true; keepIds = new Set();
f = 0; for (; f < 3000 && mx() < 960; f++) frame(f, bot(f));
f = goto(64 * 16 + 4, f); for (let i = 0; i < 40; i++) frame(f++, 'A');
for (let i = 0; i < 200; i++) frame(f++, '');
for (; f < 6000 && mx() < 1560; f++) frame(f, bot(f));
f = goto(101 * 16 + 4, f); for (let i = 0; i < 40; i++) frame(f++, i < 25 ? 'A' : '');
for (let i = 0; i < 300; i++) frame(f++, i < 150 ? '' : 'R');
// 7) flagpole + castle
reset(); scen = 'flag'; enemiesOff = true;
f = 0; for (; f < 5000 && m[0x0e] !== 4 && m[0x0e] !== 5; f++) frame(f, bot(f));
for (let i = 0; i < 700; i++) { m[0x7f8] = 0; m[0x7f9] = 0; m[0x7fa] = 1; btn(''); nes.frame(); capture(f++); }
console.log('clusters', clusters.size);
fs.mkdirSync(`${out}/spr`, { recursive: true });
const meta = [];
for (const c of clusters.values()) {
  savePNG(`${out}/spr/${c.id}.png`, c.w, c.h, (x, y) => { const v = c.idx[y * c.w + x]; if (!v) return [0, 0, 0, 0]; return [...bgr(c.pal[v]), 255]; });
  meta.push({ id: c.id, scen: c.scen, tag: c.tag, w: c.w, h: c.h, count: c.count, ax: c.ax, ay: c.ay, idx: Array.from(c.idx), pal: c.pal });
}
fs.writeFileSync(`${out}/spr/meta.json`, JSON.stringify(meta));
// sprite pattern table sheet (indexed, greys) for score digits etc.
savePNG(`${out}/sp_tiles.png`, 128, 128, (x, y) => { const t = p.ptTile[p.f_spPatternTable * 256 + (y >> 3) * 16 + (x >> 3)]; const c = [0, 90, 170, 255][t.pix[(y & 7) * 8 + (x & 7)]]; return [c, c, c, 255]; });
savePNG(`${out}/bg_tiles.png`, 128, 128, (x, y) => { const t = p.ptTile[p.f_bgPatternTable * 256 + (y >> 3) * 16 + (x >> 3)]; const c = [0, 90, 170, 255][t.pix[(y & 7) * 8 + (x & 7)]]; return [c, c, c, 255]; });
fs.writeFileSync(`${out}/palettes.json`, JSON.stringify({ spr: Array.from(p.sprPalette), img: Array.from(p.imgPalette), nes: Array.from({ length: 64 }, (_, i) => p.palTable.getEntry(i)) }));
