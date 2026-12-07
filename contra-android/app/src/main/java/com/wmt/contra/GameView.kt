package com.wmt.contra

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.max
import kotlin.math.roundToInt

private const val PAR = 8f / 7f          // NES pixel aspect ratio
private const val STEP_NS = 1_000_000_000L / 60

/** Hosts the game loop on its own thread and draws the current game's NES frame + touch controls. */
@SuppressLint("ViewConstructor")
class GameView(ctx: Context, private val settings: Settings, private val input: Input, private val onHome: () -> Unit) :
    SurfaceView(ctx), SurfaceHolder.Callback {
    private val tasks = ConcurrentLinkedQueue<() -> Unit>()
    val controls = TouchControls(input, settings, { name -> onUiButton(name) }, { x, y -> input.tapX = x; input.tapY = y; input.tap = true }, { haptic() })
    @Volatile var core: GameCore? = null
        private set
    /** Called after the running game/menu changes (game thread). */
    var onSwap: ((GameCore) -> Unit)? = null
    /** Mute / CRT changed on this phone. */
    var onOptions: (() -> Unit)? = null
    @Volatile private var running = false
    private var thread: Thread? = null
    private val gameRect = RectF()
    private val blit = Paint().apply { isFilterBitmap = false; isAntiAlias = false }
    private val scan = Paint()
    private val vignette = Paint()
    private var surfaceReady = false

    init { holder.addCallback(this); isFocusable = true; isFocusableInTouchMode = true; keepScreenOn = true }

    /** Run something on the game thread (keeps all game state single-threaded). */
    fun post(task: () -> Unit) { tasks.add(task) }

    /** Switch to another game/menu (call from the game thread, e.g. inside [post]). */
    fun swap(next: GameCore) {
        val old = core
        if (old === next) return
        old?.release()
        next.audio?.setMuted(settings.muted)
        input.releaseAll(); controls.reset()
        core = next
        controls.spec = next.pad
        onSwap?.invoke(next)
    }

    fun haptic() { if (settings.haptics) performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY) }

    private fun onUiButton(name: String) {
        haptic()
        when (name) {
            "pause" -> input.pulse(Btn.START)   // pause / resume / start / confirm
            "home" -> onHome()
            "edit" -> { post { core?.onAppPause() }; controls.startEdit(controls.spec.key) }
            "mute" -> { settings.muted = !settings.muted; controls.muted = settings.muted; post { core?.audio?.setMuted(settings.muted) }; onOptions?.invoke() }
            "crt" -> { settings.crt = !settings.crt; controls.crt = settings.crt; onOptions?.invoke() }
        }
    }

    override fun surfaceCreated(holder: SurfaceHolder) { surfaceReady = true; start() }
    override fun surfaceDestroyed(holder: SurfaceHolder) { surfaceReady = false; stop() }
    private var surfW = 0; private var surfH = 0
    /** Remote controller connected: no on-screen pad, the picture fills the screen like a 4:3 TV. */
    @Volatile var remoteMode = false
        private set
    private var fittedRemote = false
    fun setRemoteMode(on: Boolean) { remoteMode = on; controls.remoteMode = on }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, w: Int, h: Int) { surfW = w; surfH = h; fit(w, h) }

    private fun fit(w: Int, h: Int) {
        // fit the 256x240 frame (8:7 pixels, or 4:3 TV shape in remote mode) to the height, centred; controls live in the side bars
        fittedRemote = remoteMode
        val aspect = if (fittedRemote) 4f / 3f else NES_W * PAR / NES_H
        var gh = h.toFloat(); var gw = gh * aspect
        if (gw > w) { gw = w.toFloat(); gh = gw / aspect }
        val left = (w - gw) / 2f; val top = (h - gh) / 2f
        gameRect.set(left.roundToInt().toFloat(), top.roundToInt().toFloat(), (left + gw).roundToInt().toFloat(), (top + gh).roundToInt().toFloat())
        controls.layout(w, h, gameRect)
        controls.crt = settings.crt; controls.muted = settings.muted
        buildCrt()
    }

    /** Scanline pattern (one dark band per NES line) and a soft vignette. */
    private fun buildCrt() {
        val lineH = gameRect.height() / NES_H
        val th = max(2, lineH.roundToInt())
        val tile = Bitmap.createBitmap(1, th, Bitmap.Config.ARGB_8888)
        for (y in 0 until th) {
            val dark = y >= th - max(1, (th * 0.34f).roundToInt())
            tile.setPixel(0, y, if (dark) Color.argb(if (th <= 2) 60 else 85, 0, 0, 0) else Color.TRANSPARENT)
        }
        val sh = BitmapShader(tile, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
        val m = Matrix(); m.setScale(1f, lineH / th); m.postTranslate(0f, gameRect.top); sh.setLocalMatrix(m)
        scan.shader = sh
        vignette.shader = RadialGradient(
            gameRect.centerX(), gameRect.centerY(), max(gameRect.width(), gameRect.height()) * 0.72f,
            intArrayOf(Color.TRANSPARENT, Color.TRANSPARENT, Color.argb(120, 0, 0, 0)), floatArrayOf(0f, 0.62f, 1f), Shader.TileMode.CLAMP,
        )
    }

    fun start() {
        if (running || !surfaceReady) return
        running = true
        thread = Thread({ loop() }, "nes-game").also { it.priority = Thread.MAX_PRIORITY; it.start() }
    }

    fun stop() {
        running = false
        thread?.let { try { it.join(500) } catch (_: InterruptedException) {} }
        thread = null
    }

    private fun loop() {
        var last = System.nanoTime(); var acc = 0L
        while (running) {
            while (true) { val t = tasks.poll() ?: break; t() }
            // picture shape follows the remote-pad state (self-correcting, runs on this thread)
            if (surfW > 0 && fittedRemote != remoteMode) fit(surfW, surfH)
            val now = System.nanoTime(); acc += now - last; last = now
            if (acc > STEP_NS * 5) acc = STEP_NS * 5
            var steps = 0
            val c = core
            while (acc >= STEP_NS && steps < 5) { c?.step(input); acc -= STEP_NS; steps++ }
            if (c != null) { controls.spec = c.pad; c.render() }
            present(c)
            if (steps == 0) try { Thread.sleep(2) } catch (_: InterruptedException) {}
        }
    }

    private fun present(core: GameCore?) {
        val c: Canvas = try {
            (if (Build.VERSION.SDK_INT >= 26) holder.lockHardwareCanvas() else holder.lockCanvas()) ?: return
        } catch (_: Exception) { return }
        try {
            c.drawColor(Color.BLACK)
            if (core != null) {
                c.drawBitmap(core.gfx.frame, null, gameRect, blit)
                if (settings.crt) { c.drawRect(gameRect, scan); c.drawRect(gameRect, vignette) }
            }
            controls.crt = settings.crt
            controls.draw(c)
        } finally {
            try { holder.unlockCanvasAndPost(c) } catch (_: Exception) {}
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean = controls.onTouch(event)
}
