package com.wmt.contrapad

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.SystemClock
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.PrintWriter
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** A console (the NES Classics game app) found on the Wi-Fi. */
data class Console(val name: String, val host: String, val port: Int)

/**
 * Wi-Fi link to the game app. Finds consoles with mDNS ("_nespad._tcp"), pairs with the 4-digit code
 * shown on the game screen, then streams the button state. The game answers with the game on screen
 * (so the pad can change layout) and rumble events.
 */
class PadLink(private val ctx: Context, private val listener: Listener) {
    interface Listener {
        fun onConsoles(list: List<Console>)
        fun onState(state: State, detail: String)
        fun onGame(game: String)
        fun onRumble(ms: Long)
        fun onPing(ms: Int)
        fun onOptions(muted: Boolean, crt: Boolean)
    }
    enum class State { IDLE, CONNECTING, CONNECTED, BAD_CODE, LOST }

    companion object {
        const val SERVICE = "_nespad._tcp."
        const val PORT = 47800
    }

    val consoles = CopyOnWriteArrayList<Console>()
    @Volatile var state = State.IDLE; private set
    @Volatile var current: Console? = null; private set

    private var nsd: NsdManager? = null
    private var discovery: NsdManager.DiscoveryListener? = null
    private var multicast: WifiManager.MulticastLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    @Volatile private var socket: Socket? = null
    private val outQ = LinkedBlockingQueue<String>()
    @Volatile private var mask = 0
    @Volatile private var turbo = 0
    @Volatile private var session = 0

    // ------------------------------------------------------------------ discovery
    fun startDiscovery() {
        if (discovery != null) return
        try {
            val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            multicast = wifi.createMulticastLock("contrapad").also { it.setReferenceCounted(false); it.acquire() }
            @Suppress("DEPRECATION")
            val mode = if (android.os.Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
            wifiLock = wifi.createWifiLock(mode, "contrapad").also { it.setReferenceCounted(false); it.acquire() }
        } catch (_: Exception) {}
        val m = ctx.getSystemService(Context.NSD_SERVICE) as NsdManager
        nsd = m
        val l = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(t: String) {}
            override fun onDiscoveryStopped(t: String) {}
            override fun onStartDiscoveryFailed(t: String, e: Int) {}
            override fun onStopDiscoveryFailed(t: String, e: Int) {}
            override fun onServiceLost(info: NsdServiceInfo) {
                consoles.removeAll { it.name == info.serviceName }; listener.onConsoles(consoles.toList())
            }
            override fun onServiceFound(info: NsdServiceInfo) {
                if (!info.serviceType.contains("_nespad")) return
                @Suppress("DEPRECATION")
                m.resolveService(info, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(i: NsdServiceInfo, e: Int) {}
                    override fun onServiceResolved(i: NsdServiceInfo) {
                        @Suppress("DEPRECATION")
                        val host = i.host?.hostAddress ?: return
                        consoles.removeAll { it.name == i.serviceName || it.host == host }
                        consoles += Console(i.serviceName, host, i.port)
                        listener.onConsoles(consoles.toList())
                    }
                })
            }
        }
        discovery = l
        try { m.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, l) } catch (_: Exception) { discovery = null }
    }

    fun stopDiscovery() {
        try { discovery?.let { nsd?.stopServiceDiscovery(it) } } catch (_: Exception) {}
        discovery = null
        try { multicast?.release() } catch (_: Exception) {}
        try { wifiLock?.release() } catch (_: Exception) {}
    }

    // ------------------------------------------------------------------ connection
    fun connect(c: Console, code: String, deviceName: String) {
        disconnect()
        val my = ++session
        current = c; setState(State.CONNECTING, c.name)
        Thread({ run(my, c, code, deviceName) }, "pad-link").apply { isDaemon = true; start() }
    }

    fun disconnect() {
        session++
        outQ.clear(); outQ.offer("BYE")
        val s = socket; socket = null
        Thread { try { Thread.sleep(80); s?.close() } catch (_: Exception) {} }.start()
        if (state == State.CONNECTED || state == State.CONNECTING) setState(State.IDLE, "")
    }

    /** Button bits: 0 LEFT 1 RIGHT 2 UP 3 DOWN 4 A 5 B 6 START 7 SELECT. */
    fun send(buttons: Int, turboBits: Int) {
        if (buttons == mask && turboBits == turbo) return
        mask = buttons; turbo = turboBits
        outQ.offer("S $buttons $turboBits")
    }

    /** Console command: home, back, pause, mute, crt, contra, smb. */
    fun command(c: String) { if (state == State.CONNECTED) outQ.offer("CMD $c") }

    private fun setState(s: State, d: String) { state = s; listener.onState(s, d) }

    private fun run(my: Int, c: Console, code: String, name: String) {
        try {
            val s = Socket()
            s.tcpNoDelay = true
            s.connect(InetSocketAddress(c.host, c.port), 3000)
            s.soTimeout = 4000
            socket = s
            val out = PrintWriter(s.getOutputStream(), false)
            val rd = BufferedReader(InputStreamReader(s.getInputStream()))
            out.print("HELLO $code ${name.replace("\n", " ")}\n"); out.flush()
            val reply = rd.readLine() ?: throw Exception("closed")
            if (reply == "BAD") { setState(State.BAD_CODE, c.name); s.close(); return }
            if (!reply.startsWith("OK")) throw Exception("bad reply")
            if (my != session) { s.close(); return }
            setState(State.CONNECTED, c.name)
            listener.onGame(reply.removePrefix("OK").trim().ifEmpty { "menu" })
            outQ.clear(); mask = -1; turbo = -1
            // writer: state changes immediately, plus a keep-alive and a ping every second
            Thread({
                var lastSent = 0L; var lastPing = 0L
                try {
                    while (my == session && !s.isClosed) {
                        val line = outQ.poll(250, TimeUnit.MILLISECONDS)
                        val now = SystemClock.uptimeMillis()
                        if (line != null) { out.print(line + "\n"); lastSent = now; if (line == "BYE") { out.flush(); break } }
                        if (now - lastSent > 400) { out.print("S ${maxOf(mask, 0)} ${maxOf(turbo, 0)}\n"); lastSent = now }
                        if (now - lastPing > 1000) { out.print("PING $now\n"); lastPing = now }
                        out.flush()
                    }
                } catch (_: Exception) {}
            }, "pad-writer").apply { isDaemon = true; start() }
            while (my == session) {
                val line = rd.readLine() ?: break
                when {
                    line.startsWith("GAME ") -> listener.onGame(line.removePrefix("GAME ").trim())
                    line.startsWith("OPT ") -> { val p = line.split(" "); listener.onOptions(p.getOrNull(1) == "1", p.getOrNull(2) == "1") }
                    line.startsWith("RUMBLE ") -> listener.onRumble(line.removePrefix("RUMBLE ").trim().toLongOrNull() ?: 40)
                    line.startsWith("PONG ") -> line.removePrefix("PONG ").trim().toLongOrNull()?.let { listener.onPing((SystemClock.uptimeMillis() - it).toInt()) }
                }
            }
            if (my == session) setState(State.LOST, c.name)
        } catch (e: Exception) {
            if (my == session) setState(State.LOST, c.name)
        } finally {
            if (my == session) socket = null
        }
    }
}
