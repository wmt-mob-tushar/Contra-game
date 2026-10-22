package com.wmt.contra

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF

private val BG = Color.rgb(12, 12, 28)

/** Game picker: Contra, Super Mario Bros. and the controls screen. D-pad / A / START or tap. */
class Launcher(
    sheet: SpriteSheet,
    private val thumbs: List<Bitmap>,
    private val onPick: (Int) -> Unit,      // 0 Contra, 1 Mario, 2 Controls, 3 Remote pad
    private val remoteStatus: () -> String?,
    private val onExit: () -> Unit,
) : GameCore {
    override val gfx = Gfx(sheet)
    override val audio: Audio? = null
    override val pad = PadSpec.MENU
    private var sel = 0
    private var frame = 0
    private val smooth = Paint().apply { isFilterBitmap = true }
    private val cards = listOf(Rect(10, 40, 122, 145), Rect(134, 40, 246, 145))
    private val names = listOf(listOf("CONTRA", ""), listOf("SUPER MARIO", "BROS"))

    override fun step(inp: Input) {
        inp.poll(); frame++
        if (inp.pressed(Btn.LEFT) && sel < 2) sel = 0
        if (inp.pressed(Btn.RIGHT) && sel < 2) sel = 1
        if (inp.pressed(Btn.SELECT)) sel = (sel + 1) % 4
        if (inp.pressed(Btn.DOWN)) sel = when (sel) { 0, 1 -> 2; 2 -> 3; else -> 3 }
        if (inp.pressed(Btn.UP)) sel = when (sel) { 3 -> 2; 2 -> 0; else -> sel }
        if (inp.pressed(Btn.A) || inp.pressed(Btn.START)) onPick(sel)
        if (inp.pressed(Btn.B) && sel >= 2) sel = 0
        inp.consumeTap()?.let { (x, y) ->
            val hit = when {
                cards[0].contains(x.toInt(), y.toInt()) || (y in 145f..172f && x < 128) -> 0
                cards[1].contains(x.toInt(), y.toInt()) || (y in 145f..172f && x >= 128) -> 1
                y in 176f..193f -> 2
                y in 193f..210f -> 3
                else -> -1
            }
            if (hit >= 0) { sel = hit; onPick(hit) }
        }
    }

    override fun render() {
        val g = gfx; g.camX = 0f; g.clear(BG)
        g.text("SELECT GAME", 84, 16)
        for (i in 0..1) {
            val r = cards[i]
            val on = sel == i
            if (on && (frame shr 4) % 2 == 0) g.rect(r.left - 2, r.top - 2, r.width() + 4, r.height() + 4, Color.WHITE)
            else g.rect(r.left - 1, r.top - 1, r.width() + 2, r.height() + 2, Color.rgb(70, 70, 90))
            g.canvas.drawBitmap(thumbs[i], null, RectF(r), smooth)
            if (!on) g.rect(r.left, r.top, r.width(), r.height(), Color.argb(110, 0, 0, 0))
            names[i].forEachIndexed { k, s -> if (s.isNotEmpty()) g.text(s, r.centerX() - s.length * 4, 150 + k * 10) }
        }
        if (sel == 2) g.draw("cursor", 72f, 182f, screen = true)
        g.text("CONTROLS", 88, 182)
        if (sel == 3) g.draw("cursor", 72f, 198f, screen = true)
        g.text("REMOTE PAD", 88, 198)
        val rs = remoteStatus()
        if (rs != null) g.text(rs, 128 - rs.length * 4, 28)
        g.text("TAP OR PRESS START", 56, 224)
    }

    override fun onBack() = onExit()
    override fun onAppPause() {}
    override fun release() {}
}

/** Controls settings: D-pad style, size, opacity, turbo, handedness, vibration, CRT. Shows a live pad preview. */
class ControlsMenu(sheet: SpriteSheet, private val s: Settings, private val onChanged: () -> Unit, private val onEdit: () -> Unit, private val onDone: () -> Unit) : GameCore {
    override val gfx = Gfx(sheet)
    override val audio: Audio? = null
    override val pad = PadSpec.PREVIEW
    private var sel = 0
    private var frame = 0
    private val rows = listOf("DPAD", "SIZE", "OPACITY", "TURBO AB", "HANDED", "ADAPTIVE", "FLOAT AB", "VIBRATION", "CRT", "EDIT LAYOUT", "RESET LAYOUT", "BACK")
    private val top = 34; private val step = 14
    private var resetFlash = 0

    private fun value(i: Int): String = when (i) {
        0 -> if (s.crossDpad) "CROSS" else "STICK"
        1 -> listOf("SMALL", "MEDIUM", "LARGE")[s.size]
        2 -> listOf("40", "60", "80", "100")[s.opacity]
        3 -> if (s.turbo) "ON" else "OFF"
        4 -> if (s.lefty) "LEFT" else "RIGHT"
        5 -> if (s.adaptive) "ON" else "OFF"
        6 -> if (s.floatButtons) "ON" else "OFF"
        7 -> if (s.haptics) "ON" else "OFF"
        8 -> if (s.crt) "ON" else "OFF"
        10 -> if (resetFlash > 0) "DONE" else ""
        else -> ""
    }

