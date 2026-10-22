package com.wmt.contra

import android.content.Context
import android.content.SharedPreferences
import android.graphics.Color
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

/** Super Mario Bros. World 1-1, rebuilt natively on top of the original graphics, map and music. */
class SmbGame(ctx: Context, private val assets: SmbAssets, private val prefs: SharedPreferences, private val host: Host) : GameCore {
    enum class St { TITLE, INTRO, PLAY, PAUSE, POWER, DYING, PIPE_DOWN, PIPE_SIDE, PIPE_UP, FLAG, CLEAR, END, GAMEOVER }

    override val gfx = Gfx(assets.sheet)
    override val audio = Audio(
        ctx, "smb/",
        listOf("jump_small", "jump_big", "stomp", "kick", "bump", "brick", "coin", "sprout", "powerup", "oneup", "pipe", "fireball", "flagpole", "tick", "firework"),
        mapOf(
            "overworld" to Track(null, "overworld.ogg", 0.55f), "underground" to Track(null, "underground.ogg", 0.55f),
            "star" to Track(null, "star.ogg", 0.55f), "death" to Track("death.ogg", null, 0.6f), "gameover" to Track("gameover.ogg", null, 0.6f),
            "flag" to Track("flag.ogg", null, 0.6f), "hurry" to Track("hurry.ogg", null, 0.6f),
        ),
    )
    override val pad = PadSpec("RUN", "JUMP", key = "smb")

    var state = St.TITLE
    var frame = 0
    var camX = 0f
    lateinit var area: Area
    private lateinit var overworld: Area
    private lateinit var bonusRoom: Area
    val player = SmbPlayer(this)
    val enemies = ArrayList<SmbEnemy>()
    val items = ArrayList<SmbItem>()
    val fireballs = ArrayList<SmbFireball>()
    private val coinPops = ArrayList<CoinPop>()
    private val fragments = ArrayList<Fragment>()
    private val scores = ArrayList<ScorePop>()
    private val bumps = ArrayList<Bump>()
    private val spawned = BooleanArray(assets.enemies.size)
    private val multiCoins = HashMap<Int, Int>()

    var lives = 3; var score = 0; var coins = 0; var time = 400
    private var hi = prefs.getInt("smb_hi", 0)
    private var timeTick = 0
    private var hurry = false; private var hurryWait = -1
    private var stT = 0
    private var powerFrom = ""; private var powerKind = 0
    private var checkpoint = false
    private var flagY = 0f; private var flagScore = 0; private var flagDone = false
    private var fireworks = 0; private var fireworkT = 0
    private var musicName = "overworld"

    private val poleX get() = assets.flagCol * 16f + 8f
    private val CHAIN = intArrayOf(100, 200, 400, 500, 800, 1000, 2000, 4000, 5000, 8000)

    init { toTitle() }

    // ------------------------------------------------------------------ flow
    private fun toTitle() {
        state = St.TITLE; stT = 0; audio.stopMusic()
        overworld = Area(0, assets.world, assets.worldCols, Color.rgb(92, 148, 252)); area = overworld; camX = 0f
    }

    private fun newGame() { lives = 3; score = 0; coins = 0; checkpoint = false; toIntro() }

    private fun toIntro() { state = St.INTRO; stT = 0; audio.stopMusic() }

    private fun startLevel() {
        overworld = Area(0, assets.world, assets.worldCols, Color.rgb(92, 148, 252))
        bonusRoom = Area(1, assets.bonus, assets.bonusCols, Color.BLACK)
        area = overworld
        enemies.clear(); items.clear(); fireballs.clear(); coinPops.clear(); fragments.clear(); scores.clear(); bumps.clear()
        spawned.fill(false); multiCoins.clear()
        val sx = if (checkpoint) 83 * 16f + 8 else 40f
        player.reset(sx, 208f); player.big = false; player.fire = false
        camX = if (checkpoint) sx - 40 else 0f
        // enemies behind the restart point stay gone
        assets.enemies.forEachIndexed { i, e -> if (e.x < camX + 200) spawned[i] = true }
        time = 400; timeTick = 0; hurry = false; hurryWait = -1
        state = St.PLAY; playMusic("overworld")
    }

