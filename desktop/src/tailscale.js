const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findTailscaleBinary() {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Tailscale', 'tailscale.exe')
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return 'tailscale.exe';
  }
  return 'tailscale';
}

function isTailscaleInstalled() {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Tailscale', 'tailscale.exe')
    ];
    return candidates.some((c) => fs.existsSync(c));
  }
  return true;
}

function findSetupScript(appExePath) {
  const candidates = [
    appExePath ? path.join(path.dirname(appExePath), 'setup-tailscale.ps1') : '',
    path.resolve(__dirname, '..', '..', 'installer', 'setup-tailscale.ps1')
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function buildFallbackSetupScript() {
  return `param([string]$AuthKey = "")
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$tsExe = @(
  (Join-Path $env:ProgramFiles "Tailscale\\tailscale.exe"),
  (Join-Path \${env:ProgramFiles(x86)} "Tailscale\\tailscale.exe")
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $tsExe) {
  $msi = Join-Path $env:TEMP "tailscale-setup-latest-amd64.msi"
  Invoke-WebRequest -Uri "https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi" -OutFile $msi -UseBasicParsing -TimeoutSec 120
  $p = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i \`"$msi\`" /qn /norestart" -Wait -PassThru
  Remove-Item -Path $msi -Force -ErrorAction SilentlyContinue
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { exit $p.ExitCode }
  $tsExe = Join-Path $env:ProgramFiles "Tailscale\\tailscale.exe"
}
for ($i = 0; $i -lt 20; $i++) {
  $svc = Get-Service -Name "Tailscale" -ErrorAction SilentlyContinue
  if ($svc) {
    if ($svc.Status -ne "Running") { try { Start-Service -Name "Tailscale" -ErrorAction SilentlyContinue } catch {} }
    $svc.Refresh()
    if ($svc.Status -eq "Running") { break }
  }
  Start-Sleep -Seconds 1
}
$cleanKey = ($AuthKey | Out-String).Trim()
if ($cleanKey -and $cleanKey -like "tskey-*") {
  $up = Start-Process -FilePath $tsExe -ArgumentList "up --authkey=\`"$cleanKey\`" --unattended --accept-routes=false --force-reauth" -Wait -PassThru -WindowStyle Hidden
  exit $up.ExitCode
}
exit 0
`;
}

function connectTailscaleWithKey(authKey, appExePath = '') {
  const cleanKey = String(authKey || '').trim();
  if (!cleanKey || !/^tskey-[a-zA-Z0-9_-]+$/.test(cleanKey)) {
    return Promise.resolve({
      ok: false,
      error: 'Clave inválida. Debe empezar por tskey-auth-... (sin espacios).'
    });
  }

  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, error: 'Instalación automática solo disponible en Windows.' });
  }

  return new Promise((resolve) => {
    let scriptPath = findSetupScript(appExePath);
    let tempScript = null;
    if (!scriptPath) {
      tempScript = path.join(os.tmpdir(), `remotodesk-ts-${Date.now()}.ps1`);
      fs.writeFileSync(tempScript, buildFallbackSetupScript(), 'utf-8');
      scriptPath = tempScript;
    }

    // Si Tailscale ya está instalado y queremos reemplazar la clave, forzamos reautenticación con --force-reauth
    const psCmd = isTailscaleInstalled()
      ? `$p = Start-Process -FilePath "${findTailscaleBinary()}" -ArgumentList 'up --authkey="${cleanKey}" --unattended --accept-routes=false --force-reauth' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`
      : `$p = Start-Process -FilePath "powershell.exe" -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${scriptPath}" -AuthKey "${cleanKey}"' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;

    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 180000, windowsHide: true },
      (err) => {
        if (tempScript) {
          try { fs.unlinkSync(tempScript); } catch {}
        }
        if (err) {
          return resolve({
            ok: false,
            error: err.message || 'No se pudo instalar/conectar Tailscale (¿cancelaste el permiso de administrador?).'
          });
        }
        resolve({ ok: true });
      }
    );
  });
}

function pickIpv4(ips) {
  if (!Array.isArray(ips)) return '';
  return ips.find((ip) => typeof ip === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) || ips[0] || '';
}

function getTailscaleStatus() {
  const bin = findTailscaleBinary();
  return new Promise((resolve) => {
    execFile(bin, ['status', '--json'], { timeout: 3500, windowsHide: true }, (err, stdout) => {
      if (err) {
        const installed = err.code !== 'ENOENT';
        return resolve({
          installed,
          running: false,
          selfIp: '',
          selfName: '',
          peers: [],
          error: installed ? err.message : 'not-installed'
        });
      }

      try {
        const data = JSON.parse(stdout || '{}');
        const backendState = String(data.BackendState || '');
        const running = backendState === 'Running';
        const self = data.Self || {};
        const selfIp = pickIpv4(self.TailscaleIPs);
        const selfName = self.HostName || (self.DNSName ? String(self.DNSName).split('.')[0] : '');

        const peers = [];
        if (data.Peer && typeof data.Peer === 'object') {
          for (const peer of Object.values(data.Peer)) {
            if (!peer || !peer.TailscaleIPs) continue;
            const ip = pickIpv4(peer.TailscaleIPs);
            if (!ip || ip === selfIp) continue;
            const rawName = peer.HostName || (peer.DNSName ? String(peer.DNSName).split('.')[0] : ip);
            peers.push({
              name: String(rawName).slice(0, 60),
              ip,
              os: peer.OS || '',
              online: Boolean(peer.Online)
            });
          }
        }

        // Mostrar primero los equipos en línea, ordenados por nombre
        peers.sort((a, b) => {
          if (a.online !== b.online) return a.online ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

        resolve({
          installed: true,
          running,
          backendState,
          selfIp,
          selfName,
          peers
        });
      } catch (parseErr) {
        resolve({
          installed: true,
          running: false,
          selfIp: '',
          selfName: '',
          peers: [],
          error: parseErr.message
        });
      }
    });
  });
}

module.exports = { getTailscaleStatus, connectTailscaleWithKey };
