package com.wmt.contra

import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sign

// Physics constants of the original game, in pixels per frame (from its sub-pixel tables).
private const val MIN_WALK = 0.0742f
private const val WALK_ACC = 0.0371f
private const val RUN_ACC = 0.0557f
private const val RELEASE_DEC = 0.0508f
private const val SKID_DEC = 0.1016f
private const val MAX_WALK = 1.5625f
private const val MAX_RUN = 2.5625f
private const val SKID_TURN = 0.5625f
private const val MAX_FALL = 4.0f

/** Mario: walk/run momentum, skids, variable-height jumps, crouch, fireballs, star power. */
class SmbPlayer(private val g: SmbGame) {
    var x = 40f; var y = 208f; var vx = 0f; var vy = 0f
    var big = false; var fire = false
    var onGround = true; var facing = 1
    var crouch = false; var skid = false; var jumped = false
    private var holdG = 0.125f; private var fallG = 0.4375f; private var airMax = MAX_WALK; private var takeoff = 0f
    private var runTimer = 0
    var animT = 0f; var walkFrame = 0
    var invuln = 0; var star = 0; var throwT = 0
    var dead = false
    var stompChain = 0

    val height get() = if (big && !crouch) 32f else 16f
    val halfW = 6f

    fun reset(px: Float, py: Float) {
        x = px; y = py; vx = 0f; vy = 0f; onGround = true; facing = 1; crouch = false; skid = false; jumped = false
        runTimer = 0; invuln = 0; star = 0; throwT = 0; dead = false; stompChain = 0
    }

    fun update(inp: Input) {
        val a = g.area
        if (invuln > 0) invuln--
        if (star > 0) star--
        if (throwT > 0) throwT--
        val L = inp.held(Btn.LEFT); val R = inp.held(Btn.RIGHT); val D = inp.held(Btn.DOWN)
        if (inp.held(Btn.B)) runTimer = 10 else if (runTimer > 0) runTimer--
        val running = runTimer > 0
        var dir = (if (R) 1 else 0) - (if (L) 1 else 0)

        if (onGround) {
            crouch = big && D
            if (crouch) dir = 0
            skid = dir != 0 && vx != 0f && sign(vx).toInt() != dir
            when {
                skid -> {
                    vx += dir * SKID_DEC
                    if (abs(vx) < SKID_TURN && sign(vx).toInt() != dir) { /* still sliding */ }
                    if (sign(vx).toInt() == dir || vx == 0f) { facing = dir; skid = false }
                }
                dir != 0 -> {
                    facing = dir
                    vx += dir * (if (running) RUN_ACC else WALK_ACC)
                    if (abs(vx) < MIN_WALK) vx = dir * MIN_WALK
                    val max = if (running) MAX_RUN else MAX_WALK
                    if (abs(vx) > max) vx = sign(vx) * maxOf(max, abs(vx) - RELEASE_DEC)
                }
                else -> vx = if (abs(vx) <= RELEASE_DEC) 0f else vx - sign(vx) * RELEASE_DEC
            }
            if (inp.pressed(Btn.A)) jump()
        } else {
            if (dir != 0) {
                val forward = vx == 0f || sign(vx).toInt() == dir
                if (forward) {
                    vx += dir * (if (abs(vx) < MAX_WALK) WALK_ACC else RUN_ACC)
                    if (abs(vx) > airMax) vx = sign(vx) * airMax
                } else {
                    vx += dir * when { abs(vx) >= MAX_WALK -> RUN_ACC; takeoff >= 1.8125f -> RELEASE_DEC; else -> WALK_ACC }
                }
            }
            vy += if (inp.held(Btn.A) && vy < 0f && jumped) holdG else fallG
            if (vy > MAX_FALL) vy = MAX_FALL
        }

        // fireballs
        if (fire && !crouch && inp.pressed(Btn.B) && g.fireballs.count { !it.done } < 2) {
            g.fireballs += SmbFireball(g, x + facing * 6, y - (if (big) 22 else 10), facing)
            throwT = 10; g.audio.sfx("fireball")
        }

        // horizontal move + walls
        x += vx
        val minX = g.camX + halfW
        if (x < minX) { x = minX; if (vx < 0) vx = 0f }
        sideCollide(a)

        // vertical move
        if (!onGround) {
            y += vy
            if (vy > 0f) {
                if (a.solidAt(x - 5, y) || a.solidAt(x + 5, y)) {
                    val r = a.row(y); y = a.tileTop(r); vy = 0f; land()
                }
            } else if (vy < 0f) {
                val hy = y - height
                val c = a.col(x); val r = a.row(hy)
                val t = a.tile(c, r)
                if (Mt.solid(t) || (t == Mt.HIDDEN_1UP && hy > 32)) {
                    y = a.tileTop(r + 1) + height; vy = 1f
                    g.hitBlock(c, r)
                }
            }
        } else if (!a.solidAt(x - 5, y) && !a.solidAt(x + 5, y)) {
            // walked off a ledge: fall with the gravity of the current speed bracket
            onGround = false; jumped = false; vy = 0f
            setGravity(abs(vx))
        }

        // coins in the coin room are tiles
        collectCoins(a)

        // animation
        val s = abs(vx)
        if (onGround && s > 0f) {
            animT += 1f
            val per = when { s < 0.9f -> 7f; s < 1.6f -> 5f; s < 2.3f -> 3f; else -> 2f }
            if (animT >= per) { animT = 0f; walkFrame = (walkFrame + 1) % 3 }
        }
    }

