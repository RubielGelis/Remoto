const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

// Mapa de id (9 dígitos sin espacios) -> { ws, id, name, connectedAt }
const clients = new Map();

function normalizeId(raw) {
  return String(raw || '').replace(/\D/g, '').slice(0, 9);
}

function generateUniqueId() {
  for (let i = 0; i < 100; i++) {
    const num = Math.floor(100000000 + Math.random() * 900000000).toString();
    if (!clients.has(num)) return num;
  }
  return Date.now().toString().slice(-9);
}

function safeSend(ws, payload) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        service: 'RemotoDesk Signaling Server',
        connectedPeers: clients.size,
        uptimeSeconds: Math.floor(process.uptime())
      })
    );
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('RemotoDesk Signaling Server activo.\n');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.peerId = null;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'register': {
        let id = normalizeId(msg.id);
        if (id.length !== 9) {
          id = generateUniqueId();
        }
        // Si ya existía una conexión previa con ese mismo ID, cerrarla
        const existing = clients.get(id);
        if (existing && existing.ws !== ws) {
          safeSend(existing.ws, {
            type: 'kicked',
            reason: 'Otra instancia se conectó con el mismo ID.'
          });
          try {
            existing.ws.close();
          } catch {}
        }

        ws.peerId = id;
        const name = String(msg.name || 'Equipo').slice(0, 60);
        clients.set(id, { ws, id, name, connectedAt: Date.now() });

        console.log(`[+] Equipo registrado: ${id} (${name}) desde ${req.socket.remoteAddress}`);
        safeSend(ws, { type: 'registered', id, name });
        break;
      }

      case 'connect-request': {
        if (!ws.peerId) {
          safeSend(ws, { type: 'connect-error', reason: 'No estás registrado en el servidor.' });
          return;
        }
        const targetId = normalizeId(msg.targetId);
        if (!targetId || targetId.length !== 9) {
          safeSend(ws, { type: 'connect-error', reason: 'El ID remoto debe tener 9 dígitos.' });
          return;
        }
        if (targetId === ws.peerId) {
          safeSend(ws, { type: 'connect-error', reason: 'No puedes conectarte a tu propio ID en la misma instancia.' });
          return;
        }

        const target = clients.get(targetId);
        if (!target) {
          safeSend(ws, {
            type: 'connect-error',
            targetId,
            reason: `El equipo ${targetId} no está en línea o no existe.`
          });
          return;
        }

        const caller = clients.get(ws.peerId);
        console.log(`[>] Solicitud de conexión: ${ws.peerId} -> ${targetId}`);
        safeSend(target.ws, {
          type: 'incoming-request',
          fromId: ws.peerId,
          fromName: caller ? caller.name : 'Equipo remoto',
          password: msg.password || ''
        });
        break;
      }

      case 'connect-response': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (!target) return;

        safeSend(target.ws, {
          type: 'connect-response',
          fromId: ws.peerId,
          accepted: Boolean(msg.accepted),
          permissions: msg.permissions || { control: true, files: true },
          reason: msg.reason || ''
        });
        break;
      }

      case 'signal': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (!target) {
          safeSend(ws, {
            type: 'peer-disconnected',
            peerId: targetId,
            reason: 'El equipo remoto se desconectó.'
          });
          return;
        }

        safeSend(target.ws, {
          type: 'signal',
          fromId: ws.peerId,
          data: msg.data
        });
        break;
      }

      case 'disconnect-session': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (target) {
          safeSend(target.ws, {
            type: 'session-ended',
            fromId: ws.peerId,
            reason: msg.reason || 'La sesión fue cerrada por el otro equipo.'
          });
        }
        break;
      }

      case 'call-request': {
        if (!ws.peerId) {
          safeSend(ws, { type: 'call-error', reason: 'No estás registrado en el servidor.' });
          return;
        }
        const targetId = normalizeId(msg.targetId);
        if (!targetId || targetId.length !== 9) {
          safeSend(ws, { type: 'call-error', reason: 'El ID remoto debe tener 9 dígitos.' });
          return;
        }
        if (targetId === ws.peerId) {
          safeSend(ws, { type: 'call-error', reason: 'No puedes llamarte a ti mismo en la misma instancia.' });
          return;
        }
        const target = clients.get(targetId);
        if (!target) {
          safeSend(ws, {
            type: 'call-error',
            targetId,
            reason: `El equipo ${targetId} no está en línea.`
          });
          return;
        }
        const caller = clients.get(ws.peerId);
        const mode = msg.mode === 'video' ? 'video' : 'audio';
        console.log(`[Call] Solicitud (${mode}): ${ws.peerId} -> ${targetId}`);
        safeSend(target.ws, {
          type: 'incoming-call',
          fromId: ws.peerId,
          fromName: caller ? caller.name : 'Equipo remoto',
          mode
        });
        break;
      }

      case 'call-response': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (!target) return;
        safeSend(target.ws, {
          type: 'call-response',
          fromId: ws.peerId,
          accepted: Boolean(msg.accepted),
          mode: msg.mode === 'video' ? 'video' : 'audio',
          reason: msg.reason || ''
        });
        break;
      }

      case 'call-signal': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (!target) {
          safeSend(ws, {
            type: 'call-ended',
            fromId: targetId,
            reason: 'El equipo remoto se desconectó.'
          });
          return;
        }
        safeSend(target.ws, {
          type: 'call-signal',
          fromId: ws.peerId,
          data: msg.data
        });
        break;
      }

      case 'call-end': {
        if (!ws.peerId) return;
        const targetId = normalizeId(msg.targetId);
        const target = clients.get(targetId);
        if (target) {
          safeSend(target.ws, {
            type: 'call-ended',
            fromId: ws.peerId,
            reason: msg.reason || 'La llamada ha finalizado.'
          });
        }
        break;
      }

      case 'ping': {
        safeSend(ws, { type: 'pong', ts: msg.ts });
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    if (ws.peerId && clients.get(ws.peerId)?.ws === ws) {
      clients.delete(ws.peerId);
      console.log(`[-] Equipo desconectado: ${ws.peerId}`);
    }
  });

  ws.on('error', (err) => {
    console.error('[!] Error WebSocket:', err.message);
  });
});

// Heartbeat para limpiar conexiones muertas
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) {
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, HOST, () => {
  console.log(`==============================================`);
  console.log(` RemotoDesk Signaling Server escuchando en:`);
  console.log(` ws://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(` Salud: http://localhost:${PORT}/health`);
  console.log(`==============================================`);
});
