package com.wmt.contra

const val GRAV = 0.13f

/** One-way floors per 8px column, water surfaces and pits — taken from the original background tiles. */
class World(val level: Level) {
    private val removed = HashSet<Long>()
    private val tmp = ArrayList<Int>(8)

    private fun colIndex(x: Float) = (x / 8f).toInt().coerceIn(0, level.cols.size - 1)
    private fun key(c: Int, y: Int) = (c.toLong() shl 32) or (y.toLong() and 0xffffffffL)

    fun floorsAt(x: Float): List<Int> {
        val c = colIndex(x); tmp.clear()
        for (f in level.cols[c].floors) if (!removed.contains(key(c, f))) tmp.add(f)
        return tmp
    }

    fun waterAt(x: Float): Int? = level.cols[colIndex(x)].water

    /** First floor crossed while moving down from y0 to y1, ignoring floors at or above [ignore]. */
    fun landing(x: Float, y0: Float, y1: Float, ignore: Float = Float.NEGATIVE_INFINITY): Int? {
        var best: Int? = null
        for (f in floorsAt(x)) if (f >= y0 && f <= y1 && f > ignore && (best == null || f < best)) best = f
        return best
    }

    fun onFloor(x: Float, y: Float): Boolean = floorsAt(x).any { it.toFloat() == y }

    fun somethingBelow(x: Float, y: Float) = floorsAt(x).any { it > y } || waterAt(x) != null

    fun removeFloor(x0: Float, x1: Float, y: Float) {
        var c = (x0 / 8f).toInt()
        val end = kotlin.math.ceil(x1 / 8f).toInt()
        while (c < end) { removed.add(key(c, y.toInt())); c++ }
    }
}
