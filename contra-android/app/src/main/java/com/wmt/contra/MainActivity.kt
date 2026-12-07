package com.wmt.contra

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.window.OnBackInvokedDispatcher
import kotlin.math.abs

/** Single activity: launcher -> Contra / Super Mario Bros. / controls, all drawn by [GameView]. */
class MainActivity : Activity(), Host {
    private lateinit var view: GameView
    private lateinit var settings: Settings
    private lateinit var launcher: Launcher
    private val input = Input()
    private var remote: RemoteServer? = null
    private lateinit var smbSheetRef: SpriteSheet
    private var vibrator: Vibrator? = null

    // gamepad stick / hat state
    private var axisL = false; private var axisR = false; private var axisU = false; private var axisD = false
    private var trigL = false; private var trigR = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        vibrator = if (Build.VERSION.SDK_INT >= 31) (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
                   else @Suppress("DEPRECATION") (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
        settings = Settings(getSharedPreferences("settings", MODE_PRIVATE))
        view = GameView(this, settings, input) { view.post { view.core?.let { if (it !is Launcher) openLauncher() } } }
        val smbSheet = SpriteSheet.load(assets, "smb/atlas.png", "smb/atlas.json")
        smbSheetRef = smbSheet
        view.onSwap = { c -> remote?.setGame(when (c.pad.key) { "contra" -> "contra"; "smb" -> "smb"; else -> "menu" }) }
        view.onOptions = { sendOptions() }
        if (settings.remotePad) startRemote()
        launcher = Launcher(
            smbSheet,
            listOf(SpriteSheet.bitmap(assets, "title.png"), SpriteSheet.bitmap(assets, "smb/title.png")),
            onPick = { i -> pick(i, smbSheet) },
            remoteStatus = { remote?.let { r -> if (r.connected) "REMOTE PAD CONNECTED" else null } },
            onExit = { runOnUiThread { finish() } },
        )
        view.swap(launcher)
        setContentView(view)
        hideSystemBars()
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { handleBack() }
        }
    }

    /** Called on the game thread by the launcher. */
    private fun pick(i: Int, smbSheet: SpriteSheet) {
        when (i) {
            0 -> view.swap(Game(Assets(this), Game.audio(this), getSharedPreferences("contra", MODE_PRIVATE), this))
            1 -> view.swap(SmbGame(this, SmbAssets(this), getSharedPreferences("smb", MODE_PRIVATE), this))
            3 -> view.swap(RemoteMenu(smbSheet, settings, { remote }, onToggle = { on -> runOnUiThread { if (on) startRemote() else stopRemote() } }, onDone = { openLauncher() }))
            2 -> view.swap(ControlsMenu(smbSheet, settings, onChanged = { runOnUiThread { view.controls.relayout() } },
                onEdit = { runOnUiThread { view.controls.startEdit("all") } }, onDone = { openLauncher() }))
        }
    }

    private fun openLauncher() { view.swap(launcher) }

    private fun startRemote() {
        if (remote != null) return
        val prefs = getSharedPreferences("settings", MODE_PRIVATE)
        val code = prefs.getString("remoteCode", null) ?: (1000 + kotlin.random.Random.nextInt(9000)).toString().also { prefs.edit().putString("remoteCode", it).apply() }
        remote = RemoteServer(this, input, code, { cmd -> runOnUiThread { remoteCommand(cmd) } }) {
            runOnUiThread { val on = remote?.connected == true; view.setRemoteMode(on); if (on) sendOptions() }
        }.also {
            it.start(); view.core?.let { c -> it.setGame(when (c.pad.key) { "contra" -> "contra"; "smb" -> "smb"; else -> "menu" }) }
        }
    }
    private fun sendOptions() { remote?.options(settings.muted, settings.crt) }

    /** Console commands from the controller phone (UI thread). */
    private fun remoteCommand(cmd: String) {
        when (cmd) {
            "home" -> view.post { if (view.core !is Launcher) openLauncher() }
            "back" -> handleBack()
            "pause" -> input.pulse(Btn.START)
            "mute" -> { settings.muted = !settings.muted; view.controls.muted = settings.muted; view.post { view.core?.audio?.setMuted(settings.muted) } }
            "crt" -> { settings.crt = !settings.crt; view.controls.crt = settings.crt }
            "contra" -> view.post { if (view.core !is Game) pick(0, smbSheetRef) }
            "smb" -> view.post { if (view.core !is SmbGame) pick(1, smbSheetRef) }
        }
        if (cmd == "mute" || cmd == "crt") sendOptions()
    }

