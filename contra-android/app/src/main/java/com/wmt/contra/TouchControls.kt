package com.wmt.contra

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.view.MotionEvent
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Full on-screen NES pad that fits the player's hands:
 *  - D-pad (floating stick or fixed cross), B, A, turbo B/A, SELECT, START, plus HOME / EDIT / CRT / MUTE / PAUSE
 *  - layout editor: drag any control, pinch (or -/+) to resize, saved per game
 *  - adaptive mode: controls drift toward where the thumbs really press
 *  - floating buttons: the B/A cluster jumps under the right thumb
 */
class TouchControls(
    private val input: Input,
    private val settings: Settings,
    private val onUi: (String) -> Unit,
    private val onTap: (Float, Float) -> Unit,
    private val onPress: () -> Unit,
) {
    private enum class Owner { STICK, A, B, AB, TA, TB, SELECT, START, SCREEN, UI, EDIT }
    private class Ptr(var owner: Owner, val downX: Float, val downY: Float, val downT: Long, var uiName: String = "")

    /** One movable control: centre + radius (pills use r as half-width). */
    private class Ctl(val id: String, var x: Float, var y: Float, var r: Float, val baseR: Float)

    private val lock = Any()
    private val ptrs = HashMap<Int, Ptr>()
    private var w = 1f; private var h = 1f
    private val game = RectF()
    private val ctls = LinkedHashMap<String, Ctl>()
    private val uiButtons = LinkedHashMap<String, RectF>()
    private val editButtons = LinkedHashMap<String, RectF>()

    // stick runtime state
    private var baseX = 0f; private var baseY = 0f; private var knobX = 0f; private var knobY = 0f
    private var dirX = 0; private var dirY = 0
    private var appliedKey = ""

    // floating B/A cluster offset (from the saved spot)
    private var floatDX = 0f; private var floatDY = 0f

    // adaptive learning
    private var adaptDirty = 0

    // editor
    @Volatile var editing = false
        private set
    private var editKey = "all"
    private var selected: String? = null
    private var dragId: Int = -1; private var dragOX = 0f; private var dragOY = 0f
    private var pinchD0 = 0f; private var pinchR0 = 0f
    var onEditDone: (() -> Unit)? = null

    @Volatile var visible = true          // false while a physical controller is in use
    /** A Wi-Fi remote pad is driving the game: draw nothing, touches only act as taps. */
    @Volatile var remoteMode = false
    @Volatile var spec: PadSpec = PadSpec.MENU
    @Volatile var muted = false
    @Volatile var crt = true

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val dashed = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD); textAlign = Paint.Align.CENTER }
    private val arm = RectF()
    private val tmp = RectF()

    private var lastW = 0; private var lastH = 0

    // ------------------------------------------------------------------ layout
    fun layout(width: Int, height: Int, gameRect: RectF) = synchronized(lock) {
        lastW = width; lastH = height
        w = width.toFloat(); h = height.toFloat(); game.set(gameRect)
        val sz = h * 0.095f; val gap = h * 0.025f
        uiButtons.clear()
        uiButtons["home"] = RectF(gap, gap, gap + sz * 1.3f, gap + sz)
        uiButtons["edit"] = RectF(gap * 2 + sz * 1.3f, gap, gap * 2 + sz * 2.6f, gap + sz)
        var x = w - gap
        for (name in listOf("pause", "mute", "crt")) {
            val bw = if (name == "crt") sz * 1.4f else sz
            uiButtons[name] = RectF(x - bw, gap, x, gap + sz); x -= bw + gap
        }
        val ew = h * 0.2f; val eh = h * 0.1f; val cx = w / 2f
        editButtons.clear()
        editButtons["reset"] = RectF(cx - ew * 1.6f, gap, cx - ew * 0.6f, gap + eh)
        editButtons["done"] = RectF(cx + ew * 0.6f, gap, cx + ew * 1.6f, gap + eh)
        editButtons["minus"] = RectF(cx - ew * 0.45f, gap, cx - ew * 0.05f, gap + eh)
        editButtons["plus"] = RectF(cx + ew * 0.05f, gap, cx + ew * 0.45f, gap + eh)
        stroke.strokeWidth = h * 0.006f
        dashed.strokeWidth = h * 0.005f; dashed.pathEffect = DashPathEffect(floatArrayOf(h * 0.02f, h * 0.012f), 0f)
        appliedKey = ""
        applyLayout(spec.key)
    }

    /** Re-run layout after settings change. */
    fun relayout() { if (lastW > 0) layout(lastW, lastH, RectF(game)) }

    /** Default positions (based on the side bars, size and handedness), then the saved custom layout on top. */
    private fun applyLayout(key: String) {
        appliedKey = key
        val s = settings.sizeScale
        val bar = game.left
        val side = bar >= h * 0.4f
        val padR: Float; val hx: Float; val hy: Float; val btnR: Float
        var ax: Float; var ay: Float; var bx: Float; var by: Float
        if (side) {
            padR = min(bar * 0.38f, h * 0.2f) * s; hx = bar / 2f; hy = h * 0.6f
            btnR = min(bar * 0.17f, h * 0.1f) * s
            ax = w - bar * 0.27f; ay = h * 0.58f; bx = w - bar * 0.71f; by = h * 0.70f
        } else {
            padR = h * 0.18f * s; hx = padR + h * 0.08f; hy = h - padR - h * 0.1f
            btnR = h * 0.1f * s
            ax = w - btnR - h * 0.06f; ay = h - btnR - h * 0.2f; bx = ax - btnR * 2.4f; by = ay + btnR * 0.5f
        }
        val tR = btnR * 0.62f; val pR = btnR * 0.75f
        val pillY = h - pR * 0.37f - h * 0.035f
        var selX = hx; var startX = if (side) w - bar / 2f else (ax + bx) / 2f
        if (!side) { selX = w / 2f - pR - btnR * 0.3f; startX = w / 2f + pR + btnR * 0.3f }
        val defs = mutableListOf(
            Ctl("pad", hx, hy, padR, padR), Ctl("a", ax, ay, btnR, btnR), Ctl("b", bx, by, btnR, btnR),
            Ctl("ta", ax, ay - btnR * 2.2f, tR, tR), Ctl("tb", bx, by - btnR * 2.2f, tR, tR),
            Ctl("sel", selX, pillY, pR, pR), Ctl("start", startX, pillY, pR, pR),
        )
        if (settings.lefty) for (c in defs) c.x = w - c.x
        ctls.clear(); for (c in defs) ctls[c.id] = c
        // saved custom layout: this game's, else the shared one
        val json = settings.layout(key) ?: settings.layout("all")
        if (json != null) try {
            val o = JSONObject(json)
            for (c in ctls.values) if (o.has(c.id)) {
                val a = o.getJSONArray(c.id)
                c.x = a.getDouble(0).toFloat() * w; c.y = a.getDouble(1).toFloat() * h
                c.r = (c.baseR * a.getDouble(2).toFloat()).coerceIn(c.baseR * 0.5f, c.baseR * 2.2f)
                clamp(c)
            }
        } catch (_: Exception) {}
        floatDX = 0f; floatDY = 0f
        resetStick()
    }

    private fun layoutJson(): String {
        val o = JSONObject()
        for (c in ctls.values) o.put(c.id, JSONArray().put((c.x / w).toDouble()).put((c.y / h).toDouble()).put((c.r / c.baseR).toDouble()))
        return o.toString()
    }

    private fun clamp(c: Ctl) {
        val top = h * 0.14f
        c.x = c.x.coerceIn(c.r * 0.6f, w - c.r * 0.6f)
        c.y = c.y.coerceIn(top + c.r * 0.5f, h - c.r * 0.35f)
    }

    private fun ensureLayout() { val k = spec.key; if (k != appliedKey && lastW > 0 && !editing) applyLayout(k) }

    private fun c(id: String) = ctls.getValue(id)
    private val pad get() = c("pad")
    private fun aPos() = Pair(c("a").x + floatDX, c("a").y + floatDY)
    private fun bPos() = Pair(c("b").x + floatDX, c("b").y + floatDY)

    private fun resetStick() { val p = ctls["pad"] ?: return; baseX = p.x; baseY = p.y; knobX = p.x; knobY = p.y; dirX = 0; dirY = 0 }

    private fun pill(cc: Ctl): RectF { tmp.set(cc.x - cc.r, cc.y - cc.r * 0.37f, cc.x + cc.r, cc.y + cc.r * 0.37f); return tmp }

    // ------------------------------------------------------------------ editor
    /** Start editing the layout of [key] ("contra", "smb" or the shared "all"). */
    fun startEdit(key: String) = synchronized(lock) {
        if (lastW == 0) return@synchronized
        applyLayout(key)
        editKey = key; editing = true; selected = null; dragId = -1; ptrs.clear(); publish()
    }

    private fun finishEdit(save: Boolean) {
        if (save) { settings.saveLayout(editKey, layoutJson()); if (editKey == "all") { settings.saveLayout("contra", null); settings.saveLayout("smb", null) } }
        editing = false; selected = null; appliedKey = ""
        applyLayout(spec.key)
        onEditDone?.invoke()
    }

    private fun editTouch(e: MotionEvent) {
        val idx = e.actionIndex
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val x = e.getX(idx); val y = e.getY(idx); val id = e.getPointerId(idx)
                val eb = editButtons.entries.firstOrNull { it.value.contains(x, y) }?.key
                if (eb != null) {
                    onPress()
                    when (eb) {
                        "done" -> finishEdit(true)
                        "reset" -> { settings.saveLayout(editKey, null); if (editKey == "all") settings.resetAllLayouts(); applyLayout(editKey) }
                        "minus", "plus" -> selected?.let { s -> val cc = c(s); cc.r = (cc.r * (if (eb == "plus") 1.1f else 0.9f)).coerceIn(cc.baseR * 0.5f, cc.baseR * 2.2f); clamp(cc) }
                    }
                    return
                }
                if (dragId != -1 && selected != null) {
                    // second finger: pinch to resize the selected control
                    val i0 = e.findPointerIndex(dragId)
                    if (i0 >= 0) { pinchD0 = hypot(x - e.getX(i0), y - e.getY(i0)); pinchR0 = c(selected!!).r }
                    return
                }
                val hit = ctls.values.filter { visibleCtl(it) }.minByOrNull { hypot(x - it.x, y - it.y) / max(it.r, h * 0.06f) }
                if (hit != null && hypot(x - hit.x, y - hit.y) < max(hit.r * 1.4f, h * 0.09f)) {
                    selected = hit.id; dragId = id; dragOX = hit.x - x; dragOY = hit.y - y; pinchD0 = 0f; onPress()
                } else selected = null
            }
            MotionEvent.ACTION_MOVE -> {
                val s = selected ?: return
                val i0 = e.findPointerIndex(dragId); if (i0 < 0) return
                val cc = c(s)
                if (pinchD0 > 0f && e.pointerCount >= 2) {
                    val j = if (i0 == 0) 1 else 0
                    val d = hypot(e.getX(i0) - e.getX(j), e.getY(i0) - e.getY(j))
                    cc.r = (pinchR0 * d / pinchD0).coerceIn(cc.baseR * 0.5f, cc.baseR * 2.2f)
                } else { cc.x = e.getX(i0) + dragOX; cc.y = e.getY(i0) + dragOY }
                clamp(cc); if (s == "pad") resetStick()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                val id = e.getPointerId(idx)
                if (id == dragId) { dragId = -1; pinchD0 = 0f } else pinchD0 = 0f
            }
        }
    }

    private fun visibleCtl(cc: Ctl) = settings.turbo || (cc.id != "ta" && cc.id != "tb")

    // ------------------------------------------------------------------ play input
    private fun hitButtons(x: Float, y: Float): Owner? {
        val (ax, ay) = aPos(); val (bx, by) = bPos()
        val ar = c("a").r; val br = c("b").r
        val ra = hypot(x - ax, y - ay) / ar; val rb = hypot(x - bx, y - by) / br
        val lim = 1.3f
        if (ra < lim || rb < lim) {
            // the gap between B and A presses both
            if (ra < lim && rb < lim && abs(ra - rb) < 0.5f && ra > 0.75f && rb > 0.75f) return Owner.AB
            return if (ra <= rb) Owner.A else Owner.B
        }
        if (settings.turbo) {
            if (hypot(x - c("ta").x - floatDX, y - c("ta").y - floatDY) < c("ta").r * 1.3f) return Owner.TA
            if (hypot(x - c("tb").x - floatDX, y - c("tb").y - floatDY) < c("tb").r * 1.3f) return Owner.TB
        }
        for ((id, o) in listOf("sel" to Owner.SELECT, "start" to Owner.START)) {
            val r = pill(c(id)); val pd = c(id).r * 0.35f
            if (x in r.left - pd..r.right + pd && y in r.top - pd..r.bottom + pd) return o
        }
        return null
    }

    /** Area where a touch grabs the D-pad: around a cross, or the whole pad side for the floating stick. */
    private fun inStickZone(x: Float, y: Float): Boolean {
        val p = pad
        if (settings.crossDpad) return hypot(x - p.x, y - p.y) < p.r * 1.6f
        val leftSide = p.x < w / 2
        val inSide = if (leftSide) x < max(w * 0.42f, p.x + p.r * 1.4f) else x > min(w * 0.58f, p.x - p.r * 1.4f)
        return inSide && y > h * 0.18f
    }

    /** Right-thumb zone for floating buttons: the half of the screen holding B/A. */
    private fun inButtonZone(x: Float, y: Float): Boolean {
        val bxs = (c("a").x + c("b").x) / 2
        return y > h * 0.25f && (if (bxs > w / 2) x > w * 0.6f else x < w * 0.4f)
    }

    fun onTouch(e: MotionEvent): Boolean = synchronized(lock) {
        ensureLayout()
        if (remoteMode && !editing) { remoteTouch(e); return@synchronized true }
        visible = true
        if (editing) { editTouch(e); return@synchronized true }
        val idx = e.actionIndex
        val menu = spec.menu
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val x = e.getX(idx); val y = e.getY(idx); val id = e.getPointerId(idx)
                val ui = uiButtons.entries.firstOrNull { it.value.contains(x, y) && uiShown(it.key, menu) }?.key
                var btn = if (menu) null else hitButtons(x, y)
                if (btn == null && !menu && settings.floatButtons && inButtonZone(x, y) && ptrs.values.none { it.owner in BTN_OWNERS }) {
                    // floating cluster: put B under the thumb (the most used button) and press it
                    val (bx, by) = bPos(); floatDX += x - bx; floatDY += y - by
                    btn = Owner.B
                }
                val owner = when {
                    ui != null -> Owner.UI
                    btn != null -> btn
                    !menu && inStickZone(x, y) && ptrs.values.none { it.owner == Owner.STICK } -> Owner.STICK
                    else -> Owner.SCREEN
                }
                ptrs[id] = Ptr(owner, x, y, e.eventTime, ui ?: "")
                if (owner == Owner.STICK) {
                    val p = pad
                    if (!settings.crossDpad && hypot(x - p.x, y - p.y) > p.r) {
                        // floating stick: re-centre under the thumb, but keep it out of the picture
                        val leftSide = p.x < w / 2
                        val minX = if (leftSide) p.r else max(game.right + p.r * 0.8f, w * 0.58f)
                        val maxX = if (leftSide) min(game.left - p.r * 0.8f, w * 0.42f).let { if (it < minX) w * 0.42f else it } else w - p.r
                        baseX = x.coerceIn(minX, max(minX, maxX)); baseY = y.coerceIn(h * 0.25f, h - p.r * 0.6f)
                    }
                    learn("pad", x, y)
                    moveStick(x, y)
                }
                if (owner == Owner.UI) onUi(ui!!)
                if (owner in BTN_OWNERS) {
                    when (owner) { Owner.A -> learn("a", x, y); Owner.B -> learn("b", x, y); Owner.TA -> learn("ta", x, y); Owner.TB -> learn("tb", x, y); else -> {} }
                    onPress()
                }
            }
            MotionEvent.ACTION_MOVE -> for (i in 0 until e.pointerCount) {
                val p = ptrs[e.getPointerId(i)] ?: continue
                val x = e.getX(i); val y = e.getY(i)
                when (p.owner) {
                    Owner.STICK -> moveStick(x, y)
                    Owner.A, Owner.B, Owner.AB -> hitButtons(x, y)?.let { if (it == Owner.A || it == Owner.B || it == Owner.AB) { if (it != p.owner) onPress(); p.owner = it } }
                    else -> {}
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                val id = e.getPointerId(idx); val p = ptrs.remove(id)
                if (p?.owner == Owner.STICK) resetStick()
                if (p?.owner == Owner.SCREEN && e.actionMasked != MotionEvent.ACTION_CANCEL && e.eventTime - p.downT < 450) {
                    val x = e.getX(idx); val y = e.getY(idx)
                    if (game.contains(x, y)) onTap((x - game.left) / game.width() * NES_W, (y - game.top) / game.height() * NES_H)
                    else onTap(-1f, -1f)
                }
                if (e.actionMasked == MotionEvent.ACTION_CANCEL) ptrs.clear()
                if (settings.floatButtons && ptrs.values.none { it.owner in BTN_OWNERS }) { floatDX = 0f; floatDY = 0f }
                if (adaptDirty >= 12 && ptrs.isEmpty()) { adaptDirty = 0; settings.saveLayout(spec.key, layoutJson()) }
            }
        }
        publish()
        true
    }

    private var remoteDownT = 0L
    private fun remoteTouch(e: MotionEvent) {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> remoteDownT = e.eventTime
            MotionEvent.ACTION_UP -> if (e.eventTime - remoteDownT < 450) {
                val x = e.x; val y = e.y
                if (game.contains(x, y)) onTap((x - game.left) / game.width() * NES_W, (y - game.top) / game.height() * NES_H) else onTap(-1f, -1f)
            }
        }
    }

    /** Adaptive mode: nudge a control 6% toward where the thumb actually pressed it. */
    private fun learn(id: String, x: Float, y: Float) {
        if (!settings.adaptive || spec.menu || settings.floatButtons && (id == "a" || id == "b")) return
        val cc = ctls[id] ?: return
        if (id == "pad" && !settings.crossDpad && hypot(x - cc.x, y - cc.y) > cc.r * 1.6f) return
        cc.x += (x - cc.x - floatDX) * 0.06f; cc.y += (y - cc.y - floatDY) * 0.06f
        clamp(cc); adaptDirty++
    }

    private fun uiShown(name: String, menu: Boolean) = !menu || name == "home" || name == "mute" || name == "crt" || (name == "edit" && spec.preview)

    private fun moveStick(x: Float, y: Float) {
        val p = pad
        val cx = if (settings.crossDpad) p.x else baseX; val cy = if (settings.crossDpad) p.y else baseY
        var dx = x - cx; var dy = y - cy
        val d = hypot(dx, dy)
        if (d > p.r) { dx = dx / d * p.r; dy = dy / d * p.r }
        knobX = cx + dx; knobY = cy + dy
        if (d < p.r * 0.22f) { dirX = 0; dirY = 0; return }
        val a = Math.toDegrees(atan2(-(y - cy).toDouble(), (x - cx).toDouble()))
        val sector = Math.floorMod(Math.round(a / 45.0).toInt(), 8)
        val dirs = arrayOf(1 to 0, 1 to -1, 0 to -1, -1 to -1, -1 to 0, -1 to 1, 0 to 1, 1 to 1)
        dirX = dirs[sector].first; dirY = dirs[sector].second
    }

    private fun has(o: Owner) = ptrs.values.any { it.owner == o }

    private fun publish() {
        if (ptrs.values.none { it.owner == Owner.STICK }) { dirX = 0; dirY = 0 }
        input.setTouch(Btn.LEFT, dirX < 0); input.setTouch(Btn.RIGHT, dirX > 0)
        input.setTouch(Btn.UP, dirY < 0); input.setTouch(Btn.DOWN, dirY > 0)
        input.setTouch(Btn.A, has(Owner.A) || has(Owner.AB)); input.setTouch(Btn.B, has(Owner.B) || has(Owner.AB))
        input.setTouch(Btn.START, has(Owner.START)); input.setTouch(Btn.SELECT, has(Owner.SELECT))
        input.setTurbo(Btn.A, has(Owner.TA)); input.setTurbo(Btn.B, has(Owner.TB))
    }

    // ------------------------------------------------------------------ drawing
    private fun a(v: Int) = (v * (if (editing) 1f else settings.alpha)).toInt().coerceIn(0, 255)

    fun draw(c: Canvas) = synchronized(lock) {
        ensureLayout()
        val sp = spec
        if (remoteMode && !editing) return@synchronized
        if (!editing && ((sp.menu && !sp.preview) || !visible)) { drawUi(c, sp.menu); return@synchronized }
        if (editing) { fill.color = Color.argb(120, 0, 0, 0); c.drawRect(0f, 0f, w, h, fill) }
        if (settings.crossDpad) drawCross(c) else drawStick(c)
        val fx = floatDX; val fy = floatDY
        if (settings.turbo) {
            drawButton(c, c("tb").x + fx, c("tb").y + fy, c("tb").r, "TB", "", has(Owner.TB))
            drawButton(c, c("ta").x + fx, c("ta").y + fy, c("ta").r, "TA", "", has(Owner.TA))
        }
        val both = has(Owner.AB)
        val (bx, by) = bPos(); val (ax, ay) = aPos()
        drawButton(c, bx, by, c("b").r, "B", if (editing) "" else sp.bLabel, has(Owner.B) || both)
        drawButton(c, ax, ay, c("a").r, "A", if (editing) "" else sp.aLabel, has(Owner.A) || both)
        drawPill(c, pill(c("sel")), "SELECT", has(Owner.SELECT))
        drawPill(c, pill(c("start")), "START", has(Owner.START))
        if (editing) drawEditor(c) else drawUi(c, sp.menu)
    }

    private fun drawEditor(c: Canvas) {
        for (cc in ctls.values) if (visibleCtl(cc)) {
            val sel = cc.id == selected
            dashed.color = if (sel) Color.rgb(255, 210, 60) else Color.argb(170, 255, 255, 255)
            if (cc.id == "sel" || cc.id == "start") { val r = pill(cc); tmp.set(r); tmp.inset(-h * 0.012f, -h * 0.012f); c.drawRoundRect(tmp, tmp.height() / 2, tmp.height() / 2, dashed) }
            else c.drawCircle(cc.x, cc.y, cc.r * (if (cc.id == "pad") 1.12f else 1.15f), dashed)
        }
        for ((name, r) in editButtons) {
            val enabled = name == "done" || name == "reset" || selected != null
            fill.color = when { name == "done" -> Color.argb(230, 40, 150, 70); enabled -> Color.argb(210, 60, 60, 70); else -> Color.argb(90, 60, 60, 70) }
            c.drawRoundRect(r, r.height() * 0.25f, r.height() * 0.25f, fill)
            label.color = Color.argb(if (enabled) 255 else 110, 255, 255, 255); label.textSize = r.height() * 0.42f
            val t = when (name) { "done" -> "DONE"; "reset" -> "RESET"; "minus" -> "−"; else -> "+" }
            c.drawText(t, r.centerX(), r.centerY() + label.textSize * 0.36f, label)
        }
        label.color = Color.WHITE; label.textSize = h * 0.035f
        val what = when (editKey) { "contra" -> "CONTRA PAD"; "smb" -> "MARIO PAD"; else -> "DEFAULT PAD" }
        c.drawText("$what · drag to move · pinch or −/+ to resize", w / 2, h * 0.19f, label)
    }

    private fun drawStick(c: Canvas) {
        val p = pad
        val bx = if (editing) p.x else baseX; val by = if (editing) p.y else baseY
        fill.color = Color.argb(a(70), 0, 0, 0); c.drawCircle(bx, by, p.r, fill)
        stroke.color = Color.argb(a(110), 255, 255, 255); c.drawCircle(bx, by, p.r, stroke)
        label.textSize = p.r * 0.26f; label.color = Color.argb(a(120), 255, 255, 255)
        val o = p.r * 0.72f; val tOff = label.textSize * 0.35f
        c.drawText("▲", bx, by - o + tOff, label); c.drawText("▼", bx, by + o + tOff, label)
        c.drawText("◀", bx - o, by + tOff, label); c.drawText("▶", bx + o, by + tOff, label)
        val kx = if (editing) p.x else knobX; val ky = if (editing) p.y else knobY
        fill.color = Color.argb(a(if (dirX != 0 || dirY != 0) 200 else 140), 230, 230, 230); c.drawCircle(kx, ky, p.r * 0.42f, fill)
    }

    private fun drawCross(c: Canvas) {
        val p = pad
        val cx = p.x; val cy = p.y; val aw = p.r * 0.36f; val r = p.r * 0.95f
        fill.color = Color.argb(a(60), 0, 0, 0); c.drawCircle(cx, cy, p.r * 1.08f, fill)
        val base = Color.argb(a(200), 45, 45, 50)
        fill.color = base
        arm.set(cx - aw, cy - r, cx + aw, cy + r); c.drawRoundRect(arm, aw * 0.3f, aw * 0.3f, fill)
        arm.set(cx - r, cy - aw, cx + r, cy + aw); c.drawRoundRect(arm, aw * 0.3f, aw * 0.3f, fill)
        fill.color = Color.argb(a(220), 220, 60, 50)
        if (dirY < 0) { arm.set(cx - aw, cy - r, cx + aw, cy - aw); c.drawRect(arm, fill) }
        if (dirY > 0) { arm.set(cx - aw, cy + aw, cx + aw, cy + r); c.drawRect(arm, fill) }
        if (dirX < 0) { arm.set(cx - r, cy - aw, cx - aw, cy + aw); c.drawRect(arm, fill) }
        if (dirX > 0) { arm.set(cx + aw, cy - aw, cx + r, cy + aw); c.drawRect(arm, fill) }
        stroke.color = Color.argb(a(120), 255, 255, 255)
        arm.set(cx - aw, cy - r, cx + aw, cy + r); c.drawRoundRect(arm, aw * 0.3f, aw * 0.3f, stroke)
        arm.set(cx - r, cy - aw, cx + r, cy + aw); c.drawRoundRect(arm, aw * 0.3f, aw * 0.3f, stroke)
        fill.color = base; c.drawCircle(cx, cy, aw * 0.95f, fill)
        label.textSize = aw * 0.8f; label.color = Color.argb(a(150), 255, 255, 255)
        val t = label.textSize * 0.35f; val o = r - aw * 0.55f
        c.drawText("▲", cx, cy - o + t, label); c.drawText("▼", cx, cy + o + t, label)
        c.drawText("◀", cx - o, cy + t, label); c.drawText("▶", cx + o, cy + t, label)
    }

    private fun drawButton(c: Canvas, x: Float, y: Float, r: Float, l: String, sub: String, down: Boolean) {
        fill.color = if (down) Color.argb(a(235), 255, 70, 50) else Color.argb(a(165), 200, 30, 20)
        c.drawCircle(x, y, r * (if (down) 0.94f else 1f), fill)
        stroke.color = Color.argb(a(150), 255, 255, 255); c.drawCircle(x, y, r, stroke)
        label.color = Color.argb(a(255), 255, 255, 255); label.textSize = r * (if (l.length > 1) 0.6f else 0.8f)
        c.drawText(l, x, y + label.textSize * 0.36f, label)
        if (sub.isNotEmpty()) { label.color = Color.argb(a(170), 255, 255, 255); label.textSize = r * 0.3f; c.drawText(sub, x, y + r + label.textSize * 1.2f, label) }
    }

    private fun drawPill(c: Canvas, r: RectF, l: String, down: Boolean) {
        fill.color = if (down) Color.argb(a(220), 200, 200, 200) else Color.argb(a(150), 60, 60, 66)
        c.drawRoundRect(r, r.height() / 2, r.height() / 2, fill)
        stroke.color = Color.argb(a(130), 255, 255, 255); c.drawRoundRect(r, r.height() / 2, r.height() / 2, stroke)
        label.color = Color.argb(a(220), 255, 255, 255); label.textSize = r.height() * 0.5f
        c.drawText(l, r.centerX(), r.centerY() + label.textSize * 0.36f, label)
    }

    private fun drawUi(c: Canvas, menu: Boolean) {
        for ((name, r) in uiButtons) {
            if (!uiShown(name, menu)) continue
            fill.color = Color.argb(110, 0, 0, 0); c.drawRoundRect(r, r.height() * 0.2f, r.height() * 0.2f, fill)
            stroke.color = Color.argb(120, 255, 255, 255); c.drawRoundRect(r, r.height() * 0.2f, r.height() * 0.2f, stroke)
            label.color = Color.argb(200, 255, 255, 255); label.textSize = r.height() * 0.42f
            val t = when (name) { "pause" -> "II"; "home" -> "⌂"; "edit" -> "✎"; "mute" -> if (muted) "♪×" else "♪"; else -> if (crt) "CRT" else "PIX" }
            c.drawText(t, r.centerX(), r.centerY() + label.textSize * 0.36f, label)
        }
    }

    fun reset() = synchronized(lock) { ptrs.clear(); dirX = 0; dirY = 0; floatDX = 0f; floatDY = 0f; publish() }

    companion object {
        private val BTN_OWNERS = setOf(Owner.A, Owner.B, Owner.AB, Owner.TA, Owner.TB)
    }
}
