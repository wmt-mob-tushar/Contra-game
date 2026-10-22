// Records SMB music and sound effects straight from the APU by poking the sound-engine queues.
import { boot, C } from './emu.mjs';
import fs from 'node:fs';
const [rom, out] = process.argv.slice(2);
const SR = 44100; let buf = [], rec = false;
const { nes } = boot(rom, { sound: true, sampleRate: SR, onAudioSample(l, r) { if (rec) buf.push((l + r) / 2); } });
nes.fromJSON(JSON.parse(fs.readFileSync(`${out}/state_start.json`, 'utf8')));
const m = nes.cpu.mem;
const frame = () => { m[0x75a] = 2; m[0x7f8] = 4; m[0x7f9] = 0; m[0x7fa] = 0; for (let s = 0; s < 5; s++) m[0x0f + s] = 0; nes.frame(); };
const run = (n) => { for (let i = 0; i < n; i++) frame(); };
function wav(path, data) {
  const n = data.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(path, b);
}
fs.mkdirSync(`${out}/audio`, { recursive: true });
function silence() { m[0xfb] = 0x80; frame(); m[0xfc] = 0x80; run(90); }
function record(name, addr, val, frames) {
  silence(); buf = []; rec = true; m[addr] = val; run(frames); rec = false; wav(`${out}/audio/${name}.wav`, buf);
  console.log(name, (buf.length / SR).toFixed(2) + 's');
}
// music
record('overworld', 0xfb, 0x01, 60 * 100);
record('underground', 0xfb, 0x04, 60 * 40);
record('star', 0xfb, 0x40, 60 * 20);
record('death', 0xfc, 0x01, 60 * 4);
record('gameover', 0xfc, 0x02, 60 * 6);
record('flag', 0xfc, 0x20, 60 * 7);
record('hurry', 0xfc, 0x40, 60 * 4);
record('castle_clear', 0xfc, 0x08, 60 * 7);
// sound effects (square 1, square 2, noise queues)
const SFX = { jump_small: [0xff, 0x80], flagpole: [0xff, 0x40], fireball: [0xff, 0x20], pipe: [0xff, 0x10], kick: [0xff, 0x08], stomp: [0xff, 0x04], bump: [0xff, 0x02], jump_big: [0xff, 0x01],
  oneup: [0xfe, 0x40], powerup: [0xfe, 0x20], tick: [0xfe, 0x10], firework: [0xfe, 0x08], vine: [0xfe, 0x04], sprout: [0xfe, 0x02], coin: [0xfe, 0x01], brick: [0xfd, 0x01] };
for (const [name, [a, v]] of Object.entries(SFX)) record('sfx_' + name, a, v, name === 'flagpole' ? 90 : name === 'oneup' || name === 'powerup' ? 70 : 50);
