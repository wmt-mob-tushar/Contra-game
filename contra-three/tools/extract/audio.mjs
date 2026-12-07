// Records original NES audio (title + stage 1 BGM) to WAV via jsnes APU.
import { NES, Controller as C } from '/home/wmt-tushar/WMT/WorkSpace/Demo/contra-three/node_modules/jsnes/src/index.js';
import fs from 'node:fs';
const [romPath, out] = process.argv.slice(2);
const SR = 44100;
let buf = [], rec = false;
const nes = new NES({ sampleRate: SR, onFrame() {}, onAudioSample(l, r) { if (rec) buf.push((l + r) / 2); } });
const rom = fs.readFileSync(romPath); let s = ''; for (const b of rom) s += String.fromCharCode(b); nes.loadROM(s);
const run = (n) => { for (let i = 0; i < n; i++) nes.frame(); };
function wav(path, data) {
  const n = data.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(path, b);
}
rec = true; run(1200); wav(`${out}/title.wav`, buf); buf = [];
 if (process.argv[4] === "titleonly") process.exit(0);
rec = false; nes.buttonDown(1, C.BUTTON_START); run(6); nes.buttonUp(1, C.BUTTON_START); run(60);
nes.buttonDown(1, C.BUTTON_START); run(6); nes.buttonUp(1, C.BUTTON_START);
rec = true; run(60 * 150); wav(`${out}/stage1_full.wav`, buf);
const st = JSON.stringify(nes.toJSON()); fs.writeFileSync(`${out}/after_stage_music.json`, st);
console.log('done');