    private fun playMusic(name: String) {
        musicName = name
        audio.play(if (player.star > 0) "star" else name, if (hurry) 1.3f else 1f)
    }

    fun addScore(n: Int) { score += n; if (score > hi) hi = score }
    fun addCoin() {
        coins++; addScore(200); audio.sfx("coin")
        if (coins >= 100) { coins = 0; oneUp(player.x, player.y - 32) }
    }
    private fun oneUp(x: Float, y: Float) { lives++; audio.sfx("oneup"); scores += ScorePop(x, y, "score_1UP") }
    fun popScore(x: Float, y: Float, n: Int) { addScore(n); scores += ScorePop(x, y, "score_$n") }
    /** Consecutive stomps / shell hits: 100, 200, 400 ... 8000, then 1UP. */
    fun chainScore(x: Float, y: Float, i: Int) { if (i >= CHAIN.size) oneUp(x, y) else popScore(x, y, CHAIN[i]) }

    // ------------------------------------------------------------------ fixed step
    override fun step(inp: Input) {
        inp.poll(); frame++; stT++
        val tap = inp.consumeTap()
        when (state) {
            St.TITLE -> if (inp.pressed(Btn.START) || inp.pressed(Btn.A) || tap != null) newGame()
            St.INTRO -> if (stT > 150) startLevel()
            St.PLAY -> stepPlay(inp)
            St.PAUSE -> if (inp.pressed(Btn.START)) { state = St.PLAY; audio.pauseMusic(false) }
            St.POWER -> if (stT > 60) { state = St.PLAY; if (powerKind == 2) player.invuln = 120 }
            St.DYING -> stepDying()
            St.PIPE_DOWN -> stepPipeDown()
            St.PIPE_SIDE -> stepPipeSide()
            St.PIPE_UP -> { player.y -= 0.5f; if (stT >= 64) { state = St.PLAY } }
            St.FLAG -> stepFlag()
            St.CLEAR -> stepClear()
            St.END -> if (stT > 360 || (stT > 90 && (inp.pressed(Btn.START) || inp.pressed(Btn.A) || tap != null))) toTitle()
            St.GAMEOVER -> if (stT > 300 || (stT > 90 && (inp.pressed(Btn.START) || tap != null))) toTitle()
        }
        for (s in scores) s.update(); scores.removeAll { it.remove }
    }

