package com.wmt.contra

import kotlin.math.abs
import kotlin.math.min

private const val EGRAV = 0.25f
private const val EFALL = 4f

/** Shared walker physics for enemies and items: gravity, floors and wall bounce on the block grid. */
abstract class SmbBody(val g: SmbGame, var x: Float, var y: Float) {
    var vx = 0f; var vy = 0f; var onGround = false
    var remove = false
    open val halfW = 7f
    open val h = 16f

    fun box() = Box(x - halfW, y - h, halfW * 2, h)

    /** Move with collisions; returns true when a wall was hit. */
    fun physics(grav: Float = EGRAV): Boolean {
        val a = g.area
        var wall = false
        x += vx
        if (vx > 0 && (a.solidAt(x + halfW, y - 4) || a.solidAt(x + halfW, y - h + 4))) { x = a.col(x + halfW) * 16f - halfW - 0.01f; wall = true }
        else if (vx < 0 && (a.solidAt(x - halfW, y - 4) || a.solidAt(x - halfW, y - h + 4))) { x = (a.col(x - halfW) + 1) * 16f + halfW; wall = true }
        vy = min(vy + grav, EFALL); y += vy
        onGround = false
        if (vy >= 0 && (a.solidAt(x - 5, y) || a.solidAt(x + 5, y))) { y = a.tileTop(a.row(y)); vy = 0f; onGround = true }
        else if (vy < 0 && a.solidAt(x, y - h)) { y = a.tileTop(a.row(y - h) + 1) + h; vy = 0f }
        if (y > 280) remove = true
        return wall
    }
}

// ------------------------------------------------------------------------- enemies
abstract class SmbEnemy(g: SmbGame, x: Float, y: Float) : SmbBody(g, x, y) {
    var alive = true
    var flipped = false          // knocked out: falls off the screen upside-down
    var anim = 0
    abstract fun update()
    abstract fun draw(gfx: Gfx)
    /** Fireball / star / shell / bumped block: flip and fall. */
    open fun knockOut(dir: Int) {
        if (!alive) return
        alive = false; flipped = true; vy = -3f; vx = 0.6f * dir
    }
    fun updateFlipped() { vy = min(vy + EGRAV, EFALL); y += vy; x += vx; if (y > 280) remove = true }
    open val stompable = true
    open val harmful get() = alive
}

class Goomba(g: SmbGame, x: Float, y: Float) : SmbEnemy(g, x, y) {
    var flatT = 0
    init { vx = -0.5f }
    override fun update() {
        anim++
        if (flipped) return updateFlipped()
        if (!alive) { if (++flatT > 30) remove = true; return }
        if (physics()) vx = -vx
    }
    fun stomp() { alive = false; flatT = 0 }
    override fun draw(gfx: Gfx) {
        when {
            flipped -> gfx.draw("goomba", x, y, vflip = true)
            !alive -> gfx.draw("goomba_flat", x, y)
            else -> gfx.draw("goomba", x, y, flip = (anim / 8) % 2 == 1)
        }
    }
}

class Koopa(g: SmbGame, x: Float, y: Float) : SmbEnemy(g, x, y) {
    enum class S { WALK, SHELL, SLIDE }
    var s = S.WALK
    var shellT = 0
    var kickGrace = 0        // frames in which a just-kicked shell can't hurt Mario
    var chain = 0
    init { vx = -0.5f }
    override val harmful get() = alive && (s == S.WALK || (s == S.SLIDE && kickGrace == 0))
    override fun update() {
        anim++
        if (kickGrace > 0) kickGrace--
        if (flipped) return updateFlipped()
        when (s) {
            S.WALK -> if (physics()) vx = -vx
            S.SHELL -> {
                vx = 0f; physics()
                if (++shellT > 420) { s = S.WALK; vx = if (g.player.x < x) -0.5f else 0.5f; y -= 0f }
            }
            S.SLIDE -> {
                if (physics()) { vx = -vx; g.audio.sfx("bump") }
                // the moving shell knocks out every enemy it touches
                for (e in g.enemies) if (e !== this && e.alive && box().overlaps(e.box())) {
                    e.knockOut(if (vx > 0) 1 else -1); g.audio.sfx("kick")
                    g.chainScore(e.x, e.y - 16, chain++)
                }
                if (x < g.camX - 64 || x > g.camX + 320) remove = true
            }
        }
    }
    fun toShell() { s = S.SHELL; vx = 0f; shellT = 0; chain = 0 }
    fun kick(dir: Int) { s = S.SLIDE; vx = 3f * dir; kickGrace = 12; chain = 0; g.audio.sfx("kick") }
    override fun draw(gfx: Gfx) {
        when {
            flipped -> gfx.draw("shell", x, y, vflip = true)
            s == S.WALK -> gfx.draw("koopa_${(anim / 8) % 2}", x, y, flip = vx < 0)
            s == S.SHELL && shellT > 300 -> gfx.draw(if ((anim / 4) % 2 == 0) "shell_wake" else "shell", x, y)
            else -> gfx.draw("shell", x, y)
        }
    }
}

