package com.wmt.contrapad

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * The whole controller UI, drawn on one canvas:
 *  LIST  – consoles found on the Wi-Fi (+ manual IP / reconnect)
 *  CODE  – 4-digit pairing keypad
 *  PAD   – the controller; layout, labels and theme follow the game on the console:
 *          menu = NES pad, contra = jungle/army pad with 8-way aim stick, smb = sky/brick pad with a cross D-pad.
 */
@SuppressLint("ViewConstructor")
class PadView(ctx: Context, private val host: Host) : View(ctx) {
    interface Host {
        fun pick(c: Console)
        fun submitCode(code: String)
        fun manualIp()
        fun reconnect()
        fun disconnect()
        fun send(mask: Int, turbo: Int)
        fun savedLabel(): String?
        fun command(c: String)
    }
    enum class Screen { LIST, CODE, PAD }

    // public state (set from the activity on the UI thread)
    var screen = Screen.LIST
    var consoles: List<Console> = emptyList()
    var target: Console? = null
    var status = ""
    var game = "menu"
    var ping = -1
    var connected = false
    var muted = false
    var crt = true
    private var flash = 0f
    private var shake = 0f
    private var code = ""

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD); textAlign = Paint.Align.CENTER }
    private val rect = RectF()
    private val path = Path()
    private var t = 0f
    private var w = 1f; private var h = 1f

    // ------------------------------------------------------------------ pad layout
    private class Btn(val id: String, val bit: Int, var x: Float = 0f, var y: Float = 0f, var r: Float = 0f)
    private val bA = Btn("A", 4); private val bB = Btn("B", 5)
    private val tA = Btn("TA", 4); private val tB = Btn("TB", 5)
    private val sel = Btn("SELECT", 7); private val start = Btn("START", 6)
    private var padX = 0f; private var padY = 0f; private var padR = 0f
    private var baseX = 0f; private var baseY = 0f; private var knobX = 0f; private var knobY = 0f
    private var dirX = 0; private var dirY = 0
    private val discRect = RectF()
    private val sysButtons = LinkedHashMap<String, RectF>()     // console controls in the header
    private val launchCards = LinkedHashMap<String, RectF>()    // menu: jump straight into a game

    private enum class Own { STICK, A, B, AB, TA, TB, SEL, START, NONE }
    private val owners = HashMap<Int, Own>()

    // ------------------------------------------------------------------ particles (muzzle flashes, coins, leaves)
    private class P(var x: Float, var y: Float, var vx: Float, var vy: Float, var life: Float, val kind: Int, val size: Float)
    private val parts = ArrayList<P>()
    private val clouds = List(5) { floatArrayOf(Random.nextFloat(), 0.18f + Random.nextFloat() * 0.3f, 0.6f + Random.nextFloat() * 0.6f) }

    override fun onSizeChanged(nw: Int, nh: Int, ow: Int, oh: Int) {
        w = nw.toFloat(); h = nh.toFloat()
        padX = w * 0.2f; padY = h * 0.6f; padR = min(h * 0.27f, w * 0.17f)
        val r = min(h * 0.135f, w * 0.085f)
        bB.x = w * 0.70f; bB.y = h * 0.67f; bB.r = r
        bA.x = w * 0.87f; bA.y = h * 0.53f; bA.r = r
        tB.x = bB.x; tB.y = bB.y - r * 2.45f; tB.r = r * 0.62f
        tA.x = bA.x; tA.y = bA.y - r * 2.45f; tA.r = r * 0.62f
        sel.x = w * 0.42f; sel.y = h * 0.88f; sel.r = r * 0.95f
        start.x = w * 0.58f; start.y = h * 0.88f; start.r = r * 0.95f
        resetStick()
        val dh = h * 0.08f
        discRect.set(h * 0.03f, h * 0.025f, h * 0.03f + dh * 3.2f, h * 0.025f + dh)
        sysButtons.clear()
        var x = discRect.right + h * 0.06f
        for ((id, bw) in listOf("home" to 2.6f, "back" to 2.6f, "pause" to 2.8f, "mute" to 2.6f, "crt" to 2.2f)) {
            sysButtons[id] = RectF(x, discRect.top, x + dh * bw, discRect.bottom); x += dh * bw + h * 0.025f
        }
        launchCards.clear()
        launchCards["contra"] = RectF(w * 0.355f, h * 0.49f, w * 0.485f, h * 0.73f)
        launchCards["smb"] = RectF(w * 0.495f, h * 0.49f, w * 0.625f, h * 0.73f)
    }

    private fun resetStick() { baseX = padX; baseY = padY; knobX = padX; knobY = padY }

    fun rumble(ms: Long) { flash = min(1f, 0.35f + ms / 300f); shake = min(14f, ms / 10f) }
    fun badCode() { code = ""; shake = 16f }
    fun clearCode() { code = "" }

    private val stick get() = game == "contra"

    // ------------------------------------------------------------------ drawing
    override fun onDraw(c: Canvas) {
        t += 1f / 60f
        when (screen) {
            Screen.LIST -> drawList(c)
            Screen.CODE -> drawCode(c)
            Screen.PAD -> drawPad(c)
        }
        if (flash > 0f) { fill.color = Color.argb((flash * 120).toInt(), 255, 40, 20); c.drawRect(0f, 0f, w, h, fill); flash -= 0.05f }
        if (shake > 0f) shake *= 0.85f
        postInvalidateOnAnimation()
    }

    private fun bgGradient(c: Canvas, top: Int, bottom: Int) {
        fill.shader = LinearGradient(0f, 0f, 0f, h, top, bottom, Shader.TileMode.CLAMP)
        c.drawRect(0f, 0f, w, h, fill); fill.shader = null
    }

    private fun label(c: Canvas, s: String, x: Float, y: Float, size: Float, color: Int = Color.WHITE, align: Paint.Align = Paint.Align.CENTER) {
        text.textAlign = align; text.textSize = size; text.color = color
        c.drawText(s, x, y + size * 0.35f, text)
        text.textAlign = Paint.Align.CENTER
    }

    private fun scanlines(c: Canvas, alpha: Int) {
        fill.color = Color.argb(alpha, 0, 0, 0)
        var y = 0f; val step = max(3f, h / 180f)
        while (y < h) { c.drawRect(0f, y, w, y + step / 2, fill); y += step }
    }

    private val listCards = ArrayList<Pair<RectF, Console>>()
    private val btnManual = RectF(); private val btnReconnect = RectF()

    private fun drawList(c: Canvas) {
        bgGradient(c, Color.rgb(20, 20, 34), Color.rgb(6, 6, 12))
        scanlines(c, 40)
        label(c, "CONTRA PAD", w / 2, h * 0.13f, h * 0.11f, Color.rgb(255, 214, 64))
        label(c, "WI-FI CONTROLLER FOR NES CLASSICS", w / 2, h * 0.23f, h * 0.035f, Color.rgb(170, 170, 200))
        listCards.clear()
        if (consoles.isEmpty()) {
            val a = t * 4f
            for (i in 0 until 8) {
                fill.color = Color.argb(60 + i * 24, 255, 214, 64)
                c.drawCircle(w / 2 + cos(a + i * 0.785f) * h * 0.06f, h * 0.45f + sin(a + i * 0.785f) * h * 0.06f, h * 0.012f, fill)
            }
            label(c, "SEARCHING FOR CONSOLES...", w / 2, h * 0.6f, h * 0.045f)
            label(c, "On the game phone open NES Classics > REMOTE PAD", w / 2, h * 0.68f, h * 0.032f, Color.rgb(170, 170, 200))
            label(c, "Both phones must be on the same Wi-Fi", w / 2, h * 0.73f, h * 0.032f, Color.rgb(170, 170, 200))
        } else {
            val cw = min(w * 0.6f, h * 1.2f); val ch = h * 0.13f
            consoles.forEachIndexed { i, con ->
                val r = RectF(w / 2 - cw / 2, h * 0.32f + i * (ch + h * 0.03f), w / 2 + cw / 2, h * 0.32f + i * (ch + h * 0.03f) + ch)
                fill.color = Color.rgb(40, 40, 64); c.drawRoundRect(r, ch * 0.25f, ch * 0.25f, fill)
                stroke.color = Color.rgb(255, 214, 64); stroke.strokeWidth = h * 0.005f; c.drawRoundRect(r, ch * 0.25f, ch * 0.25f, stroke)
                label(c, "▶ " + con.name, r.left + ch * 0.4f, r.centerY() - ch * 0.15f, ch * 0.3f, Color.WHITE, Paint.Align.LEFT)
                label(c, con.host, r.left + ch * 0.4f + ch * 0.55f, r.centerY() + ch * 0.25f, ch * 0.22f, Color.rgb(170, 170, 200), Paint.Align.LEFT)
                listCards += r to con
            }
        }
        val bw = h * 0.42f; val bh = h * 0.11f; val by = h * 0.84f
        btnManual.set(w / 2 - bw - h * 0.03f, by, w / 2 - h * 0.03f, by + bh)
        pill(c, btnManual, "ENTER IP", Color.rgb(60, 60, 84))
        val saved = host.savedLabel()
        if (saved != null) { btnReconnect.set(w / 2 + h * 0.03f, by, w / 2 + h * 0.03f + bw, by + bh); pill(c, btnReconnect, "RECONNECT", Color.rgb(200, 40, 30)) } else btnReconnect.setEmpty()
        if (status.isNotEmpty()) label(c, status, w / 2, h * 0.79f, h * 0.035f, Color.rgb(255, 120, 100))
    }

    private fun pill(c: Canvas, r: RectF, s: String, color: Int) {
        fill.color = color; c.drawRoundRect(r, r.height() / 2, r.height() / 2, fill)
        label(c, s, r.centerX(), r.centerY(), r.height() * 0.38f)
    }

    private val keys = ArrayList<Pair<RectF, String>>()
    private val btnBack = RectF()

    private fun drawCode(c: Canvas) {
        bgGradient(c, Color.rgb(20, 20, 34), Color.rgb(6, 6, 12)); scanlines(c, 40)
        val sx = if (shake > 0.5f) (Random.nextFloat() - 0.5f) * shake else 0f
        label(c, "ENTER THE CODE", w * 0.28f, h * 0.2f, h * 0.06f, Color.rgb(255, 214, 64))
        label(c, "shown on " + (target?.name ?: "the console"), w * 0.28f, h * 0.29f, h * 0.032f, Color.rgb(170, 170, 200))
        val bs = h * 0.15f
        for (i in 0 until 4) {
            val x = w * 0.28f - bs * 2.2f + i * bs * 1.13f + sx
            rect.set(x, h * 0.4f, x + bs, h * 0.4f + bs * 1.2f)
            fill.color = Color.rgb(40, 40, 64); c.drawRoundRect(rect, bs * 0.15f, bs * 0.15f, fill)
            stroke.color = if (i == code.length) Color.rgb(255, 214, 64) else Color.rgb(90, 90, 120); stroke.strokeWidth = h * 0.006f
            c.drawRoundRect(rect, bs * 0.15f, bs * 0.15f, stroke)
            if (i < code.length) label(c, code[i].toString(), rect.centerX(), rect.centerY(), bs * 0.7f)
        }
        if (status.isNotEmpty()) label(c, status, w * 0.28f, h * 0.75f, h * 0.035f, Color.rgb(255, 120, 100))
        btnBack.set(h * 0.04f, h * 0.84f, h * 0.04f + h * 0.36f, h * 0.84f + h * 0.11f)
        pill(c, btnBack, "◀ BACK", Color.rgb(60, 60, 84))
        keys.clear()
        val kw = min(w * 0.12f, h * 0.2f); val kh = h * 0.17f; val gap = h * 0.025f
        val kx0 = w * 0.62f - kw * 1.5f - gap; val ky0 = h * 0.12f
        val labels = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK")
        labels.forEachIndexed { i, s ->
            val r = RectF(kx0 + (i % 3) * (kw + gap), ky0 + (i / 3) * (kh + gap), kx0 + (i % 3) * (kw + gap) + kw, ky0 + (i / 3) * (kh + gap) + kh)
            fill.color = if (s == "OK") Color.rgb(200, 40, 30) else Color.rgb(48, 48, 72)
            c.drawRoundRect(r, kh * 0.2f, kh * 0.2f, fill)
            label(c, s, r.centerX(), r.centerY(), kh * 0.42f)
            keys += r to s
        }
    }

    // ---------------------------------------------------- themed pad
    private fun drawPad(c: Canvas) {
        when (game) {
            "contra" -> drawJungle(c)
            "smb" -> drawSky(c)
            else -> drawConsole(c)
        }
        val (bl, al, accent) = when (game) {
            "contra" -> Triple("FIRE", "JUMP", Color.rgb(255, 120, 40))
            "smb" -> Triple("RUN", "JUMP", Color.rgb(255, 214, 64))
            else -> Triple("BACK", "OK", Color.rgb(200, 200, 210))
        }
        if (stick) drawStick(c, accent) else drawCross(c, accent)
        drawRound(c, tB, has(Own.TB), "TB", "", accent)
        drawRound(c, tA, has(Own.TA), "TA", "", accent)
        val both = has(Own.AB)
        drawRound(c, bB, has(Own.B) || both, "B", bl, accent)
        drawRound(c, bA, has(Own.A) || both, "A", al, accent)
        drawPill(c, sel, has(Own.SEL)); drawPill(c, start, has(Own.START))
        updateParts(c)
        // header
        fill.color = Color.argb(150, 0, 0, 0); c.drawRect(0f, 0f, w, h * 0.13f, fill)
        pill(c, discRect, "⏏ EXIT", Color.argb(200, 70, 70, 90))
        for ((id, r) in sysButtons) {
            val (txt, on) = when (id) {
                "home" -> "⌂ HOME" to false; "back" -> "◀ BACK" to false; "pause" -> "II PAUSE" to false
                "mute" -> (if (muted) "♪ OFF" else "♪ ON") to muted; else -> (if (crt) "CRT" else "PIX") to !crt
            }
            val pressed = sysDown == id
            pill(c, r, txt, if (pressed) accent else if (on) Color.argb(220, 120, 50, 40) else Color.argb(200, 50, 50, 64))
        }
        if (game == "menu") drawLaunchCards(c)
        val good = connected
        fill.color = if (!good) Color.rgb(230, 60, 50) else if (ping in 0..40) Color.rgb(70, 220, 90) else Color.rgb(240, 200, 60)
        c.drawCircle(w - h * 0.25f, h * 0.065f, h * 0.018f, fill)
        label(c, if (!good) "OFFLINE" else if (ping >= 0) "$ping MS" else "...", w - h * 0.04f, h * 0.065f, h * 0.035f, Color.WHITE, Paint.Align.RIGHT)
    }

    private var sysDown: String? = null

    private fun drawLaunchCards(c: Canvas) {
        for ((id, r) in launchCards) {
            val contra = id == "contra"
            fill.shader = LinearGradient(0f, r.top, 0f, r.bottom,
                if (contra) Color.rgb(20, 60, 30) else Color.rgb(92, 148, 252), if (contra) Color.rgb(6, 20, 10) else Color.rgb(200, 76, 12), Shader.TileMode.CLAMP)
            c.drawRoundRect(r, r.height() * 0.12f, r.height() * 0.12f, fill); fill.shader = null
            stroke.color = if (sysDown == id) Color.WHITE else Color.argb(200, 255, 214, 64); stroke.strokeWidth = h * 0.006f
            c.drawRoundRect(r, r.height() * 0.12f, r.height() * 0.12f, stroke)
            label(c, if (contra) "CONTRA" else "MARIO", r.centerX(), r.centerY() - r.height() * 0.12f, r.height() * 0.17f, if (contra) Color.rgb(240, 70, 50) else Color.WHITE)
            label(c, "▶ PLAY", r.centerX(), r.centerY() + r.height() * 0.2f, r.height() * 0.11f, Color.rgb(255, 214, 64))
        }
    }

    private fun drawConsole(c: Canvas) {
        bgGradient(c, Color.rgb(58, 58, 64), Color.rgb(28, 28, 32))
        // NES pad body stripes
        fill.color = Color.rgb(20, 20, 22); c.drawRect(0f, h * 0.76f, w, h * 0.79f, fill)
        fill.color = Color.rgb(150, 20, 20); c.drawRect(w * 0.33f, h * 0.2f, w * 0.67f, h * 0.24f, fill)
        label(c, "NES CLASSICS", w / 2, h * 0.32f, h * 0.06f, Color.rgb(200, 40, 30))
        label(c, "tap a game or use the pad", w / 2, h * 0.41f, h * 0.032f, Color.rgb(160, 160, 170))
        scanlines(c, 25)
    }

    private fun drawJungle(c: Canvas) {
        bgGradient(c, Color.rgb(10, 34, 20), Color.rgb(4, 14, 8))
        // swaying palm fronds
        for (i in 0 until 7) {
            val bx = w * (i / 6f); val by = h * (if (i % 2 == 0) 0.05f else 1.02f)
            val sway = sin(t * 0.8f + i) * 0.15f
            fill.color = Color.argb(70, 30, 90, 40)
            for (k in 0 until 5) {
                val ang = (if (by < h / 2) 1.2f else -1.9f) + k * 0.35f + sway
                path.reset(); path.moveTo(bx, by)
                val len = h * 0.45f
                path.quadTo(bx + cos(ang - 0.3f) * len * 0.6f, by + sin(ang - 0.3f) * len * 0.6f, bx + cos(ang) * len, by + sin(ang) * len)
                path.quadTo(bx + cos(ang + 0.3f) * len * 0.6f, by + sin(ang + 0.3f) * len * 0.6f, bx, by)
                c.drawPath(path, fill)
            }
        }
        // red eagle emblem
        val ex = w / 2; val ey = h * 0.36f; val es = h * 0.12f
        fill.color = Color.argb(150, 190, 30, 20)
        path.reset(); path.moveTo(ex, ey + es * 0.6f); path.lineTo(ex - es * 1.3f, ey - es * 0.4f); path.lineTo(ex - es * 0.45f, ey - es * 0.1f)
        path.lineTo(ex, ey - es * 0.7f); path.lineTo(ex + es * 0.45f, ey - es * 0.1f); path.lineTo(ex + es * 1.3f, ey - es * 0.4f); path.close()
        c.drawPath(path, fill)
        label(c, "CONTRA", w / 2, h * 0.53f, h * 0.075f, Color.argb(200, 230, 60, 40))
        label(c, "aim 8 ways with the stick", w / 2, h * 0.61f, h * 0.03f, Color.argb(160, 160, 220, 160))
        scanlines(c, 35)
    }

    private fun drawSky(c: Canvas) {
        bgGradient(c, Color.rgb(92, 148, 252), Color.rgb(120, 170, 255))
        // drifting clouds
        for (cl in clouds) {
            val cx = ((cl[0] * w + t * 18f * cl[2]) % (w + h * 0.6f)) - h * 0.3f
            val cy = h * cl[1]; val s = h * 0.06f * cl[2]
            fill.color = Color.WHITE
            c.drawCircle(cx, cy, s, fill); c.drawCircle(cx + s * 1.1f, cy - s * 0.4f, s * 1.2f, fill); c.drawCircle(cx + s * 2.3f, cy, s, fill)
            rect.set(cx, cy - s * 0.2f, cx + s * 2.3f, cy + s); c.drawRect(rect, fill)
        }
        // brick ground band
        val gy = h * 0.93f; val bh = h * 0.035f; val bw = bh * 2f
        fill.color = Color.rgb(200, 76, 12); c.drawRect(0f, gy, w, h, fill)
        fill.color = Color.rgb(60, 20, 0)
        var row = 0; var y = gy
        while (y < h) {
            c.drawRect(0f, y, w, y + h * 0.004f, fill)
            var x = if (row % 2 == 0) 0f else bw / 2
            while (x < w) { c.drawRect(x, y, x + h * 0.004f, y + bh, fill); x += bw }
            y += bh; row++
        }
        // hill
        fill.color = Color.rgb(0, 168, 0)
        path.reset(); path.moveTo(w * 0.36f, gy); path.quadTo(w * 0.5f, gy - h * 0.38f, w * 0.64f, gy); path.close(); c.drawPath(path, fill)
        label(c, "SUPER MARIO BROS.", w / 2, h * 0.3f, h * 0.065f, Color.rgb(200, 60, 20))
        label(c, "hold B to run · hold A to jump higher", w / 2, h * 0.38f, h * 0.03f, Color.rgb(30, 40, 120))
    }

    private fun drawRound(c: Canvas, b: Btn, down: Boolean, l: String, sub: String, accent: Int) {
        val r = b.r * (if (down) 0.93f else 1f)
        fill.color = Color.argb(90, 0, 0, 0); c.drawCircle(b.x + b.r * 0.06f, b.y + b.r * 0.1f, b.r, fill)
        fill.color = if (down) Color.rgb(255, 80, 50) else Color.rgb(190, 30, 20); c.drawCircle(b.x, b.y, r, fill)
        stroke.color = if (down) accent else Color.argb(160, 255, 255, 255); stroke.strokeWidth = b.r * 0.06f; c.drawCircle(b.x, b.y, r, stroke)
        label(c, l, b.x, b.y, b.r * (if (l.length > 1) 0.55f else 0.8f))
        if (sub.isNotEmpty()) label(c, sub, b.x, b.y + b.r * 1.35f, b.r * 0.3f, accent)
    }

    private fun drawPill(c: Canvas, b: Btn, down: Boolean) {
        rect.set(b.x - b.r, b.y - b.r * 0.32f, b.x + b.r, b.y + b.r * 0.32f)
        fill.color = if (down) Color.rgb(220, 220, 220) else Color.argb(220, 40, 40, 46); c.drawRoundRect(rect, rect.height() / 2, rect.height() / 2, fill)
        label(c, b.id, b.x, b.y, b.r * 0.3f, if (down) Color.BLACK else Color.WHITE)
    }

    private fun drawCross(c: Canvas, accent: Int) {
        val aw = padR * 0.36f; val r = padR * 0.95f
        fill.color = Color.argb(70, 0, 0, 0); c.drawCircle(padX, padY, padR * 1.1f, fill)
        fill.color = Color.rgb(30, 30, 34)
        rect.set(padX - aw, padY - r, padX + aw, padY + r); c.drawRoundRect(rect, aw * 0.3f, aw * 0.3f, fill)
        rect.set(padX - r, padY - aw, padX + r, padY + aw); c.drawRoundRect(rect, aw * 0.3f, aw * 0.3f, fill)
        fill.color = accent
        if (dirY < 0) { rect.set(padX - aw, padY - r, padX + aw, padY - aw); c.drawRect(rect, fill) }
        if (dirY > 0) { rect.set(padX - aw, padY + aw, padX + aw, padY + r); c.drawRect(rect, fill) }
        if (dirX < 0) { rect.set(padX - r, padY - aw, padX - aw, padY + aw); c.drawRect(rect, fill) }
        if (dirX > 0) { rect.set(padX + aw, padY - aw, padX + r, padY + aw); c.drawRect(rect, fill) }
        fill.color = Color.rgb(45, 45, 50); c.drawCircle(padX, padY, aw * 0.8f, fill)
        val o = r - aw * 0.55f
        label(c, "▲", padX, padY - o, aw * 0.7f, Color.argb(150, 255, 255, 255)); label(c, "▼", padX, padY + o, aw * 0.7f, Color.argb(150, 255, 255, 255))
        label(c, "◀", padX - o, padY, aw * 0.7f, Color.argb(150, 255, 255, 255)); label(c, "▶", padX + o, padY, aw * 0.7f, Color.argb(150, 255, 255, 255))
    }

    private fun drawStick(c: Canvas, accent: Int) {
        fill.color = Color.argb(90, 0, 0, 0); c.drawCircle(baseX, baseY, padR, fill)
        stroke.color = Color.argb(130, 255, 255, 255); stroke.strokeWidth = padR * 0.03f; c.drawCircle(baseX, baseY, padR, stroke)
        // 8 aim ticks
        for (i in 0 until 8) {
            val a = i * Math.PI.toFloat() / 4
            val on = dirX != 0 || dirY != 0
            val active = on && abs(cos(a) - dirX * (if (dirY != 0) 0.7071f else 1f)) < 0.2f && abs(-sin(a) - dirY * (if (dirX != 0) 0.7071f else 1f)) < 0.2f
            fill.color = if (active) accent else Color.argb(110, 255, 255, 255)
            c.drawCircle(baseX + cos(a) * padR * 0.82f, baseY - sin(a) * padR * 0.82f, padR * (if (active) 0.07f else 0.04f), fill)
        }
        fill.color = Color.argb(if (dirX != 0 || dirY != 0) 230 else 170, 220, 220, 220); c.drawCircle(knobX, knobY, padR * 0.42f, fill)
        stroke.color = accent; stroke.strokeWidth = padR * 0.04f; c.drawCircle(knobX, knobY, padR * 0.42f, stroke)
    }

    private fun updateParts(c: Canvas) {
        val it = parts.iterator()
        while (it.hasNext()) {
            val p = it.next()
            p.x += p.vx; p.y += p.vy; p.life -= 1f / 40f
            if (p.kind == 1) p.vy += h * 0.0009f
            if (p.life <= 0f) { it.remove(); continue }
            when (p.kind) {
                0 -> { fill.color = Color.argb((p.life * 255).toInt(), 255, (160 + 90 * p.life).toInt(), 40); c.drawCircle(p.x, p.y, p.size * p.life, fill) }   // muzzle spark
                1 -> {   // spinning coin
                    val sw = abs(cos(p.life * 12f)) * p.size
                    fill.color = Color.argb((min(1f, p.life * 2) * 255).toInt(), 252, 196, 40)
                    rect.set(p.x - sw * 0.5f, p.y - p.size * 0.7f, p.x + sw * 0.5f, p.y + p.size * 0.7f); c.drawOval(rect, fill)
                }
                else -> { fill.color = Color.argb((p.life * 200).toInt(), 255, 255, 255); c.drawCircle(p.x, p.y, p.size * p.life, fill) }
            }
        }
    }

    private fun burst(b: Btn) {
        when (game) {
            "contra" -> repeat(10) { val a = Random.nextFloat() * 6.283f; val s = h * (0.006f + Random.nextFloat() * 0.012f); parts += P(b.x, b.y, cos(a) * s, sin(a) * s, 1f, 0, b.r * 0.18f) }
            "smb" -> if (b === bA || b === tA) parts += P(b.x, b.y - b.r, 0f, -h * 0.022f, 1f, 1, b.r * 0.35f) else repeat(4) { parts += P(b.x, b.y, (Random.nextFloat() - 0.5f) * h * 0.01f, -h * 0.004f, 1f, 2, b.r * 0.25f) }
            else -> repeat(6) { val a = Random.nextFloat() * 6.283f; parts += P(b.x, b.y, cos(a) * h * 0.006f, sin(a) * h * 0.006f, 1f, 2, b.r * 0.15f) }
        }
    }

    // ------------------------------------------------------------------ touch
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (screen) {
            Screen.LIST -> if (e.actionMasked == MotionEvent.ACTION_UP) tapList(e.x, e.y)
            Screen.CODE -> if (e.actionMasked == MotionEvent.ACTION_DOWN) tapCode(e.x, e.y)
            Screen.PAD -> padTouch(e)
        }
        return true
    }

    private fun tapList(x: Float, y: Float) {
        listCards.firstOrNull { it.first.contains(x, y) }?.let { haptic(); host.pick(it.second); return }
        if (btnManual.contains(x, y)) { haptic(); host.manualIp() }
        else if (btnReconnect.contains(x, y)) { haptic(); host.reconnect() }
    }

    private fun tapCode(x: Float, y: Float) {
        if (btnBack.contains(x, y)) { haptic(); screen = Screen.LIST; status = ""; return }
        val k = keys.firstOrNull { it.first.contains(x, y) }?.second ?: return
        haptic()
        when (k) {
            "⌫" -> code = code.dropLast(1)
            "OK" -> if (code.length == 4) host.submitCode(code)
            else -> if (code.length < 4) { code += k; if (code.length == 4) host.submitCode(code) }
        }
    }

    private fun hitButtons(x: Float, y: Float): Own {
        val ra = hypot(x - bA.x, y - bA.y) / bA.r; val rb = hypot(x - bB.x, y - bB.y) / bB.r
        if (ra < 1.35f || rb < 1.35f) {
            if (ra < 1.35f && rb < 1.35f && abs(ra - rb) < 0.5f && ra > 0.75f && rb > 0.75f) return Own.AB
            return if (ra <= rb) Own.A else Own.B
        }
        if (hypot(x - tA.x, y - tA.y) < tA.r * 1.35f) return Own.TA
        if (hypot(x - tB.x, y - tB.y) < tB.r * 1.35f) return Own.TB
        if (abs(x - sel.x) < sel.r * 1.15f && abs(y - sel.y) < sel.r * 0.6f) return Own.SEL
        if (abs(x - start.x) < start.r * 1.15f && abs(y - start.y) < start.r * 0.6f) return Own.START
        return Own.NONE
    }

    private fun padTouch(e: MotionEvent) {
        val idx = e.actionIndex
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val x = e.getX(idx); val y = e.getY(idx); val id = e.getPointerId(idx)
                if (discRect.contains(x, y)) { haptic(); host.disconnect(); return }
                sysButtons.entries.firstOrNull { it.value.contains(x, y) }?.let { haptic(); sysDown = it.key; host.command(it.key); owners[id] = Own.NONE; return }
                if (game == "menu") launchCards.entries.firstOrNull { it.value.contains(x, y) }?.let { haptic(); sysDown = it.key; host.command(it.key); owners[id] = Own.NONE; return }
                var o = hitButtons(x, y)
                if (o == Own.NONE && x < w * 0.48f && y > h * 0.15f && owners.values.none { it == Own.STICK }) {
                    o = Own.STICK
                    if (stick && hypot(x - padX, y - padY) > padR) { baseX = x.coerceIn(padR, w * 0.45f - padR * 0.5f); baseY = y.coerceIn(h * 0.15f + padR * 0.6f, h - padR * 0.6f) }
                    moveStick(x, y)
                }
                owners[id] = o
                if (o != Own.NONE && o != Own.STICK) {
                    haptic()
                    when (o) { Own.A, Own.AB -> burst(bA); Own.B -> burst(bB); Own.TA -> burst(tA); Own.TB -> burst(tB); else -> {} }
                }
            }
            MotionEvent.ACTION_MOVE -> for (i in 0 until e.pointerCount) {
                val id = e.getPointerId(i); val o = owners[id] ?: continue
                val x = e.getX(i); val y = e.getY(i)
                when (o) {
                    Own.STICK -> moveStick(x, y)
                    Own.A, Own.B, Own.AB -> { val n = hitButtons(x, y); if ((n == Own.A || n == Own.B || n == Own.AB) && n != o) { owners[id] = n; haptic() } }
                    else -> {}
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                val o = owners.remove(e.getPointerId(idx))
                if (owners.isEmpty()) sysDown = null
                if (o == Own.STICK) { resetStick(); dirX = 0; dirY = 0 }
                if (e.actionMasked == MotionEvent.ACTION_CANCEL) { owners.clear(); resetStick(); dirX = 0; dirY = 0 }
            }
        }
        publish()
    }

    private fun moveStick(x: Float, y: Float) {
        val cx = if (stick) baseX else padX; val cy = if (stick) baseY else padY
        var dx = x - cx; var dy = y - cy
        val d = hypot(dx, dy)
        if (d > padR) { dx = dx / d * padR; dy = dy / d * padR }
        knobX = cx + dx; knobY = cy + dy
        val ndx: Int; val ndy: Int
        if (d < padR * 0.2f) { ndx = 0; ndy = 0 } else {
            val a = Math.toDegrees(atan2(-(y - cy).toDouble(), (x - cx).toDouble()))
            val sector = Math.floorMod(Math.round(a / 45.0).toInt(), 8)
            val dirs = arrayOf(1 to 0, 1 to -1, 0 to -1, -1 to -1, -1 to 0, -1 to 1, 0 to 1, 1 to 1)
            ndx = dirs[sector].first; ndy = dirs[sector].second
        }
        if (ndx != dirX || ndy != dirY) { dirX = ndx; dirY = ndy; if (ndx != 0 || ndy != 0) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK) }
    }

    private fun has(o: Own) = owners.values.any { it == o }

    private fun publish() {
        var m = 0
        if (dirX < 0) m = m or 1; if (dirX > 0) m = m or 2; if (dirY < 0) m = m or 4; if (dirY > 0) m = m or 8
        if (has(Own.A) || has(Own.AB)) m = m or 16
        if (has(Own.B) || has(Own.AB)) m = m or 32
        if (has(Own.START)) m = m or 64
        if (has(Own.SEL)) m = m or 128
        var tb = 0
        if (has(Own.TA)) tb = tb or 16
        if (has(Own.TB)) tb = tb or 32
        host.send(m, tb)
    }

    fun releaseAll() { owners.clear(); dirX = 0; dirY = 0; resetStick(); publish() }

    private fun haptic() { performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY) }
}
