"""Generación de capítulos a partir de la transcripción.

- Con clave de API de Anthropic: Claude lee la transcripción y propone capítulos con título y un resumen.
- Sin clave (o si falla): método local que corta en las pausas más largas y titula con palabras clave.
"""
import json
import logging
import math
import re
import unicodedata
from collections import Counter

from .config import CLAUDE_MODEL, claude_enabled

log = logging.getLogger("chapters")


def make_chapters(segments: list[dict], duration: float, title: str, language: str | None) -> dict:
    if not segments:
        return {"summary": None, "chapters": [{"start": 0.0, "end": duration, "title": "Vídeo completo"}],
                "source": "local"}
    if claude_enabled():
        try:
            return _with_claude(segments, duration, title, language)
        except Exception as exc:  # sin conexión, clave no válida, sin saldo...
            log.warning("Capítulos con Claude no disponibles (%s); se usa el método local.", exc)
    return _local(segments, duration)


# ---------- Con Claude ----------

_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "chapters": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"start": {"type": "number"}, "title": {"type": "string"}},
                "required": ["start", "title"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "chapters"],
    "additionalProperties": False,
}


def _with_claude(segments, duration, title, language) -> dict:
    import anthropic

    lines = "\n".join(f"[{_mmss(s['start'])} | {s['start']:.1f}s] {s['text']}" for s in segments)
    target = max(2, min(12, round(duration / 90)))
    prompt = (
        f"Esta es la transcripción con marcas de tiempo de un vídeo titulado «{title}» "
        f"({duration:.0f} segundos, idioma detectado: {language or 'desconocido'}).\n\n"
        f"<transcripcion>\n{lines}\n</transcripcion>\n\n"
        "Divide el vídeo en capítulos según los cambios de tema, como los capítulos de YouTube. "
        f"Unos {target} capítulos es lo razonable para esta duración, pero manda el contenido. "
        "El primero empieza en 0. Cada «start» es el segundo exacto de una de las líneas de la "
        "transcripción donde empieza el tema. Los títulos son cortos (máximo 6 palabras), concretos "
        "y en el mismo idioma que la transcripción. Añade también un resumen del vídeo de 2 o 3 frases "
        "en ese idioma."
    )
    client = anthropic.Anthropic()
    response = client.beta.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": _SCHEMA}},
        messages=[{"role": "user", "content": prompt}],
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("Claude ha rechazado la petición")
    text = next(b.text for b in response.content if b.type == "text")
    data = json.loads(text)
    starts = [(float(c["start"]), c["title"].strip()) for c in data["chapters"] if c["title"].strip()]
    return {"summary": data["summary"].strip(), "chapters": _finish(starts, duration), "source": "claude"}


# ---------- Método local (sin IA externa) ----------

def _local(segments: list[dict], duration: float) -> dict:
    # Un capítulo cada 45-60 s aprox.; un vídeo de menos de 40 s no se divide
    k = 1 if duration < 40 else max(2, min(10, round(duration / 50)))
    cuts = [0]  # índices de segmento donde empieza cada capítulo
    if k > 1 and len(segments) > k:
        step = duration / k
        for i in range(1, k):
            ideal = i * step
            lo, hi = ideal - step * 0.35, ideal + step * 0.35
            # Entre los cortes posibles cerca del punto ideal, el de la pausa más larga.
            best, best_gap = None, -1.0
            for j in range(max(cuts[-1] + 1, 1), len(segments)):
                t = segments[j]["start"]
                if t < lo:
                    continue
                if t > hi:
                    break
                gap = t - segments[j - 1]["end"]
                if gap > best_gap:
                    best, best_gap = j, gap
            if best is not None:
                cuts.append(best)
    groups = [segments[a:b] for a, b in zip(cuts, cuts[1:] + [len(segments)])]
    titles = _keyword_titles(groups)
    starts = [(0.0 if n == 0 else g[0]["start"], titles[n]) for n, g in enumerate(groups)]
    return {"summary": _extractive_summary(segments), "chapters": _finish(starts, duration), "source": "local"}


def _sentences(segments: list[dict]) -> list[str]:
    """Une la transcripción y la parte en frases completas (Whisper a veces corta a mitad de frase)."""
    text = " ".join(s["text"].strip() for s in segments)
    return [f.strip() for f in re.split(r"(?<=[.!?])\s+", text) if f.strip()]


