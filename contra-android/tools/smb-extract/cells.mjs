// Grabs animated background cells (? block, used block, coins), title screen and HUD tiles.
import { boot, savePNG, saveFrame, press, C, bgr } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes, st } = boot(rom);
let p = nes.ppu, m = nes.cpu.mem;
for (let i = 0; i < 100; i++) nes.frame();
// title: background only (nametable 0)
const tp = []; for (let y = 0; y < 240; y++) for (let x = 0; x < 256; x++) { const n = p.nameTable[0]; const ti = n.getTileIndex(x >> 3, y >> 3); const att = n.getAttrib(x >> 3, y >> 3); const v = p.ptTile[p.f_bgPatternTable * 256 + ti].pix[(y & 7) * 8 + (x & 7)]; tp.push(p.imgPalette[v ? att + v : 0]); }
savePNG(`${out}/title_bg.png`, 256, 240, (x, y) => [...bgr(tp[y * 256 + x]), 255]);
saveFrame(`${out}/title_frame.png`, st.fb);
const rows = []; for (let ty = 0; ty < 30; ty++) { const r = []; for (let tx = 0; tx < 32; tx++) r.push(p.nameTable[0].getTileIndex(tx, ty).toString(16).padStart(2, '0')); rows.push(r.join(' ')); }
fs.writeFileSync(`${out}/title_nt.txt`, rows.join('\n'));
fs.writeFileSync(`${out}/hud_palette.json`, JSON.stringify(Array.from(p.imgPalette)));
nes.fromJSON(JSON.parse(fs.readFileSync(`${out}/state_start.json`, 'utf8'))); p = nes.ppu; m = nes.cpu.mem;
const cam = () => m[0x71a] * 256 + m[0x71c];
const cellsSeen = new Map();
const grabCell = (name, wx, sy) => { const sx = wx - cam(); if (sx < 0 || sx > 240) return; const px = []; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px.push(st.fb[(sy + y) * 256 + sx + x]); const k = name + px.join(','); if (!cellsSeen.has(k)) cellsSeen.set(k, { name, px }); };
for (let f = 0; f < 400; f++) {
  for (let s = 0; s < 5; s++) m[0x0f + s] = 0;
  const x = m[0x6d] * 256 + m[0x86];
  let k = x < 16 * 16 + 4 ? 'R' : '';
  if (f > 200 && f < 215) k = 'A';
  for (const [b, v] of Object.entries({ R: C.BUTTON_RIGHT, A: C.BUTTON_A })) k.includes(b) ? nes.buttonDown(1, v) : nes.buttonUp(1, v);
  nes.frame();
  if (f < 200) { grabCell('q', 16 * 16, 144); grabCell('brick', 20 * 16, 144); }
  if (f > 330) grabCell('used', 16 * 16, 144);
}
let i = 0; for (const c of cellsSeen.values()) { savePNG(`${out}/cell_${c.name}_${i++}.png`, 16, 16, (x, y) => [...bgr(c.px[y * 16 + x]), 255]); }
console.log([...cellsSeen.values()].map((c) => c.name).join(' '));
