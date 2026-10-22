// NES Classics web console server (Bun).
//  - serves the built game (dist/) on http://<lan-ip>:8080
//  - hosts the Contra Pad controller exactly like the Android console: mDNS "_nespad._tcp", TCP :47800,
//    4-digit pairing code, same line protocol (HELLO / S / CMD / PING  ->  OK / BAD / GAME / OPT / RUMBLE / PONG)
//  - relays the pad to the browser over a WebSocket (/ws) and the game's events back to the phone.
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const HTTP_PORT = Number(process.env.PORT || 8080);
const PAD_PORT = 47800;
const ROOT = path.resolve(import.meta.dir, 'dist');
const CODE_FILE = path.resolve(import.meta.dir, '.remote-code');

const code = fs.existsSync(CODE_FILE) ? fs.readFileSync(CODE_FILE, 'utf8').trim()
  : (() => { const c = String(1000 + Math.floor(Math.random() * 9000)); fs.writeFileSync(CODE_FILE, c); return c; })();

function lanIp() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal);
  return (all.find((a) => a.address.startsWith('192.168.')) || all.find((a) => /^10\.|^172\./.test(a.address)) || all[0])?.address || '127.0.0.1';
}
const IP = lanIp();

// ------------------------------------------------------------------ browser side
const browsers = new Set();
let game = 'menu';
let pad = null;            // { sock, name }
const status = () => ({ t: 'status', connected: !!pad, name: pad?.name || null, code, ip: IP, port: HTTP_PORT });
const toBrowsers = (msg) => { const s = JSON.stringify(msg); for (const b of browsers) b.send(s); };
const toPad = (line) => { try { pad?.sock.write(line + '\n'); } catch {} };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.svg': 'image/svg+xml' };

Bun.serve({
  port: HTTP_PORT,
  hostname: '0.0.0.0',
  fetch(req, server) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') return server.upgrade(req) ? undefined : new Response('upgrade failed', { status: 400 });
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
    return new Response(Bun.file(file), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' } });
  },
  websocket: {
    open(ws) { browsers.add(ws); ws.send(JSON.stringify(status())); },
    close(ws) { browsers.delete(ws); },
    message(ws, raw) {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.t === 'game') { game = m.g; toPad(`GAME ${game}`); }
      else if (m.t === 'opt') toPad(`OPT ${m.muted ? 1 : 0} ${m.crt ? 1 : 0}`);
      else if (m.t === 'rumble') toPad(`RUMBLE ${m.ms | 0}`);
    },
  },
});

// ------------------------------------------------------------------ Contra Pad (phone) side
net.createServer((sock) => {
  sock.setNoDelay(true);
  sock.setTimeout(3000);
  let buf = ''; let paired = false;
  const release = () => toBrowsers({ t: 'state', mask: 0, turbo: 0 });
  sock.on('timeout', () => { if (paired) release(); });
  sock.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!paired) {
        const [cmd, c, ...name] = line.split(' ');
        if (cmd !== 'HELLO' || c !== code) { sock.write('BAD\n'); sock.end(); return; }
        if (pad) try { pad.sock.destroy(); } catch {}
        paired = true; pad = { sock, name: name.join(' ').slice(0, 24) || 'PAD' };
        sock.write(`OK ${game}\n`);
        console.log(`pad connected: ${pad.name}`);
        toBrowsers(status());
        continue;
      }
      if (line.startsWith('S ')) { const [, m, t] = line.split(' '); toBrowsers({ t: 'state', mask: +m || 0, turbo: +t || 0 }); }
      else if (line.startsWith('CMD ')) toBrowsers({ t: 'cmd', c: line.slice(4).trim() });
      else if (line.startsWith('PING')) sock.write('PONG' + line.slice(4) + '\n');
      else if (line === 'BYE') sock.end();
    }
  });
  const gone = () => {
    if (pad && pad.sock === sock) { console.log(`pad disconnected: ${pad.name}`); pad = null; release(); toBrowsers(status()); }
  };
  sock.on('close', gone); sock.on('error', gone);
}).listen(PAD_PORT, '0.0.0.0');

// mDNS advertisement so Contra Pad finds this console by itself
let avahi = null;
try {
  avahi = spawn('avahi-publish-service', [`NES Classics ${os.hostname()}`.slice(0, 60), '_nespad._tcp', String(PAD_PORT)], { stdio: 'ignore' });
  avahi.on('error', () => { avahi = null; console.log('avahi-publish-service not available: use ENTER IP on the phone'); });
} catch { avahi = null; }
const stop = () => { try { avahi?.kill(); } catch {} process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);

console.log(`NES Classics web console  ->  http://${IP}:${HTTP_PORT}   (pad code ${code}, port ${PAD_PORT})`);
