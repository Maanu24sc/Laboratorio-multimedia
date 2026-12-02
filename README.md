# StreamIA — Reproductor HLS con subtítulos, capítulos y búsqueda por IA

Proyecto de prácticas de **Multimedia** (Grado en Ingeniería Informática, ESI Ciudad Real, UCLM, curso 2026-27).

- **Grupo de prácticas:** 10
- **Integrantes:** Arturo Domenech Castellanos y Manuel Sánchez Cabrerizo
- **Profesor:** José Ramón Sánchez Palomares

## Qué hace

StreamIA es una aplicación web para subir vídeos y verlos como en una plataforma de *streaming*:

1. **Comprime** cada vídeo con ffmpeg a varias calidades (360p, 720p y 1080p, en H.264 + AAC) y lo trocea en segmentos **HLS**.
2. **Reproduce** el vídeo con *streaming* adaptativo: el reproductor (hls.js) cambia de calidad solo según la conexión, o a mano.
3. **Transcribe** el audio con **Whisper** (en local) y genera **subtítulos** automáticos.
4. Divide el vídeo en **capítulos** con título, y escribe un resumen si se usa Claude.
5. Permite **buscar lo que se dice**, en un vídeo o en toda la biblioteca, y saltar al instante exacto.

También muestra una tabla de compresión (tamaño y bitrate de cada calidad frente al original), una gráfica en directo del ancho de banda y un registro de los cambios de calidad. Con **Simular red** se limita la velocidad a la que llegan los segmentos (fibra, 4G, 3G…) para ver cómo el reproductor baja o sube de calidad sin cortar el vídeo.

Los vídeos se pueden subir desde el ordenador o descargar por URL: un enlace directo a un fichero o una página de vídeo (YouTube, Vimeo…), que se descarga con **yt-dlp**.

> ¿No sabes qué hace? Abre [docs/como-funciona.html](docs/como-funciona.html): una explicación corta para quien no conoce el proyecto.

## Instalación y ejecución

Solo hace falta **Python 3.10 o superior** ([python.org](https://www.python.org/downloads/)). ffmpeg y Whisper se instalan solos con las dependencias.

- **Windows:** doble clic en `run.bat`.
- **Linux / macOS:** `./run.sh`

La primera vez tarda unos minutos, porque instala las dependencias y descarga el modelo de Whisper. Después se abre el navegador en <http://localhost:8000>.

### Configuración opcional (`.env`)

Copia `.env.example` como `.env` para cambiar la configuración:

- `ANTHROPIC_API_KEY`: con una clave de la API de Anthropic, los capítulos y el resumen los genera Claude. Sin ella, la aplicación usa un método local.
- `WHISPER_MODEL`: `tiny`, `base`, `small` (por defecto) o `medium`.
- `HOST=0.0.0.0`: para abrir la aplicación desde otro dispositivo de la red, como un móvil.

## Estructura

```
app/                 Servidor (Python, FastAPI)
  main.py            API REST y servidor de ficheros
  worker.py          Cola de procesado en segundo plano
  transcode.py       Compresión y empaquetado HLS con ffmpeg
  transcribe.py      Transcripción con Whisper y subtítulos WebVTT
  chapters.py        Capítulos (Claude o método local)
  search.py          Búsqueda en la transcripción
web/                 Cliente (HTML, CSS y JavaScript; hls.js y las tipografías Inter, Space Grotesk y JetBrains Mono —licencia OFL— en vendor/)
media/               Vídeos procesados (no se sube al repo)
run.bat / run.sh     Arranque con un clic
```

## API REST

| Método | Ruta | Qué hace |
|---|---|---|
| `GET` | `/api/videos` | Lista la biblioteca con el estado de cada vídeo |
| `POST` | `/api/videos` | Sube un vídeo (multipart) y lo pone en cola |
| `POST` | `/api/videos/url` | Descarga un vídeo desde una URL (enlace directo o página, con yt-dlp) |
| `GET` | `/api/videos/{id}` | Estado, calidades, capítulos y resumen de un vídeo |
| `DELETE` | `/api/videos/{id}` | Borra un vídeo |
| `GET` | `/api/videos/{id}/transcript` | Transcripción con tiempos por palabra |
| `GET` | `/api/videos/{id}/search?q=` | Busca dentro de un vídeo |
| `GET` | `/api/search?q=` | Busca en toda la biblioteca |
| `GET` | `/media/{id}/hls/master.m3u8` | Lista maestra HLS (la consume el reproductor) |
| `GET` | `/media/{id}/hls/{calidad}/seg_NNN.ts?kbps=N` | Segmento de vídeo; con `kbps` se envía a esa velocidad (red simulada) |

La documentación interactiva de la API está en <http://localhost:8000/docs>.

## Fechas

| Fecha | Qué |
|---|---|
| **4 dic 2026** | Entrega en Campus Virtual: `Proyecto_multimedia_grupo_practicas_10.zip` con la memoria en PDF (máx. 12 págs.), el enlace a este repositorio y los integrantes |
| 9–16 dic 2026 | Presentación en clase, máximo 15 minutos, con demo |
