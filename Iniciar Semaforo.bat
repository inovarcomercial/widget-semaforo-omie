@echo off
rem Abre o widget do Semaforo (com servidor local e dados de exemplo).
rem Painel web: http://localhost:3333  |  Para fechar: botao direito no widget > Sair
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Instalando dependencias pela primeira vez...
  call npm install || (pause & exit /b 1)
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
