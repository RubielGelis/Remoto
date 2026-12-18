@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

title RemotoDesk - Crear InstaladorRemoto.exe (Inno Setup 6)

echo ========================================================
echo   GENERADOR DE INSTALADOR - REMOTODESK P2P (INNO SETUP 6)
echo   (Sin servidor requerido - LAN directo + Internet P2P)
echo ========================================================
echo.

:: 1. Verificar Node.js
where node >nul 2>nul
if errorlevel 1 goto NO_NODE

:: 2. Localizar ISCC.exe (Inno Setup 6)
set "ISCC="
if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not defined ISCC goto SEARCH_PATH
goto CHECK_ISCC

:SEARCH_PATH
for /f "delims=" %%I in ('where ISCC.exe 2^>nul') do set "ISCC=%%I"

:CHECK_ISCC
if not defined ISCC goto NO_ISCC
echo [OK] Inno Setup 6 encontrado en: "!ISCC!"
echo.

:: 3. Verificar dependencias de desktop (incluyendo electron-builder)
if exist "desktop\node_modules\.bin\electron-builder.cmd" goto PACK_APP
echo [1/3] Instalando dependencias de desktop (incluye electron-builder)...
call npm --prefix desktop install
if errorlevel 1 goto ERR_NPM
goto PACK_APP

:PACK_APP
echo [1/3] Dependencias de desktop listas.
echo.
:: Cerrar instancias abiertas de RemotoDesk.exe para evitar bloqueo de archivos
taskkill /F /IM RemotoDesk.exe >nul 2>nul
if not errorlevel 1 (
    echo [INFO] Se cerraron instancias abiertas de RemotoDesk.exe.
    timeout /t 2 /nobreak >nul
)
echo [2/3] Empaquetando RemotoDesk (win-unpacked)...
call npm --prefix desktop run pack:win
if errorlevel 1 goto ERR_PACK

if not exist "desktop\dist\win-unpacked\RemotoDesk.exe" goto NO_EXE

:: 5. Leer Tailscale Auth Key opcional desde installer\tailscale.env
set "TS_AUTH_KEY="
if exist "installer\tailscale.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("installer\tailscale.env") do (
        if /i "%%A"=="TAILSCALE_AUTH_KEY" set "TS_AUTH_KEY=%%B"
    )
)
if defined TS_AUTH_KEY (
    echo [OK] Tailscale Auth Key detectada en installer\tailscale.env ^(auto-conexion activada^).
) else (
    echo [AVISO] No se encontro installer\tailscale.env con TAILSCALE_AUTH_KEY.
    echo         Tailscale se instalara automaticamente, pero pedira iniciar sesion una vez.
    echo         Copia installer\tailscale.env.example a installer\tailscale.env para auto-conexion 100%% desatendida.
)

:: 6. Compilar InstaladorRemoto.exe con Inno Setup 6
echo.
echo [3/3] Compilando InstaladorRemoto.exe con Inno Setup 6...
if not exist "dist-installer" mkdir "dist-installer"
"!ISCC!" "/DTailscaleAuthKey=!TS_AUTH_KEY!" "installer\RemotoDesk.iss"
if errorlevel 1 goto ERR_INNO

echo.
echo ========================================================
echo   INSTALADOR GENERADO EXITOSAMENTE
echo   Archivo: %~dp0dist-installer\InstaladorRemoto.exe
echo ========================================================
explorer "%~dp0dist-installer"
pause
exit /b 0

:NO_NODE
echo [ERROR] No se encontro Node.js en el PATH.
echo Instala Node.js LTS desde https://nodejs.org/ y vuelve a intentar.
pause
exit /b 1

:NO_ISCC
echo [ERROR] No se encontro Inno Setup 6 (ISCC.exe).
echo Descargalo e instalalo desde: https://jrsoftware.org/isdl.php
echo Rutas buscadas:
echo   - !ProgramFiles(x86)!\Inno Setup 6\ISCC.exe
echo   - !ProgramFiles!\Inno Setup 6\ISCC.exe
echo   - !LOCALAPPDATA!\Programs\Inno Setup 6\ISCC.exe
pause
exit /b 1

:ERR_NPM
echo [ERROR] Fallo npm install en desktop.
pause
exit /b 1

:ERR_PACK
echo [ERROR] Fallo el empaquetado con electron-builder.
echo Consejo: si aparece error de enlaces simbolicos, ejecuta este .bat como Administrador.
pause
exit /b 1

:NO_EXE
echo [ERROR] No se encontro desktop\dist\win-unpacked\RemotoDesk.exe
pause
exit /b 1

:ERR_INNO
echo [ERROR] Inno Setup 6 fallo al compilar installer\RemotoDesk.iss
pause
exit /b 1
