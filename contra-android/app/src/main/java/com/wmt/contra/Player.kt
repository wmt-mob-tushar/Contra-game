package com.wmt.contra

import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

private const val RUN = 1f
private const val JUMP_V = -3.9f
private const val MAX_FALL = 4.5f

private class Weapon(val rate: Int, val max: Int, val speed: Float)
private val WEAPONS = mapOf(
    'N' to Weapon(10, 4, 4f), 'M' to Weapon(5, 6, 4.5f), 'S' to Weapon(16, 10, 3.6f),
    'L' to Weapon(30, 4, 6f), 'F' to Weapon(18, 4, 2.6f),
)

enum class PState { GROUND, AIR, SWIM }

/** Bill: run 1px/frame and a ~58px somersault jump, measured from the original game. */
class Player(private val g: Game) {
    var x = 0f; var y = 0f; var vx = 0f; var vy = 0f
    var state = PState.AIR; var ball = false; var facing = 1
    var ignore = Float.NEGATIVE_INFINITY; var anim = 0
    var invuln = 0; var fireCd = 0; var fireAnim = 0
    var dead = false; var deadT = 0; var sunk = false; var pit = false
    var aimX = 1; var aimY = 0
    var prone = false; var dive = false; var barrier = 0; var auto = false
    var weapon = 'N'; var rapid = false

    fun spawn(sx: Float) {
        x = sx; y = -4f; vx = 0f; vy = 0f; state = PState.AIR; ball = false; facing = 1
        ignore = Float.NEGATIVE_INFINITY; anim = 0; invuln = 150; fireCd = 0; fireAnim = 0
        dead = false; deadT = 0; aimX = 1; aimY = 0; prone = false; dive = false; barrier = 0; auto = false
        sunk = false; pit = false
    }

    fun hitbox(): Box? {
        if (dead || dive) return null
        if (state == PState.SWIM) return Box(x - 4, y - 24, 8f, 10f)
        if (state == PState.AIR && ball) return Box(x - 6, y - 26, 12f, 14f)
        if (prone) return Box(x - 8 + facing * 6, y - 9, 16f, 9f)
        return Box(x - 4, y - 32, 8f, 32f)
    }

    val vulnerable get() = !dead && invuln <= 0 && barrier <= 0 && !dive

    fun update(inp: Input) {
        val w = g.world
        anim++
        if (invuln > 0) invuln--
        if (barrier > 0) barrier--
        if (fireCd > 0) fireCd--
        if (fireAnim > 0) fireAnim--
        if (dead) return updateDead()
        if (auto) return autoWalk()

        val L = inp.held(Btn.LEFT); val R = inp.held(Btn.RIGHT); val U = inp.held(Btn.UP); val D = inp.held(Btn.DOWN)
        val dir = (if (R) 1 else 0) - (if (L) 1 else 0)
        if (dir != 0) facing = dir
        prone = false; dive = false

        when (state) {
            PState.GROUND -> {
                if (D && dir == 0) prone = true
                if (inp.pressed(Btn.A)) {
                    if (D && w.somethingBelow(x, y)) { ignore = y; state = PState.AIR; ball = false; vy = 0.5f; prone = false }
                    else { state = PState.AIR; ball = true; vy = JUMP_V; prone = false }
                }
                vx = if (prone) 0f else dir * RUN
            }
            PState.AIR -> vx = dir * RUN
            PState.SWIM -> { vx = dir * RUN; if (D) dive = true }
        }

        // move inside the camera window (and in front of the boss wall)
        x += vx
        val maxX = min(g.camX + 246, if (g.boss.alive || !auto) g.level.boss.wall - 6 else 1e9f)
        x = x.coerceIn(g.camX + 10, maxX)

        when (state) {
            PState.GROUND -> if (!w.onFloor(x, y)) { state = PState.AIR; ball = false; vy = 0f }
            PState.AIR -> {
                val y0 = y
                vy = min(vy + GRAV, MAX_FALL); y += vy
                if (vy > 0) {
                    val f = w.landing(x, y0, y, ignore)
                    if (f != null) { y = f.toFloat(); vy = 0f; state = PState.GROUND; ball = false; ignore = Float.NEGATIVE_INFINITY }
                }
                val water = w.waterAt(x)
                if (state == PState.AIR && water != null && y >= water + 16) {
                    y = water + 16f; vy = 0f; state = PState.SWIM; ball = false; ignore = Float.NEGATIVE_INFINITY
                    g.fx.spawn("splash", x, water + 6f); g.audio.sfx("splash")
                }
                if (y > 270) return die(true)
            }
            PState.SWIM -> {
                val water = w.waterAt(x)
                if (water == null) { state = PState.AIR; vy = 0f }
                else {
                    y = water + 16f
                    val shore = w.floorsAt(x).firstOrNull { it >= water - 34 && it <= water + 2 }
                    if (shore != null && (dir != 0 || inp.pressed(Btn.A))) { y = shore.toFloat(); state = PState.GROUND }
                }
            }
        }

        // 8-way aim (x is facing-relative)
        var ax = 1; var ay = 0
        when (state) {
            PState.GROUND -> if (!prone) {
                if (U && dir != 0) { ax = 1; ay = -1 } else if (U) { ax = 0; ay = -1 }
                else if (D && dir != 0) { ax = 1; ay = 1 }
            }
            PState.AIR -> {
                if (U && dir != 0) { ax = 1; ay = -1 } else if (U) { ax = 0; ay = -1 }
                else if (D && dir != 0) { ax = 1; ay = 1 } else if (D) { ax = 0; ay = 1 }
            }
            PState.SWIM -> if (U && dir != 0) { ax = 1; ay = -1 } else if (U) { ax = 0; ay = -1 }
        }
        aimX = ax; aimY = ay

        val wpn = WEAPONS.getValue(weapon)
        val wantFire = inp.pressed(Btn.B) || (inp.held(Btn.B) && (weapon == 'M' || fireCd <= 0))
        if (wantFire && !dive && fireCd <= 0) fire(wpn)
    }

