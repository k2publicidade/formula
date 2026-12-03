@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Instale Node.js 24 ou superior para iniciar.
  pause
  exit /b 1
)
echo Formula 1 World - ambiente local de homologacao
echo Abra http://127.0.0.1:3100 no navegador deste computador.
echo Mantenha esta janela aberta enquanto utilizar o sistema.
node server.js
if errorlevel 1 pause