    private fun change(i: Int, d: Int) {
        when (i) {
            0 -> s.crossDpad = !s.crossDpad
            1 -> s.size = Math.floorMod(s.size + d, 3)
            2 -> s.opacity = Math.floorMod(s.opacity + d, 4)
            3 -> s.turbo = !s.turbo
            4 -> s.lefty = !s.lefty
            5 -> s.adaptive = !s.adaptive
            6 -> s.floatButtons = !s.floatButtons
            7 -> s.haptics = !s.haptics
            8 -> s.crt = !s.crt
            9 -> { onEdit(); return }
            10 -> { s.resetAllLayouts(); resetFlash = 90 }
            11 -> { onDone(); return }
        }
        onChanged()
    }

    override fun step(inp: Input) {
        inp.poll(); frame++
        if (resetFlash > 0) resetFlash--
        if (inp.pressed(Btn.UP)) sel = Math.floorMod(sel - 1, rows.size)
        if (inp.pressed(Btn.DOWN) || inp.pressed(Btn.SELECT)) sel = (sel + 1) % rows.size
        if (inp.pressed(Btn.RIGHT) || inp.pressed(Btn.A) || inp.pressed(Btn.START)) change(sel, 1)
        if (inp.pressed(Btn.LEFT)) change(sel, -1)
        if (inp.pressed(Btn.B)) onDone()
        inp.consumeTap()?.let { (_, y) ->
            val i = ((y - top + 4) / step).toInt()
            if (y >= top - 4 && i in rows.indices) { sel = i; change(i, 1) }
        }
    }

    override fun render() {
        val g = gfx; g.camX = 0f; g.clear(BG)
        g.text("CONTROLS", 96, 14)
        rows.forEachIndexed { i, r ->
            val y = top + i * step
            if (i == sel) g.draw("cursor", 24f, y.toFloat(), screen = true)
            g.text(r, 40, y)
            val v = value(i)
            if (v.isNotEmpty()) g.text(v, 216 - v.length * 8 + 16, y)
        }
        g.text("TAP A ROW TO CHANGE IT", 40, 208)
        g.text("GAMEPAD  A JUMP  B FIRE", 36, 222)
    }

    override fun onBack() = onDone()
    override fun onAppPause() {}
    override fun release() {}
}


/** Pairing screen for the "Contra Pad" controller app: on/off, address, code and connection status. */
class RemoteMenu(sheet: SpriteSheet, private val s: Settings, private val server: () -> RemoteServer?, private val onToggle: (Boolean) -> Unit, private val onDone: () -> Unit) : GameCore {
    override val gfx = Gfx(sheet)
    override val audio: Audio? = null
    override val pad = PadSpec.MENU
    private var frame = 0
    private var sel = 0

    override fun step(inp: Input) {
        inp.poll(); frame++
        if (inp.pressed(Btn.UP) || inp.pressed(Btn.DOWN) || inp.pressed(Btn.SELECT)) sel = sel xor 1
        if (inp.pressed(Btn.A) || inp.pressed(Btn.START)) act(sel)
        if (inp.pressed(Btn.B)) onDone()
        inp.consumeTap()?.let { (_, y) -> if (y in 36f..54f) act(0) else if (y in 196f..216f) act(1) }
    }

    private fun act(i: Int) { if (i == 0) { s.remotePad = !s.remotePad; onToggle(s.remotePad) } else onDone() }

    override fun render() {
        val g = gfx; g.camX = 0f; g.clear(Color.rgb(12, 12, 28))
        g.text("REMOTE PAD", 88, 16)
        if (sel == 0) g.draw("cursor", 24f, 44f, screen = true)
        g.text("WIFI CONTROLLER", 40, 44); val v = if (s.remotePad) "ON" else "OFF"; g.text(v, 232 - v.length * 8, 44)
        val sv = server()
        if (s.remotePad && sv != null) {
            g.text("OPEN THE CONTRA PAD APP", 36, 72)
            g.text("ON A PHONE ON THIS WIFI", 36, 84)
            g.text("PICK THIS CONSOLE AND", 44, 96)
            g.text("ENTER THE CODE", 72, 108)
            g.text("CODE", 64, 132); g.text(sv.code, 112, 132)
            val blink = (frame shr 5) % 2 == 0
            g.text("IP", 64, 148); g.text(sv.address.substringBefore(":"), 112, 148)
            val st = sv.clientName?.let { "CONNECTED" } ?: if (blink) "WAITING" else ""
            g.text("STATUS", 64, 164); g.text(st, 128, 164)
            sv.clientName?.let { n -> val t = n.uppercase().filter { it.isLetterOrDigit() || it == ' ' }.take(24); g.text(t, 128 - t.length * 4, 178) }
        } else {
            g.text("TURN IT ON TO PLAY WITH", 36, 84)
            g.text("A SECOND PHONE AS THE PAD", 28, 96)
        }
        if (sel == 1) g.draw("cursor", 24f, 204f, screen = true)
        g.text("BACK", 40, 204)
    }

    override fun onBack() = onDone()
    override fun onAppPause() {}
    override fun release() {}
}
