#!/usr/bin/env sh
# Arranca StreamIA en Linux o macOS: crea el entorno, instala dependencias y abre el navegador.
set -e
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
  echo "[1/3] Creando el entorno virtual de Python..."
  python3 -m venv .venv
fi
echo "[2/3] Instalando dependencias (la primera vez tarda unos minutos)..."
.venv/bin/python -m pip install -q --disable-pip-version-check -r requirements.txt
echo "[3/3] Arrancando la aplicación..."
exec .venv/bin/python -m app
