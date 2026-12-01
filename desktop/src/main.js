const { app, BrowserWindow, ipcMain, desktopCapturer, screen, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { InputController } = require('./inputController');

// Permite lanzar una segunda instancia en el mismo PC para pruebas (npm run desktop:second)
if (process.argv.includes('--second')) {
  const secondDir = path.join(app.getPath('appData'), 'RemotoDesk-Second');
  app.setPath('userData', secondDir);
}

let mainWindow = null;
const inputController = new InputController();

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function generateId() {
  return String(Math.floor(100000000 + Math.random() * 900000000));
}

function loadConfig() {
  const cfgPath = getConfigPath();
  const defaults = {
    id: generateId(),
    name: os.hostname() || 'Mi Equipo',
    serverUrl: 'ws://localhost:8080',
    unattendedEnabled: false,
    unattendedPassword: '',
    recentPeers: [],
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  };

  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      return { ...defaults, ...parsed };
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

app.whenReady().then(() => {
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

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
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
  return updated;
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
