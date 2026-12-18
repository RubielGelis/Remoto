param(
  [string]$AuthKey = "",
  [string]$LocalMsiPath = ""
)

$ErrorActionPreference = "Stop"

$logDir = Join-Path $env:ProgramData "RemotoDesk"
if (-not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}
$logFile = Join-Path $logDir "tailscale-setup.log"

function Write-Log {
  param([string]$Message)
  $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
  $line = "[$ts] $Message"
  Add-Content -Path $logFile -Value $line -Encoding UTF8
}

function Find-TailscaleExe {
  $candidates = @(
    (Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Tailscale\tailscale.exe")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { return $c }
  }
  $cmd = Get-Command tailscale.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

try {
  Write-Log "Iniciando configuracion automatica de Tailscale para RemotoDesk..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  $tsExe = Find-TailscaleExe
  if (-not $tsExe) {
    $msiToInstall = $null

    if ($LocalMsiPath -and (Test-Path $LocalMsiPath)) {
      Write-Log "Usando instalador local MSI: $LocalMsiPath"
      $msiToInstall = $LocalMsiPath
    } else {
      $msiUrl = "https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi"
      $msiToInstall = Join-Path $env:TEMP "tailscale-setup-latest-amd64.msi"
      Write-Log "Descargando Tailscale desde $msiUrl..."
      Invoke-WebRequest -Uri $msiUrl -OutFile $msiToInstall -UseBasicParsing -TimeoutSec 120
      Write-Log "Descarga completada: $msiToInstall"
    }

    $msiLog = Join-Path $logDir "tailscale-msi.log"
    Write-Log "Instalando Tailscale silenciosamente..."
    $proc = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$msiToInstall`" /qn /norestart /l*v `"$msiLog`"" -Wait -PassThru
    Write-Log "msiexec finalizo con codigo: $($proc.ExitCode)"

    if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
      throw "msiexec fallo con codigo $($proc.ExitCode)"
    }

    # Limpiar MSI temporal si fue descargado
    if (-not ($LocalMsiPath -and (Test-Path $LocalMsiPath))) {
      Remove-Item -Path $msiToInstall -Force -ErrorAction SilentlyContinue
    }

    $tsExe = Find-TailscaleExe
  } else {
    Write-Log "Tailscale ya se encuentra instalado en: $tsExe"
  }

  if (-not $tsExe) {
    throw "No se encontro tailscale.exe tras la instalacion."
  }

  # Esperar a que el servicio Tailscale este activo
  $svcReady = $false
  for ($i = 0; $i -lt 20; $i++) {
    $svc = Get-Service -Name "Tailscale" -ErrorAction SilentlyContinue
    if ($svc) {
      if ($svc.Status -ne "Running") {
        try { Start-Service -Name "Tailscale" -ErrorAction SilentlyContinue } catch {}
      }
      $svc.Refresh()
      if ($svc.Status -eq "Running") {
        $svcReady = $true
        break
      }
    }
    Start-Sleep -Seconds 1
  }
  Write-Log "Estado del servicio Tailscale listo: $svcReady"

  $cleanKey = ($AuthKey | Out-String).Trim()
  if ($cleanKey -and $cleanKey -like "tskey-*") {
    Write-Log "Conectando equipo automaticamente a Tailnet (modo unattended)..."
    $upProc = Start-Process -FilePath $tsExe -ArgumentList "up --authkey=`"$cleanKey`" --unattended --accept-routes=false" -Wait -PassThru -WindowStyle Hidden
    Write-Log "tailscale up finalizo con codigo: $($upProc.ExitCode)"
  } else {
    Write-Log "No se configuro Tailscale Auth Key en el instalador. Tailscale quedo instalado listo para iniciar sesion."
  }

  Write-Log "Configuracion de Tailscale completada."
  exit 0
} catch {
  Write-Log "ERROR: $($_.Exception.Message)"
  # No abortar la instalacion principal de RemotoDesk si no hay Internet o falla Tailscale
  exit 0
}
