# RemotoDesk

Aplicativo multiplataforma de control remoto estilo **AnyDesk**, construido con **Electron** y **WebRTC** con conexión **P2P directa sin necesidad de servidor**.

## Características
- **Sin servidor requerido**: funciona directamente entre dos equipos sin levantar ningún servidor.
- **Autodescubrimiento en Red Local (LAN / VPN)**: detecta automáticamente otros equipos con RemotoDesk en tu misma red (Wi-Fi, Ethernet, Tailscale, ZeroTier) y permite conectar por **ID de 9 dígitos** o **IP directa** (ej. `192.168.1.50`).
- **Conexión P2P por Internet sin servidor propio**: en modo automático, si el equipo no está en LAN, usa señalización pública encriptada por WSS para conectar solo con el **ID de 9 dígitos**.
- **ID único de 9 dígitos** por equipo (persistente), estilo AnyDesk.
- **Solicitud de conexión con permisos** (Aceptar / Rechazar, permitir control y transferencia de archivos).
- **Acceso desatendido** con contraseña fija.
- **Transmisión de pantalla en tiempo real** vía WebRTC con soporte para múltiples monitores.
- **Control remoto de mouse y teclado** (clics, arrastre, scroll, combinaciones Ctrl/Alt/Shift y caracteres Unicode).
- **Transferencia de archivos P2P** por WebRTC DataChannel (se guardan en `Descargas/RemotoDesk`).
- **Llamadas de voz y videollamadas** P2P integradas.

## Estructura
- `desktop/`: Aplicación de escritorio multiplataforma en Electron (incluye señalización LAN P2P embebida y transporte P2P por Internet).
- `server/`: *(Opcional)* Servidor de señalización WebSocket propio, solo si deseas usarlo en modo avanzado desde **⚙️ Ajustes**.

## Instalación
Desde `C:\Proyectos\Remoto`:

```bash
npm --prefix desktop install
```

## Cómo probarlo en un solo PC (sin servidor)
1. **Abre la primera instancia** (Terminal 1):
   ```bash
   npm run desktop
   ```
2. **Abre una segunda instancia con otro ID** (Terminal 2):
   ```bash
   npm run desktop:second
   ```
3. Ambas instancias se detectarán automáticamente en **"Equipos en red local (LAN)"**. Haz clic en el equipo detectado (o escribe su ID de 9 dígitos) y pulsa **Conectar escritorio →**.

## Uso entre dos equipos en Red Local (LAN / VPN)
1. Abre **RemotoDesk** en ambos equipos (no necesitas iniciar `server/`).
2. Verifica que el firewall de Windows permita el acceso en red privada para RemotoDesk (puertos locales `18080/TCP` y `18088/UDP`).
3. Selecciona el equipo desde **"Equipos en red local (LAN)"**, escribe su **ID de 9 dígitos** o ingresa su **IP local** (ej. `192.168.1.50`) y conecta.

## Uso por Internet (sin servidor propio)
1. Mantén el modo predeterminado en **⚙️ Ajustes**: `Sin servidor — Automático (LAN directo + Internet P2P)`.
2. Comparte tu **ID de 9 dígitos** con el otro equipo y conéctate normalmente.
3. *(Opcional)* Si ambos equipos están detrás de firewalls corporativos estrictos (NAT simétrico), puedes agregar un servidor **TURN** en `iceServers` dentro de `config.json`, o cambiar al modo `Servidor WebSocket propio`.
