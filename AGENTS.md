# AGENTS.md — Contexto para asistentes de IA

> Si eres un asistente de IA (Claude, Gemini, Copilot…) trabajando en este repositorio, **lee este archivo entero antes de hacer nada**. El `README.md` es el resumen para personas; este archivo añade el contexto y las reglas.

## ⚠️ Antes de nada: trabaja en la rama de tu integrante

| Integrante | Rama |
|---|---|
| Arturo Domenech Castellanos | `arturo` |
| Manuel Sánchez Cabrerizo | `manuel` |

1. Averigua con qué integrante trabajas (`git config user.name` o preguntándole). **Si no está claro, pregunta.**
2. Comprueba la rama con `git branch --show-current` y, si no es la suya, cámbiate (`git switch manuel` o `git switch arturo`).
3. Trae lo último: `git pull` y, si `main` tiene cambios nuevos, `git merge origin/main`.
4. Haz commit y push **solo a esa rama**. Los cambios llegan a `main` por *pull request*, nunca con push directo.

## 1. Qué es esto

Proyecto de prácticas (laboratorio) de **Multimedia**, Grado en Ingeniería Informática, ESI Ciudad Real (UCLM), curso 2026-27. Profesor: José Ramón Sánchez Palomares. **Grupo de prácticas 10.**

Es **distinto del trabajo teórico** (el ensayo sobre Opus, en otro repositorio), aunque los dos se entregan el mismo día.

**Tema aprobado:** reproductor multimedia con *streaming* adaptativo (HLS) e IA: subtítulos automáticos, capítulos y búsqueda dentro del vídeo. La aplicación se llama **StreamIA**.

## 2. Lo que pide el enunciado

- **Aplicación** que cubra: descarga/actualización, comunicación, visualización/reproducción, interacción con el usuario y compresión. Debe estar empaquetada, ser **completamente funcional** y necesitar **las mínimas instalaciones**.
- **Memoria en PDF, máximo 12 páginas**, con al menos: I. Descripción general · II. Requisitos · III. Decisiones y justificación de diseño e implementación · IV. Conclusiones · V. Bibliografía · VI. Manual de instalación/ejecución · VII. Manual de usuario.
- **Entrega:** hasta el **4 de diciembre de 2026**, en Campus Virtual, **solo uno** de los dos. ZIP `Proyecto_multimedia_grupo_practicas_10.zip` con: un `.txt` con nombres, nº de identificación y nº de grupo (plantilla en `integrantes.example.txt`); un `.txt` con el enlace a este repositorio; la memoria en PDF.
- **Presentación:** máximo 15 minutos, entre el 9 y el 16 de diciembre, con demo en directo.
- **Se valora:** iniciativa y complejidad, demo en la presentación, integración con otras herramientas, uso de APIs y librerías externas, interactividad.

## 3. Cómo cubre la aplicación cada requisito

| Requisito | Implementación |
|---|---|
| Descarga / actualización | Descarga de vídeos por URL; el reproductor descarga el vídeo por segmentos y cambia de calidad según el ancho de banda (ABR); la biblioteca se actualiza sola mientras se procesa. |
| Comunicación | Cliente–servidor por HTTP: API REST propia (FastAPI) y entrega del vídeo por HLS. |
| Visualización / reproducción | Reproductor web con hls.js, selector de calidad, subtítulos WebVTT, barra de capítulos, transcripción sincronizada. |
| Interacción | Subir y arrastrar vídeos, buscar lo que se dice (en un vídeo o en toda la biblioteca) y saltar a ese instante, capítulos clicables, atajos de teclado. |
| Compresión | ffmpeg comprime a 360p/720p/1080p en H.264 + AAC; la app muestra una tabla de tamaños y bitrates frente al original. |

## 4. Arquitectura y decisiones

