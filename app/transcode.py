"""Compresión del vídeo a varias calidades y empaquetado en HLS con ffmpeg."""
import subprocess
import sys
from pathlib import Path

import av
import imageio_ffmpeg

# ffmpeg viene incluido en el paquete imageio-ffmpeg: no hay que instalarlo aparte.
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

# Escalera de calidades (lado corto en píxeles, kbit/s de vídeo, kbit/s de audio).
LADDER = [
    (360, 800, 96),
    (720, 2800, 128),
    (1080, 5000, 160),
]
SEGMENT_SECONDS = 4
_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0  # evita ventanas de consola en Windows


def probe(path: Path) -> dict:
    """Lee duración, resolución y pistas del fichero original."""
    with av.open(str(path)) as c:
        v = next((s for s in c.streams if s.type == "video"), None)
        a = next((s for s in c.streams if s.type == "audio"), None)
        if v is None:
            raise ValueError("El fichero no contiene ninguna pista de vídeo.")
        duration = c.duration / 1_000_000 if c.duration else 0.0
        if not duration and v.duration and v.time_base:
            duration = float(v.duration * v.time_base)
        fps = float(v.average_rate) if v.average_rate else None
        return {
            "duration": round(duration, 2),
            "width": v.codec_context.width,
            "height": v.codec_context.height,
            "fps": round(fps, 2) if fps else None,
            "video_codec": v.codec_context.name,
            "audio_codec": a.codec_context.name if a else None,
            "has_audio": a is not None,
            "bitrate_kbps": round(c.bit_rate / 1000) if c.bit_rate else None,
        }


def choose_ladder(width: int, height: int) -> list[dict]:
    """Elige las calidades sin ampliar nunca por encima del original."""
    short = min(width, height)
    rungs = [r for r in LADDER if r[0] <= short]
    if not rungs:  # vídeo más pequeño que 360p: una sola calidad a su tamaño
        h = short - short % 2
        rungs = [(h, LADDER[0][1], LADDER[0][2])]
    return [{"name": f"{h}p", "short_side": h, "video_kbps": vk, "audio_kbps": ak} for h, vk, ak in rungs]


def build_command(src: Path, out: Path, rungs: list[dict], has_audio: bool) -> list[str]:
    n = len(rungs)
    graph = [f"[0:v]split={n}" + "".join(f"[s{i}]" for i in range(n))]
    for i, r in enumerate(rungs):
        h = r["short_side"]
        # Escala por el lado corto (sirve para vídeos horizontales y verticales).
        graph.append(
            f"[s{i}]scale=w='if(gt(iw,ih),-2,{h})':h='if(gt(iw,ih),{h},-2)',format=yuv420p[v{i}]"
        )
    cmd = [FFMPEG, "-hide_banner", "-y", "-i", str(src), "-filter_complex", ";".join(graph)]
    for i, r in enumerate(rungs):
        vk = r["video_kbps"]
        cmd += [
            "-map", f"[v{i}]",
            f"-c:v:{i}", "libx264",
            f"-b:v:{i}", f"{vk}k",
            f"-maxrate:v:{i}", f"{int(vk * 1.1)}k",
            f"-bufsize:v:{i}", f"{vk * 2}k",
        ]
        if has_audio:
            cmd += ["-map", "0:a:0", f"-c:a:{i}", "aac", f"-b:a:{i}", f"{r['audio_kbps']}k"]
    if has_audio:
        cmd += ["-ac", "2", "-ar", "48000"]
    stream_map = " ".join(
        (f"v:{i},a:{i}" if has_audio else f"v:{i}") + f",name:{r['name']}" for i, r in enumerate(rungs)
    )
    cmd += [
        "-preset", "veryfast",
        "-profile:v", "main",
        "-sc_threshold", "0",
        # Un fotograma clave cada 2 s en todas las calidades: los segmentos quedan alineados
        # y el reproductor puede cambiar de calidad en cualquier corte.
        "-force_key_frames", "expr:gte(t,n_forced*2)",
        "-f", "hls",
        "-hls_time", str(SEGMENT_SECONDS),
        "-hls_playlist_type", "vod",
        "-hls_flags", "independent_segments",
        # Rutas con «/» también en Windows: ffmpeg las copia tal cual en la lista maestra (URL).
        "-hls_segment_filename", (out / "%v" / "seg_%03d.ts").as_posix(),
        "-master_pl_name", "master.m3u8",
        "-var_stream_map", stream_map,
        "-progress", "pipe:1",
        "-nostats",
        (out / "%v" / "index.m3u8").as_posix(),
    ]
    return cmd


