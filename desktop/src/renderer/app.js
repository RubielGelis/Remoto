(() => {
  // ==================== Estado global ====================
  let config = null;
  let ws = null;
  let reconnectTimer = null;
  let mqttClient = null;
  let mqttStatus = 'offline';
  let lanInfo = { ips: [], port: 18080, started: false };
  let lanPeers = [];
  let tailscaleStatus = { installed: false, running: false, selfIp: '', peers: [] };
  let connectTimeoutTimer = null;

  // Sesión saliente (Controller)
  let viewerPeerId = null;
  let viewerPc = null;
  let viewerPendingCandidates = [];
  let viewerDisconnectTimer = null;
  let viewerStuckTimer = null;
  let viewerHasRelay = false;
  let inputChannel = null;
  let fileChannel = null;
  let lastMouseMoveTs = 0;

  // Sesión entrante (Host)
  let pendingRequest = null;
  let hostPeerId = null;
  let hostPc = null;
  let hostPendingCandidates = [];
  let hostDisconnectTimer = null;
  let hostStream = null;
  let hostPermissions = { control: true, files: true };
  let availableScreens = [];

  // Caché de credenciales TURN dinámicas (API)
  let cachedTurnApiUrl = '';
  let cachedTurnApiServers = [];
  let cachedTurnApiTs = 0;

  // Recepción de archivos (Host)
  let incomingFileMeta = null;
  let incomingFileChunks = [];
  let incomingFileReceivedBytes = 0;

  // Llamada / Videollamada (WebRTC independiente)
  let pendingCall = null;
  let callPeerId = null;
  let callMode = 'audio';
  let callPc = null;
  let callPendingCandidates = [];
  let callDisconnectTimer = null;
  let callLocalStream = null;
  let callRemoteStream = null;
  let callTimerInterval = null;
  let callStartTs = 0;
  let micMuted = false;
  let camOff = false;

  // ==================== Referencias DOM ====================
  const el = {
    serverStatus: document.getElementById('serverStatus'),
    serverStatusText: document.getElementById('serverStatusText'),
    btnOpenDownloads: document.getElementById('btnOpenDownloads'),
    btnSettings: document.getElementById('btnSettings'),

    dashboardView: document.getElementById('dashboardView'),
    hostActiveBanner: document.getElementById('hostActiveBanner'),
    hostBannerTitle: document.getElementById('hostBannerTitle'),
    hostBannerSub: document.getElementById('hostBannerSub'),
    hostScreenSelect: document.getElementById('hostScreenSelect'),
    btnHostVoiceCall: document.getElementById('btnHostVoiceCall'),
    btnHostVideoCall: document.getElementById('btnHostVideoCall'),
    btnStopHosting: document.getElementById('btnStopHosting'),

    myIdDisplay: document.getElementById('myIdDisplay'),
    btnCopyId: document.getElementById('btnCopyId'),
    myLanIpDisplay: document.getElementById('myLanIpDisplay'),
    btnCopyLanIp: document.getElementById('btnCopyLanIp'),
    tailscaleInfoBar: document.getElementById('tailscaleInfoBar'),
    myTailscaleIpDisplay: document.getElementById('myTailscaleIpDisplay'),
    btnCopyTailscaleIp: document.getElementById('btnCopyTailscaleIp'),
    chkUnattended: document.getElementById('chkUnattended'),
    unattendedPassRow: document.getElementById('unattendedPassRow'),
    txtUnattendedPass: document.getElementById('txtUnattendedPass'),
    btnSaveUnattended: document.getElementById('btnSaveUnattended'),

    connectForm: document.getElementById('connectForm'),
    txtRemoteId: document.getElementById('txtRemoteId'),
    txtRemotePass: document.getElementById('txtRemotePass'),
    btnConnect: document.getElementById('btnConnect'),
    btnDashVoiceCall: document.getElementById('btnDashVoiceCall'),
    btnDashVideoCall: document.getElementById('btnDashVideoCall'),
    connectingHint: document.getElementById('connectingHint'),
    btnRefreshLan: document.getElementById('btnRefreshLan'),
    lanPeersList: document.getElementById('lanPeersList'),
    recentList: document.getElementById('recentList'),

    viewerView: document.getElementById('viewerView'),
    viewerPeerLabel: document.getElementById('viewerPeerLabel'),
    viewerStats: document.getElementById('viewerStats'),
    chkControlEnabled: document.getElementById('chkControlEnabled'),
    fileInput: document.getElementById('fileInput'),
    btnViewerVoiceCall: document.getElementById('btnViewerVoiceCall'),
    btnViewerVideoCall: document.getElementById('btnViewerVideoCall'),
    btnSendFile: document.getElementById('btnSendFile'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    btnDisconnectViewer: document.getElementById('btnDisconnectViewer'),
    fileProgressBar: document.getElementById('fileProgressBar'),
    fileProgressFill: document.getElementById('fileProgressFill'),
    fileProgressText: document.getElementById('fileProgressText'),
    videoStage: document.getElementById('videoStage'),
    remoteVideo: document.getElementById('remoteVideo'),
    videoOverlay: document.getElementById('videoOverlay'),

    incomingModal: document.getElementById('incomingModal'),
    incomingFromName: document.getElementById('incomingFromName'),
    incomingFromId: document.getElementById('incomingFromId'),
    permControl: document.getElementById('permControl'),
    permFiles: document.getElementById('permFiles'),
    btnRejectIncoming: document.getElementById('btnRejectIncoming'),
    btnAcceptIncoming: document.getElementById('btnAcceptIncoming'),

    settingsModal: document.getElementById('settingsModal'),
    selConnectionMode: document.getElementById('selConnectionMode'),
    serverUrlField: document.getElementById('serverUrlField'),
    txtServerUrl: document.getElementById('txtServerUrl'),
    txtDeviceName: document.getElementById('txtDeviceName'),
    settingsTailscaleStatus: document.getElementById('settingsTailscaleStatus'),
    btnRefreshTailscaleSettings: document.getElementById('btnRefreshTailscaleSettings'),
    txtTailscaleAuthKey: document.getElementById('txtTailscaleAuthKey'),
    btnConnectTailscale: document.getElementById('btnConnectTailscale'),
    txtTurnApiUrl: document.getElementById('txtTurnApiUrl'),
    txtTurnUrl: document.getElementById('txtTurnUrl'),
    txtTurnUser: document.getElementById('txtTurnUser'),
    txtTurnPass: document.getElementById('txtTurnPass'),
    btnTestTurn: document.getElementById('btnTestTurn'),
    turnTestResult: document.getElementById('turnTestResult'),
    btnCloseSettings: document.getElementById('btnCloseSettings'),
    btnSaveSettings: document.getElementById('btnSaveSettings'),

    incomingCallModal: document.getElementById('incomingCallModal'),
    incomingCallTitle: document.getElementById('incomingCallTitle'),
    incomingCallName: document.getElementById('incomingCallName'),
    incomingCallId: document.getElementById('incomingCallId'),
    incomingCallMode: document.getElementById('incomingCallMode'),
    btnRejectCall: document.getElementById('btnRejectCall'),
    btnAcceptCallAudio: document.getElementById('btnAcceptCallAudio'),
    btnAcceptCallVideo: document.getElementById('btnAcceptCallVideo'),

    callWidget: document.getElementById('callWidget'),
    callPeerLabel: document.getElementById('callPeerLabel'),
    callTimer: document.getElementById('callTimer'),
    btnToggleCallMinimize: document.getElementById('btnToggleCallMinimize'),
    callRemoteVideo: document.getElementById('callRemoteVideo'),
    callRemoteAudio: document.getElementById('callRemoteAudio'),
    callAudioPlaceholder: document.getElementById('callAudioPlaceholder'),
    callStatusLabel: document.getElementById('callStatusLabel'),
    callLocalVideo: document.getElementById('callLocalVideo'),
    btnToggleMic: document.getElementById('btnToggleMic'),
    btnToggleCam: document.getElementById('btnToggleCam'),
    btnHangupCall: document.getElementById('btnHangupCall'),

    toastContainer: document.getElementById('toastContainer')
  };

  // ==================== Utilidades ====================
  function formatId(raw) {
    const clean = String(raw || '').replace(/\D/g, '').slice(0, 9);
    return clean.replace(/(\d{3})(?=\d)/g, '$1 ');
  }

  function normalizeId(raw) {
    return String(raw || '').replace(/\D/g, '').slice(0, 9);
  }

  function toast(message, type = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
    node.textContent = message;
    el.toastContainer.appendChild(node);
    setTimeout(() => node.remove(), 4000);
  }

  function setServerStatus(state, text) {
    el.serverStatus.className = `status-pill status-${state}`;
    el.serverStatusText.textContent = text;
  }

  function updateConnectionStatusPill() {
    const mode = (config && config.connectionMode) || 'auto';
    if (mode === 'server') {
      if (ws && ws.readyState === WebSocket.OPEN) {
        setServerStatus('online', 'Servidor: En línea');
      } else if (ws && ws.readyState === WebSocket.CONNECTING) {
        setServerStatus('connecting', 'Conectando servidor...');
      } else {
        setServerStatus('offline', 'Servidor desconectado');
      }
      return;
    }

    if (mode === 'lan') {
      if (lanInfo.started) {
        setServerStatus('online', 'LAN Directo (Sin servidor)');
      } else {
        setServerStatus('offline', 'LAN no disponible');
      }
      return;
    }

    // Modo 'auto': LAN directo + Tailscale Mesh + Internet P2P sin servidor propio
    const tsReady = Boolean(tailscaleStatus && tailscaleStatus.running && tailscaleStatus.selfIp);
    if (tsReady && lanInfo.started) {
      setServerStatus('online', 'P2P + Tailscale Listo');
    } else if (lanInfo.started && mqttStatus === 'online') {
      setServerStatus('online', 'P2P Listo (LAN + Internet)');
    } else if (lanInfo.started && mqttStatus === 'connecting') {
      setServerStatus('online', 'LAN Listo · Conectando P2P...');
    } else if (lanInfo.started) {
      setServerStatus('online', 'LAN Listo (Sin servidor)');
    } else if (mqttStatus === 'online') {
      setServerStatus('online', 'Internet P2P Listo');
    } else {
      setServerStatus('connecting', 'Iniciando P2P...');
    }
  }

  function toP2pEnvelope(payload) {
    const typeMap = {
      'connect-request': 'incoming-request',
      'disconnect-session': 'session-ended',
      'call-request': 'incoming-call',
      'call-end': 'call-ended'
    };
    return {
      ...payload,
      type: typeMap[payload.type] || payload.type,
      fromId: config.id,
      fromName: config.name
    };
  }

  async function sendWS(payload) {
    const mode = (config && config.connectionMode) || 'auto';

    // Modo servidor WebSocket propio (opcional)
    if (mode === 'server') {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return { ok: true, transport: 'server' };
      }
      return { ok: false, reason: 'No estás conectado al servidor WebSocket.' };
    }

    const targetId = normalizeId(payload.targetId);
    if (!targetId || targetId.length !== 9) {
      return { ok: false, reason: 'ID remoto inválido.' };
    }

    const p2pMsg = JSON.parse(JSON.stringify(toP2pEnvelope(payload)));

    // 1. Intentar envío directo por Red Local (LAN / VPN) — cero servidor, cero Internet
    try {
      const lanRes = await window.remotoAPI.lanSend(targetId, p2pMsg);
      if (lanRes && lanRes.sent) {
        return { ok: true, transport: 'lan' };
      }
    } catch (err) {
      console.warn('[LAN Send] Error:', err && err.message ? err.message : err);
    }

    // 2. En modo automático, si no está en LAN, usar señalización P2P por Internet sin servidor propio
    if (mode === 'auto') {
      if (mqttClient && mqttClient.isConnected()) {
        const sent = mqttClient.sendToPeer(targetId, p2pMsg);
        if (sent) {
          return { ok: true, transport: 'internet-p2p' };
        }
      }
      return {
        ok: false,
        reason:
          'Equipo no encontrado en red local y la señalización P2P por Internet aún no está lista. Si está en tu LAN, prueba ingresando su IP local.'
      };
    }

    return {
      ok: false,
      reason:
        'Equipo no encontrado en red local. Verifica que RemotoDesk esté abierto en el otro equipo o ingresa su IP directa (ej: 192.168.1.50).'
    };
  }

  function isDirectAddressInput(raw) {
    const s = String(raw || '').trim();
    return s.includes('.') || s.includes(':') || /^localhost$/i.test(s);
  }

  async function resolveTargetInput(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) {
      throw new Error('Ingresa un ID de 9 dígitos o una IP local.');
    }

    if (isDirectAddressInput(trimmed)) {
      const probed = await window.remotoAPI.lanProbeAddress(trimmed);
      if (probed.id === config.id) {
        throw new Error('No puedes conectarte a tu propia instancia.');
      }
      return { targetId: probed.id, label: `${probed.name} (${probed.ip})`, via: 'lan' };
    }

    const targetId = normalizeId(trimmed);
    if (targetId.length !== 9) {
      throw new Error('Ingresa un ID válido de 9 dígitos o una IP local (ej: 192.168.1.50).');
    }
    if (targetId === config.id) {
      throw new Error('No puedes conectarte a tu propio ID en la misma instancia.');
    }
    return { targetId, label: formatId(targetId), via: 'auto' };
  }

  function renderLanInfo() {
    if (!lanInfo || !lanInfo.started) {
      el.myLanIpDisplay.textContent = 'No disponible';
      return;
    }
    const primaryIp = lanInfo.ips && lanInfo.ips.length ? lanInfo.ips[0] : '127.0.0.1';
    const portSuffix = lanInfo.port && lanInfo.port !== 18080 ? `:${lanInfo.port}` : '';
    el.myLanIpDisplay.textContent = `${primaryIp}${portSuffix}`;
  }

  function renderTailscaleInfo() {
    if (el.settingsTailscaleStatus) {
      if (!tailscaleStatus || !tailscaleStatus.installed) {
        el.settingsTailscaleStatus.textContent = '⚠️ Tailscale no detectado en este equipo';
      } else if (tailscaleStatus.running && tailscaleStatus.selfIp) {
        const onlineCount = Array.isArray(tailscaleStatus.peers)
          ? tailscaleStatus.peers.filter((p) => p.online).length
          : 0;
        el.settingsTailscaleStatus.textContent = `✅ Activo · IP ${tailscaleStatus.selfIp} (${onlineCount} equipo${onlineCount === 1 ? '' : 's'} en línea)`;
      } else {
        el.settingsTailscaleStatus.textContent = '⚠️ Tailscale instalado, pero sin sesión iniciada';
      }
    }

    if (!el.tailscaleInfoBar) return;
    if (!tailscaleStatus || !tailscaleStatus.installed) {
      el.tailscaleInfoBar.classList.add('hidden');
      return;
    }
    el.tailscaleInfoBar.classList.remove('hidden');
    if (tailscaleStatus.running && tailscaleStatus.selfIp) {
      el.myTailscaleIpDisplay.textContent = tailscaleStatus.selfIp;
      el.btnCopyTailscaleIp.disabled = false;
    } else {
      el.myTailscaleIpDisplay.textContent = 'Instalado (sin sesión)';
      el.btnCopyTailscaleIp.disabled = true;
    }
  }

  async function refreshTailscaleStatus() {
    if (!window.remotoAPI || !window.remotoAPI.getTailscaleStatus) return;
    try {
      tailscaleStatus = await window.remotoAPI.getTailscaleStatus();
      renderTailscaleInfo();
      renderLanPeers(lanPeers);
      updateConnectionStatusPill();
    } catch {}
  }

  function renderLanPeers(peers) {
    lanPeers = Array.isArray(peers) ? peers : [];
    const tsPeers =
      tailscaleStatus && tailscaleStatus.running && Array.isArray(tailscaleStatus.peers)
        ? tailscaleStatus.peers.filter((p) => p.online)
        : [];

    if (!lanPeers.length && !tsPeers.length) {
      el.lanPeersList.innerHTML =
        '<div class="muted small">No se detectaron otros equipos en LAN ni en Tailscale. Pulsa 🔄 Buscar o escribe su IP directa.</div>';
      return;
    }
    el.lanPeersList.innerHTML = '';

    // 1. Equipos descubiertos en LAN
    lanPeers.forEach((peer) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lan-peer-item';
      const portText = peer.port && peer.port !== 18080 ? `:${peer.port}` : '';
      btn.innerHTML = `
        <div class="lan-peer-meta">
          <span class="lan-peer-name"></span>
          <span class="lan-peer-sub"></span>
        </div>
        <span class="lan-peer-tag">LAN</span>
      `;
      btn.querySelector('.lan-peer-name').textContent = peer.name || 'Equipo LAN';
      btn.querySelector('.lan-peer-sub').textContent = `${formatId(peer.id)} · ${peer.ip}${portText}`;
      btn.addEventListener('click', () => {
        el.txtRemoteId.value = formatId(peer.id);
        el.txtRemoteId.focus();
      });
      el.lanPeersList.appendChild(btn);
    });

    // 2. Equipos en línea en tu red Mesh Tailscale (conexión directa sin TURN)
    tsPeers.forEach((peer) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lan-peer-item';
      btn.innerHTML = `
        <div class="lan-peer-meta">
          <span class="lan-peer-name"></span>
          <span class="lan-peer-sub"></span>
        </div>
        <span class="lan-peer-tag">TAILSCALE</span>
      `;
      btn.querySelector('.lan-peer-name').textContent = peer.name || 'Equipo Tailscale';
      btn.querySelector('.lan-peer-sub').textContent = `${peer.ip}${peer.os ? ' · ' + peer.os : ''}`;
      btn.addEventListener('click', () => {
        el.txtRemoteId.value = peer.ip;
        el.txtRemoteId.focus();
      });
      el.lanPeersList.appendChild(btn);
    });
  }

  function renderRecentPeers() {
    const list = config.recentPeers || [];
    if (!list.length) {
      el.recentList.innerHTML = '<div class="muted small">Aún no hay conexiones recientes.</div>';
      return;
    }
    el.recentList.innerHTML = '';
    list.forEach((peerId) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-chip';
      btn.textContent = formatId(peerId);
      btn.addEventListener('click', () => {
        el.txtRemoteId.value = formatId(peerId);
        el.txtRemoteId.focus();
      });
      el.recentList.appendChild(btn);
    });
  }

  async function addRecentPeer(peerId) {
    const clean = normalizeId(peerId);
    if (!clean) return;
    const next = [clean, ...(config.recentPeers || []).filter((id) => id !== clean)].slice(0, 6);
    config = await window.remotoAPI.saveConfig({ recentPeers: next });
    renderRecentPeers();
  }

  // ==================== Señalización Unificada (Sin Servidor + Servidor Opcional) ====================
  async function handleSignalingMessage(msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'registered': {
        if (msg.id !== config.id) {
          config = await window.remotoAPI.saveConfig({ id: msg.id });
        }
        el.myIdDisplay.textContent = formatId(config.id);
        updateConnectionStatusPill();
        break;
      }

      case 'connect-error': {
        hideConnectingHint();
        toast(msg.reason || 'No se pudo conectar.', 'error');
        break;
      }

      case 'incoming-request': {
        handleIncomingRequest(msg);
        break;
      }

      case 'connect-response': {
        handleConnectResponse(msg);
        break;
      }

      case 'signal': {
        await handleSignal(msg.fromId, msg.data);
        break;
      }

      case 'session-ended':
      case 'peer-disconnected': {
        if (viewerPeerId && msg.fromId === viewerPeerId) {
          toast(msg.reason || 'Sesión remota finalizada.');
          closeViewerSession(false);
        }
        if (hostPeerId && msg.fromId === hostPeerId) {
          toast(msg.reason || 'El equipo controlador se desconectó.');
          closeHostSession(false);
        }
        break;
      }

      case 'call-error': {
        toast(msg.reason || 'No se pudo iniciar la llamada.', 'error');
        endCall(false);
        break;
      }

      case 'incoming-call': {
        handleIncomingCall(msg);
        break;
      }

      case 'call-response': {
        await handleCallResponse(msg);
        break;
      }

      case 'call-signal': {
        await handleCallSignal(msg.fromId, msg.data);
        break;
      }

      case 'call-ended': {
        if (callPeerId && msg.fromId === callPeerId) {
          toast(msg.reason || 'La llamada ha finalizado.');
          endCall(false);
        } else if (pendingCall && msg.fromId === pendingCall.fromId) {
          pendingCall = null;
          el.incomingCallModal.classList.add('hidden');
          toast('La llamada fue cancelada.');
        }
        break;
      }

      default:
        break;
    }
  }

  function stopCustomServerWS() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      } catch {}
      ws = null;
    }
  }

  function connectCustomServerWS() {
    stopCustomServerWS();
    setServerStatus('connecting', 'Conectando servidor...');
    try {
      ws = new WebSocket(config.serverUrl);
    } catch (err) {
      setServerStatus('offline', 'URL inválida');
      toast('URL del servidor inválida: ' + err.message, 'error');
      return;
    }

    ws.onopen = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'register', id: config.id, name: config.name }));
      }
      updateConnectionStatusPill();
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      await handleSignalingMessage(msg);
    };

    ws.onclose = () => {
      updateConnectionStatusPill();
      if (config.connectionMode === 'server') {
        reconnectTimer = setTimeout(connectCustomServerWS, 3500);
      }
    };

    ws.onerror = () => {
      updateConnectionStatusPill();
    };
  }

  function connectSignaling() {
    const mode = config.connectionMode || 'auto';

    // Detener transportes previos que no correspondan al modo actual
    if (mode !== 'server') {
      stopCustomServerWS();
    }
    if (mode !== 'auto' && mqttClient) {
      mqttClient.stop();
      mqttStatus = 'offline';
    }

    if (mode === 'server') {
      connectCustomServerWS();
      return;
    }

    if (mode === 'auto') {
      if (!mqttClient && window.MqttSignalingClient) {
        mqttClient = new window.MqttSignalingClient({
          onStatus: (st) => {
            mqttStatus = st;
            updateConnectionStatusPill();
          },
          onMessage: (msg) => {
            handleSignalingMessage(msg);
          }
        });
      }
      if (mqttClient) {
        mqttClient.start({ id: config.id, name: config.name });
      }
    }

    updateConnectionStatusPill();
  }

  // ==================== Lado HOST (Equipo Controlado) ====================
  function handleIncomingRequest(msg) {
    // Si ya estamos en sesión con otro equipo, rechazar
    if (hostPeerId) {
      sendWS({
        type: 'connect-response',
        targetId: msg.fromId,
        accepted: false,
        reason: 'El equipo remoto ya está en otra sesión activa.'
      });
      return;
    }

    // Acceso desatendido automático si la contraseña coincide
    if (
      config.unattendedEnabled &&
      config.unattendedPassword &&
      msg.password &&
      msg.password === config.unattendedPassword
    ) {
      toast(`Acceso desatendido concedido a ${formatId(msg.fromId)}`, 'success');
      acceptIncomingConnection(msg.fromId, msg.fromName, { control: true, files: true });
      return;
    }

    // Si envió contraseña incorrecta cuando el acceso desatendido está activo
    if (msg.password && (!config.unattendedEnabled || msg.password !== config.unattendedPassword)) {
      sendWS({
        type: 'connect-response',
        targetId: msg.fromId,
        accepted: false,
        reason: 'Contraseña de acceso desatendido incorrecta.'
      });
      return;
    }

    pendingRequest = msg;
    el.incomingFromName.textContent = msg.fromName || 'Equipo remoto';
    el.incomingFromId.textContent = formatId(msg.fromId);
    el.permControl.checked = true;
    el.permFiles.checked = true;
    el.incomingModal.classList.remove('hidden');
    window.remotoAPI.bringToFront();
  }

  async function captureScreenStream(screenObj) {
    window.remotoAPI.selectScreenBounds(screenObj.bounds);
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: screenObj.id,
          maxWidth: Math.min(screenObj.bounds.width * (screenObj.bounds.scaleFactor || 1), 1920),
          maxHeight: Math.min(screenObj.bounds.height * (screenObj.bounds.scaleFactor || 1), 1080),
          maxFrameRate: 30
        }
      }
    });
  }

  function isRelayCandidate(cand) {
    if (!cand) return false;
    if (cand.type === 'relay') return true;
    const str = typeof cand === 'string' ? cand : cand.candidate || '';
    return /\btyp\s+relay\b/i.test(str);
  }

  function hasConfiguredTurn(rtcConfig) {
    const list = (rtcConfig && rtcConfig.iceServers) || [];
    return list.some((s) => {
      const urls = Array.isArray(s?.urls) ? s.urls : [s?.urls];
      return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u.trim()));
    });
  }

  async function buildRtcConfig(overrideCfg = null, forceRefreshApi = false) {
    const cfg = overrideCfg || config || {};
    const servers = [];

    // 1. API TURN dinámica (ej. Metered.ca)
    const apiUrl = String(cfg.turnApiUrl || '').trim();
    if (apiUrl && window.remotoAPI && window.remotoAPI.fetchTurnCredentials) {
      const cacheFresh =
        !forceRefreshApi &&
        cachedTurnApiUrl === apiUrl &&
        cachedTurnApiServers.length > 0 &&
        Date.now() - cachedTurnApiTs < 5 * 60 * 1000;

      if (cacheFresh) {
        servers.push(...cachedTurnApiServers);
      } else {
        try {
          const res = await window.remotoAPI.fetchTurnCredentials(apiUrl);
          if (res && res.ok && Array.isArray(res.iceServers) && res.iceServers.length) {
            cachedTurnApiUrl = apiUrl;
            cachedTurnApiServers = res.iceServers;
            cachedTurnApiTs = Date.now();
            servers.push(...res.iceServers);
          } else if (res && res.error) {
            console.warn('[TURN API] Error:', res.error);
          }
        } catch (err) {
          console.warn('[TURN API] Fallo al obtener credenciales:', err && err.message ? err.message : err);
        }
      }
    }

    // 2. Servidor(es) TURN manuales (acepta una o varias URLs separadas por coma o salto de línea)
    const rawTurnUrls = String(cfg.customTurnUrl || '')
      .split(/[\n,]+/)
      .map((u) => u.trim())
      .filter(Boolean);

    if (rawTurnUrls.length > 0) {
      const entry = { urls: rawTurnUrls.length === 1 ? rawTurnUrls[0] : rawTurnUrls };
      if (cfg.customTurnUser) entry.username = cfg.customTurnUser;
      if (cfg.customTurnPass) entry.credential = cfg.customTurnPass;
      servers.push(entry);
    }

    // 3. Servidores STUN base (para conexión P2P directa cuando el NAT lo permite)
    const baseServers = Array.isArray(cfg.iceServers) ? cfg.iceServers : [];
    servers.push(...baseServers);

    return {
      iceServers: servers,
      iceCandidatePoolSize: 4
    };
  }

  async function acceptIncomingConnection(fromId, fromName, permissions) {
    try {
      availableScreens = await window.remotoAPI.getScreens();
      if (!availableScreens.length) {
        throw new Error('No se detectaron pantallas disponibles para compartir.');
      }

      // Poblar selector de monitores
      el.hostScreenSelect.innerHTML = '';
      availableScreens.forEach((s, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${s.name} (${s.bounds.width}x${s.bounds.height})`;
        el.hostScreenSelect.appendChild(opt);
      });

      hostStream = await captureScreenStream(availableScreens[0]);
      hostPeerId = fromId;
      hostPermissions = permissions;

      const rtcConfig = await buildRtcConfig();
      hostPc = new RTCPeerConnection(rtcConfig);
      hostPendingCandidates = [];
      if (hostDisconnectTimer) {
        clearTimeout(hostDisconnectTimer);
        hostDisconnectTimer = null;
      }
      hostStream.getTracks().forEach((track) => hostPc.addTrack(track, hostStream));

      hostPc.onicecandidate = (e) => {
        if (e.candidate && hostPeerId) {
          sendWS({
            type: 'signal',
            targetId: hostPeerId,
            data: { kind: 'ice-candidate', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }
          });
        }
      };

      hostPc.onconnectionstatechange = () => {
        if (!hostPc) return;
        const st = hostPc.connectionState;
        if (st === 'connected') {
          if (hostDisconnectTimer) {
            clearTimeout(hostDisconnectTimer);
            hostDisconnectTimer = null;
          }
        } else if (st === 'disconnected') {
          if (!hostDisconnectTimer) {
            hostDisconnectTimer = setTimeout(() => {
              hostDisconnectTimer = null;
              if (hostPc && hostPc.connectionState === 'disconnected') {
                closeHostSession(false);
              }
            }, 8000);
          }
        } else if (st === 'failed' || st === 'closed') {
          closeHostSession(false);
        }
      };

      hostPc.ondatachannel = (event) => {
        const ch = event.channel;
        if (ch.label === 'input') {
          ch.onmessage = (e) => {
            if (!hostPermissions.control) return;
            try {
              const evt = JSON.parse(e.data);
              window.remotoAPI.sendInputEvent(evt);
            } catch {}
          };
        } else if (ch.label === 'files') {
          ch.binaryType = 'arraybuffer';
          ch.onmessage = async (e) => {
            if (!hostPermissions.files) return;
            await handleIncomingFileMessage(e.data, ch);
          };
        }
      };

      el.hostBannerTitle.textContent = `Sesión activa con ${fromName || 'Equipo'} (${formatId(fromId)})`;
      el.hostBannerSub.textContent = `Control: ${permissions.control ? 'Sí' : 'Solo ver'} · Archivos: ${permissions.files ? 'Sí' : 'No'}`;
      el.hostActiveBanner.classList.remove('hidden');

      sendWS({
        type: 'connect-response',
        targetId: fromId,
        accepted: true,
        permissions
      });
    } catch (err) {
      toast('Error iniciando captura de pantalla: ' + err.message, 'error');
      sendWS({
        type: 'connect-response',
        targetId: fromId,
        accepted: false,
        reason: 'El equipo remoto no pudo iniciar la captura de pantalla.'
      });
      closeHostSession(false);
    }
  }

  async function handleIncomingFileMessage(data, channel) {
    if (typeof data === 'string') {
      const msg = JSON.parse(data);
      if (msg.type === 'file-start') {
        incomingFileMeta = { name: msg.name, size: msg.size };
        incomingFileChunks = [];
        incomingFileReceivedBytes = 0;
        toast(`Recibiendo archivo: ${msg.name}...`);
      } else if (msg.type === 'file-end' && incomingFileMeta) {
        const total = new Uint8Array(incomingFileReceivedBytes);
        let offset = 0;
        for (const chunk of incomingFileChunks) {
          total.set(chunk, offset);
          offset += chunk.byteLength;
        }
        const res = await window.remotoAPI.saveReceivedFile({
          name: incomingFileMeta.name,
          bytes: Array.from(total)
        });
        toast(`Archivo guardado en Descargas/RemotoDesk: ${incomingFileMeta.name}`, 'success');
        if (channel.readyState === 'open') {
          channel.send(JSON.stringify({ type: 'file-saved', name: incomingFileMeta.name, path: res.savedPath }));
        }
        incomingFileMeta = null;
        incomingFileChunks = [];
        incomingFileReceivedBytes = 0;
      }
    } else if (data instanceof ArrayBuffer && incomingFileMeta) {
      const u8 = new Uint8Array(data);
      incomingFileChunks.push(u8);
      incomingFileReceivedBytes += u8.byteLength;
    }
  }

  function closeHostSession(notifyPeer = true) {
    if (hostDisconnectTimer) {
      clearTimeout(hostDisconnectTimer);
      hostDisconnectTimer = null;
    }
    if (notifyPeer && hostPeerId) {
      sendWS({
        type: 'disconnect-session',
        targetId: hostPeerId,
        reason: 'El equipo remoto finalizó la sesión.'
      });
    }
    if (hostStream) {
      hostStream.getTracks().forEach((t) => t.stop());
      hostStream = null;
    }
    if (hostPc) {
      try { hostPc.close(); } catch {}
      hostPc = null;
    }
    hostPeerId = null;
    incomingFileMeta = null;
    incomingFileChunks = [];
    el.hostActiveBanner.classList.add('hidden');
  }

  // ==================== Lado CONTROLLER (Quien Controla) ====================
  function showConnectingHint(text) {
    el.connectingHint.textContent = text;
    el.connectingHint.classList.remove('hidden');
    el.btnConnect.disabled = true;
  }

  function hideConnectingHint() {
    if (connectTimeoutTimer) {
      clearTimeout(connectTimeoutTimer);
      connectTimeoutTimer = null;
    }
    el.connectingHint.classList.add('hidden');
    el.btnConnect.disabled = false;
  }

  async function handleConnectResponse(msg) {
    hideConnectingHint();
    if (!msg.accepted) {
      toast(msg.reason || 'El equipo remoto rechazó la conexión.', 'error');
      return;
    }

    viewerPeerId = msg.fromId;
    await addRecentPeer(viewerPeerId);
    openViewerUI(viewerPeerId);
    await startViewerWebRTC(viewerPeerId);
  }

  function openViewerUI(peerId) {
    el.viewerPeerLabel.textContent = `Conectado a ${formatId(peerId)}`;
    el.videoOverlay.textContent = 'Estableciendo video WebRTC...';
    el.videoOverlay.classList.remove('hidden');
    el.dashboardView.classList.add('hidden');
    el.viewerView.classList.remove('hidden');
    el.videoStage.focus();
  }

  async function startViewerWebRTC(targetId) {
    const rtcConfig = await buildRtcConfig();
    const turnConfigured = hasConfiguredTurn(rtcConfig);
    viewerHasRelay = false;
    if (viewerDisconnectTimer) {
      clearTimeout(viewerDisconnectTimer);
      viewerDisconnectTimer = null;
    }
    if (viewerStuckTimer) {
      clearTimeout(viewerStuckTimer);
      viewerStuckTimer = null;
    }

    viewerPc = new RTCPeerConnection(rtcConfig);
    viewerPendingCandidates = [];

    // Recibir video remoto (sin enviar cámara/micrófono local)
    viewerPc.addTransceiver('video', { direction: 'recvonly' });

    inputChannel = viewerPc.createDataChannel('input', { ordered: true });
    fileChannel = viewerPc.createDataChannel('files', { ordered: true });
    fileChannel.binaryType = 'arraybuffer';

    fileChannel.onmessage = (e) => {
      if (typeof e.data === 'string') {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'file-saved') {
            toast(`Archivo recibido por el equipo remoto: ${msg.name}`, 'success');
          }
        } catch {}
      }
    };

    viewerPc.ontrack = (event) => {
      const stream = (event.streams && event.streams[0]) || new MediaStream([event.track]);
      el.remoteVideo.srcObject = stream;
      el.videoOverlay.textContent = 'Conectando flujo de video (esperando frames)...';
      const hideOnFrame = () => {
        if (viewerStuckTimer) {
          clearTimeout(viewerStuckTimer);
          viewerStuckTimer = null;
        }
        el.videoOverlay.classList.add('hidden');
        el.videoStage.focus();
      };
      el.remoteVideo.onloadeddata = hideOnFrame;
      el.remoteVideo.onplaying = hideOnFrame;
      el.remoteVideo.play().catch(() => {});
    };

    viewerPc.onicecandidate = (e) => {
      if (e.candidate && viewerPeerId) {
        if (isRelayCandidate(e.candidate)) {
          viewerHasRelay = true;
        }
        sendWS({
          type: 'signal',
          targetId: viewerPeerId,
          data: { kind: 'ice-candidate', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }
        });
      }
    };

    viewerPc.oniceconnectionstatechange = () => {
      if (!viewerPc) return;
      const iceState = viewerPc.iceConnectionState;
      el.viewerStats.textContent = `WebRTC: ${iceState}`;
      if (iceState === 'checking') {
        el.videoOverlay.textContent = 'Negociando conexión directa / relay TURN...';
        if (!viewerStuckTimer) {
          viewerStuckTimer = setTimeout(() => {
            viewerStuckTimer = null;
            if (viewerPc && !['connected', 'completed'].includes(viewerPc.iceConnectionState)) {
              if (!viewerHasRelay) {
                el.videoOverlay.textContent = turnConfigured
                  ? 'No se obtuvo ruta TURN relay (verifica credenciales/firewall en ⚙️ Ajustes).'
                  : 'No se pudo conectar entre redes distintas. Conéctate usando la IP Tailscale (100.x.y.z) del equipo remoto.';
              } else {
                el.videoOverlay.textContent =
                  'La negociación WebRTC está tardando más de lo normal. Verifica Tailscale o el firewall e intenta reconectar.';
              }
              el.videoOverlay.classList.remove('hidden');
            }
          }, 12000);
        }
      } else if (iceState === 'connected' || iceState === 'completed') {
        if (viewerStuckTimer) {
          clearTimeout(viewerStuckTimer);
          viewerStuckTimer = null;
        }
      } else if (iceState === 'failed') {
        if (viewerStuckTimer) {
          clearTimeout(viewerStuckTimer);
          viewerStuckTimer = null;
        }
        el.videoOverlay.textContent = viewerHasRelay
          ? 'Error NAT/Firewall: el relay TURN no pudo completar la conexión.'
          : 'Error NAT/Firewall entre redes distintas: asegúrate de que Tailscale esté activo y conéctate usando la IP Tailscale (100.x.y.z).';
        el.videoOverlay.classList.remove('hidden');
      }
    };

    viewerPc.onconnectionstatechange = () => {
      if (!viewerPc) return;
      const st = viewerPc.connectionState;
      el.viewerStats.textContent = `WebRTC: ${st}`;
      if (st === 'connected') {
        if (viewerDisconnectTimer) {
          clearTimeout(viewerDisconnectTimer);
          viewerDisconnectTimer = null;
        }
      } else if (st === 'disconnected') {
        el.videoOverlay.textContent = 'Conexión inestable, intentando recuperar...';
        el.videoOverlay.classList.remove('hidden');
        if (!viewerDisconnectTimer) {
          viewerDisconnectTimer = setTimeout(() => {
            viewerDisconnectTimer = null;
            if (viewerPc && viewerPc.connectionState === 'disconnected') {
              toast('Se perdió la conexión WebRTC.', 'error');
              closeViewerSession(false);
            }
          }, 8000);
        }
      } else if (st === 'failed' || st === 'closed') {
        toast(
          viewerHasRelay
            ? 'No se pudo establecer la conexión WebRTC.'
            : 'No se pudo conectar entre redes distintas. Configura un servidor TURN en ⚙️ Ajustes.',
          'error'
        );
        closeViewerSession(false);
      }
    };

    const offer = await viewerPc.createOffer();
    await viewerPc.setLocalDescription(offer);

    sendWS({
      type: 'signal',
      targetId,
      data: {
        kind: 'offer',
        sdp: viewerPc.localDescription.toJSON ? viewerPc.localDescription.toJSON() : viewerPc.localDescription
      }
    });
  }

  async function flushPendingCandidates(pc, queue) {
    while (queue.length > 0) {
      const cand = queue.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {}
    }
  }

  async function handleSignal(fromId, data) {
    if (!data || !data.kind) return;

    if (data.kind === 'offer' && hostPc && fromId === hostPeerId) {
      await hostPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushPendingCandidates(hostPc, hostPendingCandidates);
      const answer = await hostPc.createAnswer();
      await hostPc.setLocalDescription(answer);
      sendWS({
        type: 'signal',
        targetId: fromId,
        data: {
          kind: 'answer',
          sdp: hostPc.localDescription.toJSON ? hostPc.localDescription.toJSON() : hostPc.localDescription
        }
      });
    } else if (data.kind === 'answer' && viewerPc && fromId === viewerPeerId) {
      await viewerPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushPendingCandidates(viewerPc, viewerPendingCandidates);
    } else if (data.kind === 'ice-candidate' && data.candidate) {
      if (fromId === hostPeerId && hostPc) {
        if (hostPc.remoteDescription && hostPc.remoteDescription.type) {
          try {
            await hostPc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch {}
        } else {
          hostPendingCandidates.push(data.candidate);
        }
      } else if (fromId === viewerPeerId && viewerPc) {
        if (isRelayCandidate(data.candidate)) {
          viewerHasRelay = true;
        }
        if (viewerPc.remoteDescription && viewerPc.remoteDescription.type) {
          try {
            await viewerPc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch {}
        } else {
          viewerPendingCandidates.push(data.candidate);
        }
      }
    }
  }

  function closeViewerSession(notifyPeer = true) {
    if (viewerDisconnectTimer) {
      clearTimeout(viewerDisconnectTimer);
      viewerDisconnectTimer = null;
    }
    if (viewerStuckTimer) {
      clearTimeout(viewerStuckTimer);
      viewerStuckTimer = null;
    }
    viewerHasRelay = false;
    if (notifyPeer && viewerPeerId) {
      sendWS({
        type: 'disconnect-session',
        targetId: viewerPeerId,
        reason: 'El controlador cerró la sesión.'
      });
    }
    if (inputChannel) {
      try { inputChannel.close(); } catch {}
      inputChannel = null;
    }
    if (fileChannel) {
      try { fileChannel.close(); } catch {}
      fileChannel = null;
    }
    if (viewerPc) {
      try { viewerPc.close(); } catch {}
      viewerPc = null;
    }
    viewerPeerId = null;
    el.remoteVideo.srcObject = null;
    el.fileProgressBar.classList.add('hidden');
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    el.viewerView.classList.add('hidden');
    el.dashboardView.classList.remove('hidden');
  }

  // ==================== Mapeo de Mouse y Teclado en Visor ====================
  function getNormalizedVideoCoords(mouseEvent) {
    const video = el.remoteVideo;
    const rect = video.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || !rect.width || !rect.height) return null;

    // Calcular área real renderizada con object-fit: contain
    const videoRatio = vw / vh;
    const rectRatio = rect.width / rect.height;
    let renderW, renderH, offsetX, offsetY;

    if (videoRatio > rectRatio) {
      renderW = rect.width;
      renderH = rect.width / videoRatio;
      offsetX = 0;
      offsetY = (rect.height - renderH) / 2;
    } else {
      renderH = rect.height;
      renderW = rect.height * videoRatio;
      offsetX = (rect.width - renderW) / 2;
      offsetY = 0;
    }

    const relX = (mouseEvent.clientX - rect.left - offsetX) / renderW;
    const relY = (mouseEvent.clientY - rect.top - offsetY) / renderH;

    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
    return { nx: relX, ny: relY };
  }

  function sendInput(evt) {
    if (!el.chkControlEnabled.checked) return;
    if (!inputChannel || inputChannel.readyState !== 'open') return;
    inputChannel.send(JSON.stringify(evt));
  }

  el.remoteVideo.addEventListener('mousemove', (e) => {
    const now = performance.now();
    if (now - lastMouseMoveTs < 16) return; // ~60 Hz máx
    lastMouseMoveTs = now;
    const coords = getNormalizedVideoCoords(e);
    if (!coords) return;
    sendInput({ kind: 'mousemove', nx: coords.nx, ny: coords.ny });
  });

  el.remoteVideo.addEventListener('mousedown', (e) => {
    e.preventDefault();
    el.videoStage.focus();
    const coords = getNormalizedVideoCoords(e);
    if (!coords) return;
    sendInput({ kind: 'mousedown', button: e.button, nx: coords.nx, ny: coords.ny });
  });

  el.remoteVideo.addEventListener('mouseup', (e) => {
    e.preventDefault();
    const coords = getNormalizedVideoCoords(e);
    if (!coords) return;
    sendInput({ kind: 'mouseup', button: e.button, nx: coords.nx, ny: coords.ny });
  });

  el.remoteVideo.addEventListener('contextmenu', (e) => e.preventDefault());

  el.remoteVideo.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      sendInput({ kind: 'wheel', deltaY: e.deltaY });
    },
    { passive: false }
  );

  el.videoStage.addEventListener('keydown', (e) => {
    if (el.viewerView.classList.contains('hidden')) return;
    e.preventDefault();
    sendInput({
      kind: 'keydown',
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey
    });
  });

  el.videoStage.addEventListener('keyup', (e) => {
    if (el.viewerView.classList.contains('hidden')) return;
    e.preventDefault();
    sendInput({
      kind: 'keyup',
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey
    });
  });

  // ==================== Transferencia de archivos P2P ====================
  async function sendFileToRemote(file) {
    if (!fileChannel || fileChannel.readyState !== 'open') {
      toast('El canal de archivos no está disponible.', 'error');
      return;
    }

    const CHUNK_SIZE = 16 * 1024;
    el.fileProgressBar.classList.remove('hidden');
    el.fileProgressFill.style.width = '0%';
    el.fileProgressText.textContent = `Enviando ${file.name} (0%)`;

    fileChannel.send(JSON.stringify({ type: 'file-start', name: file.name, size: file.size }));

    const buffer = await file.arrayBuffer();
    let offset = 0;

    while (offset < buffer.byteLength) {
      // Backpressure simple para evitar saturar el buffer WebRTC
      while (fileChannel.bufferedAmount > 4 * 1024 * 1024) {
        await new Promise((r) => setTimeout(r, 20));
      }
      const slice = buffer.slice(offset, offset + CHUNK_SIZE);
      fileChannel.send(slice);
      offset += slice.byteLength;

      const pct = Math.min(100, Math.round((offset / buffer.byteLength) * 100));
      el.fileProgressFill.style.width = `${pct}%`;
      el.fileProgressText.textContent = `Enviando ${file.name} (${pct}%)`;
    }

    fileChannel.send(JSON.stringify({ type: 'file-end', name: file.name }));
    setTimeout(() => el.fileProgressBar.classList.add('hidden'), 1200);
  }

  // ==================== Llamadas y Videollamadas WebRTC ====================
  async function acquireCallMedia(mode) {
    const wantVideo = mode === 'video';
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: wantVideo
          ? { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
          : false
      });
    } catch (err) {
      if (wantVideo) {
        toast('No se detectó cámara disponible; continuando solo con audio.', 'info');
        return navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false
        });
      }
      throw err;
    }
  }

  function formatDuration(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function startCallTimer() {
    if (callTimerInterval) clearInterval(callTimerInterval);
    callStartTs = Date.now();
    el.callTimer.textContent = '00:00';
    callTimerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - callStartTs) / 1000);
      el.callTimer.textContent = formatDuration(elapsed);
    }, 1000);
  }

  function updateCallMediaUI() {
    const hasLocalVideo =
      callLocalStream && callLocalStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);
    el.callLocalVideo.classList.toggle('hidden', !hasLocalVideo);

    const hasRemoteVideo =
      callRemoteStream && callRemoteStream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
    el.callAudioPlaceholder.classList.toggle('hidden', hasRemoteVideo);

    el.btnToggleMic.classList.toggle('btn-muted', micMuted);
    el.btnToggleMic.textContent = micMuted ? '🔇 Silenc.' : '🎤 Mic';

    el.btnToggleCam.classList.toggle('btn-muted', camOff || !hasLocalVideo);
    el.btnToggleCam.textContent = hasLocalVideo ? '📹 Cam' : '📷 Off';
  }

  function openCallWidget(peerId, statusText) {
    el.callPeerLabel.textContent = `Llamada · ${formatId(peerId)}`;
    el.callTimer.textContent = statusText || 'Llamando...';
    el.callStatusLabel.textContent = statusText || 'Conectando audio/video...';
    el.callWidget.classList.remove('hidden', 'minimized');
    el.btnToggleCallMinimize.textContent = '▾';
    updateCallMediaUI();
  }

  async function createCallPeerConnection(targetId) {
    const rtcConfig = await buildRtcConfig();
    if (callDisconnectTimer) {
      clearTimeout(callDisconnectTimer);
      callDisconnectTimer = null;
    }
    callPc = new RTCPeerConnection(rtcConfig);
    callPendingCandidates = [];
    callRemoteStream = new MediaStream();
    el.callRemoteVideo.srcObject = callRemoteStream;
    el.callRemoteAudio.srcObject = callRemoteStream;

    if (callLocalStream) {
      callLocalStream.getTracks().forEach((track) => callPc.addTrack(track, callLocalStream));
    }

    callPc.ontrack = (event) => {
      const track = event.track;
      if (!callRemoteStream.getTracks().some((t) => t.id === track.id)) {
        callRemoteStream.addTrack(track);
      }
      track.onmute = updateCallMediaUI;
      track.onunmute = updateCallMediaUI;
      track.onended = updateCallMediaUI;
      updateCallMediaUI();
    };

    callPc.onicecandidate = (e) => {
      if (e.candidate && callPeerId) {
        sendWS({
          type: 'call-signal',
          targetId,
          data: { kind: 'ice-candidate', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }
        });
      }
    };

    callPc.onconnectionstatechange = () => {
      if (!callPc) return;
      const st = callPc.connectionState;
      if (st === 'connected') {
        if (callDisconnectTimer) {
          clearTimeout(callDisconnectTimer);
          callDisconnectTimer = null;
        }
        el.callStatusLabel.textContent = 'Llamada de voz activa';
        startCallTimer();
      } else if (st === 'disconnected') {
        el.callStatusLabel.textContent = 'Reconectando llamada...';
        if (!callDisconnectTimer) {
          callDisconnectTimer = setTimeout(() => {
            callDisconnectTimer = null;
            if (callPc && callPc.connectionState === 'disconnected') {
              toast('La llamada se desconectó.');
              endCall(false);
            }
          }, 8000);
        }
      } else if (st === 'failed' || st === 'closed') {
        toast('La llamada se desconectó.');
        endCall(false);
      }
    };
  }

  async function startOutgoingCall(rawTargetId, mode) {
    if (callPeerId) {
      toast('Ya tienes una llamada en curso.', 'error');
      return;
    }

    let resolved;
    try {
      resolved = await resolveTargetInput(rawTargetId);
    } catch (err) {
      toast(err.message, 'error');
      return;
    }

    const targetId = resolved.targetId;
    try {
      callMode = mode;
      callPeerId = targetId;
      micMuted = false;
      camOff = mode !== 'video';
      callLocalStream = await acquireCallMedia(mode);
      el.callLocalVideo.srcObject = callLocalStream;
      openCallWidget(targetId, 'Llamando...');

      const res = await sendWS({ type: 'call-request', targetId, mode });
      if (!res || !res.ok) {
        toast((res && res.reason) || 'No se pudo contactar al equipo remoto.', 'error');
        endCall(false);
      }
    } catch (err) {
      toast('No se pudo acceder al micrófono/cámara: ' + err.message, 'error');
      endCall(false);
    }
  }

  function handleIncomingCall(msg) {
    if (callPeerId || pendingCall) {
      sendWS({
        type: 'call-response',
        targetId: msg.fromId,
        accepted: false,
        reason: 'El equipo está ocupado en otra llamada.'
      });
      return;
    }

    pendingCall = msg;
    const isVideo = msg.mode === 'video';
    el.incomingCallTitle.textContent = isVideo ? '📹 Videollamada entrante' : '📞 Llamada de voz entrante';
    el.incomingCallName.textContent = msg.fromName || 'Equipo remoto';
    el.incomingCallId.textContent = formatId(msg.fromId);
    el.incomingCallMode.textContent = isVideo ? 'videollamada' : 'solo voz';
    el.incomingCallModal.classList.remove('hidden');
    window.remotoAPI.bringToFront();
  }

  async function acceptIncomingCall(answerMode) {
    if (!pendingCall) return;
    const req = pendingCall;
    pendingCall = null;
    el.incomingCallModal.classList.add('hidden');

    try {
      callPeerId = req.fromId;
      callMode = answerMode;
      micMuted = false;
      camOff = answerMode !== 'video';
      callLocalStream = await acquireCallMedia(answerMode);
      el.callLocalVideo.srcObject = callLocalStream;

      await createCallPeerConnection(req.fromId);
      openCallWidget(req.fromId, 'Conectando...');

      sendWS({
        type: 'call-response',
        targetId: req.fromId,
        accepted: true,
        mode: answerMode
      });
    } catch (err) {
      toast('No se pudo acceder al micrófono/cámara: ' + err.message, 'error');
      sendWS({
        type: 'call-response',
        targetId: req.fromId,
        accepted: false,
        reason: 'El equipo remoto no pudo activar su micrófono/cámara.'
      });
      endCall(false);
    }
  }

  async function handleCallResponse(msg) {
    if (!callPeerId || msg.fromId !== callPeerId) return;
    if (!msg.accepted) {
      toast(msg.reason || 'Llamada rechazada.', 'error');
      endCall(false);
      return;
    }

    el.callTimer.textContent = 'Conectando...';
    await createCallPeerConnection(callPeerId);
    const offer = await callPc.createOffer();
    await callPc.setLocalDescription(offer);
    sendWS({
      type: 'call-signal',
      targetId: callPeerId,
      data: { kind: 'offer', sdp: callPc.localDescription }
    });
  }

  async function handleCallSignal(fromId, data) {
    if (!data || !data.kind || !callPc || fromId !== callPeerId) return;

    if (data.kind === 'offer') {
      await callPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushPendingCandidates(callPc, callPendingCandidates);
      const answer = await callPc.createAnswer();
      await callPc.setLocalDescription(answer);
      sendWS({
        type: 'call-signal',
        targetId: fromId,
        data: { kind: 'answer', sdp: callPc.localDescription.toJSON ? callPc.localDescription.toJSON() : callPc.localDescription }
      });
    } else if (data.kind === 'answer') {
      await callPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushPendingCandidates(callPc, callPendingCandidates);
    } else if (data.kind === 'ice-candidate' && data.candidate) {
      if (callPc.remoteDescription && callPc.remoteDescription.type) {
        try {
          await callPc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {}
      } else {
        callPendingCandidates.push(data.candidate);
      }
    }
  }

  function toggleMic() {
    if (!callLocalStream) return;
    micMuted = !micMuted;
    callLocalStream.getAudioTracks().forEach((t) => {
      t.enabled = !micMuted;
    });
    updateCallMediaUI();
  }

  async function toggleCam() {
    if (!callLocalStream || !callPc) return;
    const videoTracks = callLocalStream.getVideoTracks();
    if (videoTracks.length > 0) {
      camOff = !camOff;
      videoTracks.forEach((t) => {
        t.enabled = !camOff;
      });
      updateCallMediaUI();
      return;
    }

    // Si inició como llamada de voz, activar cámara y renegociar SDP
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
      });
      const vTrack = camStream.getVideoTracks()[0];
      callLocalStream.addTrack(vTrack);
      el.callLocalVideo.srcObject = callLocalStream;
      callPc.addTrack(vTrack, callLocalStream);
      camOff = false;

      const offer = await callPc.createOffer();
      await callPc.setLocalDescription(offer);
      sendWS({
        type: 'call-signal',
        targetId: callPeerId,
        data: { kind: 'offer', sdp: callPc.localDescription }
      });
      updateCallMediaUI();
    } catch (err) {
      toast('No se pudo encender la cámara: ' + err.message, 'error');
    }
  }

  function endCall(notifyPeer = true) {
    if (callDisconnectTimer) {
      clearTimeout(callDisconnectTimer);
      callDisconnectTimer = null;
    }
    if (notifyPeer && callPeerId) {
      sendWS({
        type: 'call-end',
        targetId: callPeerId,
        reason: 'El otro equipo colgó la llamada.'
      });
    }
    if (callTimerInterval) {
      clearInterval(callTimerInterval);
      callTimerInterval = null;
    }
    if (callLocalStream) {
      callLocalStream.getTracks().forEach((t) => t.stop());
      callLocalStream = null;
    }
    if (callPc) {
      try { callPc.close(); } catch {}
      callPc = null;
    }
    callRemoteStream = null;
    callPeerId = null;
    micMuted = false;
    camOff = false;
    el.callRemoteVideo.srcObject = null;
    el.callRemoteAudio.srcObject = null;
    el.callLocalVideo.srcObject = null;
    el.callWidget.classList.add('hidden');
  }

  // ==================== Eventos de UI ====================
  el.btnCopyId.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(config.id);
      toast('ID copiado al portapapeles.', 'success');
    } catch {
      toast('ID: ' + formatId(config.id));
    }
  });

  el.btnCopyLanIp.addEventListener('click', async () => {
    const ipText = el.myLanIpDisplay.textContent;
    if (!ipText || ipText === 'Detectando...' || ipText === 'No disponible') return;
    try {
      await navigator.clipboard.writeText(ipText);
      toast(`IP local copiada: ${ipText}`, 'success');
    } catch {
      toast(`IP local: ${ipText}`);
    }
  });

  if (el.btnCopyTailscaleIp) {
    el.btnCopyTailscaleIp.addEventListener('click', async () => {
      const ipText = tailscaleStatus && tailscaleStatus.selfIp;
      if (!ipText) return;
      try {
        await navigator.clipboard.writeText(ipText);
        toast(`IP Tailscale copiada: ${ipText}`, 'success');
      } catch {
        toast(`IP Tailscale: ${ipText}`);
      }
    });
  }

  el.btnRefreshLan.addEventListener('click', async () => {
    const peers = await window.remotoAPI.lanDiscover();
    renderLanPeers(peers);
    await refreshTailscaleStatus();
    toast('Buscando equipos en LAN y Tailscale...');
  });

  el.chkUnattended.addEventListener('change', async () => {
    const enabled = el.chkUnattended.checked;
    el.unattendedPassRow.classList.toggle('hidden', !enabled);
    config = await window.remotoAPI.saveConfig({ unattendedEnabled: enabled });
    if (!enabled) {
      toast('Acceso desatendido desactivado.');
    }
  });

  el.btnSaveUnattended.addEventListener('click', async () => {
    const pass = el.txtUnattendedPass.value.trim();
    if (pass.length < 4) {
      toast('La contraseña debe tener al menos 4 caracteres.', 'error');
      return;
    }
    config = await window.remotoAPI.saveConfig({
      unattendedEnabled: true,
      unattendedPassword: pass
    });
    toast('Contraseña de acceso desatendido guardada.', 'success');
  });

  el.txtRemoteId.addEventListener('input', () => {
    const val = el.txtRemoteId.value;
    // Solo formatear como ID de 9 dígitos si no parece una IP o hostname
    if (/^[\d\s]*$/.test(val)) {
      el.txtRemoteId.value = formatId(val);
    }
  });

  el.connectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    let resolved;
    try {
      showConnectingHint('Buscando equipo remoto...');
      resolved = await resolveTargetInput(el.txtRemoteId.value);
    } catch (err) {
      hideConnectingHint();
      toast(err.message, 'error');
      return;
    }

    showConnectingHint(`Solicitando conexión con ${resolved.label}... esperando respuesta.`);
    const res = await sendWS({
      type: 'connect-request',
      targetId: resolved.targetId,
      password: el.txtRemotePass.value
    });

    if (!res || !res.ok) {
      hideConnectingHint();
      toast((res && res.reason) || 'No se pudo enviar la solicitud de conexión.', 'error');
      return;
    }

    if (connectTimeoutTimer) clearTimeout(connectTimeoutTimer);
    connectTimeoutTimer = setTimeout(() => {
      if (!viewerPeerId) {
        hideConnectingHint();
        toast(
          'No hubo respuesta del equipo remoto. Verifica que el ID/IP sea correcto y que RemotoDesk esté abierto.',
          'error'
        );
      }
    }, 20000);
  });

  el.btnAcceptIncoming.addEventListener('click', async () => {
    if (!pendingRequest) return;
    const req = pendingRequest;
    pendingRequest = null;
    el.incomingModal.classList.add('hidden');
    await acceptIncomingConnection(req.fromId, req.fromName, {
      control: el.permControl.checked,
      files: el.permFiles.checked
    });
  });

  el.btnRejectIncoming.addEventListener('click', () => {
    if (!pendingRequest) return;
    sendWS({
      type: 'connect-response',
      targetId: pendingRequest.fromId,
      accepted: false,
      reason: 'El usuario rechazó la solicitud de conexión.'
    });
    pendingRequest = null;
    el.incomingModal.classList.add('hidden');
  });

  el.hostScreenSelect.addEventListener('change', async () => {
    const idx = Number(el.hostScreenSelect.value);
    const chosen = availableScreens[idx];
    if (!chosen || !hostPc) return;
    try {
      const newStream = await captureScreenStream(chosen);
      const newTrack = newStream.getVideoTracks()[0];
      const sender = hostPc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
      }
      if (hostStream) {
        hostStream.getTracks().forEach((t) => t.stop());
      }
      hostStream = newStream;
      toast(`Cambiado a ${chosen.name}`, 'success');
    } catch (err) {
      toast('No se pudo cambiar de monitor: ' + err.message, 'error');
    }
  });

  el.btnStopHosting.addEventListener('click', () => closeHostSession(true));
  el.btnDisconnectViewer.addEventListener('click', () => closeViewerSession(true));

  el.btnSendFile.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', async () => {
    const file = el.fileInput.files && el.fileInput.files[0];
    el.fileInput.value = '';
    if (file) await sendFileToRemote(file);
  });

  el.btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      el.viewerView.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  el.btnOpenDownloads.addEventListener('click', () => {
    window.remotoAPI.openDownloadsFolder();
  });

  function syncSettingsModeUI() {
    const isCustomServer = el.selConnectionMode.value === 'server';
    el.serverUrlField.classList.toggle('hidden', !isCustomServer);
  }

  el.selConnectionMode.addEventListener('change', syncSettingsModeUI);

  el.btnSettings.addEventListener('click', () => {
    el.selConnectionMode.value = config.connectionMode || 'auto';
    el.txtServerUrl.value = config.serverUrl;
    el.txtDeviceName.value = config.name;
    el.txtTurnApiUrl.value = config.turnApiUrl || '';
    el.txtTurnUrl.value = config.customTurnUrl || '';
    el.txtTurnUser.value = config.customTurnUser || '';
    el.txtTurnPass.value = config.customTurnPass || '';
    el.turnTestResult.textContent = '';
    syncSettingsModeUI();
    renderTailscaleInfo();
    refreshTailscaleStatus();
    el.settingsModal.classList.remove('hidden');
  });

  if (el.btnRefreshTailscaleSettings) {
    el.btnRefreshTailscaleSettings.addEventListener('click', async () => {
      el.btnRefreshTailscaleSettings.disabled = true;
      el.settingsTailscaleStatus.textContent = 'Verificando Tailscale...';
      await refreshTailscaleStatus();
      el.btnRefreshTailscaleSettings.disabled = false;
    });
  }

  if (el.btnConnectTailscale) {
    el.btnConnectTailscale.addEventListener('click', async () => {
      const key = (el.txtTailscaleAuthKey.value || '').trim();
      if (!key) {
        toast('Pega tu Auth Key de Tailscale (empieza por tskey-auth-...).', 'error');
        el.txtTailscaleAuthKey.focus();
        return;
      }

      el.btnConnectTailscale.disabled = true;
      el.settingsTailscaleStatus.textContent = 'Instalando / conectando Tailscale (acepta el permiso de Windows)...';
      try {
        const res = await window.remotoAPI.connectTailscale(key);
        if (res && res.status) {
          tailscaleStatus = res.status;
          renderTailscaleInfo();
          renderLanPeers(lanPeers);
          updateConnectionStatusPill();
        }
        if (res && res.ok) {
          el.txtTailscaleAuthKey.value = '';
          toast('Tailscale conectado correctamente.', 'success');
        } else {
          toast((res && res.error) || 'No se pudo conectar Tailscale.', 'error');
        }
      } catch (err) {
        toast('Error al conectar Tailscale: ' + (err && err.message ? err.message : err), 'error');
      } finally {
        el.btnConnectTailscale.disabled = false;
      }
    });
  }

  el.btnTestTurn.addEventListener('click', async () => {
    el.btnTestTurn.disabled = true;
    el.turnTestResult.textContent = 'Probando STUN/TURN (máx. 6s)...';

    let testPc = null;
    try {
      const draftCfg = {
        ...config,
        turnApiUrl: el.txtTurnApiUrl.value.trim(),
        customTurnUrl: el.txtTurnUrl.value.trim(),
        customTurnUser: el.txtTurnUser.value.trim(),
        customTurnPass: el.txtTurnPass.value
      };

      const rtcConfig = await buildRtcConfig(draftCfg, true);
      const turnConfigured = hasConfiguredTurn(rtcConfig);

      const foundTypes = new Set();
      const errors = [];

      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };

        const timer = setTimeout(finish, 6000);
        testPc = new RTCPeerConnection(rtcConfig);
        testPc.createDataChannel('turn-test');

        testPc.onicecandidate = (e) => {
          if (!e.candidate) {
            finish();
            return;
          }
          const c = e.candidate;
          const m = (c.candidate || '').match(/\btyp\s+(\w+)/i);
          const type = c.type || (m ? m[1] : 'unknown');
          foundTypes.add(type);
          if (type === 'relay') {
            finish();
          }
        };

        testPc.onicecandidateerror = (e) => {
          if (e && e.errorCode) {
            errors.push(`${e.errorCode}`);
          }
        };

        testPc
          .createOffer()
          .then((offer) => testPc.setLocalDescription(offer))
          .catch(() => finish());
      });

      const typesList = Array.from(foundTypes).join(', ') || 'ninguno';
      if (foundTypes.has('relay')) {
        el.turnTestResult.textContent = '✅ TURN operativo (relay obtenido). Listo para conectar entre redes distintas.';
      } else if (turnConfigured) {
        const errHint = errors.length ? ` (códigos: ${Array.from(new Set(errors)).slice(0, 3).join(', ')})` : '';
        el.turnTestResult.textContent = `⚠️ TURN no respondió (solo: ${typesList})${errHint}. Revisa URL/credenciales o API Key.`;
      } else if (foundTypes.has('srflx')) {
        el.turnTestResult.textContent =
          'ℹ️ Solo STUN activo (sin TURN). Funciona en redes abiertas, pero puede fallar con NAT estricto o datos móviles.';
      } else {
        el.turnTestResult.textContent = '❌ No se obtuvieron candidatos públicos. Revisa tu conexión o firewall.';
      }
    } catch (err) {
      el.turnTestResult.textContent = '❌ Error probando TURN: ' + (err && err.message ? err.message : err);
    } finally {
      if (testPc) {
        try { testPc.close(); } catch {}
      }
      el.btnTestTurn.disabled = false;
    }
  });

  el.btnCloseSettings.addEventListener('click', () => {
    el.settingsModal.classList.add('hidden');
  });

  el.btnSaveSettings.addEventListener('click', async () => {
    const connectionMode = el.selConnectionMode.value || 'auto';
    const serverUrl = el.txtServerUrl.value.trim() || 'ws://localhost:8080';
    const name = el.txtDeviceName.value.trim() || 'Mi Equipo';
    const turnApiUrl = el.txtTurnApiUrl.value.trim();
    const customTurnUrl = el.txtTurnUrl.value.trim();
    const customTurnUser = el.txtTurnUser.value.trim();
    const customTurnPass = el.txtTurnPass.value;

    // Invalidar caché de API TURN para usar la nueva configuración de inmediato
    cachedTurnApiUrl = '';
    cachedTurnApiServers = [];
    cachedTurnApiTs = 0;

    config = await window.remotoAPI.saveConfig({
      connectionMode,
      serverUrl,
      name,
      turnApiUrl,
      customTurnUrl,
      customTurnUser,
      customTurnPass
    });
    el.settingsModal.classList.add('hidden');
    toast('Configuración guardada.', 'success');
    connectSignaling();
  });

  // Botones de llamada / videollamada
  el.btnDashVoiceCall.addEventListener('click', () => startOutgoingCall(el.txtRemoteId.value, 'audio'));
  el.btnDashVideoCall.addEventListener('click', () => startOutgoingCall(el.txtRemoteId.value, 'video'));
  el.btnViewerVoiceCall.addEventListener('click', () => viewerPeerId && startOutgoingCall(viewerPeerId, 'audio'));
  el.btnViewerVideoCall.addEventListener('click', () => viewerPeerId && startOutgoingCall(viewerPeerId, 'video'));
  el.btnHostVoiceCall.addEventListener('click', () => hostPeerId && startOutgoingCall(hostPeerId, 'audio'));
  el.btnHostVideoCall.addEventListener('click', () => hostPeerId && startOutgoingCall(hostPeerId, 'video'));

  el.btnRejectCall.addEventListener('click', () => {
    if (!pendingCall) return;
    sendWS({
      type: 'call-response',
      targetId: pendingCall.fromId,
      accepted: false,
      reason: 'El usuario rechazó la llamada.'
    });
    pendingCall = null;
    el.incomingCallModal.classList.add('hidden');
  });
  el.btnAcceptCallAudio.addEventListener('click', () => acceptIncomingCall('audio'));
  el.btnAcceptCallVideo.addEventListener('click', () => acceptIncomingCall('video'));

  el.btnToggleMic.addEventListener('click', toggleMic);
  el.btnToggleCam.addEventListener('click', toggleCam);
  el.btnHangupCall.addEventListener('click', () => endCall(true));
  el.btnToggleCallMinimize.addEventListener('click', () => {
    const minimized = el.callWidget.classList.toggle('minimized');
    el.btnToggleCallMinimize.textContent = minimized ? '▴' : '▾';
  });

  // ==================== Inicialización ====================
  async function init() {
    config = await window.remotoAPI.getConfig();
    el.myIdDisplay.textContent = formatId(config.id);
    el.chkUnattended.checked = Boolean(config.unattendedEnabled);
    el.txtUnattendedPass.value = config.unattendedPassword || '';
    el.unattendedPassRow.classList.toggle('hidden', !config.unattendedEnabled);
    renderRecentPeers();

    // Inicializar estado LAN P2P directo (sin servidor)
    try {
      lanInfo = await window.remotoAPI.lanGetInfo();
      renderLanInfo();
      const initialPeers = await window.remotoAPI.lanGetPeers();
      renderLanPeers(initialPeers);
    } catch {}

    window.remotoAPI.onLanMessage((msg) => {
      handleSignalingMessage(msg);
    });
    window.remotoAPI.onLanPeersUpdated((peers) => {
      renderLanPeers(peers);
    });

    // Consultar estado de Tailscale Mesh (IP y equipos en línea)
    await refreshTailscaleStatus();
    setInterval(refreshTailscaleStatus, 20000);

    connectSignaling();
  }

  init();
})();
