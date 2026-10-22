// Replays the stage-1 bot run and catalogs sprite metasprites + dynamic BG cells.
import { boot, savePNG, press, Controller } from './emu.mjs';
import fs from 'node:fs';
const [rom, out, maxF = '12000'] = process.argv.slice(2);
const { nes } = boot(rom);
const C = Controller; const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
run(240); press(nes, C.BUTTON_START, 6); run(60); press(nes, C.BUTTON_START, 6); run(520);
const p = nes.ppu, m = nes.cpu.mem;
let worldX = 0, prevScroll = 0, stuck = 0, bestX = 0;
const bgr = (c) => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
// ---- sprites
const clusters = new Map(); const track = [];
function spriteTilePix(idx, row, col, flipH, flipV) {
  // 8x16 sprites
  let r = flipV ? 15 - row : row; const bank = idx & 1; const top = (idx & 0xfe) + (r >= 8 ? 1 : 0);
  const t = p.ptTile[bank * 256 + top]; const c = flipH ? 7 - col : col; return t.pix[(r & 7) * 8 + c];
}
function captureSprites(f) {
  const sp = [];
  for (let i = 0; i < 64; i++) { const y = p.spriteMem[i * 4]; if (y >= 0xef) continue; sp.push({ i, y: y + 1, t: p.spriteMem[i * 4 + 1], a: p.spriteMem[i * 4 + 2], x: p.spriteMem[i * 4 + 3] }); }
  const par = sp.map((_, i) => i); const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) {
    const A = sp[i], B = sp[j];
    if (A.x < B.x + 8 + 1 && B.x < A.x + 8 + 1 && A.y < B.y + 16 + 1 && B.y < A.y + 16 + 1) par[find(i)] = find(j);
  }
  const groups = new Map(); sp.forEach((s, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  for (const g of groups.values()) {
    const x0 = Math.min(...g.map((s) => s.x)), y0 = Math.min(...g.map((s) => s.y));
    const x1 = Math.max(...g.map((s) => s.x)) + 8, y1 = Math.max(...g.map((s) => s.y)) + 16;
    const sig = g.map((s) => `${s.x - x0},${s.y - y0},${s.t},${s.a & 0xc3}`).sort().join('|');
    const palSig = Array.from({ length: 16 }, (_, k) => p.sprPalette[k]).join(',');
    const key = sig + '#' + palSig;
    let c = clusters.get(key);
    if (!c) {
      const w = x1 - x0, h = y1 - y0; const rgba = new Uint8Array(w * h * 4);
      // draw in reverse OAM order so lower index wins
      for (const s of [...g].sort((a, b) => b.i - a.i)) {
        const fh = s.a & 0x40, fv = s.a & 0x80, pal = (s.a & 3) * 4;
        for (let r = 0; r < 16; r++) for (let q = 0; q < 8; q++) {
          const v = spriteTilePix(s.t, r, q, fh, fv); if (!v) continue;
          const px = s.x - x0 + q, py = s.y - y0 + r, k = (py * w + px) * 4; const [R, G, B] = bgr(p.sprPalette[pal + v]);
          rgba[k] = R; rgba[k + 1] = G; rgba[k + 2] = B; rgba[k + 3] = 255;
        }
      }
      c = { id: clusters.size, pal: g[0].a & 3, w, h, rgba, count: 0, first: f, wx: worldX + x0, sy: y0, n: g.length };
      clusters.set(key, c);
    }
    c.count++; c.last = f; track.push([c.id, worldX + x0, y0, f, x1 - x0, y1 - y0]);
  }
}
// ---- dynamic BG 16x16 cells
const cells = new Map();
function captureBG(f, scroll) {
  for (let sx = 16; sx < 240; sx += 16) {
    const wx = (worldX + sx) & ~15; const X = (wx - worldX + scroll) % 512; if (X & 15) continue;
    const nt = p.ntable1[X >= 256 ? 1 : 0]; const tx = (X % 256) >> 3;
    for (let ty = 0; ty < 30; ty += 2) {
      const n = p.nameTable[nt]; const ids = [n.getTileIndex(tx, ty), n.getTileIndex(tx + 1, ty), n.getTileIndex(tx, ty + 1), n.getTileIndex(tx + 1, ty + 1)];
      const att = n.getAttrib(tx, ty); const key = `${wx},${ty * 8}`; const sig = ids.join(',') + ':' + att;
      let c = cells.get(key); if (!c) { c = { sigs: new Map() }; cells.set(key, c); }
      if (!c.sigs.has(sig)) {
        const rgba = new Uint8Array(16 * 16 * 4);
        for (let yy = 0; yy < 16; yy++) for (let xx = 0; xx < 16; xx++) {
          const ti = ids[(yy >> 3) * 2 + (xx >> 3)]; const v = p.ptTile[p.f_bgPatternTable * 256 + ti].pix[(yy & 7) * 8 + (xx & 7)];
          const [R, G, B] = bgr(p.imgPalette[v ? att + v : 0]); const k = (yy * 16 + xx) * 4; rgba[k] = R; rgba[k + 1] = G; rgba[k + 2] = B; rgba[k + 3] = 255;
        }
        c.sigs.set(sig, { f, rgba, ids });
      }
    }
  }
}
const log = []; const feet = new Map(); let prevY = -1, stable = 0;
for (let f = 0; f < +maxF; f++) {
  m[0x32] = 2;
  nes.buttonDown(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_B);
  for (const b of [C.BUTTON_A, C.BUTTON_DOWN, C.BUTTON_LEFT, C.BUTTON_UP]) nes.buttonUp(1, b);
  const ph = f % 50;
  if (stuck < 150) { if (ph < 12 && f % 100 < 50) nes.buttonDown(1, C.BUTTON_A); }
  else {
    const mode = Math.floor(stuck / 120) % 4, t = stuck % 120;
    if (mode === 0) { if (t % 10 < 4) nes.buttonDown(1, C.BUTTON_A); }
    else if (mode === 1) { nes.buttonUp(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_LEFT); if (t % 10 < 4) nes.buttonDown(1, C.BUTTON_A); }
    else if (mode === 2) { if (t > 20 && t < 30) { nes.buttonDown(1, C.BUTTON_DOWN); nes.buttonDown(1, C.BUTTON_A); } }
    else { nes.buttonDown(1, C.BUTTON_UP); if (t % 20 < 8) nes.buttonDown(1, C.BUTTON_A); }
  }
  if (f % 6 === 0) nes.buttonUp(1, C.BUTTON_B);
  nes.frame();
  const scroll = p.regH * 256 + p.regHT * 8 + p.regFH;
  const d = (scroll - prevScroll + 512) % 512; if (d < 16) worldX += d; prevScroll = scroll;
  if (worldX > bestX) { bestX = worldX; stuck = 0; } else stuck++;
  captureSprites(f); if (worldX < 3400) captureBG(f, scroll);
  log.push(worldX);
  { const Y = m[0x31a], X = m[0x334]; if (Y === prevY) stable++; else stable = 0; prevY = Y;
    if (stable > 3) { const sy = Y + 12 - 16 + 1; const X2 = (scroll + X) % 512; const nt = p.ntable1[X2 >= 256 ? 1 : 0];
      if (sy >= 0 && sy < 240) { const ti = p.nameTable[nt].getTileIndex((X2 % 256) >> 3, sy >> 3); const k = ti.toString(16) + '@' + ((sy & 7)); feet.set(k, (feet.get(k) || 0) + 1); } } }
}
fs.mkdirSync(`${out}/spr`, { recursive: true }); fs.mkdirSync(`${out}/cells`, { recursive: true });
const meta = [];
for (const c of clusters.values()) {
  savePNG(`${out}/spr/${c.id}.png`, c.w, c.h, (x, y) => { const k = (y * c.w + x) * 4; return [c.rgba[k], c.rgba[k + 1], c.rgba[k + 2], c.rgba[k + 3]]; });
  meta.push({ id: c.id, pal: c.pal, w: c.w, h: c.h, count: c.count, first: c.first, last: c.last, wx: c.wx, sy: c.sy, n: c.n });
}
fs.writeFileSync(`${out}/spr/meta.json`, JSON.stringify(meta));
const dyn = [];
for (const [key, c] of cells) {
  if (c.sigs.size < 2) continue; const [wx, wy] = key.split(',').map(Number); let k = 0; const frames = [];
  for (const s of c.sigs.values()) { const fn = `${wx}_${wy}_${k++}.png`; savePNG(`${out}/cells/${fn}`, 16, 16, (x, y) => { const i = (y * 16 + x) * 4; return [s.rgba[i], s.rgba[i + 1], s.rgba[i + 2], 255]; }); frames.push({ fn, f: s.f, ids: s.ids }); }
  dyn.push({ wx, wy, frames });
}
fs.writeFileSync(`${out}/cells/dyn.json`, JSON.stringify(dyn));
fs.writeFileSync(`${out}/worldx.json`, JSON.stringify(log)); fs.writeFileSync(`${out}/track.json`, JSON.stringify(track));
console.log([...feet.entries()].sort((a,b)=>b[1]-a[1]).slice(0,40).map(e=>e.join(':')).join(' '));
console.log('clusters', clusters.size, 'dynamic cells', dyn.length);
