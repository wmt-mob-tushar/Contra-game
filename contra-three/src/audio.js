// Music: original NES tracks captured from the ROM, played with howler.js.
// Sound effects: synthesized NES-style with Tone.js.
import { Howl, Howler } from 'howler';
import * as Tone from 'tone';

const LOOP_START = 8720;   // ms into stage1.ogg where the jungle theme loops
const LOOP_LEN = 49520;

export class Audio {
  constructor() {
    this.ready = false; this.muted = false; this.current = null;
    const base = 'assets/audio/';
    this.tracks = {
      title: new Howl({ src: [base + 'title.ogg'], volume: 0.55 }),
      stage: new Howl({ src: [base + 'stage1.ogg'], volume: 0.5, sprite: { intro: [0, LOOP_START], loop: [LOOP_START, LOOP_LEN, true] } }),
      clear: new Howl({ src: [base + 'clear.ogg'], volume: 0.6 }),
      gameover: new Howl({ src: [base + 'gameover.ogg'], volume: 0.6 }),
    };
    this.last = {};
  }
  async unlock() {
    if (this.ready) return;
    try { await Tone.start(); this.initSfx(); this.ready = true; } catch { /* audio blocked */ }
  }
  initSfx() {
    const out = new Tone.Volume(-10).toDestination();
    this.out = out;
    this.shot = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.01 } }).connect(out);
    this.blip = new Tone.Synth({ oscillator: { type: 'pulse', width: 0.25 }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.01 } }).connect(out);
    const lp = new Tone.Filter(2200, 'lowpass').connect(out);
    this.noise = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.35, sustain: 0, release: 0.05 } }).connect(lp);
    this.boom = new Tone.MembraneSynth({ pitchDecay: 0.06, octaves: 5, envelope: { attack: 0.001, decay: 0.35, sustain: 0 } }).connect(out);
    this.tri = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.004, decay: 0.12, sustain: 0.1, release: 0.05 } }).connect(out);
    const hp = new Tone.Filter(1500, 'highpass').connect(out);
    this.hiss = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.002, decay: 0.18, sustain: 0, release: 0.02 } }).connect(hp);
  }
  t(key, gap = 0.012) {
    const now = Tone.now(); const t = Math.max(now + 0.005, (this.last[key] || 0) + gap); this.last[key] = t; return t;
  }
  sfx(name) {
    if (!this.ready || this.muted) return;
    try {
      switch (name) {
        case 'shot': { const t = this.t('shot', 0.04); this.shot.triggerAttackRelease(1500, 0.045, t); this.shot.frequency.exponentialRampToValueAtTime(260, t + 0.045); break; }
        case 'spread': { const t = this.t('shot', 0.04); this.shot.triggerAttackRelease(900, 0.06, t); this.shot.frequency.exponentialRampToValueAtTime(140, t + 0.06); break; }
        case 'laser': { const t = this.t('shot', 0.04); this.shot.triggerAttackRelease(2600, 0.14, t); this.shot.frequency.exponentialRampToValueAtTime(700, t + 0.14); break; }
        case 'tink': { const t = this.t('blip', 0.03); this.blip.triggerAttackRelease(2400, 0.025, t); break; }
        case 'hit': { const t = this.t('blip', 0.03); this.blip.triggerAttackRelease(700, 0.04, t); break; }
        case 'enemyshot': { const t = this.t('blip', 0.03); this.blip.triggerAttackRelease(1100, 0.03, t); break; }
        case 'explode': { this.noise.triggerAttackRelease(0.25, this.t('noise', 0.05)); this.boom.triggerAttackRelease(70, 0.25, this.t('boom', 0.05)); break; }
        case 'big': { this.noise.triggerAttackRelease(0.6, this.t('noise', 0.05)); this.boom.triggerAttackRelease(45, 0.5, this.t('boom', 0.05)); break; }
        case 'splash': this.hiss.triggerAttackRelease(0.15, this.t('hiss', 0.05)); break;
        case 'pickup': { let t = this.t('tri', 0.3); for (const n of ['C5', 'E5', 'G5', 'C6', 'E6']) { this.tri.triggerAttackRelease(n, 0.05, t); t += 0.055; } this.last.tri = t; break; }
        case 'death': { let t = this.t('tri', 0.5); for (const n of ['G4', 'E4', 'C4', 'G3', 'C3']) { this.tri.triggerAttackRelease(n, 0.08, t); t += 0.085; } this.last.tri = t; break; }
        case 'konami': { let t = this.t('tri', 0.5); for (const n of ['C5', 'G5', 'C6', 'G6']) { this.tri.triggerAttackRelease(n, 0.07, t); t += 0.08; } this.last.tri = t; break; }
        case 'pause': { const t = this.t('blip', 0.1); this.blip.triggerAttackRelease(1600, 0.06, t); this.blip.triggerAttackRelease(1200, 0.06, t + 0.08); this.last.blip = t + 0.08; break; }
      }
    } catch { /* scheduling collisions are harmless */ }
  }
  play(name) {
    this.stopMusic();
    const h = this.tracks[name]; this.current = name;
    if (name === 'stage') {
      const id = h.play('intro');
      h.once('end', () => { if (this.current === 'stage') h.play('loop'); }, id);
    } else h.play();
  }
  stopMusic() { for (const h of Object.values(this.tracks)) h.stop(); this.current = null; }
  pauseMusic(p) { const h = this.tracks[this.current]; if (!h) return; if (p) h.pause(); else h.play(); }
  toggleMute() { this.muted = !this.muted; Howler.mute(this.muted); return this.muted; }
}