    /** Sprite for the current pose. */
    fun pose(): String {
        val a = anim
        if (dead) return if (state == PState.GROUND) "p_dead" else "p_die_${(a shr 3) and 1}"
        if (state == PState.SWIM) return when {
            dive -> "p_dive_${(a shr 4) and 1}"
            aimY < 0 -> "p_swimup"
            fireAnim > 0 -> "p_swimfwd"
            else -> "p_swim_${(a shr 4) and 1}"
        }
        if (state == PState.AIR) return if (ball) "p_jump_${(a shr 2) and 3}" else "p_run_2"
        if (prone) return "p_prone"
        if (vx != 0f) return when {
            aimY < 0 -> "p_runup_${(a / 8) % 3}"
            aimY > 0 -> "p_rundown_${(a / 8) % 3}"
            fireAnim > 0 -> "p_runfire_${(a / 6) % g.assets.runFireFrames}"
            else -> "p_run_${(a / 7) % 5}"
        }
        if (aimY < 0 && aimX == 0) return "p_up"
        if (aimY < 0) return "p_runup_0"
        if (aimY > 0) return "p_rundown_0"
        return if (fireAnim > 0) "p_fire" else "p_stand"
    }

    private fun muzzle(): Pair<Float, Float> {
        val pose = pose()
        if (pose.startsWith("p_jump") || pose == "p_run_2") {
            val len = hypot(aimX.toFloat(), aimY.toFloat()).let { if (it == 0f) 1f else it }
            return Pair(x + aimX / len * 10 * facing, y - 19 + aimY / len * 10)
        }
        val m = g.assets.muzzles[pose] ?: Pair(14, -21)
        return Pair(x + m.first * facing, y + m.second)
    }

    private fun fire(wpn: Weapon) {
        val mine = g.bullets.list.count { it.owner == 'p' }
        if (weapon != 'L' && mine >= wpn.max) return
        val (mx, my) = muzzle()
        val len = hypot(aimX.toFloat(), aimY.toFloat()).let { if (it == 0f) 1f else it }
        val dx = aimX / len * facing; val dy = aimY / len
        val sp = wpn.speed * (if (rapid) 1.35f else 1f)
        fireCd = (wpn.rate * (if (rapid) 0.75f else 1f)).roundToInt()
        fireAnim = 14
        when (weapon) {
            'S' -> {
                val base = atan2(dy, dx)
                for (off in floatArrayOf(-0.36f, -0.18f, 0f, 0.18f, 0.36f))
                    g.bullets.add(Bullet('p', 'S', mx, my, cos(base + off) * sp, sin(base + off) * sp, 1))
                g.audio.sfx("spread")
            }
            'L' -> {
                g.bullets.list.removeAll { it.owner == 'p' && it.kind == 'L' }
                for (i in 0 until 4) g.bullets.add(Bullet('p', 'L', mx - dx * i * 12, my - dy * i * 12, dx * sp, dy * sp, 2, pierce = true))
                g.audio.sfx("laser")
            }
            'F' -> {
                g.bullets.add(Bullet('p', 'F', mx, my, dx * sp, dy * sp, 2).also { it.cx = mx; it.cy = my; it.spin = facing.toFloat() })
                g.audio.sfx("shot")
            }
            else -> { g.bullets.add(Bullet('p', 'N', mx, my, dx * sp, dy * sp, 1)); g.audio.sfx("shot") }
        }
    }

    fun giveWeapon(letter: Char) {
        when (letter) { 'R' -> rapid = true; 'B' -> barrier = 600; else -> weapon = letter }
    }

    fun die(fellInPit: Boolean = false) {
        if (dead) return
        dead = true; deadT = 0; pit = fellInPit
        state = PState.AIR; ball = false; vy = -3f; vx = -facing * 1f
        weapon = 'N'; rapid = false
        g.audio.sfx("death"); g.onPlayerDeath()
    }

    private fun updateDead() {
        val w = g.world
        deadT++
        if (!pit && state != PState.GROUND) {
            val y0 = y; vy = min(vy + GRAV, MAX_FALL); y += vy; x += vx
            x = maxOf(g.camX + 8, x)
            if (vy > 0) {
                val f = w.landing(x, y0, y)
                if (f != null) { y = f.toFloat(); state = PState.GROUND }
                val water = w.waterAt(x)
                if (water != null && y >= water + 10) { state = PState.GROUND; sunk = true; y = water + 10f }
            }
        }
        if (deadT > 130) g.respawnPlayer()
    }

    /** Stage clear: Bill marches into the destroyed base. */
    private fun autoWalk() {
        facing = 1; vx = RUN; x += RUN; prone = false; ball = false
        val fy = g.level.boss.floorY
        if (state != PState.GROUND) { vy = min(vy + GRAV, MAX_FALL); y = min(y + vy, fy); if (y >= fy) state = PState.GROUND }
    }

    fun draw(gfx: Gfx) {
        if (!dead && invuln > 0 && (anim shr 2) % 2 == 1) return
        if (dead && sunk) return
        val flash = barrier > 0 && (anim shr 2) % 2 == 1
        gfx.draw(pose(), x, y, flip = facing < 0, tint = if (flash) Tint.FLASH else null)
    }

}
