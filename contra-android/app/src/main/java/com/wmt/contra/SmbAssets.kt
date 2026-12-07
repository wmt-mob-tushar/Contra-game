package com.wmt.contra

import android.content.Context
import android.graphics.Bitmap
import org.json.JSONArray
import org.json.JSONObject

/** Super Mario Bros. World 1-1 data captured from the user's ROM (map, block grid, sprites). */
class SmbAssets(ctx: Context) {
    class EnemyDef(val type: String, val x: Float, val y: Float)

    val sheet = SpriteSheet.load(ctx.assets, "smb/atlas.png", "smb/atlas.json")
    val world: Bitmap = SpriteSheet.bitmap(ctx.assets, "smb/world11.png")
    val bonus: Bitmap = SpriteSheet.bitmap(ctx.assets, "smb/bonus.png")
    val title: Bitmap = SpriteSheet.bitmap(ctx.assets, "smb/title.png")
    val worldCols: List<IntArray>
    val bonusCols: List<IntArray>
    val enemies: List<EnemyDef>
    val flagCol: Int
    val castleDoorX: Float
    val warpCol: Int
    val exitCol: Int

    init {
        val j = JSONObject(ctx.assets.open("smb/level.json").bufferedReader().readText())
        worldCols = cols(j.getJSONArray("cols"))
        bonusCols = cols(j.getJSONObject("bonus").getJSONArray("cols"))
        val ej = j.getJSONArray("enemies")
        enemies = (0 until ej.length()).map { val o = ej.getJSONObject(it); EnemyDef(o.getString("t"), o.getDouble("x").toFloat(), o.getDouble("y").toFloat()) }
        flagCol = j.getInt("flagCol"); castleDoorX = j.getDouble("castleDoorX").toFloat()
        warpCol = j.getInt("warpCol"); exitCol = j.getInt("exitCol")
    }

    private fun cols(a: JSONArray): List<IntArray> = (0 until a.length()).map { i ->
        val c = a.getJSONArray(i); IntArray(13) { r -> if (r < c.length()) c.getInt(r) else 0 }
    }
}

/** Metatile ids used by the original game's block buffer. */
object Mt {
    const val EMPTY = 0
    const val BRICK = 0x51
    const val BRICK_WALL = 0x52
    const val GROUND = 0x54
    const val BRICK_STAR = 0x57
    const val BRICK_COINS = 0x58
    const val HIDDEN_1UP = 0x60
    const val HARD = 0x61
    const val Q_COIN = 0xc0
    const val Q_POWER = 0xc1
    const val COIN = 0xc2
    const val USED = 0xc4
    const val POLE_TOP = 0x24
    const val POLE = 0x25

    fun solid(id: Int) = id != EMPTY && id != COIN && id != 0xc3 && id != POLE_TOP && id != POLE && id != HIDDEN_1UP && id != 0x5f
    fun isBrick(id: Int) = id == BRICK || id == BRICK_STAR || id == BRICK_COINS
}

/** One playable area (overworld or the underground coin room) with its own mutable block grid. */
class Area(val id: Int, val bmp: Bitmap, src: List<IntArray>, val sky: Int) {
    val cols = src.size
    val grid = Array(cols) { src[it].clone() }
    val pxWidth get() = bmp.width

    fun tile(c: Int, r: Int): Int {
        if (c < 0) return Mt.GROUND
        if (c >= cols || r < 0 || r >= 13) return Mt.EMPTY
        return grid[c][r]
    }
    fun set(c: Int, r: Int, v: Int) { if (c in 0 until cols && r in 0 until 13) grid[c][r] = v }

    fun col(x: Float) = Math.floorDiv(x.toInt(), 16)
    fun row(y: Float) = Math.floorDiv(y.toInt() - 32, 16)
    fun solidAt(x: Float, y: Float) = Mt.solid(tile(col(x), row(y)))
    fun tileTop(r: Int) = 32f + r * 16
}
