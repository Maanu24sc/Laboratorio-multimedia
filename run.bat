@echo off
rem Arranca StreamIA en Windows: crea el entorno, instala dependencias y abre el navegador.
setlocal
cd /d "%~dp0"

set "PY=python"
where py >nul 2>nul && set "PY=py -3"

if not exist ".venv\Scripts\python.exe" (
  echo [1/3] Creando el entorno virtual de Python...
  %PY% -m venv .venv || goto :error
)
echo [2/3] Instalando dependencias (la primera vez tarda unos minutos)...
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt || goto :error
echo [3/3] Arrancando la aplicacion...
".venv\Scripts\python.exe" -m app
goto :eof

:error
echo.
echo Ha habido un error. Comprueba que tienes Python 3.10 o superior instalado (python.org).
pause
