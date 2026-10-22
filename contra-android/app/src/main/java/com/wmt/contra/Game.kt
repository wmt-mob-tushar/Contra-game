package com.wmt.contra

import android.content.SharedPreferences
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

enum class GState { TITLE, STARTING, INTRO, PLAY, PAUSE, GAMEOVER, ENDING }

/** Game flow, spawning, collisions and HUD. Runs at a fixed 60 steps per second. */
class Game(val assets: Assets, override val audio: Audio, private val prefs: SharedPreferences, private val host: Host) : GameCore {
    companion object {
        fun audio(ctx: android.content.Context) = Audio(
            ctx, "", listOf("shot", "spread", "laser", "tink", "hit", "enemyshot", "explode", "big", "splash", "pickup", "death", "konami", "pause"),
            mapOf(
                "stage" to Track("stage_intro.ogg", "stage_loop.ogg", 0.6f), "title" to Track("title.ogg", null, 0.6f),
                "clear" to Track("clear.ogg", null, 0.7f), "gameover" to Track("gameover.ogg", null, 0.7f),
            ),
        )
    }
    override val pad = PadSpec("FIRE", "JUMP", key = "contra")
    val level = assets.level
    override val gfx = Gfx(assets.sheet)

    var state = GState.TITLE
    var camX = 0f
    var frame = 0
    lateinit var world: World
    lateinit var player: Player
    lateinit var bullets: Bullets
    lateinit var fx: Effects
    lateinit var boss: Boss
    val enemies = ArrayList<Enemy>()
    private val falcons = ArrayList<Falcon>()
    private val bridges = ArrayList<Bridge>()
    private class Cap(val def: CapsuleDef, var fired: Boolean)
    private val capsules = ArrayList<Cap>()

    var lives = 3; var score = 0; private var continues = 3; private var nextExtra = 20000
    var hi = prefs.getInt("hi", 20000)
    var crt = prefs.getBoolean("crt", true)
        set(v) { field = v; prefs.edit().putInt("hi", hi).putBoolean("crt", v).apply() }

    private var titleX = NES_W.toFloat(); private var titleReady = false; private var titleMusicPending = true
    private val konami = ArrayList<Btn>(); private var lives30 = false
    private var introT = 0; private var spawnCd = 120; private var clearT = 0
    private var fade = 1f; private var fadeTarget = 1f; private var fadeSpeed = 0f; private var afterFade: (() -> Unit)? = null
    private var shakeAmp = 0f
    private var menu = 0; private var endT = 0; private var endY = 0f

    private val KONAMI = listOf(Btn.UP, Btn.UP, Btn.DOWN, Btn.DOWN, Btn.LEFT, Btn.RIGHT, Btn.LEFT, Btn.RIGHT, Btn.B, Btn.A)

    init { toTitle() }

    // ---------------------------------------------------------------- flow
    private fun fadeTo(target: Float, frames: Int, then: (() -> Unit)? = null) {
        fadeTarget = target; fadeSpeed = 1f / max(1, frames); afterFade = then
    }

    fun toTitle() {
        state = GState.TITLE; camX = 0f; titleX = NES_W.toFloat(); titleReady = false; konami.clear(); lives30 = false
        fade = 1f; fadeTarget = 1f; afterFade = null
        audio.stopMusic(); titleMusicPending = true
    }

    private fun newGame() {
        lives = if (lives30) 30 else 3; score = 0; continues = 3; nextExtra = 20000
        startStage()
    }

    private fun startStage() {
        state = GState.INTRO; introT = 0; camX = 0f
        audio.stopMusic()
        world = World(level); player = Player(this); bullets = Bullets(this); fx = Effects()
        enemies.clear(); falcons.clear(); bridges.clear(); capsules.clear()
        level.snipers.forEach { enemies += Sniper(this, it.x, it.y) }
        level.guns.forEach { enemies += Gun(this, it.x, it.y) }
        level.rocks.forEach { enemies += RockCannon(this, it.x, it.y) }
        level.pillboxes.forEach { enemies += Pillbox(this, it.x, it.y, it.drop.first()) }
        level.bridges.forEach { bridges += Bridge(this, it) }
        level.capsules.forEach { capsules += Cap(it, false) }
        boss = Boss(this, level.boss)
        spawnCd = 120; clearT = 0; fade = 1f
    }

