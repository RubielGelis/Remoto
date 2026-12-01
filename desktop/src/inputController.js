const { spawn, execFile } = require('child_process');

// Mapa de KeyboardEvent.code / key a Windows Virtual-Key Codes
const VK_MAP = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  NumpadEnter: 0x0d,
  ShiftLeft: 0x10,
  ShiftRight: 0x10,
  Shift: 0x10,
  ControlLeft: 0x11,
  ControlRight: 0x11,
  Control: 0x11,
  AltLeft: 0x12,
  AltRight: 0x12,
  Alt: 0x12,
  Pause: 0x13,
  CapsLock: 0x14,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  MetaLeft: 0x5b,
  MetaRight: 0x5c,
  Meta: 0x5b,
  ContextMenu: 0x5d,
  F1: 0x70,
  F2: 0x71,
  F3: 0x72,
  F4: 0x73,
  F5: 0x74,
  F6: 0x75,
  F7: 0x76,
  F8: 0x77,
  F9: 0x78,
  F10: 0x79,
  F11: 0x7a,
  F12: 0x7b,
  NumLock: 0x90,
  ScrollLock: 0x91
};

function getWindowsVk(code, key) {
  if (VK_MAP[code]) return VK_MAP[code];
  if (VK_MAP[key]) return VK_MAP[key];
  if (code && code.startsWith('Key') && code.length === 4) {
    return code.charCodeAt(3); // 'A'-'Z' -> 0x41-0x5A
  }
  if (code && code.startsWith('Digit') && code.length === 6) {
    return code.charCodeAt(5); // '0'-'9' -> 0x30-0x39
  }
  if (key && key.length === 1) {
    const upper = key.toUpperCase().charCodeAt(0);
    if ((upper >= 0x30 && upper <= 0x39) || (upper >= 0x41 && upper <= 0x5a)) {
      return upper;
    }
  }
  return null;
}