    private fun stopRemote() { remote?.stop(); remote = null; view.setRemoteMode(false) }

    override fun exitToMenu() = openLauncher()   // already on the game thread

    private fun handleBack() { view.post { view.core?.onBack() } }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { handleBack() }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) hideSystemBars() }

    override fun onPause() {
        super.onPause()
        view.post { view.core?.onAppPause() }
        input.releaseAll(); view.controls.reset()
        view.core?.audio?.onAppPause()
        view.stop()
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        view.core?.audio?.onAppResume()
        view.start()
    }

    override fun onDestroy() { super.onDestroy(); view.stop(); view.core?.release(); remote?.stop() }

    override fun vibrate(ms: Long) {
        remote?.let { if (it.connected) it.rumble(ms) }
        if (!settings.haptics) return
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
        else @Suppress("DEPRECATION") v.vibrate(ms)
    }

    // ------------------------------------------------------------ physical gamepad / keyboard
    // NES layout: A (right face button) = jump, B (left face button) = fire / run.
    private fun keyToBtn(code: Int): Btn? = when (code) {
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_A -> Btn.LEFT
        KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_D -> Btn.RIGHT
        KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_W -> Btn.UP
        KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_S -> Btn.DOWN
        KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_BUTTON_Y, KeyEvent.KEYCODE_BUTTON_L1,
        KeyEvent.KEYCODE_Z, KeyEvent.KEYCODE_K, KeyEvent.KEYCODE_SPACE -> Btn.A
        KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_BUTTON_X, KeyEvent.KEYCODE_BUTTON_R1,
        KeyEvent.KEYCODE_X, KeyEvent.KEYCODE_J, KeyEvent.KEYCODE_SHIFT_LEFT -> Btn.B
        KeyEvent.KEYCODE_BUTTON_START, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_P, KeyEvent.KEYCODE_ESCAPE,
        KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_DPAD_CENTER -> Btn.START
        KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_BACKSLASH -> Btn.SELECT
        else -> null
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BUTTON_MODE && event.action == KeyEvent.ACTION_UP) {
            view.post { if (view.core !is Launcher) openLauncher() }; return true
        }
        val btn = keyToBtn(event.keyCode)
        if (btn != null && event.repeatCount == 0) {
            val down = event.action == KeyEvent.ACTION_DOWN
            if (event.action == KeyEvent.ACTION_DOWN || event.action == KeyEvent.ACTION_UP) {
                if (isGamepad(event.source)) input.setPad(btn, down) else input.setKey(btn, down)
                view.controls.visible = false   // a physical controller is in use: hide the touch pad
            }
            return true
        }
        if (btn != null) return true
        return super.dispatchKeyEvent(event)
    }

    private fun isGamepad(src: Int) = (src and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD ||
        (src and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK || (src and InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        if ((event.source and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK && event.action == MotionEvent.ACTION_MOVE) {
            val x = event.getAxisValue(MotionEvent.AXIS_X).let { if (abs(it) < 0.4f) event.getAxisValue(MotionEvent.AXIS_HAT_X) else it }
            val y = event.getAxisValue(MotionEvent.AXIS_Y).let { if (abs(it) < 0.4f) event.getAxisValue(MotionEvent.AXIS_HAT_Y) else it }
            val l = x < -0.45f; val r = x > 0.45f; val u = y < -0.45f; val d = y > 0.45f
            if (l != axisL) { axisL = l; input.setPad(Btn.LEFT, l) }
            if (r != axisR) { axisR = r; input.setPad(Btn.RIGHT, r) }
            if (u != axisU) { axisU = u; input.setPad(Btn.UP, u) }
            if (d != axisD) { axisD = d; input.setPad(Btn.DOWN, d) }
            // analog triggers: L2 = turbo B (fire / run), R2 = turbo A (jump)
            val lt = maxOf(event.getAxisValue(MotionEvent.AXIS_LTRIGGER), event.getAxisValue(MotionEvent.AXIS_BRAKE)) > 0.5f
            val rt = maxOf(event.getAxisValue(MotionEvent.AXIS_RTRIGGER), event.getAxisValue(MotionEvent.AXIS_GAS)) > 0.5f
            if (lt != trigL) { trigL = lt; input.setTurbo(Btn.B, lt) }
            if (rt != trigR) { trigR = rt; input.setTurbo(Btn.A, rt) }
            if (l || r || u || d || lt || rt) view.controls.visible = false
            return true
        }
        return super.dispatchGenericMotionEvent(event)
    }
}
