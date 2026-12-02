"""Servidor web: API REST de la aplicación + entrega del vídeo por HLS + interfaz web."""
import asyncio
import logging
import mimetypes
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import library, search, worker
from .config import CLAUDE_MODEL, MEDIA_DIR, WEB_DIR, WHISPER_MODEL, claude_enabled

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
for noisy in ("httpx", "httpx2", "httpcore", "huggingface_hub", "faster_whisper"):
    logging.getLogger(noisy).setLevel(logging.WARNING)

# Tipos MIME del streaming (en Windows el registro a veces los tiene mal).
for ext, mime in {".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".vtt": "text/vtt",
                  ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml"}.items():
    mimetypes.add_type(mime, ext)

VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".flv", ".wmv", ".mpeg", ".mpg", ".ts"}


@asynccontextmanager
async def lifespan(_app):
    worker.start()
    yield


app = FastAPI(title="StreamIA", description="Reproductor HLS con subtítulos, capítulos y búsqueda por IA",
              lifespan=lifespan)


def _get(vid: str) -> dict:
    meta = library.load(vid)
    if meta is None:
        raise HTTPException(404, "Vídeo no encontrado")
    return meta


@app.get("/api/system")
def system_info():
    return {"whisper_model": WHISPER_MODEL, "claude": claude_enabled(),
            "claude_model": CLAUDE_MODEL if claude_enabled() else None}


@app.get("/api/videos")
def list_videos():
    return library.list_all()


@app.post("/api/videos", status_code=201)
def upload_video(file: UploadFile = File(...), title: str = Form("")):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in VIDEO_EXTENSIONS:
        raise HTTPException(400, f"Formato no admitido ({ext or 'sin extensión'}).")
    meta = library.new_video(title.strip() or Path(file.filename).stem, source="source" + ext)
    with open(library.video_dir(meta["id"]) / meta["source"], "wb") as f:
        shutil.copyfileobj(file.file, f, 1024 * 1024)
    worker.enqueue(meta["id"])
    return meta


class UrlIn(BaseModel):
    url: str
    title: str = ""


@app.post("/api/videos/url", status_code=201)
def add_from_url(body: UrlIn):
    if not body.url.lower().startswith(("http://", "https://")):
        raise HTTPException(400, "La URL tiene que empezar por http:// o https://")
    path = Path(body.url.split("?")[0])
    # Enlace a un fichero: su nombre. Página web (YouTube...): provisional hasta saber su título
    name = path.stem if path.suffix else "Vídeo de " + (urlparse(body.url).hostname or "Internet").removeprefix("www.")
    # Si no se da título, se usa el de la página del vídeo cuando lo descargue yt-dlp
    meta = library.new_video(body.title.strip() or name, source=None, source_url=body.url,
                             auto_title=not body.title.strip())
    worker.enqueue(meta["id"])
    return meta


@app.get("/api/videos/{vid}")
def get_video(vid: str):
    return _get(vid)


@app.delete("/api/videos/{vid}", status_code=204)
def delete_video(vid: str):
    meta = _get(vid)
    if meta["status"] == "processing":
        raise HTTPException(409, "No se puede borrar mientras se está procesando.")
    library.delete(vid)


@app.get("/api/videos/{vid}/transcript")
def get_transcript(vid: str):
    _get(vid)
    return library.read_json(vid, "transcript.json", [])


@app.get("/api/videos/{vid}/search")
def search_in_video(vid: str, q: str):
    _get(vid)
    return search.search_segments(library.read_json(vid, "transcript.json", []), q)


@app.get("/api/search")
def search_all(q: str):
    """Busca en lo que se dice en todos los vídeos de la biblioteca."""
    out = []
    for meta in library.list_all():
        if meta["steps"].get("subtitles") != "done":
            continue
        hits = search.search_segments(library.read_json(meta["id"], "transcript.json", []), q, limit=20)
        if hits:
            out.append({"id": meta["id"], "title": meta["title"], "duration": meta.get("duration"), "hits": hits})
    return out


@app.get("/media/{vid}/hls/{path:path}")
async def hls_file(vid: str, path: str, kbps: int = Query(0, ge=0, le=100_000)):
    """Sirve la lista maestra, las listas de cada calidad y los segmentos.

    Con ?kbps=N el segmento se envía a N kbit/s como máximo: así se simula una red lenta
    y se ve en directo cómo el reproductor baja de calidad (streaming adaptativo).
    """
    if not library.valid_id(vid):
        raise HTTPException(404)
    base = (library.video_dir(vid) / "hls").resolve()
    file = (base / path).resolve()
    if not file.is_relative_to(base) or not file.is_file():
        raise HTTPException(404)
    media_type = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    if not kbps or file.suffix != ".ts":
        return FileResponse(file, media_type=media_type)

    async def throttled():
        chunk = 16 * 1024
        delay = chunk * 8 / (kbps * 1000)  # segundos que tarda un bloque a esa velocidad
        with open(file, "rb") as f:
            while data := f.read(chunk):
                yield data
                await asyncio.sleep(delay)

    return StreamingResponse(throttled(), media_type=media_type,
                             headers={"Content-Length": str(file.stat().st_size), "Cache-Control": "no-store"})


# Ficheros del vídeo (subtítulos, miniatura) y la interfaz web.
app.mount("/media", StaticFiles(directory=MEDIA_DIR), name="media")
app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")


@app.middleware("http")
async def revalidate_web(request, call_next):
    """La interfaz (HTML, CSS, JS) se revalida siempre: tras actualizar la aplicación el navegador
    no se queda con una versión vieja. Si no ha cambiado, el servidor responde 304 sin reenviarla."""
    response = await call_next(request)
    path = request.url.path
    if not path.startswith(("/api/", "/media/")) and "cache-control" not in response.headers:
        response.headers["Cache-Control"] = "no-cache"
    return response
