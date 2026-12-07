// Auto-plays World 1-1, stitching the background, the metatile (block) grid and enemy spawns.
import { boot, savePNG, saveFrame, press, C, bgr } from './emu.mjs';
import fs from 'node:fs';
const [rom, out, mode = 'main'] = process.argv.slice(2);
const { nes, st } = boot(rom);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
let p = nes.ppu, m = nes.cpu.mem;
run(120); press(nes, C.BUTTON_START, 6);
while (!(m[0x772] === 3 && m[0x86] === 40 && m[0xce] === 176)) nes.frame();
run(10);
fs.writeFileSync(`${out}/state_start.json`, JSON.stringify(nes.toJSON()));
const MAXW = 4096; const img = new Uint32Array(MAXW * 240); const seen = new Uint8Array(MAXW);
const cols = []; const spawns = []; const seenEnemy = new Set(); const marioLog = [];
const cam = () => m[0x71a] * 256 + m[0x71c];
function ntPixel(wx, sy) {
  const X = wx % 512; const n = p.nameTable[p.ntable1[X >= 256 ? 1 : 0]];
  const tx = (X % 256) >> 3, ty = sy >> 3; const ti = n.getTileIndex(tx, ty); const att = n.getAttrib(tx, ty);
  const v = p.ptTile[p.f_bgPatternTable * 256 + ti].pix[(sy & 7) * 8 + (X & 7)];
  return p.imgPalette[v ? att + v : 0];
}
let best = 0, stuck = 0, f = 0, area = m[0x760];
for (f = 0; f < 20000; f++) {
  m[0x75a] = 2; m[0x7f8] = 4; m[0x7f9] = 0; m[0x7fa] = 0;
  for (const b of [C.BUTTON_A, C.BUTTON_LEFT, C.BUTTON_DOWN]) nes.buttonUp(1, b);
  nes.buttonDown(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_B);
  if (stuck < 60) { if (f % 56 < 32) nes.buttonDown(1, C.BUTTON_A); }
  else { const t = stuck % 90; if (t < 30) { nes.buttonUp(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_LEFT); } else if (t > 40 && t < 75) nes.buttonDown(1, C.BUTTON_A); }
  if (m[0xce] > 186 && m[0xb5] === 1 && m[0x1d] !== 0) { m[0xce] = 110; m[0x9f] = 0xfb; m[0x433] = 0; }
  nes.frame();
  // record enemies when they appear, then switch them off so the bot survives
  for (let s = 0; s < 5; s++) {
    if (!m[0x0f + s]) continue;
    const id = m[0x16 + s], ex = m[0x6e + s] * 256 + m[0x87 + s], ey = m[0xcf + s];
    const key = `${id}@${ex >> 4}`;
    if (!seenEnemy.has(key)) { seenEnemy.add(key); spawns.push({ id, x: ex, y: ey, f }); }
    if (id !== 0x30 && id !== 0x31 && mode === 'main') m[0x0f + s] = 0;  // keep the flag (0x30)
  }
  const c0 = cam();
  if (m[0x772] === 3 && m[0x760] === area) {
    for (let sx = 0; sx < 256; sx++) {
      const wx = c0 + sx; if (wx >= MAXW || seen[wx]) continue; seen[wx] = 1;
      for (let sy = 0; sy < 240; sy++) img[sy * MAXW + wx] = sy < 32 ? p.imgPalette[0] : ntPixel(wx, sy);
    }
    for (let c = c0 >> 4; c <= (c0 + 255) >> 4; c++) {
      if (cols[c]) continue;
      const base = ((c >> 4) & 1) ? 0x5d0 : 0x500; const col = [];
      for (let r = 0; r < 13; r++) col.push(m[base + r * 16 + (c & 15)]);
      cols[c] = col;
    }
  }
  marioLog.push([f, m[0x6d] * 256 + m[0x86], m[0xce], m[0x772], m[0x760], m[0x0e], c0]);
  if (c0 > best) { best = c0; stuck = 0; } else stuck++;
  if (f % 600 === 0) { console.log(f, 'cam', c0, 'mario', m[0x6d] * 256 + m[0x86], m[0xce], 'state', m[0x0e], 'area', m[0x760], 'lvl', m[0x75c]); saveFrame(`${out}/run_${String(f).padStart(5, '0')}.png`, st.fb); }
  if (m[0x760] !== area || m[0x75c] !== 0) { console.log('area changed at', f); break; }
  if (stuck > 1500) { console.log('stuck end'); break; }
}
let W = 0; while (seen[W]) W++;
console.log('width', W, 'cols', cols.length);
savePNG(`${out}/w11_bg.png`, W, 240, (x, y) => [...bgr(img[y * MAXW + x]), 255]);
fs.writeFileSync(`${out}/w11.json`, JSON.stringify({ width: W, cols, spawns }));
fs.writeFileSync(`${out}/mario_log.json`, JSON.stringify(marioLog));
