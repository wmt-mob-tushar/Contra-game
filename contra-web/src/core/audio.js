// Music: <audio> elements (playbackRate keeps the pitch, so Mario's "hurry" music just speeds up),
// intro -> loop hand-off. Sound effects: Phaser WebAudio (preloaded by the boot scene).
// API (same as Android Audio): play(name, speed) · stopMusic() · pauseMusic(bool) · isPlaying()
// setMuted(bool) · toggleMute() · sfx(name, gapMs) · current · release()
export class Audio {
  /**
   * @param scene  Phaser scene (for sfx)
   * @param base   asset folder, e.g. "assets/" or "assets/smb/"
   * @param sfxNames list of sfx names (loaded as `${base}sfx/<name>.wav`, key `${base}sfx/<name>`)
   * @param tracks {name: {intro?: file, loop?: file, volume}}, files in `${base}audio/`
   */
  constructor(scene, base, sfxNames, tracks) {
    this.scene = scene; this.base = base; this.sfxNames = sfxNames; this.tracks = tracks;
    this.els = []; this.active = null; this.current = null;
    this.muted = false; this.volume = 0.6; this.pausedByUser = false;
    this.last = {};
  }
  static sfxKeys(base, names) { return names.map((n) => [`${base}sfx/${n}`, `${base}sfx/${n}.wav`]); }

  _el(file, loop, speed) {
    const a = new window.Audio(`${this.base}audio/${file}`);
    a.loop = loop; a.preservesPitch = true; a.playbackRate = speed;
    a.volume = this.muted ? 0 : this.volume;
    this.els.push(a);
    return a;
  }

  play(name, speed = 1) {
    this.stopMusic();
    const t = this.tracks[name]; if (!t) return;
    this.current = name; this.pausedByUser = false; this.volume = t.volume ?? 0.6;
    const go = (a) => { this.active = a; a.play().catch(() => {}); };
    if (t.intro && t.loop) {
      const intro = this._el(t.intro, false, speed); const loop = this._el(t.loop, true, speed);
      loop.preload = 'auto';
      intro.addEventListener('ended', () => { if (this.current === name && this.active === intro) go(loop); });
      go(intro);
    } else {
      const f = t.loop || t.intro; go(this._el(f, !!t.loop, speed));
    }
  }
  isPlaying() { const a = this.active; return !!a && !a.paused && !a.ended; }
  stopMusic() { for (const a of this.els) { try { a.pause(); a.src = ''; } catch {} } this.els = []; this.active = null; this.current = null; }
  pauseMusic(p) { this.pausedByUser = p; const a = this.active; if (!a) return; if (p) a.pause(); else a.play().catch(() => {}); }
  setMuted(m) { this.muted = m; for (const a of this.els) a.volume = m ? 0 : this.volume; }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  sfx(name, gapMs = 25) {
    if (this.muted) return;
    const now = performance.now();
    const gap = { shot: 45, spread: 45, laser: 45, big: 60, explode: 60 }[name] ?? gapMs;
    if (now - (this.last[name] || 0) < gap) return;
    this.last[name] = now;
    const key = `${this.base}sfx/${name}`;
    if (this.scene.cache.audio.exists(key)) this.scene.sound.play(key, { volume: 0.9 });
  }
  release() { this.stopMusic(); }
}
