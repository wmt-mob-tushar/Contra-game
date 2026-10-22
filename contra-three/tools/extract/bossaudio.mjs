import { NES, Controller as C } from '/home/wmt-tushar/WMT/WorkSpace/Demo/contra-three/node_modules/jsnes/src/index.js';
import { saveFrame } from './emu.mjs';
import fs from 'node:fs';
const [romPath, out] = process.argv.slice(2);
const SR = 44100; let buf = [], rec = false, fb;
const nes = new NES({ sampleRate: SR, onFrame(b) { fb = b; }, onAudioSample(l, r) { if (rec) buf.push((l + r) / 2); } });
const rom = fs.readFileSync(romPath); let s = ''; for (const b of rom) s += String.fromCharCode(b); nes.loadROM(s);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
function wav(path, data) {
  const n = data.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(path, b);
}
import { savePNG } from './emu.mjs';
function bgOnly(path) {
  const scroll = p.regH * 256 + p.regHT * 8 + p.regFH;
  savePNG(path, 256, 240, (sx, sy) => { const ny = sy - 16; if (ny < 0) return [0,0,0,255]; const X = (scroll + sx) % 512; const nt = p.ntable1[X >= 256 ? 1 : 0];
    const tx = (X % 256) >> 3, ty = ny >> 3; const ti = p.nameTable[nt].getTileIndex(tx, ty); const att = p.nameTable[nt].getAttrib(tx, ty);
    const v = p.ptTile[p.f_bgPatternTable * 256 + ti].pix[(ny & 7) * 8 + (X & 7)]; const c = p.imgPalette[v ? att + v : 0]; return [c & 255, (c >> 8) & 255, (c >> 16) & 255, 255]; });
}
const press = (b, n) => { nes.buttonDown(1, b); run(n); nes.buttonUp(1, b); };
run(240); press(C.BUTTON_START, 6); run(60); press(C.BUTTON_START, 6); run(520);
let p = nes.ppu, m = nes.cpu.mem; let worldX = 0, prevScroll = 0, stuck = 0, bestX = 0;
function botStep(f) {
  m[0x32] = 2;
  nes.buttonDown(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_B);
  for (const b of [C.BUTTON_A, C.BUTTON_DOWN, C.BUTTON_LEFT, C.BUTTON_UP]) nes.buttonUp(1, b);
  const ph = f % 50;
  if (stuck < 150) { if (ph < 12 && f % 100 < 50) nes.buttonDown(1, C.BUTTON_A); }
  else { const mode = Math.floor(stuck / 120) % 4, t = stuck % 120;
    if (mode === 0) { if (t % 10 < 4) nes.buttonDown(1, C.BUTTON_A); }
    else if (mode === 1) { nes.buttonUp(1, C.BUTTON_RIGHT); nes.buttonDown(1, C.BUTTON_LEFT); if (t % 10 < 4) nes.buttonDown(1, C.BUTTON_A); }
    else if (mode === 2) { if (t > 20 && t < 30) { nes.buttonDown(1, C.BUTTON_DOWN); nes.buttonDown(1, C.BUTTON_A); } }
    else { nes.buttonDown(1, C.BUTTON_UP); if (t % 20 < 8) nes.buttonDown(1, C.BUTTON_A); } }
  if (f % 6 === 0) nes.buttonUp(1, C.BUTTON_B);
  nes.frame();
  const scroll = p.regH * 256 + p.regHT * 8 + p.regFH; const d = (scroll - prevScroll + 512) % 512; if (d < 16) worldX += d; prevScroll = scroll;
  if (worldX > bestX) { bestX = worldX; stuck = 0; } else stuck++;
}
let f = 0; while (!(worldX >= 3040)) botStep(f++);
console.log('boss reached at', f);
// keep going a bit until music changes (arrival)
for (let i = 0; i < 30; i++) botStep(f++);
const st = JSON.stringify(nes.toJSON());
// (a) idle recording, lives pinned
rec = true; for (let i = 0; i < 60 * 40; i++) { m[0x32] = 2; for (const b of [0,1,2,3,4,5,6,7]) nes.buttonUp(1, b); nes.buttonDown(1, C.BUTTON_LEFT); nes.frame(); }
rec = false; wav(`${out}/boss_idle.wav`, buf); buf = [];
// (b) bot fights until stage changes
nes.fromJSON(JSON.parse(st)); p = nes.ppu; m = nes.cpu.mem; rec = true; const env = [];
for (let i = 0; i < 60 * 82; i++) { botStep(f + i); if (i >= 60*60 && i % 30 === 0) { saveFrame(`${out}/bf_${String(i).padStart(5, '0')}.png`, fb); bgOnly(`${out}/bg_${String(i).padStart(5, '0')}.png`); } }
wav(`${out}/boss_fight.wav`, buf);
