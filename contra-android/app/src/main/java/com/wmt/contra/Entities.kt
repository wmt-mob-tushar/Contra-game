package com.wmt.contra

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sin
import kotlin.random.Random

private fun rnd(a: Float, b: Float) = a + Random.nextFloat() * (b - a)

// ------------------------------------------------------------------ bullets
class Bullet(
    val owner: Char, val kind: Char, var x: Float, var y: Float, var vx: Float, var vy: Float,
    val dmg: Int = 1, val pierce: Boolean = false, val grav: Float = 0f, val floorY: Float = 999f,
) {
    var life = 0; var dead = false
    var cx = 0f; var cy = 0f; var t = 0f; var spin = 1f
    var hitSet: MutableSet<Any>? = null
}

class Bullets(private val g: Game) {
    val list = ArrayList<Bullet>()
    fun add(b: Bullet) { list.add(b) }
    fun update() {
        for (b in list) {
            b.life++
            if (b.kind == 'F') {
                b.cx += b.vx; b.cy += b.vy; b.t += 0.32f
                val px = -b.vy; val py = b.vx; val l = hypot(px, py).let { if (it == 0f) 1f else it }
                val r = sin(b.t) * 9 * b.spin
                val sp = hypot(b.vx, b.vy).let { if (it == 0f) 1f else it }
                b.x = b.cx + px / l * r + b.vx / sp * cos(b.t) * 4; b.y = b.cy + py / l * r
            } else {
                if (b.grav != 0f) b.vy += b.grav
                b.x += b.vx; b.y += b.vy
            }
            val sx = b.x - g.camX
            if (sx < -16 || sx > 272 || b.y < -16 || b.y > 250) b.dead = true
            if (b.grav != 0f && b.y >= b.floorY) { b.dead = true; g.fx.spawn("exp_s", b.x, b.y - 4) }
        }
        list.removeAll { it.dead }
    }
    fun draw(gfx: Gfx) {
        for (b in list) {
            if (b.owner == 'e') { gfx.draw("ebullet", b.x, b.y); continue }
            when (b.kind) {
                'S' -> gfx.draw("bullet_s_${min(2, b.life / 10)}", b.x, b.y)
                'L' -> gfx.draw("laser", b.x, b.y, flip = b.vx < 0)
                'F' -> gfx.draw("bullet_f", b.x, b.y)
                else -> gfx.draw("bullet", b.x, b.y)
            }
        }
    }
}

// ------------------------------------------------------------------ effects
private class FxDef(val frames: Array<String>, val dur: Int)
private val FX = mapOf(
    "exp_s" to FxDef(arrayOf("exp_s_0", "exp_s_1", "exp_s_2"), 5),
    "exp_b" to FxDef(arrayOf("exp_b_0", "exp_b_1", "exp_b_2"), 6),
    "splash" to FxDef(arrayOf("splash", "splash"), 8),
    "spark" to FxDef(arrayOf("exp_s_0"), 4),
)
class Effects {
    private class Fx(val def: FxDef, val x: Float, val y: Float, var t: Int)
    private val list = ArrayList<Fx>()
    fun spawn(type: String, x: Float, y: Float, delay: Int = 0) { list.add(Fx(FX.getValue(type), x, y, -delay)) }
    fun update() { for (e in list) e.t++; list.removeAll { it.t >= it.def.frames.size * it.def.dur } }
    fun draw(gfx: Gfx) { for (e in list) if (e.t >= 0) gfx.draw(e.def.frames[e.t / e.def.dur], e.x, e.y) }
}

