"""Biblioteca de vídeos: cada vídeo es una carpeta en media/<id>/ con un meta.json."""
import json
import re
import shutil
import threading
import time
import uuid
from pathlib import Path

from .config import MEDIA_DIR

_lock = threading.Lock()
_ID_RE = re.compile(r"^[a-f0-9]{10}$")


def valid_id(vid: str) -> bool:
    return bool(_ID_RE.match(vid or ""))


def video_dir(vid: str) -> Path:
    return MEDIA_DIR / vid


def new_video(title: str, **fields) -> dict:
    vid = uuid.uuid4().hex[:10]
    video_dir(vid).mkdir(parents=True)
    meta = {
        "id": vid,
        "title": title,
        "created": time.time(),
        "status": "queued",  # queued | processing | ready | error
        "step": None,  # paso en curso: download | video | subtitles | chapters
        "progress": 0,  # progreso del paso en curso (0-100)
        "steps": {"video": "pending", "subtitles": "pending", "chapters": "pending"},
        "error": None,
        **fields,
    }
    save(meta)
    return meta


def load(vid: str) -> dict | None:
    path = video_dir(vid) / "meta.json"
    if not valid_id(vid) or not path.exists():
        return None
    with _lock:
        return json.loads(path.read_text(encoding="utf-8"))


def save(meta: dict) -> None:
    path = video_dir(meta["id"]) / "meta.json"
    tmp = path.with_suffix(".tmp")
    with _lock:
        tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(path)


def update(vid: str, **fields) -> dict:
    meta = load(vid)
    if meta is None:
        raise KeyError(vid)
    for key, value in fields.items():
        if key == "steps":
            meta["steps"].update(value)
        else:
            meta[key] = value
    save(meta)
    return meta


def list_all() -> list[dict]:
    items = []
    for d in MEDIA_DIR.iterdir():
        if d.is_dir() and valid_id(d.name):
            meta = load(d.name)
            if meta:
                items.append(meta)
    return sorted(items, key=lambda m: m["created"], reverse=True)


def delete(vid: str) -> None:
    shutil.rmtree(video_dir(vid), ignore_errors=True)


def read_json(vid: str, name: str, default=None):
    path = video_dir(vid) / name
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(vid: str, name: str, data) -> None:
    (video_dir(vid) / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
