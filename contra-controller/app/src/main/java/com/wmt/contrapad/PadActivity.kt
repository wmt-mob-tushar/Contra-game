package com.wmt.contrapad

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.EditText
import android.window.OnBackInvokedDispatcher

/** Contra Pad: turns a phone into a Wi-Fi controller for the NES Classics game app. */
class PadActivity : Activity(), PadView.Host, PadLink.Listener {
    private lateinit var view: PadView
    private lateinit var link: PadLink
    private var vibrator: Vibrator? = null
    private val prefs by lazy { getSharedPreferences("pad", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        vibrator = if (Build.VERSION.SDK_INT >= 31) (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
                   else @Suppress("DEPRECATION") (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
        link = PadLink(this, this)
        view = PadView(this, this)
        setContentView(view)
        hideBars()
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { onBackKey() }
    }

    private fun onBackKey() {
        when (view.screen) {
            PadView.Screen.PAD -> disconnect()
            PadView.Screen.CODE -> { view.screen = PadView.Screen.LIST; view.status = "" }
            PadView.Screen.LIST -> finish()
        }
    }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = onBackKey()

    override fun onResume() { super.onResume(); hideBars(); link.startDiscovery() }
    override fun onPause() { super.onPause(); view.releaseAll(); link.stopDiscovery() }
    override fun onDestroy() { super.onDestroy(); link.disconnect() }
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) hideBars() }

    private fun hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let { it.hide(WindowInsets.Type.systemBars()); it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
        }
    }

    // ------------------------------------------------------------------ PadView.Host
    override fun pick(c: Console) {
        view.target = c; view.status = ""; view.clearCode()
        val saved = prefs.getString("code_${c.host}", null)
        if (saved != null) { connectTo(c, saved) } else view.screen = PadView.Screen.CODE
    }

    override fun submitCode(code: String) { view.target?.let { connectTo(it, code) } }

    private fun connectTo(c: Console, code: String) {
        view.status = "CONNECTING..."
        prefs.edit().putString("pending", code).apply()
        link.connect(c, code, Build.MODEL)
    }

    override fun manualIp() {
        val ed = EditText(this).apply { inputType = InputType.TYPE_CLASS_PHONE; hint = "192.168.1.20"; setText(prefs.getString("lastHost", "")) }
        AlertDialog.Builder(this).setTitle("Console IP address").setView(ed)
            .setPositiveButton("Next") { _, _ ->
                val host = ed.text.toString().trim().substringBefore(":").replace("-", ".")
                if (host.isNotEmpty()) { view.target = Console("NES Classics @ $host", host, PadLink.PORT); view.clearCode(); view.screen = PadView.Screen.CODE }
            }
            .setNegativeButton("Cancel", null).show()
    }

    override fun reconnect() {
        val host = prefs.getString("lastHost", null) ?: return
        val code = prefs.getString("code_$host", null) ?: return
        val c = Console(prefs.getString("lastName", host) ?: host, host, PadLink.PORT)
        view.target = c; connectTo(c, code)
    }

    override fun savedLabel(): String? = prefs.getString("lastHost", null)?.let { h -> if (prefs.getString("code_$h", null) != null) h else null }

    override fun disconnect() { view.releaseAll(); link.disconnect(); view.connected = false; view.screen = PadView.Screen.LIST; view.status = "" }

    override fun send(mask: Int, turbo: Int) = link.send(mask, turbo)

    override fun command(c: String) = link.command(c)

    override fun onOptions(muted: Boolean, crt: Boolean) = runOnUiThread { view.muted = muted; view.crt = crt }

    // ------------------------------------------------------------------ PadLink.Listener (network threads)
    override fun onConsoles(list: List<Console>) = runOnUiThread { view.consoles = list }

    override fun onState(state: PadLink.State, detail: String) = runOnUiThread {
        when (state) {
            PadLink.State.CONNECTED -> {
                val c = link.current
                if (c != null) prefs.edit().putString("lastHost", c.host).putString("lastName", c.name)
                    .putString("code_${c.host}", prefs.getString("pending", "")).apply()
                view.connected = true; view.status = ""; view.screen = PadView.Screen.PAD; vibrate(40)
            }
            PadLink.State.BAD_CODE -> {
                link.current?.let { prefs.edit().remove("code_${it.host}").apply() }
                view.connected = false; view.screen = PadView.Screen.CODE; view.status = "WRONG CODE - CHECK THE GAME SCREEN"; view.badCode(); vibrate(120)
            }
            PadLink.State.LOST -> {
                view.connected = false
                if (view.screen == PadView.Screen.PAD) { view.screen = PadView.Screen.LIST; view.status = "CONNECTION LOST" }
                else view.status = "CAN'T REACH THE CONSOLE"
            }
            else -> {}
        }
    }

    override fun onGame(game: String) = runOnUiThread { if (view.game != game) { view.releaseAll(); view.game = game; vibrate(20) } }

    override fun onRumble(ms: Long) = runOnUiThread { view.rumble(ms); vibrate(ms) }

    override fun onPing(ms: Int) = runOnUiThread { view.ping = ms }

    private fun vibrate(ms: Long) {
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms.coerceIn(10, 400), VibrationEffect.DEFAULT_AMPLITUDE))
        else @Suppress("DEPRECATION") v.vibrate(ms)
    }
}
