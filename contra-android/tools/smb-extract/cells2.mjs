// Reads the nametable tile ids + palettes for the interactive metatiles, and renders them from CHR.
import { boot, savePNG, C, bgr } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes } = boot(rom);
nes.fromJSON(JSON.parse(fs.readFileSync(`${out}/state_start.json`, 'utf8')));
let p = nes.ppu, m = nes.cpu.mem;
const mx = () => m[0x6d] * 256 + m[0x86];
const btn = (s) => { for (const [k, b] of Object.entries({ L: C.BUTTON_LEFT, R: C.BUTTON_RIGHT, D: C.BUTTON_DOWN, A: C.BUTTON_A, B: C.BUTTON_B })) s.includes(k) ? nes.buttonDown(1, b) : nes.buttonUp(1, b); };
const step = (k) => { for (let s = 0; s < 5; s++) m[0x0f + s] = 0; m[0x75a] = 2; m[0x7f8] = 4; btn(k); nes.frame(); };
const cell = (col, row) => { const X = (col * 16) % 512; const n = p.nameTable[p.ntable1[X >= 256 ? 1 : 0]]; const tx = (X % 256) >> 3, ty = (32 + row * 16) >> 3; return { t: [n.getTileIndex(tx, ty), n.getTileIndex(tx + 1, ty), n.getTileIndex(tx, ty + 1), n.getTileIndex(tx + 1, ty + 1)], att: n.getAttrib(tx, ty) }; };
const res = {};
const tilePix = (t) => p.ptTile[p.f_bgPatternTable * 256 + t].pix;
function save(name, c, palOverride) {
  const pal = palOverride || [0, 1, 2, 3].map((v) => p.imgPalette[c.att + v]);
  res[name] = { tiles: c.t.map((x) => x.toString(16)), att: c.att, pal: pal.map((x) => x) };
  savePNG(`${out}/mt_${name}.png`, 16, 16, (x, y) => { const v = tilePix(c.t[(y >> 3) * 2 + (x >> 3)])[(y & 7) * 8 + (x & 7)]; return v ? [...bgr(pal[v]), 255] : [0, 0, 0, 0]; });
}
for (let i = 0; i < 150; i++) step('R');
save('q', cell(16, 7)); save('brick', cell(20, 7)); save('ground', cell(5, 11));
const q = cell(16, 7);
for (const [i, c] of [0x27, 0x17, 0x07].entries()) { const pal = [0, 1, 2, 3].map((v) => p.imgPalette[q.att + v]); pal[1] = p.palTable.getEntry(c); save('q' + i, q, pal); }
// hit the ? block at 16 for the used block
for (let i = 0; i < 300 && Math.abs(mx() - 260) > 2; i++) step(mx() < 260 ? 'L' : 'R');
for (let i = 0; i < 20; i++) step('');
for (let i = 0; i < 60; i++) step(i < 20 ? 'A' : '');
save('used', cell(16, 7));
console.log('palettes img', Array.from(p.imgPalette).map((c) => c.toString(16)));
// bonus room
m[0x6d] = 3; m[0x86] = 920 - 768; m[0xce] = 80; m[0x9f] = 0; m[0x1d] = 2; m[0x57] = 0;
for (let i = 0; i < 90; i++) step('');
for (let i = 0; i < 300 && m[0x74e] !== 2; i++) step('D');
for (let i = 0; i < 300; i++) step('');
save('coin', cell(5, 4)); save('bbrick', cell(4, 0)); save('bground', cell(4, 11));
const c = cell(5, 4);
for (const [i, cc] of [0x27, 0x17, 0x07].entries()) { const pal = [0, 1, 2, 3].map((v) => p.imgPalette[c.att + v]); pal[1] = p.palTable.getEntry(cc); save('coin' + i, c, pal); }
console.log('ug palettes', Array.from(p.imgPalette).map((c) => c.toString(16)));
fs.writeFileSync(`${out}/metatiles.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.tiles.join(' ') + ' att' + v.att]))));