// ------------------------------------------------------------------ enemies
abstract class Enemy(protected val g: Game) {
    var x = 0f; var y = 0f
    var alive = true; var remove = false; var t = 0
    var hp = 1; var score = 100
    open fun hitbox(): Box? = null
    open fun shield(): Box? = null
    open fun hit(dmg: Int) { hp -= dmg; if (hp <= 0) kill() else g.audio.sfx("hit") }
    open fun kill() { alive = false; g.addScore(score) }
    abstract fun update()
    abstract fun draw(gfx: Gfx)
    fun onScreen(m: Float = 0f): Boolean { val sx = x - g.camX; return sx > -m && sx < 256 + m }
    fun shoot(fx: Float, fy: Float, speed: Float = 1.6f) {
        val p = g.player; val dx = p.x - fx; val dy = p.y - 18 - fy; val l = hypot(dx, dy).let { if (it == 0f) 1f else it }
        g.bullets.add(Bullet('e', 'N', fx, fy, dx / l * speed, dy / l * speed)); g.audio.sfx("enemyshot")
    }
}

class Soldier(g: Game, sx: Float, sy: Float, private val dir: Int) : Enemy(g) {
    private var state = "run"; private var vy = 0f
    private val willShoot = Random.nextFloat() < 0.25f; private var shot = false
    init { x = sx; y = sy }
    override fun hitbox() = if (alive) Box(x - 5, y - 30, 10f, 30f) else null
    override fun kill() { super.kill(); state = "die"; vy = -2.4f; t = 0; g.audio.sfx("hit") }
    override fun update() {
        val w = g.world; t++
        if (state == "die") {
            vy += GRAV; y += vy; x -= dir * 0.4f
            if (t == 28) { g.fx.spawn("exp_s", x, y - 14); g.audio.sfx("explode") }
            if (t > 32) remove = true
            return
        }
        if (state == "run") {
            x += dir * 1.1f
            val p = g.player
            if (willShoot && !shot && abs(p.x - x) < 110 && abs(p.y - y) < 24 && t > 20) {
                shot = true; g.bullets.add(Bullet('e', 'N', x + dir * 8, y - 22, sign(p.x - x) * 1.8f, 0f)); g.audio.sfx("enemyshot")
            }
            if (!w.onFloor(x + dir * 3, y)) { state = "air"; vy = if (Random.nextFloat() < 0.55f) -2.6f else 0f }
        } else {
            val y0 = y; vy = min(vy + GRAV, 4f); y += vy; x += dir * 1.1f
            if (vy > 0) { val f = w.landing(x, y0, y); if (f != null) { y = f.toFloat(); state = "run"; vy = 0f } }
            val water = w.waterAt(x)
            if (water != null && y >= water + 8) { g.fx.spawn("splash", x, water + 6f); g.audio.sfx("splash"); remove = true }
            if (y > 260) remove = true
        }
        val sx = x - g.camX; if (sx < -40 || sx > 320) remove = true
    }
    override fun draw(gfx: Gfx) {
        val flip = dir > 0 // art faces left
        when (state) {
            "die" -> gfx.draw("soldier_die", x, y, flip)
            "air" -> gfx.draw("soldier_jump", x, y, flip)
            else -> gfx.draw("soldier_run_${(t / 6) % 6}", x, y, flip)
        }
    }
}

class Sniper(g: Game, sx: Float, sy: Float) : Enemy(g) {
    private var cd = 70; private var burst = 0; private var dieT = 0; private var vy = 0f; private var face = -1
    init { x = sx; y = sy; score = 300 }
    override fun hitbox() = if (alive) Box(x - 6, y - 32, 12f, 32f) else null
    override fun kill() { super.kill(); dieT = 0; vy = -2.4f; g.audio.sfx("hit") }
    private fun pose(): String { val dy = (g.player.y - 16) - (y - 20); return if (dy < -28) "up" else if (dy > 28) "down" else "fwd" }
    override fun update() {
        t++
        if (!alive) {
            dieT++; vy += GRAV; y += vy
            if (dieT == 26) { g.fx.spawn("exp_s", x, y - 14); g.audio.sfx("explode") }
            if (dieT > 30) remove = true
            return
        }
        if (!onScreen(-8f)) return
        face = if (g.player.x < x) -1 else 1
        if (--cd <= 0) { burst = 2; cd = 110 }
        if (burst > 0 && cd % 12 == 0) {
            burst--
            val p = pose(); val my = when (p) { "up" -> y - 44; "down" -> y - 14; else -> y - 24 }
            shoot(x + face * 12, my, 1.5f)
        }
    }
    override fun draw(gfx: Gfx) {
        val flip = face > 0
        if (!alive) gfx.draw("soldier_die", x, y, flip, Tint.PINK) else gfx.draw("sniper_" + pose(), x, y, flip)
    }
}