    private fun beginPlay() {
        state = GState.PLAY
        player.spawn(level.startX)
        fade = 0f; fadeTo(1f, 21)
        audio.play("stage")
    }

    fun onPlayerDeath() { shake(2f); host.vibrate(120) }

    fun respawnPlayer() {
        lives--
        if (lives <= 0) return gameOver()
        player.spawn(camX + 40)
    }

    private fun gameOver() {
        state = GState.GAMEOVER; menu = 0
        saveHi(); audio.play("gameover")
    }

    fun onBossDefeated() { audio.stopMusic(); clearT = 1; host.vibrate(300) }

    private fun toEnding() {
        state = GState.ENDING; endT = 0; saveHi()
        fade = 0f; fadeTo(1f, 60); endY = NES_H + 8f
    }

    private fun saveHi() { if (score > hi) hi = score; prefs.edit().putInt("hi", hi).apply() }

    fun addScore(n: Int) {
        score += n
        if (score >= nextExtra) { lives++; nextExtra += if (nextExtra == 20000) 50000 else 70000; audio.sfx("pickup") }
        if (score > hi) hi = score
    }

    fun shake(amp: Float) { shakeAmp = max(shakeAmp, amp) }
    fun haptic(ms: Long) = host.vibrate(ms)
    fun spawnFalcon(x: Float, y: Float, letter: Char) { falcons += Falcon(this, x, y, letter) }

    /** Android back button / app sent to background. */
    fun requestPause(): Boolean {
        if (state == GState.PLAY) { state = GState.PAUSE; audio.pauseMusic(true); return true }
        return false
    }
    fun togglePause() {
        if (state == GState.PLAY) { state = GState.PAUSE; audio.pauseMusic(true); audio.sfx("pause") }
        else if (state == GState.PAUSE) { state = GState.PLAY; audio.pauseMusic(false) }
    }
    val isPaused get() = state == GState.PAUSE

    override fun onBack() {
        when (state) {
            GState.PLAY, GState.PAUSE -> togglePause()
            GState.TITLE -> host.exitToMenu()
            else -> toTitle()
        }
    }
    override fun onAppPause() { requestPause() }
    override fun release() { audio.release() }
    val inGameplay get() = state == GState.PLAY || state == GState.PAUSE

    // ---------------------------------------------------------------- fixed step
    override fun step(inp: Input) {
        inp.poll(); frame++
        val tap = inp.consumeTap()
        // fades
        if (fade != fadeTarget) {
            fade = if (fade < fadeTarget) min(fadeTarget, fade + fadeSpeed) else max(fadeTarget, fade - fadeSpeed)
            if (fade == fadeTarget) { val cb = afterFade; afterFade = null; cb?.invoke() }
        }
        // screen shake
        if (shakeAmp > 0.05f) {
            gfx.shakeX = ((Random.nextFloat() * 2 - 1) * shakeAmp).toInt(); gfx.shakeY = ((Random.nextFloat() * 2 - 1) * shakeAmp * 0.6f).toInt()
            shakeAmp *= 0.86f
        } else { shakeAmp = 0f; gfx.shakeX = 0; gfx.shakeY = 0 }

        val confirm = inp.pressed(Btn.START) || tap != null
        when (state) {
            GState.TITLE -> stepTitle(inp, confirm)
            GState.STARTING -> {}
            GState.INTRO -> if (++introT > 170) beginPlay()
            GState.PLAY -> stepPlay(inp)
            GState.PAUSE -> if (inp.pressed(Btn.START)) togglePause()
            GState.GAMEOVER -> stepGameOver(inp, tap)
            GState.ENDING -> {
                endT++; endY = max(28f, endY - (NES_H + 8f - 28f) / 420f)
                if (endT > 480 && (confirm || inp.pressed(Btn.A))) toTitle()
            }
        }
    }

