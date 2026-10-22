package com.wmt.contra

import android.content.SharedPreferences

/** Control and display options shared by every game (saved between launches). */
class Settings(private val prefs: SharedPreferences) {
    var crossDpad = prefs.getBoolean("crossDpad", false); set(v) { field = v; save() }
    var size = prefs.getInt("size", 1); set(v) { field = v; save() }            // 0 small, 1 medium, 2 large
    var opacity = prefs.getInt("opacity", 2); set(v) { field = v; save() }      // 0..3 -> 40/60/80/100 %
    var turbo = prefs.getBoolean("turbo", true); set(v) { field = v; save() }
    var lefty = prefs.getBoolean("lefty", false); set(v) { field = v; save() }
    var haptics = prefs.getBoolean("haptics", true); set(v) { field = v; save() }
    var crt = prefs.getBoolean("crt", true); set(v) { field = v; save() }
    var muted = prefs.getBoolean("muted", false); set(v) { field = v; save() }
    /** Accept the "Contra Pad" controller app over Wi-Fi. */
    var remotePad = prefs.getBoolean("remotePad", true); set(v) { field = v; save() }
    /** Pad slowly moves toward where the thumbs actually press. */
    var adaptive = prefs.getBoolean("adaptive", true); set(v) { field = v; save() }
    /** B/A cluster jumps under the right thumb when it lands next to the buttons. */
    var floatButtons = prefs.getBoolean("floatButtons", false); set(v) { field = v; save() }

    /** Custom pad layout per game ("contra", "smb") or the shared default ("all"): JSON {id: [fx, fy, scale]}. */
    fun layout(key: String): String? = prefs.getString("layout_$key", null)
    fun saveLayout(key: String, json: String?) { prefs.edit().apply { if (json == null) remove("layout_$key") else putString("layout_$key", json) }.apply() }
    fun resetAllLayouts() { prefs.edit().apply { for (k in listOf("all", "contra", "smb")) remove("layout_$k") }.apply() }

    val sizeScale get() = floatArrayOf(0.85f, 1f, 1.18f)[size.coerceIn(0, 2)]
    val alpha get() = floatArrayOf(0.4f, 0.6f, 0.8f, 1f)[opacity.coerceIn(0, 3)]

    private fun save() = prefs.edit()
        .putBoolean("crossDpad", crossDpad).putInt("size", size).putInt("opacity", opacity)
        .putBoolean("turbo", turbo).putBoolean("lefty", lefty).putBoolean("haptics", haptics)
        .putBoolean("crt", crt).putBoolean("muted", muted)
        .putBoolean("adaptive", adaptive).putBoolean("remotePad", remotePad).putBoolean("floatButtons", floatButtons).apply()
}

/** What the on-screen pad shows for the current screen. */
class PadSpec(val bLabel: String, val aLabel: String, val menu: Boolean = false, val preview: Boolean = false, val key: String = "all") {
    companion object {
        val MENU = PadSpec("", "", menu = true)
        /** Menu that still draws the pad (controls settings preview). */
        val PREVIEW = PadSpec("B", "A", menu = true, preview = true)
    }
}

/** Callbacks a game needs from the Android side. */
interface Host {
    fun vibrate(ms: Long)
    fun exitToMenu()
}

/** One screen/game running inside the GameView loop (Contra, Mario, the launcher, the settings menu). */
interface GameCore {
    val gfx: Gfx
    val audio: Audio?
    /** Touch pad layout for the current state (menus hide the pad and use taps). */
    val pad: PadSpec
    fun step(inp: Input)
    fun render()
    /** Android Back / gamepad Select+Start: pause, back to title, or leave to the launcher. */
    fun onBack()
    /** App went to background. */
    fun onAppPause()
    fun release()
}