    private fun stepPlay(inp: Input) {
        if (inp.pressed(Btn.START)) { state = St.PAUSE; audio.pauseMusic(true); return }
        val p = player
        val wasStar = p.star > 0
        p.update(inp)
        if (wasStar && p.star == 0) playMusic(musicName)

        // camera: only scrolls right, Mario stays slightly left of centre
        // two-way camera: Mario can walk back through the level (the coin room is one fixed screen)
        if (area.id == 0) {
            var c = camX
            if (p.x - c > 112f) c = p.x - 112f else if (p.x - c < 80f) c = p.x - 80f
            camX = c.coerceIn(0f, (area.pxWidth - NES_W).toFloat())
        } else camX = 0f

        // spawn enemies as the right edge of the screen reaches them
        if (area.id == 0) assets.enemies.forEachIndexed { i, d ->
            if (!spawned[i] && d.x <= camX + NES_W + 16) {
                spawned[i] = true
                enemies += if (d.type == "koopa") Koopa(this, d.x + 8, d.y) else Goomba(this, d.x + 8, d.y)
            }
        }
        for (i in 0 until enemies.size) enemies[i].update()
        for (it in items) it.update()
        for (f in fireballs) f.update()
        for (c in coinPops) c.update()
        for (f in fragments) f.update()
        for (b in bumps) b.update()
        collide()
        enemies.removeAll { it.remove || (it.x < camX - 48) }
        items.removeAll { it.remove }; fireballs.removeAll { it.remove }; coinPops.removeAll { it.remove }
        fragments.removeAll { it.remove }; bumps.removeAll { it.remove }

        // timer: one unit every 24 frames
        if (++timeTick >= 24) {
            timeTick = 0; time--
            if (time == 100 && !hurry) { hurry = true; audio.play("hurry"); hurryWait = 175 }
            if (time <= 0) { time = 0; die(); return }
        }
        if (hurryWait > 0 && --hurryWait == 0) playMusic(musicName)

        if (p.y > 240 + 48) { die(); return }
        if (area.id == 0 && p.x + p.halfW >= poleX - 2 && p.y <= 208f) { grabFlag(); return }
        // pipes
        if (area.id == 0 && p.onGround && inp.held(Btn.DOWN)) {
            val px = assets.warpCol * 16f
            if (p.x in px + 4..px + 28 && p.y == area.tileTop(7)) enterPipe()
        }
        if (area.id == 1 && p.onGround && inp.held(Btn.RIGHT) && p.x + p.halfW >= 13 * 16f - 1 && p.y == 208f) { state = St.PIPE_SIDE; stT = 0; audio.sfx("pipe") }
    }

    // ------------------------------------------------------------------ blocks
    fun hitBlock(c: Int, r: Int) {
        val a = area; val id = a.tile(c, r)
        val bx = c * 16f + 8; val top = a.tileTop(r)
        when (id) {
            Mt.BRICK -> {
                if (player.big) {
                    a.set(c, r, Mt.EMPTY); audio.sfx("brick"); addScore(50)
                    fragments += Fragment(bx - 4, top + 4, -1f, -6f); fragments += Fragment(bx + 4, top + 4, 1f, -6f)
                    fragments += Fragment(bx - 4, top + 12, -1f, -4f); fragments += Fragment(bx + 4, top + 12, 1f, -4f)
                } else bumpBlock(c, r, if (a.id == 1) "bbrick" else "brick")
                knockAbove(c, top)
            }
            Mt.Q_COIN -> { a.set(c, r, Mt.USED); bumpBlock(c, r, "used"); coinPops += CoinPop(this, bx, top); addCoinNoPop(); knockAbove(c, top) }
            Mt.BRICK_COINS -> {
                val n = (multiCoins[c * 16 + r] ?: 0) + 1; multiCoins[c * 16 + r] = n
                if (n >= 10) a.set(c, r, Mt.USED)
                bumpBlock(c, r, if (n >= 10) "used" else "brick"); coinPops += CoinPop(this, bx, top); addCoinNoPop(); knockAbove(c, top)
            }
            Mt.Q_POWER, Mt.BRICK_STAR, Mt.HIDDEN_1UP -> {
                a.set(c, r, Mt.USED); bumpBlock(c, r, "used"); audio.sfx("sprout")
                val kind = when (id) {
                    Mt.BRICK_STAR -> SmbItem.Kind.STAR
                    Mt.HIDDEN_1UP -> SmbItem.Kind.ONEUP
                    else -> if (player.big) SmbItem.Kind.FLOWER else SmbItem.Kind.MUSHROOM
                }
                items += SmbItem(this, bx, top + 16, kind)
                knockAbove(c, top)
            }
            else -> audio.sfx("bump")
        }
    }
    private fun addCoinNoPop() { coins++; audio.sfx("coin"); if (coins >= 100) { coins = 0; oneUp(player.x, player.y - 32) } }
    private fun bumpBlock(c: Int, r: Int, sprite: String) { bumps.removeAll { it.c == c && it.r == r }; bumps += Bump(c, r, sprite); audio.sfx("bump") }
    /** Enemies and items standing on a bumped block get knocked. */
    private fun knockAbove(c: Int, top: Float) {
        val x0 = c * 16f - 4; val x1 = c * 16f + 20
        for (e in enemies) if (e.alive && e.x in x0..x1 && abs(e.y - top) < 4) { e.knockOut(if (e.x < c * 16 + 8) -1 else 1); popScore(e.x, e.y - 16, 100) }
        for (it in items) if (it.x in x0..x1 && abs(it.y - top) < 4) it.hop()
        for (cy in 0 until 1) {
            val r = area.row(top - 8); if (area.tile(c, r) == Mt.COIN) { area.set(c, r, Mt.EMPTY); coinPops += CoinPop(this, c * 16f + 8, top - 16); addCoinNoPop() }
        }
    }

