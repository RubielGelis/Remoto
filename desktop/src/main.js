const { app, BrowserWindow, ipcMain, desktopCapturer, screen, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const { InputController } = require('./inputController');
const { LanSignaling } = require('./lanSignaling');
const { getTailscaleStatus, connectTailscaleWithKey } = require('./tailscale');

// Permite lanzar una segunda instancia en el mismo PC para pruebas (npm run desktop:second)
if (process.argv.includes('--second')) {
  const secondDir = path.join(app.getPath('appData'), 'RemotoDesk-Second');
  app.setPath('userData', secondDir);
}

let mainWindow = null;
const inputController = new InputController();
const lanSignaling = new LanSignaling();

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function generateId() {
  return String(Math.floor(100000000 + Math.random() * 900000000));
}

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

function hasDeprecatedOpenRelay(servers) {
  if (!Array.isArray(servers)) return false;
  return servers.some(
    (s) =>
      s &&
      s.username === 'openrelayproject' &&
      s.credential === 'openrelayproject'
  );
}

function loadConfig() {
  const cfgPath = getConfigPath();
  const defaults = {
    id: generateId(),
    name: os.hostname() || 'Mi Equipo',
    connectionMode: 'auto', // 'auto' (LAN + Internet sin servidor) | 'lan' (solo red local) | 'server' (WebSocket propio)
    serverUrl: 'ws://localhost:8080',
    unattendedEnabled: false,
    unattendedPassword: '',
    recentPeers: [],
    turnApiUrl: '',
    customTurnUrl: '',
    customTurnUser: '',
    customTurnPass: '',
    iceServers: DEFAULT_ICE_SERVERS
  };

  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      const merged = { ...defaults, ...parsed };
      // Migrar configuraciones antiguas que tenían las credenciales públicas obsoletas de openrelayproject (401)
      if (!Array.isArray(merged.iceServers) || merged.iceServers.length === 0 || hasDeprecatedOpenRelay(merged.iceServers)) {
        merged.iceServers = DEFAULT_ICE_SERVERS;
        saveConfig(merged);
      }
      return merged;
    }
  } catch (err) {
    console.error('Error leyendo config.json:', err.message);
  }

  saveConfig(defaults);
  return defaults;
}

function saveConfig(config) {
  const cfgPath = getConfigPath();
  try {
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error guardando config.json:', err.message);
  }
}

function getRemotoDownloadsDir() {
  const dir = path.join(app.getPath('downloads'), 'RemotoDesk');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    title: process.argv.includes('--second') ? 'RemotoDesk (Instancia 2)' : 'RemotoDesk',
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Permitir acceso a cámara y micrófono para llamadas/videollamadas
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['media', 'audioCapture', 'videoCapture', 'fullscreen'];
    callback(allowed.includes(permission));
  });

  inputController.init();

  const primary = screen.getPrimaryDisplay();
  inputController.setDisplayBounds({
    ...primary.bounds,
    scaleFactor: primary.scaleFactor || 1
  });

  // Iniciar señalización P2P directa en LAN sin servidor externo
  const initialConfig = loadConfig();
  try {
    await lanSignaling.start({ id: initialConfig.id, name: initialConfig.name });
  } catch (err) {
    console.error('Error iniciando señalización LAN P2P:', err.message);
  }

  lanSignaling.on('message', (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lan:message', msg);
    }
  });

  lanSignaling.on('peers-updated', (peers) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lan:peers-updated', peers);
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  lanSignaling.stop();
  inputController.dispose();
  if (process.platform !== 'darwin') app.quit();
});

// ==================== IPC Handlers ====================

ipcMain.handle('config:get', () => {
  return loadConfig();
});

ipcMain.handle('config:save', (_event, partial) => {
  const current = loadConfig();
  const updated = { ...current, ...partial };
  saveConfig(updated);
  lanSignaling.updateIdentity({ id: updated.id, name: updated.name });
  return updated;
});

