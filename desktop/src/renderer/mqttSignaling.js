/**
 * Cliente ligero MQTT 3.1.1 sobre WebSocket (WSS) sin dependencias externas.
 * Permite señalización WebRTC por Internet usando únicamente el ID de 9 dígitos
 * a través de relays públicos gratuitos (sin levantar ningún servidor propio).
 */
(function (root) {
  const DEFAULT_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];

  const TOPIC_PREFIX = 'remotodesk/v1/peer/';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function encodeVarInt(value) {
    const out = [];
    let x = value;
    do {
      let byte = x % 128;
      x = Math.floor(x / 128);
      if (x > 0) byte |= 0x80;
      out.push(byte);
    } while (x > 0);
    return new Uint8Array(out);
  }

  function encodeUtf8String(str) {
    const bytes = encoder.encode(String(str));
    const out = new Uint8Array(2 + bytes.length);
    out[0] = (bytes.length >> 8) & 0xff;
    out[1] = bytes.length & 0xff;
    out.set(bytes, 2);
    return out;
  }

  function concatBytes(...arrays) {
    let total = 0;
    for (const a of arrays) total += a.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    return out;
  }

  function buildPacket(fixedHeaderByte, body) {
    const remLen = encodeVarInt(body.length);
    const out = new Uint8Array(1 + remLen.length + body.length);
    out[0] = fixedHeaderByte;
    out.set(remLen, 1);
    out.set(body, 1 + remLen.length);
    return out;
  }

  function buildConnectPacket(clientId, keepAliveSec = 30) {
    const protoName = encodeUtf8String('MQTT');
    const varHeader = concatBytes(
      protoName,
      new Uint8Array([
        0x04, // Protocol Level 4 (MQTT 3.1.1)
        0x02, // Clean Session
        (keepAliveSec >> 8) & 0xff,
        keepAliveSec & 0xff
      ])
    );
    const payload = encodeUtf8String(clientId);
    return buildPacket(0x10, concatBytes(varHeader, payload));
  }

  function buildSubscribePacket(packetId, topic) {
    const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
    const payload = concatBytes(encodeUtf8String(topic), new Uint8Array([0x00])); // QoS 0
    return buildPacket(0x82, concatBytes(varHeader, payload));
  }

  function buildPublishPacket(topic, payloadText) {
    const topicBytes = encodeUtf8String(topic);
    const payloadBytes = encoder.encode(payloadText);
    return buildPacket(0x30, concatBytes(topicBytes, payloadBytes));
  }

  function buildPingReqPacket() {
    return new Uint8Array([0xc0, 0x00]);
  }

  class MqttSignalingClient {
    constructor(options = {}) {
      this.brokers = options.brokers || DEFAULT_BROKERS;
      this.myId = '';
      this.myName = 'Mi Equipo';
      this.onStatus = options.onStatus || (() => {});
      this.onMessage = options.onMessage || (() => {});

      this.ws = null;
      this.brokerIdx = 0;
      this.connected = false;
      this.stopped = true;
      this.packetId = 1;
      this.pingTimer = null;
      this.reconnectTimer = null;
      this.rxBuffer = new Uint8Array(0);
    }

    start({ id, name }) {
      this.myId = String(id || '').replace(/\D/g, '').slice(0, 9);
      this.myName = String(name || 'Mi Equipo').slice(0, 60);
      this.stopped = false;
      this._connect();
    }

    updateIdentity({ id, name }) {
      const nextId = String(id || '').replace(/\D/g, '').slice(0, 9);
      const idChanged = nextId && nextId !== this.myId;
      if (nextId) this.myId = nextId;
      if (name) this.myName = String(name).slice(0, 60);
      if (!this.stopped && idChanged) {
        this._connect();
      }
    }

    isConnected() {
      return this.connected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }

    _clearTimers() {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    }

    _connect() {
      this._clearTimers();
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch {}
        this.ws = null;
      }
      this.connected = false;
      this.rxBuffer = new Uint8Array(0);

      if (this.stopped || !this.myId) return;

      const brokerUrl = this.brokers[this.brokerIdx % this.brokers.length];
      this.onStatus('connecting', brokerUrl);

      let ws;
      try {
        ws = new WebSocket(brokerUrl, ['mqtt']);
        ws.binaryType = 'arraybuffer';
      } catch {
        this._scheduleReconnect(true);
        return;
      }

      this.ws = ws;

      const connectTimeout = setTimeout(() => {
        if (!this.connected && this.ws === ws) {
          try {
            ws.close();
          } catch {}
        }
      }, 6500);

      ws.onopen = () => {
        const rand = Math.random().toString(36).slice(2, 8);
        const clientId = `rd_${this.myId}_${rand}`;
        ws.send(buildConnectPacket(clientId, 30));
      };

      ws.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const incoming = new Uint8Array(event.data);
        this.rxBuffer = concatBytes(this.rxBuffer, incoming);
        this._drainRxBuffer(connectTimeout);
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        const wasConnected = this.connected;
        this.connected = false;
        this._clearTimers();
        if (!this.stopped) {
          this.onStatus('offline', brokerUrl);
          this._scheduleReconnect(!wasConnected);
        }
      };
    }

    _scheduleReconnect(rotateBroker) {
      if (this.stopped) return;
      if (rotateBroker) {
        this.brokerIdx = (this.brokerIdx + 1) % this.brokers.length;
      }
      this.reconnectTimer = setTimeout(() => this._connect(), 3000);
    }

    _drainRxBuffer(connectTimeout) {
      while (this.rxBuffer.length >= 2) {
        const byte0 = this.rxBuffer[0];
        let multiplier = 1;
        let remLen = 0;
        let idx = 1;
        let encodedByte = 0;
        let complete = false;

        while (idx < this.rxBuffer.length && idx <= 4) {
          encodedByte = this.rxBuffer[idx++];
          remLen += (encodedByte & 0x7f) * multiplier;
          multiplier *= 128;
          if ((encodedByte & 0x80) === 0) {
            complete = true;
            break;
          }
        }

        if (!complete) return;
        const totalPacketLen = idx + remLen;
        if (this.rxBuffer.length < totalPacketLen) return;

        const body = this.rxBuffer.slice(idx, totalPacketLen);
        this.rxBuffer = this.rxBuffer.slice(totalPacketLen);

        this._handleMqttPacket(byte0, body, connectTimeout);
      }
    }

    _handleMqttPacket(byte0, body, connectTimeout) {
      const packetType = (byte0 >> 4) & 0x0f;

      if (packetType === 2) {
        // CONNACK
        clearTimeout(connectTimeout);
        if (body.length >= 2 && body[1] === 0) {
          this.connected = true;
          const myTopic = `${TOPIC_PREFIX}${this.myId}`;
          const pid = this.packetId++;
          if (this.packetId > 65000) this.packetId = 1;
          this.ws.send(buildSubscribePacket(pid, myTopic));

          this.pingTimer = setInterval(() => {
            if (this.isConnected()) {
              try {
                this.ws.send(buildPingReqPacket());
              } catch {}
            }
          }, 25000);

          this.onStatus('online', this.brokers[this.brokerIdx % this.brokers.length]);
        } else {
          try {
            this.ws.close();
          } catch {}
        }
        return;
      }

      if (packetType === 3) {
        // PUBLISH
        if (body.length < 2) return;
        const qos = (byte0 >> 1) & 0x03;
        const topicLen = (body[0] << 8) | body[1];
        let pos = 2 + topicLen;
        if (qos > 0) pos += 2; // Packet Identifier
        if (pos > body.length) return;

        const payloadBytes = body.slice(pos);
        const text = decoder.decode(payloadBytes);
        try {
          const msg = JSON.parse(text);
          if (msg && msg.fromId && msg.fromId !== this.myId) {
            this.onMessage({ ...msg, _transport: 'internet-p2p' });
          }
        } catch {}
      }
    }

    sendToPeer(targetId, payload) {
      if (!this.isConnected()) return false;
      const cleanId = String(targetId || '').replace(/\D/g, '').slice(0, 9);
      if (cleanId.length !== 9) return false;

      const envelope = {
        ...payload,
        fromId: this.myId,
        fromName: this.myName
      };
      const topic = `${TOPIC_PREFIX}${cleanId}`;
      try {
        this.ws.send(buildPublishPacket(topic, JSON.stringify(envelope)));
        return true;
      } catch {
        return false;
      }
    }

    stop() {
      this.stopped = true;
      this._clearTimers();
      this.connected = false;
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch {}
        this.ws = null;
      }
    }
  }

  const exportsObj = {
    MqttSignalingClient,
    buildConnectPacket,
    buildSubscribePacket,
    buildPublishPacket,
    buildPingReqPacket
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.MqttSignalingClient = MqttSignalingClient;
  }
})(typeof window !== 'undefined' ? window : globalThis);
