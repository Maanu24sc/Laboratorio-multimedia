"""Búsqueda dentro de lo que se dice en los vídeos (sin distinguir mayúsculas ni tildes)."""
import unicodedata


def _norm(text: str) -> str:
    """Quita tildes y pasa a minúsculas conservando la longitud del texto (para poder resaltar)."""
    out = []
    for ch in unicodedata.normalize("NFC", text):
        base = unicodedata.normalize("NFD", ch)[0].lower()
        out.append(base if len(base) == 1 else ch)
    return "".join(out)


def search_segments(segments: list[dict], query: str, limit: int = 100) -> list[dict]:
    terms = [t for t in _norm(query).split() if t]
    if not terms:
        return []
    results = []
    for seg in segments:
        text = unicodedata.normalize("NFC", seg["text"])
        norm = _norm(text)
        if not all(t in norm for t in terms):
            continue
        spans = []
        for t in terms:
            i = norm.find(t)
            while i != -1:
                spans.append([i, i + len(t)])
                i = norm.find(t, i + len(t))
        spans.sort()
        results.append({
            "time": _word_time(seg, norm, spans[0][0]),
            "start": seg["start"],
            "end": seg["end"],
            "text": text,
            "highlights": spans,
        })
        if len(results) >= limit:
            break
    return results


def _word_time(seg: dict, norm_text: str, char_pos: int) -> float:
    """Instante de la palabra donde aparece la coincidencia (gracias a los tiempos por palabra)."""
    words = seg.get("words") or []
    if not words:
        return seg["start"]
    # Recorre las palabras acumulando su longitud hasta llegar a la posición buscada.
    pos = 0
    full = "".join(w["w"] for w in words)
    offset = len(full) - len(full.lstrip())  # el texto del segmento no lleva el espacio inicial
    for w in words:
        pos += len(w["w"])
        if pos - offset > char_pos:
            return w["s"]
    return seg["start"]
