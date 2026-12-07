package com.wmt.contra

/** Buttons of the virtual NES pad. A = jump in both games, B = fire (Contra) / run + fireball (Mario). */
enum class Btn { LEFT, RIGHT, UP, DOWN, A, B, START, SELECT }

/**
 * Merges touch controls, physical gamepads and keyboards.
 * UI thread writes sources; the game thread calls [poll] once per 60 Hz frame.
 */
class Input {
    private val n = Btn.entries.size
    private val touch = BooleanArray(n)
    private val keys = BooleanArray(n)
    private val pad = BooleanArray(n)
    private val turbo = BooleanArray(n)      // held turbo buttons (auto-repeat presses)
    private val remote = BooleanArray(n)     // Contra Pad controller app over Wi-Fi
    private val remoteTurbo = BooleanArray(n)
    private val tapped = BooleanArray(n)
    private val prev = BooleanArray(n)
    private val held = BooleanArray(n)
    private val pressed = BooleanArray(n)
    private val lock = Any()
    private var tick = 0

    /** Screen tap position in NES pixels (for menus), consumed by the game. */
    @Volatile var tapX = -1f
    @Volatile var tapY = -1f
    @Volatile var tap = false

    fun setTouch(b: Btn, down: Boolean) = synchronized(lock) {
        if (down && !touch[b.ordinal]) tapped[b.ordinal] = true
        touch[b.ordinal] = down
    }
    fun setTurbo(b: Btn, down: Boolean) = synchronized(lock) { turbo[b.ordinal] = down }
    fun setKey(b: Btn, down: Boolean) = synchronized(lock) {
        if (down && !keys[b.ordinal]) tapped[b.ordinal] = true
        keys[b.ordinal] = down
    }
    fun setPad(b: Btn, down: Boolean) = synchronized(lock) {
        if (down && !pad[b.ordinal]) tapped[b.ordinal] = true
        pad[b.ordinal] = down
    }
    /** Full button state from the remote controller app (bit i = Btn ordinal i). */
    fun setRemote(mask: Int, turboMask: Int) = synchronized(lock) {
        for (i in 0 until n) {
            val down = (mask shr i) and 1 == 1
            if (down && !remote[i]) tapped[i] = true
            remote[i] = down; remoteTurbo[i] = (turboMask shr i) and 1 == 1
        }
    }
    fun clearRemote() = synchronized(lock) { remote.fill(false); remoteTurbo.fill(false) }

    /** One-frame press (used by on-screen UI buttons). */
    fun pulse(b: Btn) = synchronized(lock) { tapped[b.ordinal] = true }
    fun releaseAll() = synchronized(lock) { touch.fill(false); keys.fill(false); pad.fill(false); turbo.fill(false) }

    fun poll() = synchronized(lock) {
        tick++
        val turboOn = tick % 6 < 3          // ~10 presses per second
        for (i in 0 until n) {
            val h = touch[i] || keys[i] || pad[i] || remote[i] || ((turbo[i] || remoteTurbo[i]) && turboOn)
            pressed[i] = (h && !prev[i]) || tapped[i]
            held[i] = h || tapped[i]
            prev[i] = h
            tapped[i] = false
        }
    }

    fun held(b: Btn) = held[b.ordinal]
    fun pressed(b: Btn) = pressed[b.ordinal]

    /** Returns a pending screen tap (NES coords) once. */
    fun consumeTap(): Pair<Float, Float>? {
        if (!tap) return null
        tap = false
        return Pair(tapX, tapY)
    }
}
