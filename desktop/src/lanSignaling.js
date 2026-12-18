const http = require('http');
const dgram = require('dgram');
const os = require('os');
const { EventEmitter } = require('events');

const DISCOVERY_PORT = 18088;
const BASE_HTTP_PORT = 18080;
const MAX_PORT_TRIES = 20;
const PEER_TTL_MS = 12000;
const ANNOUNCE_INTERVAL_MS = 3000;

function normalizeId(raw) {
  return String(raw || '').replace(/\D/g, '').slice(0, 9);
}

function getLocalIPv4Interfaces() {
  const nets = os.networkInterfaces();
  const result = [];
  for (const [ifaceName, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        result.push({
          iface: ifaceName,
          address: addr.address,
          netmask: addr.netmask,
          broadcast: computeBroadcast(addr.address, addr.netmask)
        });
      }
    }
  }
  return result;
}

function computeBroadcast(ip, netmask) {
  try {
    const ipParts = ip.split('.').map(Number);
    const maskParts = netmask.split('.').map(Number);
    if (ipParts.length !== 4 || maskParts.length !== 4) return '255.255.255.255';
    return ipParts.map((part, i) => (part | (~maskParts[i] & 255))).join('.');
  } catch {
    return '255.255.255.255';
  }
}

function cleanRemoteIp(rawIp) {
  if (!rawIp) return '127.0.0.1';
  if (rawIp.startsWith('::ffff:')) return rawIp.slice(7);
  if (rawIp === '::1') return '127.0.0.1';
  return rawIp;
}

function httpRequestJson(host, port, method, reqPath, bodyObj, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf-8') : null;
    const req = http.request(
      {
        hostname: host,
        port: Number(port),
        path: reqPath,
        method,
        timeout: timeoutMs,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': payload.length
            }
          : {}
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(raw ? JSON.parse(raw) : { ok: true });
            } catch {
              resolve({ ok: true });
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${raw || 'Error remoto'}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tiempo de espera agotado al contactar equipo en red local.'));
    });
    req.on('error', (err) => reject(err));
    if (payload) req.write(payload);
    req.end();
  });
}

/**
 * Señalización P2P directa en Red Local (LAN / VPN) sin servidor central:
 * - Cada instancia levanta un mini endpoint HTTP local (puerto 18080+).
 * - Autodescubrimiento UDP en puerto 18088 (broadcast LAN + loopback para pruebas locales).
 * - Resolución directa por IP o IP:puerto para redes donde el broadcast esté bloqueado.
 */
class LanSignaling extends EventEmitter {
  constructor() {
    super();
    this.myId = '';
    this.myName = 'Mi Equipo';
    this.httpServer = null;
    this.httpPort = BASE_HTTP_PORT;
    this.udpSocket = null;
    this.announceTimer = null;
    this.cleanupTimer = null;
    // id -> { id, name, ip, port, lastSeen, direct }
    this.peers = new Map();
    this.started = false;
  }

  async start({ id, name }) {
    this.myId = normalizeId(id);
    this.myName = String(name || 'Mi Equipo').slice(0, 60);

    if (this.started) {
      this.broadcastPresence();
      return this.getInfo();
    }

    await this._startHttpServer();
    this._startUdpDiscovery();
    this.started = true;

    this.announceTimer = setInterval(() => this.broadcastPresence(), ANNOUNCE_INTERVAL_MS);
    this.cleanupTimer = setInterval(() => this._prunePeers(), 4000);

    // Anuncio inmediato al arrancar
    this.broadcastPresence();
    this.broadcastDiscover();

    return this.getInfo();
  }

  updateIdentity({ id, name }) {
    if (id) this.myId = normalizeId(id);
    if (name) this.myName = String(name).slice(0, 60);
    if (this.started) {
      this.broadcastPresence();
    }
  }

  getInfo() {
    const ifaces = getLocalIPv4Interfaces();
    return {
      id: this.myId,
      name: this.myName,
      port: this.httpPort,
      ips: ifaces.map((i) => i.address),
      started: this.started
    };
  }