const WIN_POWERSHELL_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class RemoteInputHelper {
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;

    const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    const uint MOUSEEVENTF_LEFTUP = 0x0004;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    const uint MOUSEEVENTF_WHEEL = 0x0800;

    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern bool SetCursorPos(int X, int Y);

    public static void Move(int x, int y) {
        SetCursorPos(x, y);
    }

    public static void MouseButton(int button, bool down) {
        uint flag = 0;
        if (button == 0) flag = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;
        else if (button == 2) flag = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
        else if (button == 1) flag = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
        if (flag == 0) return;

        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.dwFlags = flag;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void Wheel(int delta) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_MOUSE;
        inputs[0].U.mi.dwFlags = MOUSEEVENTF_WHEEL;
        inputs[0].U.mi.mouseData = unchecked((uint)delta);
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void KeyVk(ushort vk, bool down) {
        INPUT[] inputs = new INPUT[1];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].U.ki.wVk = vk;
        inputs[0].U.ki.dwFlags = down ? 0u : KEYEVENTF_KEYUP;
        SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void UnicodeChar(ushort ch) {
        INPUT[] inputs = new INPUT[2];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].U.ki.wVk = 0;
        inputs[0].U.ki.wScan = ch;
        inputs[0].U.ki.dwFlags = KEYEVENTF_UNICODE;

        inputs[1].type = INPUT_KEYBOARD;
        inputs[1].U.ki.wVk = 0;
        inputs[1].U.ki.wScan = ch;
        inputs[1].U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;

        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while (($line = [Console]::In.ReadLine()) -ne $null) {
    $parts = $line.Split(' ')
    try {
        switch ($parts[0]) {
            "M" { [RemoteInputHelper]::Move([int]$parts[1], [int]$parts[2]) }
            "MD" { [RemoteInputHelper]::MouseButton([int]$parts[1], $true) }
            "MU" { [RemoteInputHelper]::MouseButton([int]$parts[1], $false) }
            "W" { [RemoteInputHelper]::Wheel([int]$parts[1]) }
            "KD" { [RemoteInputHelper]::KeyVk([uint16]$parts[1], $true) }
            "KU" { [RemoteInputHelper]::KeyVk([uint16]$parts[1], $false) }
            "UC" { [RemoteInputHelper]::UnicodeChar([uint16]$parts[1]) }
        }
    } catch {}
}
`;

class InputController {
  constructor() {
    this.platform = process.platform;
    this.ps = null;
    this.ready = false;
    this.queue = [];
    this.activeBounds = { x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1 };
  }

  setDisplayBounds(bounds) {
    if (bounds && bounds.width > 0 && bounds.height > 0) {
      this.activeBounds = bounds;
    }
  }

  init() {
    if (this.platform === 'win32') {
      this._initWindows();
    } else {
      this.ready = true;
    }
  }

  _initWindows() {
    if (this.ps) return;
    const encoded = Buffer.from(WIN_POWERSHELL_SCRIPT, 'utf16le').toString('base64');
    this.ps = spawn(
      'powershell.exe',
      ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    this.ps.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      if (text.includes('READY')) {
        this.ready = true;
        while (this.queue.length > 0) {
          this._sendWinLine(this.queue.shift());
        }
      }
    });

    this.ps.stderr.on('data', (err) => {
      console.error('[InputController PS stderr]:', err.toString().trim());
    });

    this.ps.on('exit', () => {
      this.ps = null;
      this.ready = false;
    });
  }

  _sendWinLine(line) {
    if (!this.ps) {
      this._initWindows();
    }
    if (!this.ready) {
      if (this.queue.length < 100) this.queue.push(line);
      return;
    }
    try {
      this.ps.stdin.write(line + '\n');
    } catch {}
  }

  _toScreenCoords(nx, ny) {
    const b = this.activeBounds;
    const clampedX = Math.max(0, Math.min(1, Number(nx) || 0));
    const clampedY = Math.max(0, Math.min(1, Number(ny) || 0));
    // En Windows con DPI scaling, SetCursorPos trabaja en píxeles físicos
    const scale = this.platform === 'win32' ? b.scaleFactor || 1 : 1;
    const x = Math.round((b.x + clampedX * b.width) * scale);
    const y = Math.round((b.y + clampedY * b.height) * scale);
    return { x, y };
  }

  handleEvent(evt) {
    if (!evt || !evt.kind) return;

    if (this.platform === 'win32') {
      this._handleWindows(evt);
    } else if (this.platform === 'linux') {
      this._handleLinux(evt);
    }
  }

  _handleWindows(evt) {
    switch (evt.kind) {
      case 'mousemove': {
        const { x, y } = this._toScreenCoords(evt.nx, evt.ny);
        this._sendWinLine(`M ${x} ${y}`);
        break;
      }
      case 'mousedown': {
        if (typeof evt.nx === 'number' && typeof evt.ny === 'number') {
          const { x, y } = this._toScreenCoords(evt.nx, evt.ny);
          this._sendWinLine(`M ${x} ${y}`);
        }
        this._sendWinLine(`MD ${Number(evt.button) || 0}`);
        break;
      }
      case 'mouseup': {
        if (typeof evt.nx === 'number' && typeof evt.ny === 'number') {
          const { x, y } = this._toScreenCoords(evt.nx, evt.ny);
          this._sendWinLine(`M ${x} ${y}`);
        }
        this._sendWinLine(`MU ${Number(evt.button) || 0}`);
        break;
      }
      case 'wheel': {
        // deltaY positivo en navegador = scroll hacia abajo = valor negativo en Windows
        const delta = evt.deltaY > 0 ? -120 : 120;
        this._sendWinLine(`W ${delta}`);
        break;
      }
      case 'keydown': {
        const hasCtrlOrAlt = Boolean(evt.ctrlKey || evt.altKey || evt.metaKey);
        const isPrintable = evt.key && evt.key.length === 1 && !hasCtrlOrAlt;

        if (isPrintable) {
          const codeUnit = evt.key.charCodeAt(0);
          this._sendWinLine(`UC ${codeUnit}`);
        } else {
          const vk = getWindowsVk(evt.code, evt.key);
          if (vk) {
            this._sendWinLine(`KD ${vk}`);
          }
        }
        break;
      }
      case 'keyup': {
        const hasCtrlOrAlt = Boolean(evt.ctrlKey || evt.altKey || evt.metaKey);
        const isPrintable = evt.key && evt.key.length === 1 && !hasCtrlOrAlt;
        if (!isPrintable) {
          const vk = getWindowsVk(evt.code, evt.key);
          if (vk) {
            this._sendWinLine(`KU ${vk}`);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  _handleLinux(evt) {
    // Soporte multiplataforma vía xdotool en Linux X11
    switch (evt.kind) {
      case 'mousemove': {
        const { x, y } = this._toScreenCoords(evt.nx, evt.ny);
        execFile('xdotool', ['mousemove', String(x), String(y)], () => {});
        break;
      }
      case 'mousedown': {
        const btn = evt.button === 2 ? '3' : evt.button === 1 ? '2' : '1';
        execFile('xdotool', ['mousedown', btn], () => {});
        break;
      }
      case 'mouseup': {
        const btn = evt.button === 2 ? '3' : evt.button === 1 ? '2' : '1';
        execFile('xdotool', ['mouseup', btn], () => {});
        break;
      }
      case 'wheel': {
        const btn = evt.deltaY > 0 ? '5' : '4';
        execFile('xdotool', ['click', btn], () => {});
        break;
      }
      case 'keydown': {
        if (evt.key && evt.key.length === 1 && !evt.ctrlKey && !evt.altKey && !evt.metaKey) {
          execFile('xdotool', ['type', '--delay', '0', evt.key], () => {});
        } else if (evt.key) {
          const map = {
            Enter: 'Return',
            Backspace: 'BackSpace',
            Escape: 'Escape',
            Tab: 'Tab',
            ArrowUp: 'Up',
            ArrowDown: 'Down',
            ArrowLeft: 'Left',
            ArrowRight: 'Right',
            Delete: 'Delete'
          };
          const xkey = map[evt.key];
          if (xkey) execFile('xdotool', ['key', xkey], () => {});
        }
        break;
      }
      default:
        break;
    }
  }

  dispose() {
    if (this.ps) {
      try {
        this.ps.stdin.end();
        this.ps.kill();
      } catch {}
      this.ps = null;
    }
  }
}

module.exports = { InputController };