/** Rotating wall gun with 12 directions. */
class Gun(g: Game, sx: Float, sy: Float) : Enemy(g) {
    private var state = "closed"; private var ang = 180; private var cd = 60
    init { x = sx; y = sy; hp = 8; score = 500 }
    private val cx get() = x + 16
    private val cy get() = y + 16
    override fun hitbox() = if (alive && state == "active") Box(x + 4, y + 4, 24f, 24f) else null
    override fun shield() = if (alive && state != "active") Box(x + 4, y + 4, 24f, 24f) else null
    override fun kill() { super.kill(); g.fx.spawn("exp_b", cx, cy); g.audio.sfx("big"); g.shake(4f) }
    override fun update() {
        t++
        if (!alive) return
        val sx = x - g.camX
        if (state == "closed" && sx < 200 && sx > -16) { state = "opening"; t = 0 }
        if (state == "opening" && t > 18) state = "active"
        if (state != "active") return
        val p = g.player
        val a = ((atan2(-(p.y - 16 - cy), p.x - cx) * 180 / PI + 360) % 360).toFloat()
        val target = ((a / 30f).roundToInt() * 30) % 360
        if (t % 10 == 0 && target != ang) {
            val diff = ((target - ang + 540) % 360) - 180
            ang = (ang + (if (diff > 0) 30 else -30) + 360) % 360
        }
        if (--cd <= 0 && target == ang && sx > -8 && sx < 248) {
            cd = 80
            val r = ang * PI.toFloat() / 180
            g.bullets.add(Bullet('e', 'N', cx + cos(r) * 14, cy - sin(r) * 14, cos(r) * 1.6f, -sin(r) * 1.6f))
            g.audio.sfx("enemyshot")
        }
    }
    override fun draw(gfx: Gfx) {
        if (!alive) return gfx.draw("gun_closed", x, y, tint = Tint.DARK)
        val name = when (state) { "closed" -> "gun_closed"; "opening" -> if (t < 9) "gun_open1" else "gun_180"; else -> "gun_$ang" }
        gfx.draw(name, x, y)
    }
}

/** Cannon that rises out of the cliff. */
class RockCannon(g: Game, sx: Float, sy: Float) : Enemy(g) {
    private var state = "hidden"; private var cd = 50
    init { x = sx; y = sy; hp = 10; score = 500 }
    override fun hitbox() = if (alive && state == "active") Box(x + 2, y + 6, 28f, 22f) else null
    override fun kill() { super.kill(); g.fx.spawn("exp_b", x + 16, y + 16); g.audio.sfx("big"); g.shake(4f); t = 0 }
    override fun update() {
        t++
        if (!alive) return
        val sx = x - g.camX
        if (state == "hidden" && sx < 210 && sx > 0) { state = "rising"; t = 0 }
        if (state == "rising" && t > 18) state = "active"
        if (state == "active" && --cd <= 0 && sx > 0 && sx < 250) {
            cd = 70
            g.bullets.add(Bullet('e', 'N', x + 2, y + 15, if (g.player.x < x) -1.8f else 1.8f, 0f)); g.audio.sfx("enemyshot")
        }
    }
    override fun draw(gfx: Gfx) {
        val n = g.assets.rockFrames
        if (!alive) { val k = min(n - 1, 6 + t / 8); return gfx.draw("rock_$k", x, y, tint = if (t > 24) Tint.DARK else null) }
        when (state) {
            "hidden" -> gfx.draw("rock_0", x, y)
            "rising" -> gfx.draw("rock_${1 + min(1, t / 9)}", x, y)
            else -> gfx.draw(if (g.player.y - 20 < y - 10) "rock_4" else "rock_3", x, y)
        }
    }
}

