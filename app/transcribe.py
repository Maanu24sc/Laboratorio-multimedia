"""Transcripción automática con Whisper (faster-whisper, en local) y generación de subtítulos WebVTT."""
import os
import subprocess
import threading
from pathlib import Path

from .config import WHISPER_LANGUAGE, WHISPER_MODEL

_model = None
_model_lock = threading.Lock()


def _get_model():
    global _model
    with _model_lock:
        if _model is None:
            from faster_whisper import WhisperModel  # importación diferida: tarda en cargar

            # La primera vez descarga el modelo (small ≈ 460 MB) y lo guarda en caché.
            _model = WhisperModel(
                WHISPER_MODEL, device="cpu", compute_type="int8", cpu_threads=min(8, os.cpu_count() or 4)
            )
        return _model


def load_audio(src: Path):
    """Extrae el audio con ffmpeg como Whisper lo necesita: mono, 16 kHz, muestras float32."""
    import numpy as np

    from .transcode import FFMPEG, _NO_WINDOW

    proc = subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000",
         "-f", "f32le", "-"],
        capture_output=True, check=True, creationflags=_NO_WINDOW,
    )
    return np.frombuffer(proc.stdout, dtype=np.float32)


def transcribe(src: Path, duration: float, on_progress, title: str | None = None) -> tuple[list[dict], str]:
    """Devuelve los segmentos con tiempos por palabra y el idioma detectado.

    El título del vídeo se pasa a Whisper como contexto (initial_prompt): le ayuda a acertar
    con los nombres propios y las palabras clave del tema.
    """
    model = _get_model()
    audio = load_audio(src)
    segments, info = model.transcribe(
        audio, language=WHISPER_LANGUAGE, vad_filter=True, word_timestamps=True, beam_size=5,
        initial_prompt=f"{title}." if title else None,
    )
    result = []
    for seg in segments:
        words = [
            {"w": w.word, "s": round(w.start, 2), "e": round(w.end, 2)} for w in (seg.words or [])
        ]
        result.append(
            {"start": round(seg.start, 2), "end": round(seg.end, 2), "text": seg.text.strip(), "words": words}
        )
        if duration:
            on_progress(min(99.0, seg.end / duration * 100))
    return result, info.language


# ---------- Subtítulos ----------

MAX_CHARS = 84  # dos líneas de ~42 caracteres
MAX_SECONDS = 6.0
MAX_GAP = 1.0


def build_cues(segments: list[dict]) -> list[dict]:
    """Agrupa las palabras en subtítulos cortos y legibles.

    Se trabaja sobre todas las palabras seguidas (no por segmentos de Whisper, que a veces cortan
    a mitad de frase) y se corta en finales de frase, pausas o al llegar al tamaño máximo.
    """
    words = []
    for seg in segments:
        words += seg["words"] or [{"w": " " + seg["text"], "s": seg["start"], "e": seg["end"]}]
    cues, current = [], []
    for w in words:
        if current:
            too_long = len(_join(current)) + len(w["w"]) > MAX_CHARS or w["e"] - current[0]["s"] > MAX_SECONDS
            if too_long or w["s"] - current[-1]["e"] > MAX_GAP:
                cues.append(_cue(current))
                current = []
        current.append(w)
        if w["w"].strip().endswith((".", "?", "!")) and len(_join(current)) > 30:
            cues.append(_cue(current))
            current = []
    if current:
        # Un resto muy corto se une al subtítulo anterior si cabe, en vez de quedarse suelto.
        if cues and len(_join(current)) < 15 and len(cues[-1]["text"]) + len(_join(current)) < MAX_CHARS + 10 \
                and current[0]["s"] - cues[-1]["end"] < MAX_GAP:
            cues[-1] = {"start": cues[-1]["start"], "end": current[-1]["e"],
                        "text": cues[-1]["text"] + " " + _join(current)}
        else:
            cues.append(_cue(current))
    cues = [c for c in cues if c["text"]]
    for a, b in zip(cues, cues[1:]):  # sin solapes entre subtítulos consecutivos
        a["end"] = min(a["end"], b["start"])
    return cues


def _join(words: list[dict]) -> str:
    return "".join(w["w"] for w in words).strip()


def _cue(words: list[dict]) -> dict:
    return {"start": words[0]["s"], "end": max(words[-1]["e"], words[0]["s"] + 0.5), "text": _join(words)}


def _two_lines(text: str) -> str:
    if len(text) <= 42:
        return text
    mid = len(text) // 2
    left, right = text.rfind(" ", 0, mid), text.find(" ", mid)
    cut = left if right == -1 or (left != -1 and mid - left <= right - mid) else right
    return text if cut <= 0 else text[:cut] + "\n" + text[cut + 1:]


def _ts(t: float) -> str:
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def write_vtt(cues: list[dict], dest: Path) -> None:
    lines = ["WEBVTT", ""]
    for i, c in enumerate(cues, 1):
        lines += [str(i), f"{_ts(c['start'])} --> {_ts(c['end'])}", _two_lines(c["text"]), ""]
    dest.write_text("\n".join(lines), encoding="utf-8")