    private fun stepTitle(inp: Input, confirm: Boolean) {
        if (titleMusicPending) { audio.play("title"); titleMusicPending = false }
        if (!titleReady) { titleX -= NES_W / 192f; if (titleX <= 0f) { titleX = 0f; titleReady = true } }
        for (b in listOf(Btn.UP, Btn.DOWN, Btn.LEFT, Btn.RIGHT, Btn.B, Btn.A)) if (inp.pressed(b)) {
            konami += b; if (konami.size > 10) konami.removeAt(0)
            if (konami == KONAMI && !lives30) { lives30 = true; audio.sfx("konami"); host.vibrate(60) }
        }
        if (confirm) {
            if (!titleReady) { titleX = 0f; titleReady = true; return }
            audio.stopMusic(); audio.sfx("pause")
            state = GState.STARTING
            fadeTo(0f, 24) { newGame(); fade = 1f; fadeTarget = 1f }
        }
    }

    private fun stepGameOver(inp: Input, tap: Pair<Float, Float>?) {
        if (inp.pressed(Btn.UP) || inp.pressed(Btn.DOWN)) menu = menu xor 1
        var go = inp.pressed(Btn.START) || inp.pressed(Btn.A)
        if (tap != null) {
            if (tap.second in 146f..166f) { menu = 0; go = true } else if (tap.second in 166f..186f) { menu = 1; go = true }
        }
        if (go) {
            if (menu == 0 && continues > 0) { continues--; lives = 3; score = 0; nextExtra = 20000; startStage() }
            else toTitle()
        }
    }

    private fun stepPlay(inp: Input) {
        if (inp.pressed(Btn.START)) { togglePause(); return }
        val p = player
        p.update(inp)
        // two-way camera: Bill can walk back to earlier parts of the stage; locks on the boss once it wakes up
        if (!p.dead) {
            var c = camX
            if (p.x - c > 128) c = p.x - 128 else if (p.x - c < 96) c = p.x - 96
            camX = if (boss.active) level.camEnd else c.coerceIn(0f, level.camEnd)
        }

        if (!boss.active && --spawnCd <= 0) { spawnSoldier(); spawnCd = 50 + Random.nextInt(90) }
        for (c in capsules) if (!c.fired && camX >= c.def.trigger) { c.fired = true; enemies += Capsule(this, camX - 16, c.def.y, c.def.drop.first()) }

        for (b in bridges) b.update()
        for (i in 0 until enemies.size) enemies[i].update()
        for (f in falcons) f.update()
        boss.update()
        bullets.update(); fx.update()
        collide()
        enemies.removeAll { it.remove }
        falcons.removeAll { it.remove }

        if (clearT > 0) {
            clearT++
            if (clearT == 150) { audio.play("clear"); p.auto = !p.dead }
            if (clearT > 150 && !p.dead) p.auto = true
            if (clearT == 430) fadeTo(0f, 48) { toEnding() }
        }
    }

    private fun spawnSoldier() {
        if (enemies.count { it is Soldier } >= 4) return
        val fromLeft = Random.nextFloat() < 0.18f && camX > 64
        val x = if (fromLeft) camX - 12 else camX + 268
        val floors = world.floorsAt(x).filter { it in 41..235 }
        if (floors.isEmpty()) return
        enemies += Soldier(this, x, floors[Random.nextInt(floors.size)].toFloat(), if (fromLeft) 1 else -1)
    }

    private val targets = ArrayList<Target>()
    private val shields = ArrayList<Box>()

