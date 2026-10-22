// Auto-plays Stage 1 and stitches the scrolling background into one image.
import { boot, savePNG, saveFrame, press, Controller } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes, st } = boot(rom);
const C = Controller; const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
run(240); press(nes, C.BUTTON_START, 6); run(60); press(nes, C.BUTTON_START, 6); run(520);
const p = nes.ppu, m = nes.cpu.mem;
const MAXW = 4096 * 2; const H = 240;
const img = new Uint32Array(MAXW * H); const seen = new Uint8Array(MAXW);
const tiles = new Int16Array((MAXW / 8) * 30).fill(-1);
let worldX = 0, prevScroll = 0, stuck = 0, bestX = 0, f = 0;
function bgPixel(sx, sy, scroll) {
  const X = (scroll + sx) % 512; const nt = p.ntable1[X >= 256 ? 1 : 0];
  const tx = (X % 256) >> 3, ty = sy >> 3;
  const ti = p.nameTable[nt].getTileIndex(tx, ty); const att = p.nameTable[nt].getAttrib(tx, ty);
  const t = p.ptTile[p.f_bgPatternTable * 256 + ti];
  const v = t.pix[(sy & 7) * 8 + (X & 7)];
  return { c: p.imgPalette[v ? att + v : 0], ti };
}
for (f = 0; f < 40000; f++) {
  m[0x32] = 2; // keep lives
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
  for (let sx = (f === 0 ? 0 : 16); sx < 232; sx++) {
    const wx = worldX + sx; if (seen[wx]) continue; seen[wx] = 1;
    for (let sy = 0; sy < H; sy++) { const { c, ti } = bgPixel(sx, sy, scroll); img[sy * MAXW + wx] = c; if ((wx & 7) === 0 && (sy & 7) === 0) tiles[(sy >> 3) * (MAXW / 8) + (wx >> 3)] = ti; }
  }
  if (worldX > bestX) { bestX = worldX; stuck = 0; } else stuck++;
  if (f % 1500 === 0) saveFrame(`${out}/run_${String(f).padStart(5,'0')}.png`, st.fb);
  if (stuck > 4000) break;
  if (f % 500 === 0) console.log(f, worldX, 'lives', m[0x32]);
}
const W = worldX + 232;
console.log('frames', f, 'worldX', worldX, 'width', W);
savePNG(`${out}/stage1_bg.png`, W, H, (x, y) => { const c = img[y * MAXW + x]; return [c & 255, (c >> 8) & 255, (c >> 16) & 255, 255]; });
const tw = Math.ceil(W / 8); const tg = [];
for (let r = 0; r < 30; r++) { const row = []; for (let c = 0; c < tw; c++) row.push(tiles[r * (MAXW / 8) + c]); tg.push(row); }
fs.writeFileSync(`${out}/stage1_tiles.json`, JSON.stringify({ width: W, tiles: tg }));
saveFrame(`${out}/run_end.png`, st.fb);
