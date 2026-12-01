(() => {
  // ==================== Estado global ====================
  let config = null;
  let ws = null;
  let reconnectTimer = null;

  // Sesión saliente (Controller)
  let viewerPeerId = null;
  let viewerPc = null;
  let inputChannel = null;
  let fileChannel = null;
  let lastMouseMoveTs = 0;

  // Sesión entrante (Host)
  let pendingRequest = null;
  let hostPeerId = null;
  let hostPc = null;
  let hostStream = null;
  let hostPermissions = { control: true, files: true };
  let availableScreens = [];

  // Recepción de archivos (Host)
  let incomingFileMeta = null;
  let incomingFileChunks = [];
  let incomingFileReceivedBytes = 0;

  // Llamada / Videollamada (WebRTC independiente)
  let pendingCall = null;
  let callPeerId = null;
  let callMode = 'audio';
  let callPc = null;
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
    txtServerUrl: document.getElementById('txtServerUrl'),
    txtDeviceName: document.getElementById('txtDeviceName'),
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

  function sendWS(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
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

  // ==================== Señalización WebSocket ====================
  function connectSignaling() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }

    setServerStatus('connecting', 'Conectando...');
    try {
      ws = new WebSocket(config.serverUrl);
    } catch (err) {
      setServerStatus('offline', 'URL inválida');
      toast('URL del servidor inválida: ' + err.message, 'error');
      return;
    }

    ws.onopen = () => {
      sendWS({ type: 'register', id: config.id, name: config.name });
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'registered': {
          if (msg.id !== config.id) {
            config = await window.remotoAPI.saveConfig({ id: msg.id });
          }
          el.myIdDisplay.textContent = formatId(config.id);
          setServerStatus('online', 'En línea');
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
    };

    ws.onclose = () => {
      setServerStatus('offline', 'Sin conexión');
      reconnectTimer = setTimeout(connectSignaling, 3500);
    };

    ws.onerror = () => {
      setServerStatus('offline', 'Error de conexión');
    };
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

      hostPc = new RTCPeerConnection({ iceServers: config.iceServers });
      hostStream.getTracks().forEach((track) => hostPc.addTrack(track, hostStream));

      hostPc.onicecandidate = (e) => {
        if (e.candidate && hostPeerId) {
          sendWS({
            type: 'signal',
            targetId: hostPeerId,
            data: { kind: 'ice-candidate', candidate: e.candidate }
          });
        }
      };

      hostPc.onconnectionstatechange = () => {
        if (hostPc && ['failed', 'disconnected', 'closed'].includes(hostPc.connectionState)) {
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
    viewerPc = new RTCPeerConnection({ iceServers: config.iceServers });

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
      if (event.streams && event.streams[0]) {
        el.remoteVideo.srcObject = event.streams[0];
        el.videoOverlay.classList.add('hidden');
        el.videoStage.focus();
      }
    };

    viewerPc.onicecandidate = (e) => {
      if (e.candidate && viewerPeerId) {
        sendWS({
          type: 'signal',
          targetId: viewerPeerId,
          data: { kind: 'ice-candidate', candidate: e.candidate }
        });
      }
    };

    viewerPc.onconnectionstatechange = () => {
      if (!viewerPc) return;
      el.viewerStats.textContent = `WebRTC: ${viewerPc.connectionState}`;
      if (['failed', 'disconnected', 'closed'].includes(viewerPc.connectionState)) {
        toast('Se perdió la conexión WebRTC.', 'error');
        closeViewerSession(false);
      }
    };

    const offer = await viewerPc.createOffer();
    await viewerPc.setLocalDescription(offer);

    sendWS({
      type: 'signal',
      targetId,
      data: { kind: 'offer', sdp: viewerPc.localDescription }
    });
  }

  async function handleSignal(fromId, data) {
    if (!data || !data.kind) return;

    if (data.kind === 'offer' && hostPc && fromId === hostPeerId) {
      await hostPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      const answer = await hostPc.createAnswer();
      await hostPc.setLocalDescription(answer);
      sendWS({
        type: 'signal',
        targetId: fromId,
        data: { kind: 'answer', sdp: hostPc.localDescription }
      });
    } else if (data.kind === 'answer' && viewerPc && fromId === viewerPeerId) {
      await viewerPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    } else if (data.kind === 'ice-candidate' && data.candidate) {
      const targetPc = fromId === hostPeerId ? hostPc : fromId === viewerPeerId ? viewerPc : null;
      if (targetPc) {
        try {
          await targetPc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {}
      }
    }
  }

  function closeViewerSession(notifyPeer = true) {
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

  function createCallPeerConnection(targetId) {
    callPc = new RTCPeerConnection({ iceServers: config.iceServers });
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
          data: { kind: 'ice-candidate', candidate: e.candidate }
        });
      }
    };

    callPc.onconnectionstatechange = () => {
      if (!callPc) return;
      if (callPc.connectionState === 'connected') {
        el.callStatusLabel.textContent = 'Llamada de voz activa';
        startCallTimer();
      } else if (['failed', 'disconnected', 'closed'].includes(callPc.connectionState)) {
        toast('La llamada se desconectó.');
        endCall(false);
      }
    };
  }

  async function startOutgoingCall(rawTargetId, mode) {
    const targetId = normalizeId(rawTargetId);
    if (targetId.length !== 9) {
      toast('Ingresa un ID válido de 9 dígitos para llamar.', 'error');
      return;
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      toast('No estás conectado al servidor de señalización.', 'error');
      return;
    }
    if (callPeerId) {
      toast('Ya tienes una llamada en curso.', 'error');
      return;
    }

    try {
      callMode = mode;
      callPeerId = targetId;
      micMuted = false;
      camOff = mode !== 'video';
      callLocalStream = await acquireCallMedia(mode);
      el.callLocalVideo.srcObject = callLocalStream;
      openCallWidget(targetId, 'Llamando...');

      sendWS({ type: 'call-request', targetId, mode });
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

      createCallPeerConnection(req.fromId);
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
    createCallPeerConnection(callPeerId);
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
      const answer = await callPc.createAnswer();
      await callPc.setLocalDescription(answer);
      sendWS({
        type: 'call-signal',
        targetId: fromId,
        data: { kind: 'answer', sdp: callPc.localDescription }
      });
    } else if (data.kind === 'answer') {
      await callPc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    } else if (data.kind === 'ice-candidate' && data.candidate) {
      try {
        await callPc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch {}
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
    el.txtRemoteId.value = formatId(el.txtRemoteId.value);
  });

  el.connectForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const targetId = normalizeId(el.txtRemoteId.value);
    if (targetId.length !== 9) {
      toast('Ingresa un ID válido de 9 dígitos.', 'error');
      return;
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      toast('No estás conectado al servidor de señalización.', 'error');
      return;
    }
    showConnectingHint(`Solicitando conexión con ${formatId(targetId)}... esperando respuesta.`);
    sendWS({
      type: 'connect-request',
      targetId,
      password: el.txtRemotePass.value
    });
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

  el.btnSettings.addEventListener('click', () => {
    el.txtServerUrl.value = config.serverUrl;
    el.txtDeviceName.value = config.name;
    el.settingsModal.classList.remove('hidden');
  });

  el.btnCloseSettings.addEventListener('click', () => {
    el.settingsModal.classList.add('hidden');
  });

  el.btnSaveSettings.addEventListener('click', async () => {
    const serverUrl = el.txtServerUrl.value.trim() || 'ws://localhost:8080';
    const name = el.txtDeviceName.value.trim() || 'Mi Equipo';
    config = await window.remotoAPI.saveConfig({ serverUrl, name });
    el.settingsModal.classList.add('hidden');
    toast('Configuración guardada. Reconectando...', 'success');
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
    connectSignaling();
  }

  init();
})();