- **Servidor:** Python 3.10+ con FastAPI (`app/`). Un hilo de trabajo procesa los vídeos en cola: descarga → compresión HLS (`transcode.py`) → transcripción (`transcribe.py`) → capítulos (`chapters.py`). El estado se guarda en `media/<id>/meta.json`.
- **ffmpeg** viene dentro del paquete `imageio-ffmpeg`: no hay que instalarlo aparte.
- **Transcripción:** Whisper en local con `faster-whisper` (modelo `small` por defecto, CPU, int8). Gratis y sin conexión; descarga el modelo la primera vez.
- **Capítulos:** si hay `ANTHROPIC_API_KEY` en `.env`, los genera Claude (`claude-opus-5-5`) con salida JSON estructurada, junto con un resumen. Si no, se usa un método local: cortes en las pausas más largas y títulos por palabras clave (TF-IDF).
- **Búsqueda:** sobre la transcripción, sin distinguir mayúsculas ni tildes; usa los tiempos por palabra de Whisper para saltar al instante exacto.
- **Cliente:** HTML + CSS + JavaScript sin compilación (`web/`), con hls.js 1.7.4 copiado en `web/vendor/` para que funcione sin Internet.
- **Arranque:** `run.bat` (Windows) o `run.sh` (Linux/macOS) crean el entorno, instalan dependencias y abren el navegador. Solo hace falta tener Python.

## 5. Reparto y estado

- [x] Repositorio y estructura.
- [x] Aplicación base: subida/descarga, compresión HLS, reproductor, subtítulos, capítulos, búsqueda (Manuel). Probada de extremo a extremo con un vídeo de prueba.
- [x] Extras para la demo (Arturo): simulación de red con gráfica del ancho de banda y registro de cambios de calidad, búfer corto para que el ABR reaccione en directo, descarga de páginas de vídeo (YouTube…) con yt-dlp. Probado en tiempo real: a 1,1 Mb/s baja de 1080p a 360p sin cortes.
- [x] Interfaz final (2/12): diseño de Arturo (barra lateral, comparador, paleta de comandos, modo cine, espectro) + línea de tiempo de Manuel (forma de onda, miniaturas, marcas de búsqueda). **Color principal: naranja** (decisión de Manuel; no cambiarlo).
- [x] Probada con vídeos reales (un short vertical en español): compresión, transcripción, capítulos y búsqueda.
- [x] Memoria completa en `memoria/` (12 páginas, sin `\pendiente`, capturas de la versión naranja). Se compila con GitHub Actions o con MiKTeX: `pdflatex`, `bibtex`, `pdflatex` ×2.
- [x] Explicación para no iniciados en `docs/como-funciona.html`.
- [x] ZIP de entrega preparado en local (no se sube al repo).
- [ ] Hacer público el repositorio antes de entregar (el profesor recibe el enlace).
- [ ] Subir el ZIP a Campus Virtual (4 dic, solo uno de los dos).
- [ ] Diapositivas y ensayo de la demo (9–16 dic, máx. 15 min).

## 6. Reparto de ficheros (para evitar conflictos)

Si los dos modificamos el mismo fichero a la vez, al fusionar las ramas hay conflictos. Por eso cada fichero tiene un responsable:

| Responsable | Ficheros |
|---|---|
| Manuel | `app/` (todo el servidor), `web/app.js`, `web/index.html`, `web/style.css`, `requirements.txt`, `run.bat`, `run.sh` |
| Arturo | `memoria/` (texto, capturas en `memoria/img/`, bibliografía) y, más adelante, las diapositivas |

- **No modifiques ficheros del otro integrante.** Si hace falta un cambio en ellos, pídeselo a su dueño o déjalo anotado en el pull request.
- Antes de empezar cada sesión: `git switch <tu rama>` y `git merge origin/main`, para partir de lo último.
- Haz pull requests pequeños y frecuentes, mejor que uno enorme al final.

## 7. Reglas

1. Escribe en **español de España**, claro y directo.
2. **Nunca** subas `.env` (clave de API), `integrantes.txt` ni datos personales (DNI, nº de identificación, correos).
3. **No** subas vídeos (`media/` está en `.gitignore`).
4. Trabaja siempre en la rama del integrante y no hagas push a `main`.
5. Antes de terminar, comprueba que la aplicación arranca (`run.bat` o `python -m app`) y que un vídeo se procesa entero.
