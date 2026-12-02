"""Cola de procesado en segundo plano: descarga → compresión HLS → subtítulos → capítulos."""
import logging
import queue
import threading
import time
import traceback
from pathlib import Path
from urllib.parse import unquote, urlparse

import httpx

from . import chapters, library, transcode, transcribe

log = logging.getLogger("worker")
_queue: "queue.Queue[str]" = queue.Queue()
MAX_DOWNLOAD_BYTES = 4 * 1024**3


def enqueue(vid: str) -> None:
    _queue.put(vid)


def start() -> None:
    threading.Thread(target=_loop, name="worker", daemon=True).start()
    # Si la aplicación se cerró a medias, retoma los vídeos pendientes.
    # También completa los vídeos procesados con una versión anterior que no tienen miniaturas.
    for meta in reversed(library.list_all()):
        if meta["status"] in ("queued", "processing") or (meta["status"] == "ready" and "sprite" not in meta):
            enqueue(meta["id"])


def _loop() -> None:
    while True:
        vid = _queue.get()
        try:
            process(vid)
        except Exception as exc:
            log.error("Error procesando %s\n%s", vid, traceback.format_exc())
            if library.load(vid):
                meta = library.load(vid)
                step = meta.get("step")
                library.update(vid, status="error", error=str(exc), steps={step: "error"} if step else {})


def _progress(vid: str):
    last = [0.0]

    def report(pct: float) -> None:
        now = time.monotonic()
        if now - last[0] > 0.5:  # no escribir en disco más de dos veces por segundo
            last[0] = now
            library.update(vid, progress=round(pct, 1))

    return report


def process(vid: str) -> None:
    meta = library.load(vid)
    if meta is None:
        return
    d = library.video_dir(vid)
    library.update(vid, status="processing", error=None)

    # 1. Descarga (solo si se añadió por URL)
    if not meta.get("source"):
        library.update(vid, step="download", progress=0)
        filename, page_title = _download(meta["source_url"], d, _progress(vid))
        meta = library.update(vid, source=filename,
                              **({"title": page_title} if page_title and meta.get("auto_title") else {}))
    src = d / meta["source"]

    # 2. Análisis del original y compresión a HLS en varias calidades
    if meta["steps"]["video"] != "done":
        info = transcode.probe(src)
        library.update(vid, step="video", progress=0, steps={"video": "running"},
                       info=info, duration=info["duration"], source_size=src.stat().st_size)
        t0 = time.monotonic()
        transcode.thumbnail(src, d / "thumb.jpg", info["duration"])
        renditions = transcode.to_hls(src, d / "hls", info, _progress(vid))
        meta = library.update(vid, renditions=renditions, steps={"video": "done"},
                              timings={**meta.get("timings", {}), "video": round(time.monotonic() - t0, 1)})

    # 2b. Material visual para la línea de tiempo: forma de onda y miniaturas
    if "sprite" not in meta:
        has_wave = meta["info"]["has_audio"] and transcode.waveform(src, d / "waveform.png")
        meta = library.update(vid, waveform=bool(has_wave),
                              sprite=transcode.sprite(src, d / "sprite.jpg", meta["duration"]))

    # 3. Transcripción con Whisper → subtítulos
    if meta["steps"]["subtitles"] != "done":
        if not meta["info"]["has_audio"]:
            meta = library.update(vid, steps={"subtitles": "skipped", "chapters": "skipped"})
        else:
            library.update(vid, step="subtitles", progress=0, steps={"subtitles": "running"})
            t0 = time.monotonic()
            segments, language = transcribe.transcribe(src, meta["duration"], _progress(vid), meta.get("title"))
            library.write_json(vid, "transcript.json", segments)
            transcribe.write_vtt(transcribe.build_cues(segments), d / "subtitles.vtt")
            meta = library.update(vid, language=language, steps={"subtitles": "done"},
                                  timings={**meta.get("timings", {}), "subtitles": round(time.monotonic() - t0, 1)})

    # 4. Capítulos y resumen
    if meta["steps"]["chapters"] not in ("done", "skipped"):
        library.update(vid, step="chapters", progress=0, steps={"chapters": "running"})
        t0 = time.monotonic()
        segments = library.read_json(vid, "transcript.json", [])
        result = chapters.make_chapters(segments, meta["duration"], meta["title"], meta.get("language"))
        meta = library.update(vid, chapters=result["chapters"], summary=result["summary"],
                              chapters_source=result["source"], steps={"chapters": "done"},
                              timings={**meta.get("timings", {}), "chapters": round(time.monotonic() - t0, 1)})

    library.update(vid, status="ready", step=None, progress=100)


def _download(url: str, dest_dir: Path, on_progress) -> tuple[str, str | None]:
    """Descarga el vídeo. Devuelve el nombre del fichero y, si lo hay, el título de la página.

    Un enlace directo a un fichero se baja tal cual. Si la URL es una página web (YouTube,
    Vimeo, Twitch, la web de una universidad...), se usa yt-dlp para sacar el vídeo de ella.
    """
    name = Path(unquote(urlparse(url).path)).name or "video"
    ext = Path(name).suffix.lower() if Path(name).suffix else ".mp4"
    filename = "source" + ext
    done = 0
    with httpx.stream("GET", url, follow_redirects=True, timeout=60,
                      headers={"User-Agent": "Mozilla/5.0 StreamIA"}) as r:
        kind = r.headers.get("content-type", "").split(";")[0].strip().lower()
        if r.status_code in (403, 405) or kind.startswith("text/") or "html" in kind:
            return _download_page(url, dest_dir, on_progress)
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        with open(dest_dir / filename, "wb") as f:
            for chunk in r.iter_bytes(1024 * 256):
                done += len(chunk)
                if done > MAX_DOWNLOAD_BYTES:
                    raise ValueError("El fichero supera el tamaño máximo (4 GB).")
                f.write(chunk)
                if total:
                    on_progress(done / total * 100)
    return filename, None


def _download_page(url: str, dest_dir: Path, on_progress) -> tuple[str, str | None]:
    import yt_dlp  # importación diferida: solo se necesita para páginas de vídeo

    def hook(d):
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if d.get("status") == "downloading" and total:
            on_progress(min(99.0, d["downloaded_bytes"] / total * 100))

    options = {
        "outtmpl": str(dest_dir / "source.%(ext)s"),
        # Hasta 1080p. Sitios como YouTube dan el vídeo y el audio por separado: yt-dlp los une
        # con el mismo ffmpeg que usa la aplicación, así que no hay que instalar nada más.
        "format": "bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
        "merge_output_format": "mp4",
        "ffmpeg_location": transcode.FFMPEG,
        "noplaylist": True, "quiet": True, "no_warnings": True, "noprogress": True,
        "progress_hooks": [hook], "max_filesize": MAX_DOWNLOAD_BYTES,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        path = Path(ydl.prepare_filename(info))
    if not path.exists():
        raise ValueError("No se ha podido descargar un vídeo de esa página.")
    return path.name, info.get("title")