    private fun collide() {
        val p = player
        targets.clear(); shields.clear()
        for (e in enemies) {
            if (!e.alive) continue
            e.hitbox()?.let { hb -> targets += Target(hb, e) { d -> e.hit(d) } }
            e.shield()?.let { shields += it }
        }
        boss.targets(targets)
        for (b in bullets.list) {
            if (b.owner != 'p' || b.dead) continue
            val bb = Box(b.x - 2, b.y - 2, 4f, 4f)
            var used = false
            for (t in targets) {
                if (!bb.overlaps(t.box)) continue
                if (b.hitSet?.contains(t.key) == true) continue
                t.hit(b.dmg); fx.spawn("spark", b.x, b.y)
                if (b.pierce) { (b.hitSet ?: HashSet<Any>().also { b.hitSet = it }).add(t.key) } else { used = true; break }
            }
            if (!used && !b.pierce) for (s in shields) if (bb.overlaps(s)) { used = true; audio.sfx("tink"); fx.spawn("spark", b.x, b.y); break }
            if (used) b.dead = true
        }
        if (p.vulnerable) {
            val hb = p.hitbox()
            if (hb != null) {
                for (b in bullets.list) if (b.owner == 'e' && hb.overlaps(Box(b.x - 2, b.y - 2, 4f, 4f))) { b.dead = true; p.die(); break }
                if (!p.dead) for (e in enemies) if ((e is Soldier || e is Capsule) && e.alive) { val eh = e.hitbox(); if (eh != null && hb.overlaps(eh)) { p.die(); break } }
            }
        } else if (p.barrier > 0) {
            val hb = p.hitbox()
            if (hb != null) for (e in enemies) if (e is Soldier && e.alive) { val eh = e.hitbox(); if (eh != null && hb.overlaps(eh)) e.hit(9) }
        }
        bullets.list.removeAll { it.dead }
    }

    // ---------------------------------------------------------------- drawing (into the 256x240 frame)
    override fun render() {
        val g = gfx; g.camX = camX; g.clear()
        when (state) {
            GState.TITLE, GState.STARTING -> {
                g.image(assets.title, titleX.toInt(), 0)
                if (titleReady && (frame shr 4) % 2 == 1) g.text("TAP TO START", 80, 231)
                if (lives30) g.text("30 LIVES", 160, 104, Tint.ORANGE)
            }
            GState.INTRO -> drawRecap(true)
            GState.PLAY, GState.PAUSE -> {
                g.stage(assets.stage)
                for (b in bridges) b.draw(g)
                boss.draw(g)
                for (e in enemies) e.draw(g)
                for (f in falcons) f.draw(g)
                player.draw(g)
                bullets.draw(g); fx.draw(g)
                for (i in 0 until min(lives - 1, 6)) g.draw("medal", 16f + i * 12, 12f, screen = true)
                if (state == GState.PAUSE) g.text("PAUSE", 108, 108)
            }
            GState.GAMEOVER -> {
                drawRecap(false)
                g.text("GAME OVER", 92, 136)
                g.text("CONTINUE", 104, 156, if (continues > 0) null else Tint.GREY)
                g.text("END", 104, 172)
                g.draw("medal", 88f, if (menu == 1) 168f else 152f, screen = true)
                g.text("CONTINUE $continues", 92, 196, Tint.LIGHT_GREY)
            }
            GState.ENDING -> {
                val lines = listOf(
                    "CONGRATULATIONS.", "", "BILL BROKE THROUGH THE", "DEFENSE WALL OF THE", "JUNGLE BASE.", "",
                    "THE RED FALCON STILL", "WAITS DEEPER INSIDE.", "", "SCORE " + score.toString().padStart(7),
                    "HI    " + hi.toString().padStart(7), "", "THANK YOU FOR PLAYING",
                )
                lines.forEachIndexed { i, l -> val y = (endY + i * 14).toInt(); if (y in -8 until NES_H) g.text(l, (NES_W - l.length * 8) / 2, y) }
                if (endT > 480 && (frame shr 4) % 2 == 1) g.text("TAP TO CONTINUE", 68, 212)
            }
        }
        g.fade(fade)
    }

    private fun drawRecap(stageCard: Boolean) {
        val g = gfx
        g.text("1P", 24, 40); g.text(score.toString().padStart(8), 72, 40)
        g.text("REST ${max(0, lives)}", 24, 56)
        g.text("HI", 88, 80); g.text(hi.toString().padStart(8), 120, 80)
        if (stageCard) { g.text("STAGE 1", 104, 128); g.text("JUNGLE", 104, 144) }
    }
}
