# Guion de la exposición (15 minutos como máximo)

Las diapositivas están en `presentacion.pdf`. Llevan muy poco texto a propósito: la explicación la dais vosotros, y aquí tenéis qué contar en cada una. Para modificarlas, edita `presentacion.tex` y compila dos veces con `pdflatex presentacion.tex`.

Son 13 diapositivas con la misma plantilla que las del trabajo teórico, pero en el naranja de la aplicación. Cada parte tiene su color: naranja para la idea, azul para el funcionamiento, rojo para la demo y verde para el cierre.

| # | Diapositiva | Quién | Tiempo |
|---|---|---|---|
| 1 | Portada | Manuel | 0:15 |
| 2 | El problema | Manuel | 0:45 |
| 3 | Qué hace con cada vídeo | Manuel | 0:45 |
| 4 | Arquitectura | Arturo | 1:00 |
| 5 | Compresión: escalera de calidades | Arturo | 1:00 |
| 6 | Streaming adaptativo (HLS) | Arturo | 1:00 |
| 7 | La IA | Manuel | 1:00 |
| 8 | **Demo en directo** | Los dos | **5:00** |
| 9 | El reproductor (por si falla la demo) | Manuel | 0:30 |
| 10 | Red lenta | Arturo | 0:45 |
| 11 | Lo que pedía el enunciado | Arturo | 0:40 |
| 12 | Conclusiones | Los dos | 0:40 |
| 13 | ¿Preguntas? | — | — |
| | **Total** | | **≈ 13:15** |

Quedan casi 2 minutos de margen. La demo es lo que más puntúa: no la recortéis.

---

## Antes de empezar (5 minutos antes)

- Arrancad la app con `run.bat` y dejad **ya procesado** un vídeo con voz (por ejemplo, el short del reventón). Para subir en directo, usad el vídeo de la carpeta **DEMO StreamIA** del Escritorio («SUBIR ESTE EN LA DEMO - Nieve», 34 s).
- Tened el navegador abierto en la app y el PDF en otra ventana. Cambiad entre ellas con **Alt+Tab**.
- Si no hay red en clase, no pasa nada: todo funciona sin Internet, salvo descargar de YouTube.

## 1. Portada (Manuel)
«Somos el grupo 10. Hemos hecho StreamIA: un YouTube propio que además entiende lo que se dice en los vídeos».

## 2. El problema (Manuel)
«Pensad en una clase grabada de una hora. Tiene tres problemas: pesa mucho; si tu conexión va mal, se corta; y si quieres encontrar el minuto en que se explica algo, tienes que ir pasándolo a ojo. Nuestra aplicación resuelve los tres».

## 3. Qué hace con cada vídeo (Manuel)
Recorred los 4 círculos de izquierda a derecha: comprime en 3 calidades, se adapta a la conexión, transcribe con IA y permite buscar. Terminad con la tarjeta de abajo: «todo en vuestro ordenador, gratis y sin conexión; solo hace falta Python».

## 4. Arquitectura (Arturo)
«Es una aplicación cliente-servidor. El navegador habla con nuestra API REST, hecha con FastAPI. Cada vídeo entra en una cola y pasa por tres pasos: ffmpeg lo comprime, Whisper lo transcribe y se generan los capítulos. El navegador recibe el vídeo por HLS, en segmentos, junto con los subtítulos».

## 5. Compresión (Arturo)
«Del original de 82 MB sacamos tres versiones. La de 1080p ocupa un 43 % menos con la misma resolución, y la de 360p, solo 8 MB. Usamos H.264 y AAC porque se ven en cualquier navegador». Si preguntan: forzamos un fotograma clave cada 2 s para que los segmentos de las tres calidades coincidan y se pueda cambiar de una a otra en cualquier corte.

## 6. Streaming adaptativo (Arturo)
Señalad el camino blanco: «Cada 4 segundos el reproductor decide de qué calidad pide el siguiente trozo. Si la red empeora, baja; si mejora, sube. Prefiere bajar la calidad antes que dejar el vídeo parado».

## 7. La IA (Manuel)
«Whisper convierte la voz en texto y nos da el segundo exacto de cada palabra. Con eso hacemos tres cosas: subtítulos automáticos, búsqueda que te lleva al segundo exacto, y capítulos con resumen. Los capítulos los puede hacer Claude, si hay una clave de API, o un método nuestro sin conexión. Y el vídeo nunca sale del ordenador».

## 8. Demo en directo (los dos, unos 5 minutos)
1. **Subir un vídeo** (Manuel): arrastrad el de la carpeta DEMO StreamIA, enseñad la barra de subida y los pasos del procesado. Mientras se procesa, abrid el que ya teníais preparado.
2. **Buscar una palabra** (Manuel): en el panel derecho, buscad una palabra que salga en el vídeo. Enseñad las marcas amarillas en la línea de tiempo y pulsad un resultado. Pasad el ratón por la línea de tiempo para enseñar las miniaturas, y la pestaña Transcripción con el karaoke.
3. **Simular una red lenta** (Arturo): poned «Simular red: 1,1 Mb/s» y bajad a la gráfica. A los 15–20 s la calidad baja a 360p sin que el vídeo se pare, y el cambio queda en el registro.
4. **Comparar calidades** (Arturo): abrid el comparador y arrastrad la línea entre 360p y 1080p para que se vean los artefactos de la compresión.

## 9. El reproductor (Manuel)
Solo si la demo ha fallado o ha ido muy rápida: repasad sobre la captura la forma de onda, la miniatura, la búsqueda marcada y el karaoke.

## 10. Red lenta (Arturo)
«Es lo que acabáis de ver, medido: con 1,1 Mb/s baja de 1080p a 360p, sin ningún corte, porque primero gasta los 15 segundos de búfer».

## 11. Lo que pedía el enunciado (Arturo)
Señalad los 5 iconos, uno por cada aspecto que pedía el enunciado: descarga, comunicación, reproducción, interacción y compresión. «Y está empaquetada: doble clic en `run.bat` y funciona».

## 12. Conclusiones (los dos)
- **Manuel:** «Hemos medido la compresión que vimos en teoría, y la IA convierte un vídeo en algo que se puede buscar como un texto».
- **Arturo:** «El streaming adaptativo funciona: el vídeo no se corta. Como trabajo futuro: usar la GPU, códecs como AV1 y emisión en directo».

## 13. ¿Preguntas?
Preguntas probables:
- *¿Por qué HLS y no DASH?* Safari lo reproduce sin nada más, hls.js lo cubre en el resto de navegadores y ffmpeg lo genera directamente.
- *¿Por qué no Docker?* En Windows obliga a instalar Docker Desktop y WSL 2. Con Python basta, y ffmpeg viene dentro de un paquete.
- *¿Funciona sin Internet?* Sí, todo menos descargar de YouTube y los capítulos con Claude.
- *¿Cuánto tarda?* En un portátil sin GPU, más o menos 2 veces la duración del vídeo para comprimir y otras 2 para transcribir.