  getPeersList() {
    return Array.from(this.peers.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        ip: p.ip,
        port: p.port
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  _emitPeers() {
    this.emit('peers-updated', this.getPeersList());
  }

  _upsertPeer({ id, name, ip, port, direct = false }) {
    const cleanId = normalizeId(id);
    if (!cleanId || cleanId === this.myId || !ip || !port) return;

    const prev = this.peers.get(cleanId);
    const changed =
      !prev || prev.name !== name || prev.ip !== ip || Number(prev.port) !== Number(port);

    this.peers.set(cleanId, {
      id: cleanId,
      name: String(name || 'Equipo LAN').slice(0, 60),
      ip,
      port: Number(port),
      lastSeen: Date.now(),
      direct: direct || Boolean(prev?.direct)
    });

    if (changed) {
      this._emitPeers();
    }
  }

  _prunePeers() {
    const now = Date.now();
    let removed = false;
    for (const [id, peer] of this.peers.entries()) {
      // No expirar pares agregados manualmente por IP directa demasiado rápido
      const ttl = peer.direct ? 60000 : PEER_TTL_MS;
      if (now - peer.lastSeen > ttl) {
        this.peers.delete(id);
        removed = true;
      }
    }
    if (removed) this._emitPeers();
  }

  _startHttpServer() {
    return new Promise((resolve, reject) => {
      let attempt = 0;

      const tryListen = (port) => {
        const srv = http.createServer((req, res) => this._handleHttpRequest(req, res));

        srv.once('error', (err) => {
          if (err.code === 'EADDRINUSE' && attempt < MAX_PORT_TRIES) {
            attempt++;
            tryListen(BASE_HTTP_PORT + attempt);
          } else {
            reject(err);
          }
        });

        srv.listen(port, '0.0.0.0', () => {
          this.httpServer = srv;
          this.httpPort = port;
          resolve(port);
        });
      };

      tryListen(BASE_HTTP_PORT);
    });
  }

  _handleHttpRequest(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'GET' && req.url === '/info') {
      res.writeHead(200);
      res.end(
        JSON.stringify({
          app: 'RemotoDesk',
          id: this.myId,
          name: this.myName,
          port: this.httpPort
        })
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/signal') {
      const chunks = [];
      let totalLen = 0;

      req.on('data', (chunk) => {
        totalLen += chunk.length;
        if (totalLen > 1024 * 1024) {
          res.writeHead(413);
          res.end(JSON.stringify({ error: 'Payload demasiado grande' }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf-8');
          const msg = JSON.parse(raw);
          const remoteIp = cleanRemoteIp(req.socket.remoteAddress);

          // Registrar/actualizar ruta de retorno hacia quien envía el mensaje
          if (msg.fromId && msg.fromPort) {
            this._upsertPeer({
              id: msg.fromId,
              name: msg.fromName || 'Equipo LAN',
              ip: remoteIp,
              port: Number(msg.fromPort),
              direct: true
            });
          }

          this.emit('message', {
            ...msg,
            _transport: 'lan',
            _remoteIp: remoteIp
          });

          res.writeHead(200);
          res.end(JSON.stringify({ ok: true }));
        } catch (err) {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'JSON inválido' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  }

  _startUdpDiscovery() {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });

      sock.on('error', (err) => {
        console.warn('[LAN Discovery] Error UDP:', err.message);
      });

      sock.on('message', (buf, rinfo) => {
        let packet;
        try {
          packet = JSON.parse(buf.toString('utf-8'));
        } catch {
          return;
        }
        if (!packet || packet.app !== 'RemotoDesk') return;
        const senderId = normalizeId(packet.id);
        if (!senderId || senderId === this.myId) return;

        if (packet.kind === 'announce') {
          this._upsertPeer({
            id: senderId,
            name: packet.name || 'Equipo LAN',
            ip: cleanRemoteIp(rinfo.address),
            port: Number(packet.port || BASE_HTTP_PORT)
          });
        } else if (packet.kind === 'discover') {
          this._sendAnnounceTo(rinfo.address, rinfo.port);
        }
      });

      sock.bind(DISCOVERY_PORT, () => {
        try {
          sock.setBroadcast(true);
        } catch {}
      });

      this.udpSocket = sock;
    } catch (err) {
      console.warn('[LAN Discovery] No se pudo iniciar UDP:', err.message);
    }
  }

  _sendUdpPacket(packet, address, port = DISCOVERY_PORT) {
    if (!this.udpSocket) return;
    try {
      const data = Buffer.from(JSON.stringify(packet), 'utf-8');
      this.udpSocket.send(data, 0, data.length, port, address, () => {});
    } catch {}
  }

  _sendAnnounceTo(address, port = DISCOVERY_PORT) {
    if (!this.myId) return;
    this._sendUdpPacket(
      {
        app: 'RemotoDesk',
        kind: 'announce',
        id: this.myId,
        name: this.myName,
        port: this.httpPort
      },
      address,
      port
    );
  }

  broadcastPresence() {
    if (!this.udpSocket || !this.myId) return;
    const targets = new Set(['255.255.255.255', '127.0.0.1']);
    for (const iface of getLocalIPv4Interfaces()) {
      if (iface.broadcast) targets.add(iface.broadcast);
    }
    for (const addr of targets) {
      this._sendAnnounceTo(addr, DISCOVERY_PORT);
    }
  }

  broadcastDiscover() {
    if (!this.udpSocket || !this.myId) return;
    const packet = {
      app: 'RemotoDesk',
      kind: 'discover',
      id: this.myId
    };
    const targets = new Set(['255.255.255.255', '127.0.0.1']);
    for (const iface of getLocalIPv4Interfaces()) {
      if (iface.broadcast) targets.add(iface.broadcast);
    }
    for (const addr of targets) {
      this._sendUdpPacket(packet, addr, DISCOVERY_PORT);
    }
  }

  hasPeer(targetId) {
    return this.peers.has(normalizeId(targetId));
  }

  /**
   * Resuelve una IP directa (ej: "192.168.1.50" o "192.168.1.50:18081")
   * consultando su /info y registrándolo como par LAN conocido.
   */
  async probeDirectAddress(rawAddress) {
    const trimmed = String(rawAddress || '').trim();
    const match = trimmed.match(/^([0-9a-zA-Z.\-]+)(?::(\d{2,5}))?$/);
    if (!match) {
      throw new Error('Dirección IP inválida. Usa formato 192.168.1.50 o 192.168.1.50:18080');
    }
    const host = match[1];
    const port = match[2] ? Number(match[2]) : BASE_HTTP_PORT;
    const info = await httpRequestJson(host, port, 'GET', '/info', null, 4000);
    if (!info || info.app !== 'RemotoDesk' || !info.id) {
      throw new Error('El equipo en esa dirección no tiene RemotoDesk activo.');
    }
    const cleanId = normalizeId(info.id);
    this._upsertPeer({
      id: cleanId,
      name: info.name || host,
      ip: host,
      port: Number(info.port || port),
      direct: true
    });
    return {
      id: cleanId,
      name: info.name || host,
      ip: host,
      port: Number(info.port || port)
    };
  }

  async sendToPeer(targetId, payload) {
    const cleanId = normalizeId(targetId);
    const peer = this.peers.get(cleanId);
    if (!peer) {
      return { sent: false, reason: 'not-found-on-lan' };
    }

    const envelope = {
      ...payload,
      fromId: this.myId,
      fromName: this.myName,
      fromPort: this.httpPort
    };

    try {
      await httpRequestJson(peer.ip, peer.port, 'POST', '/signal', envelope, 4500);
      peer.lastSeen = Date.now();
      return { sent: true, peer };
    } catch (err) {
      return { sent: false, reason: err.message };
    }
  }

  stop() {
    this.started = false;
    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = null;
    }
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    if (this.udpSocket) {
      try {
        this.udpSocket.close();
      } catch {}
      this.udpSocket = null;
    }
    if (this.httpServer) {
      try {
        this.httpServer.close();
      } catch {}
      this.httpServer = null;
    }
    this.peers.clear();
  }
}

module.exports = { LanSignaling, BASE_HTTP_PORT, DISCOVERY_PORT };