    // ------------------------------------------------------------------ collisions
    private fun collide() {
        val p = player; val pb = p.box()
        // fireballs vs enemies
        for (f in fireballs) if (!f.done) for (e in enemies) if (e.alive && f.box().overlaps(e.box())) {
            e.knockOut(if (f.x < e.x) 1 else -1); f.explode(); popScore(e.x, e.y - 16, 200); audio.sfx("kick"); break
        }
        // items
        for (it in items) if (it.ready && pb.overlaps(it.box())) { it.remove = true; collect(it) }
        // enemies vs Mario
        for (e in enemies) {
            if (!e.alive && !(e is Koopa && e.s != Koopa.S.WALK && !e.flipped)) continue
            if (e.flipped) continue
            if (!pb.overlaps(e.box())) continue
            if (p.star > 0) { e.knockOut(if (p.x < e.x) 1 else -1); chainScore(e.x, e.y - 16, p.stompChain++); audio.sfx("kick"); continue }
            val stomp = p.vy > 0f && p.y - (e.y - e.h) < 10f
            if (e is Koopa && e.s == Koopa.S.SHELL) {
                // touching a resting shell kicks it; stomping it does too
                e.kick(if (p.x < e.x) 1 else -1); popScore(e.x, e.y - 16, 400)
                if (stomp) p.bounce()
                continue
            }
            if (stomp) {
                when (e) {
                    is Goomba -> e.stomp()
                    is Koopa -> e.toShell()
                }
                chainScore(e.x, e.y - 16, p.stompChain++); audio.sfx("stomp"); p.bounce()
                continue
            }
            if (e.harmful && p.invuln == 0) hurt()
        }
    }

    private fun collect(it: SmbItem) {
        val p = player
        when (it.kind) {
            SmbItem.Kind.MUSHROOM -> { popScore(it.x, it.y - 16, 1000); if (!p.big) powerUp(1) else audio.sfx("powerup") }
            SmbItem.Kind.FLOWER -> { popScore(it.x, it.y - 16, 1000); if (!p.big) powerUp(1) else if (!p.fire) powerUp(3) else audio.sfx("powerup") }
            SmbItem.Kind.STAR -> { popScore(it.x, it.y - 16, 1000); p.star = 720; audio.sfx("powerup"); audio.play("star") }
            SmbItem.Kind.ONEUP -> oneUp(it.x, it.y - 16)
        }
        host.vibrate(25)
    }

    /** 1 = grow, 2 = shrink, 3 = fire. The game freezes while Mario changes. */
    private fun powerUp(kind: Int) {
        state = St.POWER; stT = 0; powerKind = kind; powerFrom = player.spriteName()
        when (kind) {
            1 -> { player.big = true; audio.sfx("powerup") }
            2 -> { player.big = false; player.fire = false; player.crouch = false; audio.sfx("pipe") }
            3 -> { player.fire = true; audio.sfx("powerup") }
        }
    }

    private fun hurt() {
        if (player.big) { powerUp(2); host.vibrate(60) } else die()
    }

