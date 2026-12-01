@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

title RemotoDesk - Compilar y Ejecutar

:: Verificar Node.js
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] No se encontro Node.js en el PATH.
    echo Instala Node.js LTS desde https://nodejs.org/ y vuelve a intentar.
    pause
    exit /b 1
)

:: Instalar dependencias si faltan
if not exist "server\node_modules" (
    echo [1/2] Instalando dependencias del servidor...
    call npm --prefix server install
    if errorlevel 1 (
        echo [ERROR] Fallo la instalacion del servidor.
        pause
        exit /b 1
    )
)

if not exist "desktop\node_modules" (
    echo [2/2] Instalando dependencias de la app de escritorio...
    call npm --prefix desktop install
    if errorlevel 1 (
        echo [ERROR] Fallo la instalacion de la app de escritorio.
        pause
        exit /b 1
    )
)

:MENU
cls
echo ========================================================
echo                   REMOTODESK - WINDOWS
echo ========================================================
echo.
echo   1. Ejecutar Servidor + App de Escritorio
echo   2. Modo Prueba Local (Servidor + 2 Instancias de App)
echo   3. Compilar ejecutable .EXE (Instalador y Portable)
echo   4. Solo iniciar Servidor de Senalizacion
echo   5. Solo abrir App de Escritorio
echo   6. Reinstalar dependencias (npm install)
echo   0. Salir
echo.
set /p "OPT=Selecciona una opcion [1-6, 0 para salir]: "

if "%OPT%"=="1" goto RUN_NORMAL
if "%OPT%"=="2" goto RUN_TEST
if "%OPT%"=="3" goto BUILD_EXE
if "%OPT%"=="4" goto RUN_SERVER_ONLY
if "%OPT%"=="5" goto RUN_DESKTOP_ONLY
if "%OPT%"=="6" goto REINSTALL
if "%OPT%"=="0" exit /b 0
goto MENU

:RUN_NORMAL
echo.
echo Iniciando Servidor de Senalizacion...
start "RemotoDesk - Servidor" cmd /k "cd /d "%~dp0server" && npm start"
timeout /t 2 /nobreak >nul
echo Iniciando RemotoDesk Desktop...
start "RemotoDesk - App" cmd /c "cd /d "%~dp0desktop" && npm start"
echo.
echo Listo. Puedes cerrar esta ventana o volver al menu.
pause
goto MENU

:RUN_TEST
echo.
echo Iniciando Servidor de Senalizacion...
start "RemotoDesk - Servidor" cmd /k "cd /d "%~dp0server" && npm start"
timeout /t 2 /nobreak >nul
echo Iniciando Instancia 1...
start "RemotoDesk - Instancia 1" cmd /c "cd /d "%~dp0desktop" && npm start"
timeout /t 2 /nobreak >nul
echo Iniciando Instancia 2...
start "RemotoDesk - Instancia 2" cmd /c "cd /d "%~dp0desktop" && npm run start:second"
echo.
echo Listo. Ambas instancias abiertas para pruebas locales.
pause
goto MENU

:BUILD_EXE
echo.
echo Verificando electron-builder...
if not exist "desktop\node_modules\.bin\electron-builder.cmd" (
    echo Instalando electron-builder...
    call npm --prefix desktop install
    if errorlevel 1 (
        echo [ERROR] No se pudo instalar electron-builder.
        pause
        goto MENU
    )
)
echo.
echo Compilando instalador y ejecutable portable para Windows...
call npm --prefix desktop run build:win
if errorlevel 1 (
    echo.
    echo [ERROR] Ocurrio un error durante la compilacion.
    pause
    goto MENU
)
echo.
echo ========================================================
echo   COMPILACION EXITOSA
echo   Archivos generados en: %~dp0desktop\dist
echo ========================================================
explorer "%~dp0desktop\dist"
pause
goto MENU

:RUN_SERVER_ONLY
echo.
start "RemotoDesk - Servidor" cmd /k "cd /d "%~dp0server" && npm start"
goto MENU

:RUN_DESKTOP_ONLY
echo.
start "RemotoDesk - App" cmd /c "cd /d "%~dp0desktop" && npm start"
goto MENU

:REINSTALL
echo.
echo Reinstalando dependencias de server y desktop...
call npm run install:all
pause
goto MENU