// ------------------------------------------------------------------------- items
class SmbItem(g: SmbGame, x: Float, y: Float, val kind: Kind) : SmbBody(g, x, y) {
    enum class Kind { MUSHROOM, FLOWER, STAR, ONEUP }
    private var emerge = 32      // rises out of the block over 32 frames
    private var t = 0
    fun update() {
        t++
        if (emerge > 0) { emerge--; y -= 0.5f; if (emerge == 0 && kind != Kind.FLOWER) vx = 1f; return }
        when (kind) {
            Kind.FLOWER -> {}
            Kind.STAR -> { if (physics(0.2f)) vx = -vx; if (onGround) vy = -4.2f }
            else -> if (physics()) vx = -vx
        }
        if (x < g.camX - 32 || x > g.camX + 300) remove = true
    }
    val ready get() = emerge < 16
    fun hop() { if (emerge == 0) { vy = -3f; onGround = false } }
    fun draw(gfx: Gfx) {
        val n = when (kind) {
            Kind.MUSHROOM -> "mushroom"; Kind.ONEUP -> "oneup"
            Kind.FLOWER -> "flower_${(t / 2) % 4}"; Kind.STAR -> "star_${(t / 2) % 4}"
        }
        gfx.draw(n, x, y)
    }
}

/** Spinning coin that pops out of a block. */
class CoinPop(private val g: SmbGame, var x: Float, var y: Float) {
    private var vy = -5f; private var t = 0; private val y0 = y
    var remove = false
    fun update() {
        t++; vy += 0.3f; y += vy
        if (vy > 0 && y > y0 - 20) { remove = true; g.popScore(x, y - 8, 200) }
    }
    fun draw(gfx: Gfx) = gfx.draw("coinspin_${(t / 2) % 4}", x, y)
}

class Fragment(var x: Float, var y: Float, private var vx: Float, private var vy: Float) {
    var remove = false; private var t = 0
    fun update() { t++; vy = min(vy + 0.3f, 5f); x += vx; y += vy; if (y > 260) remove = true }
    fun draw(gfx: Gfx) = gfx.draw("fragment", x, y, flip = (t / 4) % 2 == 1)
}

class ScorePop(var x: Float, var y: Float, private val name: String) {
    var remove = false; private var t = 0
    fun update() { if (++t > 44) remove = true; if (t < 32) y -= 1f }
    fun draw(gfx: Gfx) = gfx.draw(name, x, y)
}

/** A bumped block bouncing up and down (drawn instead of the tile while it moves). */
class Bump(val c: Int, val r: Int, val sprite: String) {
    var t = 0; var remove = false
    private val off = intArrayOf(0, -2, -4, -5, -6, -6, -5, -4, -2, -1, 0)
    fun update() { if (++t >= off.size) remove = true }
    fun draw(gfx: Gfx, area: Area) {
        gfx.draw(sprite, c * 16f, area.tileTop(r) + off[t.coerceAtMost(off.size - 1)])
    }
}

class SmbFireball(private val g: SmbGame, var x: Float, var y: Float, dir: Int) {
    private var vx = 3.75f * dir; private var vy = 2f; private var t = 0
    var done = false; var boomT = -1
    var remove = false
    fun update() {
        t++
        if (boomT >= 0) { if (++boomT > 11) remove = true; return }
        val a = g.area
        x += vx
        if (a.solidAt(x, y)) { explode(); return }
        vy = min(vy + 0.35f, 4f); y += vy
        if (a.solidAt(x, y + 4)) { y = a.tileTop(a.row(y + 4)) - 4; vy = -2.6f }
        if (x < g.camX - 8 || x > g.camX + 264 || y > 250) remove = true
    }
    fun explode() { if (boomT < 0) { boomT = 0; done = true; g.audio.sfx("bump") } }
    fun box() = Box(x - 4, y - 4, 8f, 8f)
    fun draw(gfx: Gfx) {
        if (boomT >= 0) gfx.draw("boom_${(boomT / 4).coerceAtMost(2)}", x, y)
        else gfx.draw("fireball_${(t / 3) % 4}", x, y)
    }
}