    private fun die() {
        state = St.DYING; stT = 0; player.dead = true; player.vx = 0f; player.vy = 0f
        player.big = false; player.fire = false
        audio.play("death"); host.vibrate(150)
    }

    private fun stepDying() {
        val p = player
        if (stT == 30 && p.y < 240) p.vy = -4f
        if (stT > 30) { p.vy = min(p.vy + 0.25f, 4f); p.y += p.vy }
        if (stT > 190) {
            if (camX > 83 * 16f - 120) checkpoint = true
            lives--; saveHi()
            if (lives <= 0) { state = St.GAMEOVER; stT = 0; audio.play("gameover") } else toIntro()
        }
    }

    // ------------------------------------------------------------------ pipes
    private fun enterPipe() { state = St.PIPE_DOWN; stT = 0; player.vx = 0f; audio.sfx("pipe"); audio.stopMusic() }

    private fun stepPipeDown() {
        player.y += 0.5f
        if (stT >= 70) {
            area = bonusRoom; camX = 0f
            enemies.clear(); items.clear(); fireballs.clear()
            player.x = 40f; player.y = 64f; player.onGround = false; player.vy = 0f; player.vx = 0f; player.jumped = false
            state = St.PLAY; playMusic("underground")
        }
    }

    private fun stepPipeSide() {
        player.x += 0.5f; player.facing = 1; player.walkFrame = (stT / 6) % 3; player.vx = 0.5f
        if (stT >= 50) {
            area = overworld; enemies.clear(); items.clear(); fireballs.clear()
            val ex = assets.exitCol * 16f + 16f
            player.x = ex; player.y = area.tileTop(9) + player.height; player.vx = 0f; player.vy = 0f; player.onGround = true
            camX = min(max(ex - 80f, 0f), (area.pxWidth - NES_W).toFloat())
            assets.enemies.forEachIndexed { i, e -> if (e.x < camX + NES_W) spawned[i] = true }
            state = St.PIPE_UP; stT = 0; audio.sfx("pipe"); playMusic("overworld")
        }
    }

    // ------------------------------------------------------------------ flagpole + castle
    private fun grabFlag() {
        val p = player
        flagScore = when { p.y <= 72f -> 5000; p.y <= 104f -> 2000; p.y <= 136f -> 800; p.y <= 168f -> 400; else -> 100 }
        popScore(poleX + 8, p.y - 16, flagScore)
        fireworks = when (time % 10) { 1 -> 1; 3 -> 3; 6 -> 6; else -> 0 }
        p.x = poleX - 6f; p.vx = 0f; p.vy = 0f; p.facing = 1; p.star = 0
        flagY = 48f; flagDone = false
        state = St.FLAG; stT = 0; audio.stopMusic(); audio.sfx("flagpole"); host.vibrate(40)
    }

    private fun stepFlag() {
        val p = player
        if (flagY < 176f) flagY = min(176f, flagY + 2f)
        if (p.y < 192f) { p.y = min(192f, p.y + 2f); p.walkFrame = (stT / 4) % 2 }
        if (flagY >= 176f && p.y >= 192f) {
            if (!flagDone) { flagDone = true; stT = 0; p.x = poleX + 7f; p.facing = -1 }
            if (stT > 24) {
                state = St.CLEAR; stT = 0; audio.play("flag")
                p.facing = 1; p.onGround = false; p.jumped = false; p.vy = 0f
            }
        }
    }

