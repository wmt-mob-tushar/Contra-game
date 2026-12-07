package com.wmt.contra

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LightingColorFilter
import android.graphics.Paint
import android.graphics.Rect
import org.json.JSONObject
import kotlin.math.roundToInt

const val NES_W = 256
const val NES_H = 240

object Tint {
    val DARK: ColorFilter = LightingColorFilter(0x52525C, 0)
    val PINK: ColorFilter = LightingColorFilter(0xFFB3B3.toInt(), 0)
    val GREY: ColorFilter = LightingColorFilter(0x808080, 0)
    val LIGHT_GREY: ColorFilter = LightingColorFilter(0x999999, 0)
    val ORANGE: ColorFilter = LightingColorFilter(0xFC9959.toInt(), 0)
    val FLASH: ColorFilter = LightingColorFilter(0xFFFFFF, 0x999999)
}

/** A packed sprite atlas: one bitmap + named frames with anchors. */
class SpriteSheet(val bmp: Bitmap, val frames: Map<String, Frame>) {
    companion object {
        fun load(am: AssetManager, png: String, json: String): SpriteSheet {
            val bmp = am.open(png).use { BitmapFactory.decodeStream(it, null, pixelOpts())!! }
            val aj = JSONObject(am.open(json).bufferedReader().readText())
            val frames = HashMap<String, Frame>()
            for (k in aj.keys()) {
                val o = aj.getJSONObject(k)
                frames[k] = Frame(o.getInt("x"), o.getInt("y"), o.getInt("w"), o.getInt("h"), o.getInt("ax"), o.getInt("ay"))
            }
            return SpriteSheet(bmp, frames)
        }
        fun pixelOpts() = BitmapFactory.Options().apply { inScaled = false; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        fun bitmap(am: AssetManager, path: String): Bitmap = am.open(path).use { BitmapFactory.decodeStream(it, null, pixelOpts())!! }
    }
}

/** Draws atlas sprites into the 256x240 NES frame buffer with crisp, unfiltered pixels. */
class Gfx(private val sheet: SpriteSheet) {
    val frame: Bitmap = Bitmap.createBitmap(NES_W, NES_H, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(frame)
    private val paint = Paint().apply { isFilterBitmap = false; isAntiAlias = false; isDither = false }
    private val tinted = Paint().apply { isFilterBitmap = false; isAntiAlias = false }
    private val fill = Paint()
    private val src = Rect()
    private val dst = Rect()
    var camX = 0f
    var shakeX = 0
    var shakeY = 0
    /** Letters missing from the font are skipped; lowercase is upper-cased. */
    var fontPrefix = "font_"

    fun clear(color: Int = Color.BLACK) = canvas.drawColor(color)

    /** Scrolling background: a slice of a wide level bitmap at the camera position. */
    fun stage(bmp: Bitmap) {
        val cx = (camX + shakeX).roundToInt().coerceIn(0, maxOf(0, bmp.width - NES_W))
        src.set(cx, 0, cx + NES_W, NES_H); dst.set(0, shakeY, NES_W, NES_H + shakeY)
        canvas.drawBitmap(bmp, src, dst, paint)
    }

    fun image(bmp: Bitmap, x: Int, y: Int) = canvas.drawBitmap(bmp, x.toFloat(), y.toFloat(), paint)

    fun rect(x: Int, y: Int, w: Int, h: Int, color: Int) { fill.color = color; canvas.drawRect(x.toFloat(), y.toFloat(), (x + w).toFloat(), (y + h).toFloat(), fill) }

    fun has(name: String) = sheet.frames.containsKey(name)

    /** Sprite with its anchor at world (x, y); [screen] means x/y are already screen pixels. */
    fun draw(name: String, x: Float, y: Float, flip: Boolean = false, tint: ColorFilter? = null, screen: Boolean = false, vflip: Boolean = false) {
        val f = sheet.frames[name] ?: return
        val ox = if (screen) 0 else (camX.roundToInt() + shakeX)
        val oy = if (screen) 0 else -shakeY
        val left = (if (flip) x.roundToInt() - (f.w - f.ax) else x.roundToInt() - f.ax) - ox
        val top = (if (vflip) y.roundToInt() - (f.h - f.ay) else y.roundToInt() - f.ay) - oy
        if (left > NES_W || left + f.w < 0 || top > NES_H || top + f.h < 0) return
        src.set(f.x, f.y, f.x + f.w, f.y + f.h); dst.set(left, top, left + f.w, top + f.h)
        val p = if (tint != null) tinted.also { it.colorFilter = tint } else paint
        if (flip || vflip) {
            canvas.save(); canvas.scale(if (flip) -1f else 1f, if (vflip) -1f else 1f, left + f.w / 2f, top + f.h / 2f)
            canvas.drawBitmap(sheet.bmp, src, dst, p); canvas.restore()
        } else canvas.drawBitmap(sheet.bmp, src, dst, p)
    }

    /** Text with the game's own font (screen coordinates). */
    fun text(s: String, x: Int, y: Int, tint: ColorFilter? = null) {
        var cx = x
        for (ch in s.uppercase()) {
            val n = fontPrefix + ch
            if (sheet.frames.containsKey(n)) draw(n, cx.toFloat(), y.toFloat(), tint = tint, screen = true)
            else if (ch == '.') rect(cx + 3, y + 5, 2, 2, Color.WHITE)
            cx += 8
        }
    }

    fun fade(v: Float) {
        if (v >= 1f) return
        canvas.drawColor(Color.argb(((1f - v.coerceIn(0f, 1f)) * 255).toInt(), 0, 0, 0))
    }
}
