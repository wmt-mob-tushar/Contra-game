// Captures isolated player (Bill) animation frames via save-state scenarios.
import { boot, savePNG, press, Controller as C } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes } = boot(rom);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
run(240); press(nes, C.BUTTON_START, 6); run(60); press(nes, C.BUTTON_START, 6); run(640);
let p = nes.ppu, m = nes.cpu.mem;
const state0 = JSON.stringify(nes.toJSON());
const bgr = (c) => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
const BTN = { L: C.BUTTON_LEFT, R: C.BUTTON_RIGHT, U: C.BUTTON_UP, D: C.BUTTON_DOWN, A: C.BUTTON_A, B: C.BUTTON_B };
function pix(idx, row, col, fh, fv) { const r = fv ? 15 - row : row; const bank = idx & 1; const top = (idx & 0xfe) + (r >= 8 ? 1 : 0); return p.ptTile[bank * 256 + top].pix[(r & 7) * 8 + (fh ? 7 - col : col)]; }
function clusters() {
  const sp = [];
  for (let i = 0; i < 64; i++) { const y = p.spriteMem[i * 4]; if (y >= 0xef) continue; const s = { i, y: y + 1, t: p.spriteMem[i * 4 + 1], a: p.spriteMem[i * 4 + 2], x: p.spriteMem[i * 4 + 3] }; if (s.y < 34 && s.x < 64) continue; sp.push(s); }
  const par = sp.map((_, i) => i); const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) { const A = sp[i], B = sp[j]; if (A.x < B.x + 9 && B.x < A.x + 9 && A.y < B.y + 17 && B.y < A.y + 17) par[find(i)] = find(j); }
  const g = new Map(); sp.forEach((s, i) => { const r = find(i); if (!g.has(r)) g.set(r, []); g.get(r).push(s); });
  return [...g.values()].sort((a, b) => b.length - a.length);
}
function render(g) {
  const x0 = Math.min(...g.map((s) => s.x)), y0 = Math.min(...g.map((s) => s.y));
  const w = Math.max(...g.map((s) => s.x)) + 8 - x0, h = Math.max(...g.map((s) => s.y)) + 16 - y0;
  const rgba = new Uint8Array(w * h * 4);
  for (const s of [...g].sort((a, b) => b.i - a.i)) for (let r = 0; r < 16; r++) for (let q = 0; q < 8; q++) {
    const v = pix(s.t, r, q, s.a & 0x40, s.a & 0x80); if (!v) continue; const k = ((s.y - y0 + r) * w + s.x - x0 + q) * 4;
    const [R, G, B] = bgr(p.sprPalette[(s.a & 3) * 4 + v]); rgba[k] = R; rgba[k + 1] = G; rgba[k + 2] = B; rgba[k + 3] = 255;
  }
  // crop transparent margins
  let minx = w, miny = h, maxx = -1, maxy = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3]) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const cw = maxx - minx + 1, ch = maxy - miny + 1; const c = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) for (let k = 0; k < 4; k++) c[(y * cw + x) * 4 + k] = rgba[((y + miny) * w + x + minx) * 4 + k];
  return { x0: x0 + minx, y0: y0 + miny, w: cw, h: ch, rgba: c, sig: g.map((s) => `${s.x - x0},${s.y - y0},${s.t},${s.a}`).sort().join('|') };
}
const scen = {
  idle: (t) => '',
  runR: (t) => 'R',
  runL: (t) => 'L',
  jump: (t) => (t < 6 ? 'A' : '') + (t > 2 && t < 60 ? 'R' : ''),
  jumpUp: (t) => (t < 6 ? 'A' : '') + 'U',
  jumpDown: (t) => (t < 6 ? 'A' : '') + (t > 10 ? 'D' : ''),
  prone: (t) => (t < 40 ? 'D' : ''),
  proneFire: (t) => 'D' + (t % 8 < 2 ? 'B' : ''),
  up: (t) => 'U',
  upFire: (t) => 'U' + (t % 8 < 2 ? 'B' : ''),
  runUp: (t) => 'RU',
  runDown: (t) => 'RD',
  fire: (t) => (t % 8 < 2 ? 'B' : ''),
  runFire: (t) => 'R' + (t % 8 < 2 ? 'B' : ''),
  drop: (t) => (t % 40 < 4 ? 'DA' : ''),
  die: (t) => (t < 120 ? 'R' : t < 135 ? 'L' : ''),
  swim: (t) => (t < 160 ? (t % 40 < 4 ? 'DA' : '') : t < 260 ? 'L' : t < 300 ? '' : t < 340 ? 'D' : t < 380 ? 'U' + (t % 8 < 2 ? 'B' : '') : 'R' + (t % 8 < 2 ? 'B' : '')),
};
const res = {}; const ramLog = [];
fs.mkdirSync(`${out}/player`, { recursive: true });
for (const [name, fn] of Object.entries(scen)) {
  nes.fromJSON(JSON.parse(state0)); p = nes.ppu; m = nes.cpu.mem;
  const frames = new Map(); const order = [];
  const T = name === 'swim' ? 460 : name === 'drop' ? 200 : name === 'die' ? 1500 : 90;
  for (let t = 0; t < T; t++) {
    const k = fn(t); for (const [c, b] of Object.entries(BTN)) (k.includes(c) ? nes.buttonDown : nes.buttonUp).call(nes, 1, b);
    nes.frame();
    const cl = clusters(); if (!cl.length) continue; const r = render(cl[0]);
    if (r.w < 8) continue;
    ramLog.push({ x: r.x0, y: r.y0 + r.h, w: r.w, ram: Array.from(m.slice(0, 0x800)), name });
    if (!frames.has(r.sig)) { frames.set(r.sig, { ...r, t, count: 0, keys: k, ox: r.x0 - m[0x334], oy: r.y0 - m[0x31a], px: m[0x334], py: m[0x31a] }); order.push(r.sig); }
    frames.get(r.sig).count++;
  }
  res[name] = order.map((s, i) => { const f = frames.get(s); const fn2 = `${name}_${i}.png`; savePNG(`${out}/player/${fn2}`, f.w, f.h, (x, y) => { const k = (y * f.w + x) * 4; return [f.rgba[k], f.rgba[k + 1], f.rgba[k + 2], f.rgba[k + 3]]; }); return { file: fn2, w: f.w, h: f.h, x0: f.x0, y0: f.y0, ox: f.ox, oy: f.oy, px: f.px, py: f.py, t: f.t, count: f.count, keys: f.keys }; });
}
fs.writeFileSync(`${out}/player/frames.json`, JSON.stringify(res, null, 1));
// find RAM byte tracking player bottom-y and left-x
const cands = [];
for (let a = 0; a < 0x800; a++) {
  for (const [lab, get] of [['y', (e) => e.y], ['xc', (e) => e.x + (e.w >> 1)]]) {
    const offs = new Map(); for (const e of ramLog) { const o = (get(e) - e.ram[a] + 512) % 256; offs.set(o, (offs.get(o) || 0) + 1); }
    const best = Math.max(...offs.values()); if (best > ramLog.length * 0.7) cands.push(`${lab} ${a.toString(16)} ${(best / ramLog.length).toFixed(2)} off=${[...offs.entries()].find((e) => e[1] === best)[0]}`);
  }
}
console.log(cands.join('\n'));
for (const [k, v] of Object.entries(res)) console.log(k, v.length);