def _extractive_summary(segments: list[dict], max_sentences: int = 3, max_chars: int = 420) -> str | None:
    """Resumen extractivo: las frases con más palabras clave del vídeo, en su orden original.

    Cada palabra con contenido puntúa según cuántas veces aparece en todo el vídeo; una frase
    puntúa por la suma de sus palabras distintas, dividida por la raíz de su longitud para no
    premiar las frases largas sin más.
    """
    sentences = [s for s in _sentences(segments) if len(s) >= 25]
    if len(sentences) < 2:
        return None
    terms = lambda s: {n for n in map(_norm, re.findall(r"[\wáéíóúüñÁÉÍÓÚÜÑ]+", s))
                       if len(n) > 3 and n not in _STOP and not n.isdigit()}
    freq = Counter(t for s in sentences for t in terms(s))
    score = lambda i: sum(freq[t] for t in terms(sentences[i])) / math.sqrt(len(sentences[i].split()))
    chosen, total = [], 0
    for i in sorted(range(len(sentences)), key=score, reverse=True):
        if len(chosen) == max_sentences or total + len(sentences[i]) > max_chars and chosen:
            continue
        chosen.append(i)
        total += len(sentences[i])
    return " ".join(sentences[i] for i in sorted(chosen))


_STOP = set("""
a al algo algun alguna algunas alguno algunos ante antes aqui asi aun aunque bien cada casi como con contra
cual cuales cuando de del desde donde dos el ella ellas ello ellos en entre era eran es esa esas ese eso esos
esta estaba estado estamos estan estar estas este esto estos fue fueron ha hace hacer hacia han has hasta hay
he la las le les lo los mas me mi mis mucho muy nada ni no nos nosotros o os otra otras otro otros para pero
poco por porque que quien se sea ser si sido sin sobre son su sus tambien tan tanto te tenemos tener tiene
tienen todo todos tu tus un una uno unos vamos y ya yo bueno pues entonces vale osea cosa cosas decir dicho
digo vez veces ahora aqui alli puede pueden podemos hacer hecho estoy esto eso solo sola mismo misma gracias
hola buenas bienvenidos bienvenidas momento tema temas parte forma manera tipo luego despues primero segundo
ultimo ultima vamos hablar hablamos mucha muchas muchos ademas siempre nunca tambien cualquier dentro
the and for that this with you are was were have has had not but they their them from what which when where
who will would there here about into just like your our out can could should then than also very really yeah
okay going know think thing things gonna want make alright cool guys pretty much well right said these those
""".split())


def _norm(word: str) -> str:
    w = unicodedata.normalize("NFD", word.lower())
    return "".join(ch for ch in w if unicodedata.category(ch) != "Mn")


def _keyword_titles(groups: list[list[dict]]) -> list[str]:
    counts, display = [], {}
    for g in groups:
        c = Counter()
        for s in g:
            for raw in re.findall(r"[\wáéíóúüñÁÉÍÓÚÜÑ]+", s["text"]):
                n = _norm(raw)
                if len(n) > 3 and n not in _STOP and not n.isdigit():
                    c[n] += 1
                    display.setdefault(n, raw.lower())
        counts.append(c)
    titles = []
    for i, c in enumerate(counts):
        # TF-IDF: palabras frecuentes en este capítulo y poco en los demás. La IDF suavizada
        # casi anula las que salen en todos los capítulos («vídeo»), y las palabras largas
        # tienen algo de ventaja porque suelen ser sustantivos con contenido («compresión»)
        # y no verbos comunes («divide»).
        df = lambda w: sum(1 for other in counts if w in other)
        n = len(counts)
        weight = lambda w: ((1 + math.log(c[w])) * math.log((n + 1) / (df(w) + 0.5))
                            * (1 + min(len(w), 12) / 12))
        scored = sorted(c, key=weight, reverse=True)
        top = [display[w] for w in scored[:3]]
        if not top:
            titles.append(f"Parte {i + 1}")
        else:
            text = ", ".join(top[:-1]) + (" y " + top[-1] if len(top) > 1 else top[0])
            titles.append(text[0].upper() + text[1:])
    return titles


# ---------- Utilidades ----------

def _finish(starts: list[tuple[float, str]], duration: float) -> list[dict]:
    """Ordena, quita capítulos demasiado juntos y calcula dónde acaba cada uno."""
    starts = sorted((max(0.0, min(s, duration - 1)), t) for s, t in starts)
    clean: list[tuple[float, str]] = []
    for s, t in starts:
        if clean and s - clean[-1][0] < 10:
            continue
        clean.append((s, t))
    if not clean:
        clean = [(0.0, "Vídeo completo")]
    clean[0] = (0.0, clean[0][1])
    ends = [s for s, _ in clean[1:]] + [duration]
    return [{"start": round(s, 2), "end": round(e, 2), "title": t} for (s, t), e in zip(clean, ends)]


def _mmss(t: float) -> str:
    m, s = divmod(int(t), 60)
    return f"{m:02d}:{s:02d}"