    private fun setGravity(s: Float) {
        when {
            s < 1f -> { holdG = 0.125f; fallG = 0.4375f }
            s < 2.3125f -> { holdG = 0.1172f; fallG = 0.375f }
            else -> { holdG = 0.15625f; fallG = 0.5625f }
        }
        airMax = if (s >= MAX_WALK) MAX_RUN else MAX_WALK
        takeoff = s
    }

    private fun jump() {
        val s = abs(vx)
        setGravity(s)
        vy = if (s < 2.3125f) -4f else -5f
        onGround = false; jumped = true; crouch = crouch && big
        g.audio.sfx(if (big) "jump_big" else "jump_small")
    }

    /** Bounce after stomping an enemy (hold A to bounce higher). */
    fun bounce() { vy = -4f; jumped = true; onGround = false; holdG = 0.125f; fallG = 0.4375f }

    private fun land() { onGround = true; jumped = false; stompChain = 0 }

    private fun sideCollide(a: Area) {
        val probes = if (height > 16f) floatArrayOf(y - 4f, y - 16f, y - height + 6f) else floatArrayOf(y - 4f, y - height + 6f)
        for (py in probes) {
            if (vx >= 0f && a.solidAt(x + halfW, py)) { x = a.col(x + halfW) * 16f - halfW - 0.01f; vx = 0f }
            else if (vx <= 0f && a.solidAt(x - halfW, py)) { x = (a.col(x - halfW) + 1) * 16f + halfW; vx = 0f }
        }
    }

    private fun collectCoins(a: Area) {
        val c0 = a.col(x - halfW); val c1 = a.col(x + halfW)
        val r0 = a.row(y - height + 1); val r1 = a.row(y - 1)
        for (c in c0..c1) for (r in r0..r1) if (a.tile(c, r) == Mt.COIN) { a.set(c, r, Mt.EMPTY); g.addCoin() }
    }

    fun box(): Box = Box(x - halfW, y - height + 2, halfW * 2, height - 2)

    // ------------------------------------------------------------- drawing
    fun spriteName(): String {
        val pal = when {
            star > 0 -> listOf(if (fire) "f" else "n", "s1", "s2", "s3")[(g.frame / (if (star < 120) 4 else 2)) % 4]
            fire -> "f"
            else -> "n"
        }
        val pal2 = if (!big && pal == "f") "n" else pal
        val pre = if (big) "mb_" else "ms_"
        val f = when {
            dead -> "dead"
            crouch && big -> "crouch"
            !onGround && jumped -> "jump"
            !onGround -> "walk$walkFrame"
            throwT > 0 && big -> "fire"
            skid -> "skid"
            abs(vx) > 0f -> "walk$walkFrame"
            else -> "stand"
        }
        return "$pre${f}_$pal2"
    }

    fun draw(gfx: Gfx, name: String = spriteName()) {
        if (invuln > 0 && !dead && (g.frame / 2) % 2 == 1) return
        gfx.draw(name, x, y, flip = facing < 0)
    }
}
