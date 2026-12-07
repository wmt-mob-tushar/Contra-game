package com.wmt.contra

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject

/** One sprite in the atlas; (ax, ay) is the anchor (feet / origin) inside the frame. */
class Frame(val x: Int, val y: Int, val w: Int, val h: Int, val ax: Int, val ay: Int)

class Box(var x: Float, var y: Float, var w: Float, var h: Float) {
    fun overlaps(o: Box) = x < o.x + o.w && o.x < x + w && y < o.y + o.h && o.y < y + h
}

class Column(val floors: IntArray, val water: Int?)
class BridgeDef(val x: Float, val y: Float, val segs: Int, val segW: Float)
class SpotDef(val x: Float, val y: Float, val drop: String = "")
class CapsuleDef(val trigger: Float, val y: Float, val drop: String)
class BossDef(
    val x: Float, val wall: Float, val core: Box, val cannons: List<SpotDef>,
    val sniper: SpotDef, val cannonY: Float, val floorY: Float,
)

class Level(
    val width: Int, val camEnd: Float, val cols: List<Column>, val bridges: List<BridgeDef>,
    val pillboxes: List<SpotDef>, val guns: List<SpotDef>, val rocks: List<SpotDef>,
    val snipers: List<SpotDef>, val capsules: List<CapsuleDef>, val boss: BossDef, val startX: Float,
)

/** Everything loaded from the APK assets (graphics captured from the original NES game). */
class Assets(ctx: Context) {
    val sheet: SpriteSheet = SpriteSheet.load(ctx.assets, "atlas.png", "atlas.json")
    val atlasBmp: Bitmap = sheet.bmp
    val stage: Bitmap
    val title: Bitmap
    val atlas: Map<String, Frame> = sheet.frames
    val level: Level
    val muzzles = HashMap<String, Pair<Int, Int>>()
    val runFireFrames: Int
    val rockFrames: Int

    init {
        val am = ctx.assets
        val opts = BitmapFactory.Options().apply { inScaled = false; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        stage = am.open("stage1.png").use { BitmapFactory.decodeStream(it, null, opts)!! }
        title = am.open("title.png").use { BitmapFactory.decodeStream(it, null, opts)!! }

        runFireFrames = atlas.keys.count { it.startsWith("p_runfire_") }
        rockFrames = atlas.keys.count { it.startsWith("rock_") }
        level = parseLevel(JSONObject(am.open("level1.json").bufferedReader().readText()))
        measureMuzzles()
    }

    private fun spots(arr: org.json.JSONArray): List<SpotDef> = (0 until arr.length()).map {
        val o = arr.getJSONObject(it); SpotDef(o.getDouble("x").toFloat(), o.getDouble("y").toFloat(), o.optString("drop", ""))
    }

    private fun parseLevel(j: JSONObject): Level {
        val cj = j.getJSONArray("cols")
        val cols = (0 until cj.length()).map { i ->
            val c = cj.getJSONObject(i); val f = c.getJSONArray("f")
            Column(IntArray(f.length()) { f.getInt(it) }, if (c.isNull("w")) null else c.getInt("w"))
        }
        val bj = j.getJSONArray("bridges")
        val bridges = (0 until bj.length()).map {
            val o = bj.getJSONObject(it)
            BridgeDef(o.getDouble("x").toFloat(), o.getDouble("y").toFloat(), o.getInt("segs"), o.getDouble("segW").toFloat())
        }
        val capj = j.getJSONArray("capsules")
        val caps = (0 until capj.length()).map {
            val o = capj.getJSONObject(it); CapsuleDef(o.getDouble("trigger").toFloat(), o.getDouble("y").toFloat(), o.getString("drop"))
        }
        val b = j.getJSONObject("boss"); val core = b.getJSONObject("core"); val sn = b.getJSONObject("sniper")
        val boss = BossDef(
            b.getDouble("x").toFloat(), b.getDouble("wall").toFloat(),
            Box(core.getDouble("x").toFloat(), core.getDouble("y").toFloat(), core.getDouble("w").toFloat(), core.getDouble("h").toFloat()),
            spots(b.getJSONArray("cannons")), SpotDef(sn.getDouble("x").toFloat(), sn.getDouble("y").toFloat()),
            b.getDouble("cannonY").toFloat(), b.optDouble("floorY", 208.0).toFloat(),
        )
        return Level(
            j.getInt("width"), j.getDouble("camEnd").toFloat(), cols, bridges,
            spots(j.getJSONArray("pillboxes")), spots(j.getJSONArray("guns")), spots(j.getJSONArray("rocks")),
            spots(j.getJSONArray("snipers")), caps, boss, j.getJSONObject("start").getDouble("x").toFloat(),
        )
    }

    /** Find the gun-barrel tip of every player pose straight from the sprite pixels. */
    private fun measureMuzzles() {
        for ((name, f) in atlas) {
            if (!name.startsWith("p_")) continue
            var best = Float.NEGATIVE_INFINITY; var bx = 0; var by = 0
            for (y in 0 until f.h) for (x in 0 until f.w) {
                if ((atlasBmp.getPixel(f.x + x, f.y + y) ushr 24) < 128) continue
                val lx = x - f.ax; val ly = y - f.ay
                val s = when {
                    name == "p_up" || name == "p_swimup" -> -ly * 4f - kotlin.math.abs(lx)
                    name.startsWith("p_runup") -> (lx - ly).toFloat()
                    name.startsWith("p_rundown") -> (lx + ly).toFloat()
                    else -> lx * 4f - kotlin.math.abs(ly + 20) * 0.01f
                }
                if (s > best) { best = s; bx = lx; by = ly }
            }
            muzzles[name] = Pair(bx + 1, by + 1)
        }
    }
}
