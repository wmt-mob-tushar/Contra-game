package com.wmt.contra

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.media.SoundPool
import android.os.Build
import android.os.SystemClock

/** A music track: optional intro file followed by a looping file (or a single one-shot file). */
class Track(val intro: String?, val loop: String?, val volume: Float = 0.6f)

/**
 * Music: the original NES tracks (captured from the ROMs) via MediaPlayer, with a gapless
 * intro -> loop hand-off. Sound effects: SoundPool. One instance per game.
 */
class Audio(private val ctx: Context, private val dir: String, sfxNames: List<String>, private val tracks: Map<String, Track>) {
    private val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_GAME)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build()
    private val pool = SoundPool.Builder().setMaxStreams(10).setAudioAttributes(attrs).build()
    private val sfxIds = HashMap<String, Int>()
    private val lastPlay = HashMap<String, Long>()
    private val players = ArrayList<MediaPlayer>()
    var current: String? = null
        private set
    private var active: MediaPlayer? = null   // the player that is (or should be) sounding
    private var pausedByUser = false
    private var volume = 0.6f
    var muted = false
        private set

    init {
        for (name in sfxNames) {
            try { ctx.assets.openFd("${dir}sfx/$name.wav").use { sfxIds[name] = pool.load(it, 1) } } catch (_: Exception) {}
        }
    }

    private fun player(file: String, loop: Boolean, vol: Float, speed: Float): MediaPlayer {
        val mp = MediaPlayer()
        mp.setAudioAttributes(attrs)
        ctx.assets.openFd("${dir}audio/$file").use { mp.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
        mp.isLooping = loop
        mp.prepare()
        if (speed != 1f && Build.VERSION.SDK_INT >= 23) try { mp.playbackParams = PlaybackParams().setSpeed(speed).setPitch(1f) } catch (_: Exception) {}
        val v = if (muted) 0f else vol
        mp.setVolume(v, v)
        mp.setOnErrorListener { _, _, _ -> true }
        return mp
    }

    /** Starts a track; [speed] > 1 plays it faster at the same pitch (Mario's "hurry" music). */
    fun play(name: String, speed: Float = 1f) {
        stopMusic()
        val t = tracks[name] ?: return
        current = name; pausedByUser = false; volume = t.volume
        try {
            if (t.intro != null && t.loop != null) {
                val intro = player(t.intro, false, t.volume, speed)
                val loop = player(t.loop, true, t.volume, speed)
                intro.setNextMediaPlayer(loop)
                intro.setOnCompletionListener { active = loop }
                players += intro; players += loop
                active = intro; intro.start()
            } else {
                val file = t.loop ?: t.intro ?: return
                player(file, t.loop != null, t.volume, speed).also { players += it; active = it; it.start() }
            }
        } catch (_: Exception) { /* missing or broken track: play silently */ }
    }

    fun isPlaying(): Boolean = try { active?.isPlaying == true } catch (_: Exception) { false }

    fun stopMusic() {
        for (p in players) try { p.stop(); p.release() } catch (_: Exception) {}
        players.clear(); current = null; active = null
    }

    /** Pause/resume from the in-game pause menu. */
    fun pauseMusic(pause: Boolean) {
        pausedByUser = pause
        val p = active ?: return
        try { if (pause) { if (p.isPlaying) p.pause() } else p.start() } catch (_: Exception) {}
    }

    /** App went to background / came back. */
    fun onAppPause() {
        try { active?.let { if (it.isPlaying) it.pause() } } catch (_: Exception) {}
        pool.autoPause()
    }
    fun onAppResume() {
        pool.autoResume()
        if (pausedByUser) return
        try { active?.let { if (it.currentPosition < it.duration - 30 || it.isLooping) it.start() } } catch (_: Exception) {}
    }

    fun setMuted(m: Boolean) {
        muted = m
        val v = if (muted) 0f else volume
        for (p in players) try { p.setVolume(v, v) } catch (_: Exception) {}
    }
    fun toggleMute(): Boolean { setMuted(!muted); return muted }

    fun sfx(name: String, gapMs: Long = 25L) {
        if (muted) return
        val id = sfxIds[name] ?: return
        val now = SystemClock.uptimeMillis()
        val gap = when (name) { "shot", "spread", "laser" -> 45L; "big", "explode" -> 60L; else -> gapMs }
        if (now - (lastPlay[name] ?: 0L) < gap) return
        lastPlay[name] = now
        pool.play(id, 1f, 1f, 1, 0, 1f)
    }

    fun release() { stopMusic(); pool.release() }
}
