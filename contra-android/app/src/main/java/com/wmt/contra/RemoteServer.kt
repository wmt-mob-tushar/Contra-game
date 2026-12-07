package com.wmt.contra

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.io.PrintWriter
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import kotlin.random.Random

/**
 * Lets a phone running the "Contra Pad" controller app drive the games over the same Wi-Fi.
 *
 * Discovery: mDNS / NSD service "_nespad._tcp". Pairing: a 4-digit code shown on the TV/game screen.
 * Protocol (one text line per message, TCP with no delay):
 *   pad  -> game  HELLO <code> <device name> | S <buttons mask> <turbo mask> | PING <t>
 *                 CMD <home|back|pause|mute|crt|contra|smb>   (run the whole console from the phone)
 *   game -> pad   OK <game> | BAD | GAME <contra|smb|menu> | OPT <muted 0/1> <crt 0/1> | RUMBLE <ms> | PONG <t>
 * Button bits follow [Btn] ordinals; a silent pad for 3 s is treated as released.
 */
class RemoteServer(private val ctx: Context, private val input: Input, val code: String, private val onCommand: (String) -> Unit, private val onStatus: () -> Unit) {
    companion object {
        const val PORT = 47800
        const val SERVICE = "_nespad._tcp."
    }

    @Volatile var running = false; private set
    @Volatile var clientName: String? = null; private set
    @Volatile var game = "menu"; private set

    private var server: ServerSocket? = null
    private var thread: Thread? = null
    @Volatile private var out: PrintWriter? = null
    @Volatile private var client: Socket? = null
    private var nsd: NsdManager? = null
    private var reg: NsdManager.RegistrationListener? = null
    private var multicast: WifiManager.MulticastLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    val address: String get() = localIp()?.let { "$it:$PORT" } ?: "NO WIFI"
    val connected get() = clientName != null

    fun start() {
        if (running) return
        running = true
        thread = Thread({ acceptLoop() }, "remote-pad").also { it.isDaemon = true; it.start() }
        advertise()
    }

    fun stop() {
        running = false
        try { server?.close() } catch (_: Exception) {}
        try { client?.close() } catch (_: Exception) {}
        server = null; client = null; out = null; clientName = null
        try { reg?.let { nsd?.unregisterService(it) } } catch (_: Exception) {}
        reg = null
        try { multicast?.release() } catch (_: Exception) {}
        try { wifiLock?.release() } catch (_: Exception) {}
        input.clearRemote(); onStatus()
    }

    /** Tell the controller which game is on screen so it can switch layout and theme. */
    fun setGame(key: String) { game = key; send("GAME $key") }
    fun rumble(ms: Long) = send("RUMBLE $ms")
    /** Mute / CRT state so the controller's toggles stay in sync. */
    fun options(muted: Boolean, crt: Boolean) = send("OPT ${if (muted) 1 else 0} ${if (crt) 1 else 0}")

    private fun send(line: String) {
        val o = out ?: return
        Thread { try { synchronized(o) { o.print(line + "\n"); o.flush() } } catch (_: Exception) {} }.start()
    }

    private fun acceptLoop() {
        try {
            val ss = ServerSocket(PORT).also { it.reuseAddress = true }
            server = ss
            while (running) {
                val s = try { ss.accept() } catch (_: Exception) { break }
                // one controller at a time: the newest valid one wins
                Thread({ serve(s) }, "remote-pad-client").also { it.isDaemon = true; it.start() }
            }
        } catch (_: Exception) {
            running = false; onStatus()
        }
    }

    private fun serve(s: Socket) {
        try {
            s.tcpNoDelay = true; s.soTimeout = 3000
            val rd = BufferedReader(InputStreamReader(s.getInputStream()))
            val wr = PrintWriter(OutputStreamWriter(s.getOutputStream()), false)
            val hello = rd.readLine() ?: return s.close()
            val parts = hello.split(" ", limit = 3)
            if (parts.size < 2 || parts[0] != "HELLO" || parts[1] != code) { wr.print("BAD\n"); wr.flush(); s.close(); return }
            try { client?.close() } catch (_: Exception) {}
            client = s; out = wr; clientName = parts.getOrNull(2)?.take(24) ?: "PAD"
            synchronized(wr) { wr.print("OK $game\n"); wr.flush() }
            onStatus()
            while (running && client === s) {
                val line = try { rd.readLine() } catch (_: SocketTimeoutException) { input.clearRemote(); continue } ?: break
                when {
                    line.startsWith("S ") -> {
                        val p = line.split(" ")
                        val mask = p.getOrNull(1)?.toIntOrNull() ?: 0
                        val turbo = p.getOrNull(2)?.toIntOrNull() ?: 0
                        input.setRemote(mask, turbo)
                    }
                    line.startsWith("PING") -> synchronized(wr) { wr.print("PONG" + line.removePrefix("PING") + "\n"); wr.flush() }
                    line.startsWith("CMD ") -> onCommand(line.removePrefix("CMD ").trim())
                    line == "BYE" -> break
                }
            }
        } catch (_: Exception) {
        } finally {
            if (client === s) { client = null; out = null; clientName = null; input.clearRemote(); onStatus() }
            try { s.close() } catch (_: Exception) {}
        }
    }

    private fun advertise() {
        try {
            val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            multicast = wifi.createMulticastLock("nespad").also { it.setReferenceCounted(false); it.acquire() }
            // keep Wi-Fi out of power save so pad presses arrive in a few ms
            @Suppress("DEPRECATION")
            val mode = if (android.os.Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
            wifiLock = wifi.createWifiLock(mode, "nespad").also { it.setReferenceCounted(false); it.acquire() }
        } catch (_: Exception) {}
        try {
            val info = NsdServiceInfo().apply {
                serviceName = "NES Classics " + android.os.Build.MODEL
                serviceType = SERVICE
                port = PORT
            }
            val l = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(i: NsdServiceInfo) {}
                override fun onRegistrationFailed(i: NsdServiceInfo, e: Int) {}
                override fun onServiceUnregistered(i: NsdServiceInfo) {}
                override fun onUnregistrationFailed(i: NsdServiceInfo, e: Int) {}
            }
            nsd = ctx.getSystemService(Context.NSD_SERVICE) as NsdManager
            nsd?.registerService(info, NsdManager.PROTOCOL_DNS_SD, l); reg = l
        } catch (_: Exception) {}
    }

    private fun localIp(): String? = try {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback }
            .sortedBy { if (it.name.startsWith("wlan")) 0 else 1 }
            .flatMap { it.inetAddresses.toList() }
            .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
    } catch (_: Exception) { null }
}
