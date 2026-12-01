# RemotoDesk

Aplicativo multiplataforma de control remoto estilo **AnyDesk**, construido con **Electron**, **WebRTC** y un servidor de señalización **WebSocket** en Node.js.

## Características
- **ID único de 9 dígitos** por equipo (persistente), estilo AnyDesk.
- **Solicitud de conexión con permisos** (Aceptar / Rechazar, permitir control y transferencia de archivos).
- **Acceso desatendido** con contraseña fija.
- **Transmisión de pantalla en tiempo real** vía WebRTC con soporte para múltiples monitores.
- **Control remoto de mouse y teclado** (clics, arrastre, scroll, combinaciones Ctrl/Alt/Shift y caracteres Unicode).
- **Transferencia de archivos P2P** por WebRTC DataChannel (se guardan en `Descargas/RemotoDesk`).
- Funciona en **LAN** y en **Internet** (configurando la URL del servidor de señalización y, opcionalmente, un servidor TURN para NAT estrictos).

## Estructura
- `server/`: Servidor de señalización WebSocket (`ws://localhost:8080`).
- `desktop/`: Aplicación de escritorio multiplataforma en Electron.

## Instalación
Desde `C:\Proyectos\Remoto`:

```bash
npm run install:all
```

## Cómo probarlo en un solo PC
1. **Inicia el servidor de señalización** (Terminal 1):
   ```bash
   npm run server
   ```
2. **Abre la primera instancia** (Terminal 2):
   ```bash
   npm run desktop
   ```
3. **Abre una segunda instancia con otro ID** (Terminal 3):
   ```bash
   npm run desktop:second
   ```
4. Copia el ID de 9 dígitos de una ventana, pégalo en la otra y pulsa **Conectar ahora**.

## Uso entre dos equipos en Red Local (LAN)
1. En el equipo que actúa como servidor, ejecuta `npm run server` y verifica que el puerto `8080` (TCP) esté permitido en el firewall.
2. En ambos equipos, abre **⚙️ Ajustes** dentro de RemotoDesk y cambia la URL del servidor a `ws://<IP-DEL-SERVIDOR>:8080`.
3. ¡Listo! Conéctate usando el ID de 9 dígitos.

## Uso por Internet
1. Despliega la carpeta `server/` en un VPS o servicio Node.js con TLS (`wss://tu-dominio.com`).
2. Configura esa URL en **⚙️ Ajustes** en los clientes.
3. Si los equipos están detrás de firewalls corporativos estrictos (NAT simétrico), agrega un servidor **TURN** (ej. Coturn) en `iceServers` dentro de `config.json`.
