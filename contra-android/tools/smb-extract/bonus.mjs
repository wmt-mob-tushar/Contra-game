// Takes the warp pipe in 1-1 and captures the underground coin room + the exit point.
import { boot, savePNG, saveFrame, press, C, bgr } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const { nes, st } = boot(rom);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
nes.fromJSON(JSON.parse(fs.readFileSync(`${out}/state_start.json`, 'utf8')));
let p = nes.ppu, m = nes.cpu.mem;
const cam = () => m[0x71a] * 256 + m[0x71c];
const btn = (s) => { for (const [k, b] of Object.entries({ L: C.BUTTON_LEFT, R: C.BUTTON_RIGHT, D: C.BUTTON_DOWN, A: C.BUTTON_A, B: C.BUTTON_B, U: C.BUTTON_UP })) s.includes(k) ? nes.buttonDown(1, b) : nes.buttonUp(1, b); };
let f = 0;
for (; f < 3000 && cam() < 700; f++) {
  m[0x75a] = 2; for (let s = 0; s < 5; s++) m[0x0f + s] = 0;
  if (m[0xce] > 186 && m[0xb5] === 1 && m[0x1d] !== 0) { m[0xce] = 110; m[0x9f] = 0xfb; }
  btn('RB' + (f % 56 < 32 ? 'A' : '')); nes.frame();
}
console.log('cam', cam(), 'mario', m[0x6d] * 256 + m[0x86]);
// drop Mario above the warp pipe (cols 57-58)
m[0x6d] = 3; m[0x86] = 920 - 768; m[0xce] = 80; m[0x9f] = 0; m[0x1d] = 2; m[0x57] = 0;
for (let i = 0; i < 90; i++) { btn(''); nes.frame(); for (let s = 0; s < 5; s++) m[0x0f + s] = 0; }
console.log('on pipe?', m[0x6d] * 256 + m[0x86], m[0xce], 'state', m[0x1d]);
const area0 = m[0x760];
for (let i = 0; i < 400 && m[0x760] === area0; i++) { btn('D'); nes.frame(); }
console.log('area', m[0x760], 'areaType', m[0x74e]);
for (let i = 0; i < 400; i++) { btn(''); nes.frame(); if (m[0x772] === 3 && m[0x0e] === 8) break; }
run(30);
saveFrame(`${out}/bonus_frame.png`, st.fb);
console.log('in room: mario', m[0x6d] * 256 + m[0x86], m[0xce], 'cam', cam());
// stitch room (2 screens max)
const W = 512, img = new Uint32Array(W * 240); const seen = new Uint8Array(W); const cols = [];
function ntPixel(wx, sy) {
  const X = wx % 512; const n = p.nameTable[p.ntable1[X >= 256 ? 1 : 0]];
  const ti = n.getTileIndex((X % 256) >> 3, sy >> 3); const att = n.getAttrib((X % 256) >> 3, sy >> 3);
  const v = p.ptTile[p.f_bgPatternTable * 256 + ti].pix[(sy & 7) * 8 + (X & 7)]; return p.imgPalette[v ? att + v : 0];
}
const grab = () => {
  const c0 = cam();
  for (let sx = 0; sx < 256; sx++) { const wx = c0 + sx; if (wx >= W || seen[wx]) continue; seen[wx] = 1; for (let sy = 0; sy < 240; sy++) img[sy * W + wx] = sy < 32 ? p.imgPalette[0] : ntPixel(wx, sy); }
  for (let c = c0 >> 4; c <= (c0 + 255) >> 4 && c < 32; c++) { if (cols[c]) continue; const base = ((c >> 4) & 1) ? 0x5d0 : 0x500; const col = []; for (let r = 0; r < 13; r++) col.push(m[base + r * 16 + (c & 15)]); cols[c] = col; }
};
grab();
const log = [];
const area1 = m[0x760];
for (let i = 0; i < 1500 && m[0x760] === area1; i++) {
  m[0x75a] = 2;
  const x = m[0x6d] * 256 + m[0x86];
  btn(i < 200 ? (i % 40 < 20 ? 'RA' : 'R') : 'R'); nes.frame(); if (m[0x772] === 3) grab();
  log.push([i, x, m[0xce], cam(), m[0x0e]]);
}
console.log('left room at', log.at(-1));
for (let i = 0; i < 600; i++) { btn(''); nes.frame(); if (i % 60 === 0) console.log('exit', i, 'mario', m[0x6d] * 256 + m[0x86], m[0xce], 'cam', cam(), 'state', m[0x0e], 'area', m[0x760]); }
saveFrame(`${out}/bonus_exit.png`, st.fb);
let w = 0; while (seen[w]) w++;
savePNG(`${out}/bonus_bg.png`, w, 240, (x, y) => [...bgr(img[y * W + x]), 255]);
fs.writeFileSync(`${out}/bonus.json`, JSON.stringify({ width: w, cols }));