def to_hls(src: Path, out: Path, info: dict, on_progress) -> list[dict]:
    """Comprime el vídeo a todas las calidades. Devuelve las calidades con su tamaño real."""
    rungs = choose_ladder(info["width"], info["height"])
    for r in rungs:
        (out / r["name"]).mkdir(parents=True, exist_ok=True)
    cmd = build_command(src, out, rungs, info["has_audio"])
    duration = info["duration"] or 1
    log_path = out / "ffmpeg.log"
    with open(log_path, "w", encoding="utf-8", errors="replace") as log:
        proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=log, text=True, creationflags=_NO_WINDOW
        )
        for line in proc.stdout:
            key, _, value = line.strip().partition("=")
            if key == "out_time_us" and value.isdigit():
                on_progress(min(99.0, int(value) / 1_000_000 / duration * 100))
        code = proc.wait()
    if code != 0:
        tail = log_path.read_text(encoding="utf-8", errors="replace").strip().splitlines()[-5:]
        raise RuntimeError("ffmpeg ha fallado: " + " | ".join(tail))

    for r in rungs:
        files = list((out / r["name"]).glob("seg_*.ts"))
        size = sum(f.stat().st_size for f in files)
        r["segments"] = len(files)
        r["size"] = size
        r["measured_kbps"] = round(size * 8 / duration / 1000)
        r["resolution"] = _resolution(out / r["name"] / "seg_000.ts")
    return rungs


def _resolution(segment: Path) -> str | None:
    try:
        with av.open(str(segment)) as c:
            v = c.streams.video[0].codec_context
            return f"{v.width}x{v.height}"
    except Exception:
        return None


def waveform(src: Path, dest: Path) -> bool:
    """Imagen de la forma de onda del audio (fondo transparente) para la línea de tiempo."""
    r = subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-filter_complex",
         "aformat=channel_layouts=mono,showwavespic=s=1800x140:colors=white:scale=sqrt",
         "-frames:v", "1", str(dest)],
        check=False, creationflags=_NO_WINDOW,
    )
    return r.returncode == 0 and dest.exists()


SPRITE_COLS = 10
SPRITE_MAX = 100  # miniaturas como máximo (rejilla de 10x10)


def sprite(src: Path, dest: Path, duration: float) -> dict | None:
    """Rejilla de miniaturas a intervalos regulares: es la vista previa al pasar el ratón por la línea de tiempo."""
    if not duration:
        return None
    interval = max(1.0, duration / SPRITE_MAX)
    count = min(SPRITE_MAX, int(duration // interval) + 1)
    rows = -(-count // SPRITE_COLS)
    r = subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-an", "-vf",
         f"fps=1/{interval:.4f},scale=192:-2,tile={SPRITE_COLS}x{rows}", "-frames:v", "1", "-q:v", "5",
         str(dest)],
        check=False, creationflags=_NO_WINDOW,
    )
    if r.returncode != 0 or not dest.exists():
        return None
    return {"interval": round(interval, 3), "count": count, "cols": SPRITE_COLS, "rows": rows}


def thumbnail(src: Path, dest: Path, duration: float) -> None:
    t = min(3.0, duration / 3) if duration else 0
    subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.2f}", "-i", str(src),
         "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", str(dest)],
        check=False, creationflags=_NO_WINDOW,
    )