    private var countdownDone = false
    private fun stepClear() {
        val p = player
        if (p.x < assets.castleDoorX) {
            p.x += 1.25f; p.vx = 1.25f
            p.vy = min(p.vy + 0.4f, 4f); p.y = min(208f, p.y + p.vy); p.onGround = p.y >= 208f
            p.animT++; if (p.animT >= 5) { p.animT = 0f; p.walkFrame = (p.walkFrame + 1) % 3 }
            camX = min(max(camX, p.x - 112f), (area.pxWidth - NES_W).toFloat())
            countdownDone = false
        } else {
            p.vx = 0f
            if (stT > 340 || !audio.isPlaying()) {
                if (time > 0) {
                    val n = min(time, 2); time -= n; addScore(50 * n)
                    if (frame % 4 == 0) audio.sfx("tick")
                } else if (fireworks > 0) {
                    if (++fireworkT % 32 == 1) {
                        fwX = assets.castleDoorX - 48 + Random.nextInt(96); fwY = 48f + Random.nextInt(60); fwT = 0
                        addScore(500); audio.sfx("firework"); fireworks--
                    }
                } else if (!countdownDone) { countdownDone = true; stT = 0; saveHi() }
                else if (stT > 120) { state = St.END; stT = 0 }
            }
        }
        if (fwT >= 0) { fwT++; if (fwT > 12) fwT = -1 }
    }
    private var fwX = 0f; private var fwY = 0f; private var fwT = -1

    private fun saveHi() { if (score > hi) hi = score; prefs.edit().putInt("smb_hi", hi).apply() }

    // ------------------------------------------------------------------ host hooks
    override fun onBack() {
        when (state) {
            St.PLAY -> { state = St.PAUSE; audio.pauseMusic(true) }
            St.PAUSE -> { state = St.PLAY; audio.pauseMusic(false) }
            St.TITLE -> host.exitToMenu()
            else -> toTitle()
        }
    }
    override fun onAppPause() { if (state == St.PLAY) { state = St.PAUSE; audio.pauseMusic(true) } }
    override fun release() { saveHi(); audio.release() }

    // ------------------------------------------------------------------ drawing
    override fun render() {
        val g = gfx; g.camX = camX
        when (state) {
            St.TITLE -> {
                g.clear(); g.image(assets.title, 0, 0)
                g.draw("ms_stand_n", 40f, 208f, screen = true)
                g.draw("cursor", 72f, 144f, screen = true); g.text("1 PLAYER GAME", 88, 144)
                g.text("TOP- " + hi.toString().padStart(6, '0'), 96, 184)
                if ((frame shr 4) % 2 == 1) g.text("TAP TO START", 80, 200)
                hud(false)
            }
            St.INTRO -> {
                g.clear(Color.BLACK); hud(false)
                g.text("WORLD 1-1", 88, 80)
                g.draw("ms_stand_n", 104f, 128f, screen = true)
                g.draw("font_x", 120f, 116f, screen = true); g.text(lives.toString().padStart(2), 136, 116)
            }
            St.GAMEOVER -> { g.clear(Color.BLACK); hud(false); g.text("GAME OVER", 88, 128) }
            St.END -> {
                g.clear(Color.BLACK); hud(true)
                g.text("COURSE CLEAR", 80, 80)
                g.text("THANK YOU MARIO!", 64, 104)
                g.text("SCORE " + score.toString().padStart(6, '0'), 72, 136)
                g.text("TOP   " + hi.toString().padStart(6, '0'), 72, 152)
                if (stT > 90 && (frame shr 4) % 2 == 1) g.text("TAP TO CONTINUE", 68, 200)
            }
            else -> drawLevel()
        }
    }

    private fun drawLevel() {
        val g = gfx; val a = area
        g.clear(a.sky); g.stage(a.bmp)
        for (it in items) it.draw(g)
        drawTiles()
        for (b in bumps) b.draw(g, a)
        // flag on the pole
        if (a.id == 0) {
            val fy = if (state == St.FLAG || state == St.CLEAR || state == St.END) flagY else 48f
            g.draw("flag", poleX - 16f, fy)
        }
        for (e in enemies) e.draw(g)
        for (c in coinPops) c.draw(g)
        for (f in fragments) f.draw(g)
        for (f in fireballs) f.draw(g)
        drawPlayer()
        for (s in scores) s.draw(g)
        if (fwT >= 0) g.draw("boom_${(fwT / 4).coerceAtMost(2)}", fwX, fwY)
        hud(true)
        if (state == St.PAUSE) g.text("PAUSE", 108, 120)
    }

