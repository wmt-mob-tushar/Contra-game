import { boot, savePNG, press, Controller as C } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes } = boot(rom);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
run(240); press(nes, C.BUTTON_START, 6); run(60); press(nes, C.BUTTON_START, 6); run(60);
const p = nes.ppu; const base = p.f_bgPatternTable * 256;
savePNG(`${out}/font_tiles.png`, 128, 128, (x, y) => { const t = p.ptTile[base + (y >> 3) * 16 + (x >> 3)]; const v = t.pix[(y & 7) * 8 + (x & 7)]; const c = [0, 85, 170, 255][v]; return [c, c, c, 255]; });
const rows = []; for (let ty = 0; ty < 30; ty++) { const r = []; for (let tx = 0; tx < 32; tx++) r.push(p.nameTable[0].getTileIndex(tx, ty).toString(16).padStart(2, '0')); rows.push(r.join(' ')); }
console.log(rows.join('\n'));