function fetchJsonUrl(rawUrl, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return reject(new Error('URL de API TURN inválida.'));
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return reject(new Error('La URL de API TURN debe usar http:// o https://'));
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf-8');
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('La API TURN no devolvió un JSON válido.'));
          }
        } else {
          reject(new Error(`La API TURN respondió HTTP ${res.statusCode}.`));
        }
      });
    });

    req.on('timeout', () => req.destroy(new Error('Tiempo de espera agotado al consultar la API TURN.')));
    req.on('error', (err) => reject(err));
  });
}

ipcMain.handle('turn:fetch-credentials', async (_event, apiUrl) => {
  const url = String(apiUrl || '').trim();
  if (!url) return { ok: false, iceServers: [], error: 'URL vacía' };
  try {
    const data = await fetchJsonUrl(url);
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.iceServers)
        ? data.iceServers
        : Array.isArray(data?.v?.iceServers)
          ? data.v.iceServers
          : [];
    const valid = list.filter((entry) => entry && entry.urls);
    if (!valid.length) {
      return { ok: false, iceServers: [], error: 'La respuesta no contiene servidores ICE/TURN válidos.' };
    }
    return { ok: true, iceServers: valid };
  } catch (err) {
    return { ok: false, iceServers: [], error: err.message };
  }
});

ipcMain.handle('lan:info', () => {
  return lanSignaling.getInfo();
});

ipcMain.handle('lan:peers', () => {
  return lanSignaling.getPeersList();
});

ipcMain.handle('lan:discover', () => {
  lanSignaling.broadcastPresence();
  lanSignaling.broadcastDiscover();
  return lanSignaling.getPeersList();
});

ipcMain.handle('lan:probe', async (_event, address) => {
  return lanSignaling.probeDirectAddress(address);
});

ipcMain.handle('lan:send', async (_event, { targetId, payload }) => {
  return lanSignaling.sendToPeer(targetId, payload);
});

ipcMain.handle('tailscale:status', async () => {
  return getTailscaleStatus();
});

ipcMain.handle('tailscale:connect', async (_event, authKey) => {
  const res = await connectTailscaleWithKey(authKey, app.getPath('exe'));
  const status = await getTailscaleStatus();
  return { ...res, status };
});

ipcMain.handle('screen:list', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 320, height: 180 }
  });
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();

  return sources.map((src, index) => {
    const matched =
      displays.find((d) => String(d.id) === String(src.display_id)) ||
      displays[index] ||
      primary;

    return {
      id: src.id,
      name: src.name || `Monitor ${index + 1}`,
      displayId: src.display_id,
      thumbnail: src.thumbnail.toDataURL(),
      bounds: {
        x: matched.bounds.x,
        y: matched.bounds.y,
        width: matched.bounds.width,
        height: matched.bounds.height,
        scaleFactor: matched.scaleFactor || 1
      }
    };
  });
});

ipcMain.on('input:set-bounds', (_event, bounds) => {
  inputController.setDisplayBounds(bounds);
});

ipcMain.on('input:event', (_event, evt) => {
  inputController.handleEvent(evt);
});

ipcMain.handle('file:save', async (_event, { name, bytes }) => {
  const safeName = path.basename(String(name || 'archivo.bin')).replace(/[<>:"/\\|?*]/g, '_');
  const dir = getRemotoDownloadsDir();
  let targetPath = path.join(dir, safeName);

  // Evitar sobrescribir archivos existentes
  if (fs.existsSync(targetPath)) {
    const ext = path.extname(safeName);
    const base = path.basename(safeName, ext);
    targetPath = path.join(dir, `${base}_${Date.now()}${ext}`);
  }

  const buffer = Buffer.from(bytes);
  fs.writeFileSync(targetPath, buffer);
  return { savedPath: targetPath, size: buffer.length };
});

ipcMain.handle('file:open-folder', async () => {
  const dir = getRemotoDownloadsDir();
  await shell.openPath(dir);
  return dir;
});

ipcMain.on('window:focus', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});