    private fun drawTiles() {
        val g = gfx; val a = area
        val c0 = (camX / 16).toInt(); val c1 = c0 + 17
        val qf = intArrayOf(0, 0, 0, 1, 2, 1)[(frame / 8) % 6]
        for (c in c0..c1) for (r in 0 until 13) {
            val id = a.tile(c, r)
            val name = when (id) {
                Mt.BRICK, Mt.BRICK_STAR, Mt.BRICK_COINS -> if (a.id == 1) "bbrick" else "brick"
                Mt.BRICK_WALL -> "bbrick"
                Mt.Q_COIN, Mt.Q_POWER -> "qblock_$qf"
                Mt.USED -> "used"
                Mt.COIN -> "coin_$qf"
                else -> null
            } ?: continue
            if (bumps.any { it.c == c && it.r == r }) continue
            g.draw(name, c * 16f, a.tileTop(r))
        }
    }

    private fun drawPlayer() {
        val g = gfx; val p = player
        when (state) {
            St.POWER -> {
                // flicker between the old and new forms like the original
                val big = p.big
                val seq = (stT / 4) % 2 == 0
                val name = when (powerKind) {
                    1 -> if (seq) "ms_stand_n" else if ((stT / 8) % 2 == 0) "mb_grow_n" else "mb_stand_n"
                    2 -> if (seq) "mb_stand_n" else "ms_stand_n"
                    else -> if (seq) "mb_stand_n" else "mb_stand_f"
                }
                if (!big && powerKind == 1) return
                g.draw(name, p.x, p.y, flip = p.facing < 0)
            }
            St.DYING -> g.draw("ms_dead_n", p.x, p.y)
            St.PIPE_DOWN -> clipDraw(p.spriteName().replace(Regex("_(walk\\d|skid|jump)_"), "_stand_"), p.x, p.y, bottom = area.tileTop(7))
            St.PIPE_UP -> clipDraw((if (p.big) "mb_stand_" else "ms_stand_") + (if (p.fire) "f" else "n"), p.x, p.y, bottom = area.tileTop(9))
            St.PIPE_SIDE -> clipDraw(p.spriteName(), p.x, p.y, right = 13 * 16f)
            St.FLAG -> g.draw((if (p.big) "mb_climb" else "ms_climb") + "${p.walkFrame % 2}_" + (if (p.fire) "f" else "n"), p.x, p.y, flip = p.facing < 0)
            St.CLEAR, St.END -> if (p.x < assets.castleDoorX) g.draw((if (p.big) "mb_walk" else "ms_walk") + "${p.walkFrame}_" + (if (p.fire) "f" else "n"), p.x, p.y)
            else -> p.draw(g)
        }
    }

    private fun clipDraw(name: String, x: Float, y: Float, bottom: Float = 999f, right: Float = 9999f) {
        val g = gfx
        g.canvas.save()
        g.canvas.clipRect(0f, 0f, min(NES_W.toFloat(), right - camX), min(NES_H.toFloat(), bottom))
        g.draw(name, x, y, flip = player.facing < 0)
        g.canvas.restore()
    }

    private fun hud(withTime: Boolean) {
        val g = gfx
        g.text("MARIO", 24, 16); g.text(score.toString().padStart(6, '0'), 24, 24)
        g.draw("hudcoin_${intArrayOf(0, 0, 0, 1, 2, 1)[(frame / 8) % 6]}", 88f, 24f, screen = true)
        g.draw("font_x", 96f, 24f, screen = true); g.text(coins.toString().padStart(2, '0'), 104, 24)
        g.text("WORLD", 144, 16); g.text("1-1", 152, 24)
        g.text("TIME", 200, 16)
        if (withTime) g.text(time.toString().padStart(3, '0'), 208, 24)
    }
}