/** Pillbox sensor: opens and closes; only vulnerable while open; drops a falcon. */
class Pillbox(g: Game, sx: Float, sy: Float, private val drop: Char) : Enemy(g) {
    init { x = sx; y = sy; hp = 6; score = 500; t = Random.nextInt(80) }
    private fun phase(): Int { val c = t % 240; return if (c < 100) 0 else if (c < 110) 1 else if (c < 230) 2 else 1 }
    override fun hitbox() = if (alive && phase() == 2) Box(x + 4, y + 4, 24f, 24f) else null
    override fun shield() = if (alive && phase() != 2) Box(x + 4, y + 4, 24f, 24f) else null
    override fun kill() { super.kill(); g.fx.spawn("exp_b", x + 16, y + 16); g.audio.sfx("big"); g.spawnFalcon(x + 16, y + 20, drop) }
    override fun update() { if (alive && onScreen(16f)) t++ }
    override fun draw(gfx: Gfx) { if (!alive) gfx.draw("pill_0", x, y, tint = Tint.DARK) else gfx.draw("pill_${phase()}", x, y) }
}

/** Flying weapon capsule. */
class Capsule(g: Game, sx: Float, private val baseY: Float, private val drop: Char) : Enemy(g) {
    init { x = sx; y = baseY; score = 300 }
    override fun hitbox() = if (alive) Box(x - 11, y - 14, 22f, 14f) else null
    override fun kill() { super.kill(); g.fx.spawn("exp_s", x, y - 8); g.audio.sfx("explode"); g.spawnFalcon(x, y, drop); remove = true }
    override fun update() { t++; x += 1.5f; y = baseY + sin(t * 0.055f) * 26; if (x - g.camX > 280) remove = true }
    override fun draw(gfx: Gfx) = gfx.draw("capsule", x, y)
}

// ------------------------------------------------------------------ falcon pickup
class Falcon(private val g: Game, var x: Float, var y: Float, private val letter: Char) {
    private var vy = -3.2f; private val vx = 0.5f; private var resting = false
    var remove = false
    fun update() {
        val w = g.world
        if (!resting) {
            val y0 = y; vy = min(vy + GRAV, 3f); y += vy; x += vx
            if (vy > 0) { val f = w.landing(x, y0, y); if (f != null) { y = f.toFloat(); resting = true } }
            val water = w.waterAt(x); if (water != null && y > water + 4) { g.fx.spawn("splash", x, water + 6f); remove = true }
            if (y > 260) remove = true
        } else if (!w.onFloor(x, y)) { resting = false; vy = 0f }
        if (x - g.camX < -24) remove = true
        val hb = g.player.hitbox()
        if (hb != null && hb.overlaps(Box(x - 10, y - 14, 20f, 14f))) {
            g.player.giveWeapon(letter); g.audio.sfx("pickup"); g.addScore(1000); g.haptic(30); remove = true
        }
    }
    fun draw(gfx: Gfx) = gfx.draw("falcon_$letter", x, y)
}

