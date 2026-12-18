; Script de Inno Setup 6 para RemotoDesk
; Genera: dist-installer\InstaladorRemoto.exe

#define MyAppName "RemotoDesk"
#define MyAppVersion "1.2.0"
#define MyAppPublisher "RemotoDesk"
#define MyAppExeName "RemotoDesk.exe"
#ifndef TailscaleAuthKey
  #define TailscaleAuthKey ""
#endif
#define HasLocalTailscaleMsi FileExists("deps\tailscale-setup-amd64.msi")

[Setup]
AppId={{8E4C7A2F-5D3B-4B91-9A12-7F3E2D6C8B10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=..\dist-installer
OutputBaseFilename=InstaladorRemoto
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "tailscale"; Description: "Instalar y configurar red mesh Tailscale automáticamente (conectar entre redes sin TURN)"; GroupDescription: "Red Mesh (Internet):"

[Files]
Source: "..\desktop\dist\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "setup-tailscale.ps1"; DestDir: "{app}"; Flags: ignoreversion
#if HasLocalTailscaleMsi
Source: "deps\tailscale-setup-amd64.msi"; DestDir: "{tmp}"; Flags: deleteafterinstall; Tasks: tailscale
#endif

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""RemotoDesk P2P"""; Flags: runhidden; StatusMsg: "Configurando firewall para conexión P2P sin servidor..."
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""RemotoDesk P2P"" dir=in action=allow program=""{app}\{#MyAppExeName}"" enable=yes profile=any"; Flags: runhidden; StatusMsg: "Configurando firewall para conexión P2P sin servidor..."
#if HasLocalTailscaleMsi
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\setup-tailscale.ps1"" -AuthKey ""{#TailscaleAuthKey}"" -LocalMsiPath ""{tmp}\tailscale-setup-amd64.msi"""; Flags: runhidden waituntilterminated; Tasks: tailscale; StatusMsg: "Instalando y conectando red mesh Tailscale (esto puede tardar unos segundos)..."
#else
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\setup-tailscale.ps1"" -AuthKey ""{#TailscaleAuthKey}"""; Flags: runhidden waituntilterminated; Tasks: tailscale; StatusMsg: "Descargando e instalando red mesh Tailscale (esto puede tardar unos segundos)..."
#endif
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""RemotoDesk P2P"""; Flags: runhidden; RunOnceId: "RemoveRemotoDeskFirewallRule"
