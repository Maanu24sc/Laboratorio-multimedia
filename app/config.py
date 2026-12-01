"""Configuración de la aplicación (se puede cambiar con variables de entorno o un fichero .env)."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
# En Windows sin modo desarrollador la caché de modelos no puede usar enlaces simbólicos: el aviso no aporta nada.
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

# Carpetas
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", ROOT / "media")).resolve()
WEB_DIR = ROOT / "web"
MEDIA_DIR.mkdir(parents=True, exist_ok=True)

# Servidor
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8000"))
OPEN_BROWSER = os.getenv("OPEN_BROWSER", "1") == "1"

# Transcripción (Whisper en local). Modelos: tiny, base, small, medium...
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")
WHISPER_LANGUAGE = os.getenv("WHISPER_LANGUAGE") or None  # None = detección automática

# Capítulos con IA (opcional). Sin clave se usa el método local.
CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-opus-5-5")


def claude_enabled() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY"))