// ------------------------------------------------------------------ exploding bridges
class Bridge(private val g: Game, private val d: BridgeDef) {
    private var trigger = -1; private var gone = 0
    fun update() {
        if (trigger < 0) {
            if (g.player.x >= d.x - 6 && abs(g.player.y - d.y) < 40) trigger = 0
            return
        }
        trigger++
        while (gone < d.segs && trigger >= gone * 30 + 10) {
            val sx = d.x + gone * d.segW
            g.world.removeFloor(sx, sx + d.segW, d.y)
            g.fx.spawn("exp_b", sx + 16, d.y - 2); g.fx.spawn("exp_s", sx + 6, d.y + 10, 4); g.fx.spawn("exp_s", sx + 26, d.y + 4, 8)
            g.audio.sfx("big"); g.shake(3f)
            gone++
        }
    }
    fun draw(gfx: Gfx) { for (i in 0 until gone) gfx.draw("bridge_gone_$i", d.x + i * d.segW, d.y) }
}

// ------------------------------------------------------------------ Stage 1 boss: the Defense Wall
class Target(val box: Box, val key: Any, val hit: (Int) -> Unit)

class Boss(private val g: Game, private val d: BossDef) {
    private class Cannon(val x: Float, val y: Float, var hp: Int, var alive: Boolean, var cd: Float)
    var alive = true; var active = false; var dying = 0
    private var coreHp = 48; private var coreFlash = 0
    private val cannons = d.cannons.map { Cannon(it.x, it.y, 14, true, 60 + Random.nextFloat() * 60) }
    private var sniper: Sniper? = null; private var sniperCd = 0
    private val destroyedCannons get() = cannons.count { !it.alive }

    fun targets(out: MutableList<Target>) {
        if (!alive || !active) return
        out.add(Target(d.core, this) { hitCore(it) })
        for (c in cannons) if (c.alive) out.add(Target(Box(c.x - 4, c.y - 8, 18f, 14f), c) { hitCannon(c, it) })
    }
    private fun hitCore(dmg: Int) { coreHp -= dmg; coreFlash = 4; g.audio.sfx("hit"); if (coreHp <= 0) destroy() }
    private fun hitCannon(c: Cannon, dmg: Int) {
        c.hp -= dmg; g.audio.sfx("hit")
        if (c.hp <= 0 && c.alive) { c.alive = false; g.fx.spawn("exp_b", c.x + 4, c.y); g.audio.sfx("big"); g.addScore(1000); g.shake(3f) }
    }
    private fun destroy() {
        alive = false; dying = 1; g.addScore(10000)
        for (e in g.enemies) if (e.alive) { e.alive = false; e.remove = true }
        g.bullets.list.removeAll { it.owner == 'e' }
        g.onBossDefeated()
    }
    fun update() {
        if (!active) { if (g.camX >= g.level.camEnd - 1) active = true else return }
        if (coreFlash > 0) coreFlash--
        if (dying > 0) {
            dying++
            if (dying < 150 && dying % 6 == 0) { g.fx.spawn("exp_b", rnd(d.x + 8, d.x + 120), rnd(40f, 210f)); g.audio.sfx("big"); g.shake(5f) }
            return
        }
        for (c in cannons) {
            if (!c.alive) continue
            c.cd -= 1
            if (c.cd <= 0) {
                c.cd = rnd(90f, 150f)
                g.bullets.add(Bullet('e', 'N', c.x - 4, c.y, -rnd(0.7f, 1.9f), -rnd(1.0f, 2.2f), grav = 0.05f, floorY = 208f))
                g.audio.sfx("enemyshot")
            }
        }
        // the rifleman on top of the wall keeps coming back
        val s = sniper
        if (s == null || s.remove) {
            if (--sniperCd <= 0) { val ns = Sniper(g, d.sniper.x, d.sniper.y); sniper = ns; g.enemies.add(ns); sniperCd = 240 }
        }
    }
    fun draw(gfx: Gfx) {
        if (dying > 50) gfx.draw("boss_dead", d.x, 0f)
        else gfx.draw("bosscannon_${min(2, destroyedCannons)}", d.x, d.cannonY)
        if (alive && coreFlash > 0) gfx.draw("exp_s_0", d.core.x + d.core.w / 2 + rnd(-6f, 6f), d.core.y + d.core.h / 2 + rnd(-8f, 8f))
    }
}
