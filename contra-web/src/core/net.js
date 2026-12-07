// WebSocket link to the local console server (which bridges the Contra Pad phone app).
export class Net {
  constructor({ onState, onCmd, onStatus }) {
    this.onState = onState; this.onCmd = onCmd; this.onStatus = onStatus;
    this.status = { connected: false, name: null, code: '----', ip: location.hostname, port: location.port };
    this.ws = null; this.queue = [];
    this.connect();
  }
  connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => { for (const m of this.queue) ws.send(m); this.queue = []; };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'state') this.onState(m.mask, m.turbo);
      else if (m.t === 'cmd') this.onCmd(m.c);
      else if (m.t === 'status') { this.status = m; this.onStatus(m); }
    };
    ws.onclose = () => { this.onState(0, 0); setTimeout(() => this.connect(), 1500); };
    ws.onerror = () => {};
  }
  send(obj) {
    const s = JSON.stringify(obj);
    if (this.ws?.readyState === 1) this.ws.send(s); else this.queue.push(s);
  }
  game(g) { this.send({ t: 'game', g }); }
  options(muted, crt) { this.send({ t: 'opt', muted, crt }); }
  rumble(ms) { if (this.status.connected) this.send({ t: 'rumble', ms }); }
}
