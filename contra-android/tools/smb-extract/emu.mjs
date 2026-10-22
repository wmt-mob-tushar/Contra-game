// Headless NES harness (jsnes) for SMB asset extraction.
import { NES, Controller } from './node_modules/jsnes/src/index.js';
import { PNG } from 'pngjs';
import fs from 'node:fs';
export const C = Controller;
export function boot(romPath, opts = {}) {
  const st = { fb: null };
  const nes = new NES({ onFrame: (b) => { st.fb = b; }, onAudioSample: opts.onAudioSample || (() => {}), emulateSound: !!opts.sound, sampleRate: opts.sampleRate || 44100 });
  const rom = fs.readFileSync(romPath); let s = ''; for (const b of rom) s += String.fromCharCode(b);
  nes.loadROM(s);
  return { nes, st };
}
export function savePNG(path, w, h, getRGBA) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a] = getRGBA(x, y); const i = (y * w + x) * 4; png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = a; }
  fs.writeFileSync(path, PNG.sync.write(png));
}
export function saveFrame(path, fb) { savePNG(path, 256, 240, (x, y) => { const c = fb[y * 256 + x]; return [c & 255, (c >> 8) & 255, (c >> 16) & 255, 255]; }); }
export function press(nes, btn, frames = 4) { nes.buttonDown(1, btn); for (let i = 0; i < frames; i++) nes.frame(); nes.buttonUp(1, btn); }
export const bgr = (c) => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
