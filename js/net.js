// Resenha Fighter — conexão online direta entre os dois jogadores (WebRTC via PeerJS)
const PREFIX = 'resenha-fighter-v1-';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function makeCode() {
  let c = ''; const a = new Uint32Array(5); crypto.getRandomValues(a);
  for (const v of a) c += ALPHA[v % ALPHA.length];
  return c;
}
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

function peerConfig() {
  const q = new URLSearchParams(location.search);
  const cfg = { debug: 0, pingInterval: 4000 };
  if (q.get('peerhost')) { cfg.host = q.get('peerhost'); cfg.port = +q.get('peerport') || 9000; cfg.path = '/'; cfg.secure = false; }
  return cfg;
}

export class Net {
  constructor(handlers) { this.h = handlers; this.peer = null; this.ctl = null; this.game = null; this.role = null; this.closed = false; }

  _wire(conn) {
    conn.on('data', d => {
      if (conn.label === 'game') this.h.onGame && this.h.onGame(d);
      else if (d && d.t === 'ping') conn.open && conn.send({ t: 'pong', s: d.s });
      else if (d && d.t === 'pong') { this.rtt = performance.now() - d.s; this.h.onRtt && this.h.onRtt(this.rtt); }
      else this.h.onMsg && this.h.onMsg(d);
    });
    conn.on('close', () => this._lost('A outra pessoa saiu da partida.'));
    conn.on('error', () => this._lost('A conexão caiu.'));
    if (conn.label === 'game') this.game = conn; else this.ctl = conn;
    const ready = () => { if (this.ctl && this.ctl.open && this.game && this.game.open && !this._ready) { this._ready = true; this._startPing(); this.h.onConnected && this.h.onConnected(); } };
    if (conn.open) ready(); else conn.on('open', ready);
  }

  _startPing() { clearInterval(this._pi); this._pi = setInterval(() => { if (this.ctl && this.ctl.open) this.ctl.send({ t: 'ping', s: performance.now() }); }, 2000); }

  _lost(msg) { if (this.closed) return; this.closed = true; this.destroy(); this.h.onLost && this.h.onLost(msg); }

  host(onCode) {
    this.role = 'host';
    const tryCode = (left) => {
      const code = makeCode();
      const peer = new Peer(PREFIX + code, peerConfig());
      this.peer = peer;
      peer.on('open', () => onCode(code));
      peer.on('connection', conn => {
        if ((conn.label === 'ctl' && this.ctl) || (conn.label === 'game' && this.game)) { conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); }); return; }
        this._wire(conn);
      });
      peer.on('error', e => {
        if (e.type === 'unavailable-id' && left > 0) { peer.destroy(); tryCode(left - 1); }
        else if (!this._ready) this.h.onError && this.h.onError(errText(e));
      });
      peer.on('disconnected', () => { if (!this._ready && !this.closed) { try { peer.reconnect(); } catch (_) {} } });
    };
    tryCode(3);
  }

  join(code) {
    this.role = 'guest';
    const peer = new Peer(peerConfig());
    this.peer = peer;
    let timer = setTimeout(() => { if (!this._ready) this.h.onError && this.h.onError('Não deu para conectar. Confira o código e tente de novo.'); }, 15000);
    peer.on('open', () => {
      const id = PREFIX + code;
      this._wire(peer.connect(id, { label: 'ctl', reliable: true, serialization: 'json' }));
      this._wire(peer.connect(id, { label: 'game', reliable: false, serialization: 'json' }));
    });
    peer.on('error', e => { clearTimeout(timer); if (!this._ready) this.h.onError && this.h.onError(errText(e)); });
  }

  send(m) { if (this.ctl && this.ctl.open) this.ctl.send(m); }
  sendGame(m) { if (this.game && this.game.open) this.game.send(m); }
  destroy() { clearInterval(this._pi); try { this.peer && this.peer.destroy(); } catch (_) {} this.peer = this.ctl = this.game = null; }
}

function errText(e) {
  switch (e.type) {
    case 'peer-unavailable': return 'Sala não encontrada. Confira o código.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed': return 'Sem conexão com o servidor de salas. Verifique a internet e tente de novo.';
    case 'browser-incompatible': return 'Este navegador não suporta jogo online. Use Chrome, Safari ou Firefox atualizados.';
    default: return 'Não deu para conectar (' + e.type + '). Tente de novo.';
  }
}
