"use strict";

// ---------- Utilidades ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (name, cls = "") => `<svg class="ic ${cls}"><use href="#i-${name}"/></svg>`;

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.detail || r.statusText);
  }
  return r.status === 204 ? null : r.json();
}

function fmt(t) {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
function fmtLong(t) {
  t = Math.round(t || 0);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`;
}
const fmtBytes = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" : b >= 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.round(b / 1e3) + " kB");
const fmtKbps = (k) => (k == null ? "—" : k >= 1000 ? (k / 1000).toFixed(2) + " Mb/s" : k + " kb/s");
const LANGS = { es: "Español", en: "English", ca: "Català", fr: "Français", de: "Deutsch", it: "Italiano", pt: "Português", gl: "Galego", eu: "Euskara" };
const maxQuality = (v) => (v.renditions && v.renditions.length ? v.renditions[v.renditions.length - 1].name : null);

function highlight(text, spans) {
  const merged = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  let out = "", pos = 0;
  for (const [a, b] of merged) {
    out += esc(text.slice(pos, a)) + "<mark>" + esc(text.slice(a, b)) + "</mark>";
    pos = b;
  }
  return out + esc(text.slice(pos));
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// Chips con la información de un vídeo (calidad, idioma, capítulos, IA)
function videoChips(v, withDuration = false) {
  const chips = [];
  if (withDuration && v.duration) chips.push(`<span class="chip">${icon("clock")} ${fmt(v.duration)}</span>`);
  if (maxQuality(v)) chips.push(`<span class="chip">${icon("layers")} ${v.renditions.length} calidades</span>`);
  if (v.language) chips.push(`<span class="chip">${icon("globe")} ${esc((LANGS[v.language] || v.language))}</span>`);
  if (v.chapters && v.chapters.length) chips.push(`<span class="chip">${icon("list")} ${v.chapters.length} capítulo${v.chapters.length === 1 ? "" : "s"}</span>`);
  if (v.chapters_source === "claude") chips.push(`<span class="chip ai">${icon("sparkles")} IA</span>`);
  return chips.join("");
}

// ---------- Navegación ----------
function route() {
  const m = (location.hash || "").match(/^#\/video\/([a-f0-9]{10})(?:\?t=([\d.]+))?/);
  if (m) showPlayer(m[1], m[2] ? parseFloat(m[2]) : null);
  else { stopPlayer(); showLibrary(); }
}
window.addEventListener("hashchange", route);

// ---------- Biblioteca ----------
let libTimer = null;
const STEP_LABEL = { download: "Descargando", video: "Comprimiendo", subtitles: "Transcribiendo", chapters: "Capítulos" };
const PIPELINE = [["download", "download", "Descarga"], ["video", "film", "Compresión HLS"], ["subtitles", "wave", "Transcripción"], ["chapters", "list", "Capítulos"]];

function stepState(m, k) {
  if (k !== "download") return m.steps[k];
  if (!m.source_url) return null;
  if (m.step === "download") return m.status === "error" ? "error" : "running";
  return m.source ? "done" : "pending";
}

function showLibrary() {
  $("#view-player").hidden = true;
  $("#view-library").hidden = false;
  document.title = "StreamIA";
  refreshLibrary();
}

async function refreshLibrary() {
  clearTimeout(libTimer);
  if ($("#view-library").hidden) return;
  const videos = await api("/api/videos").catch(() => []);
  renderTiles(videos);
  renderGrid(videos);
  if (videos.some((v) => v.status === "queued" || v.status === "processing")) libTimer = setTimeout(refreshLibrary, 1500);
}

function renderTiles(videos) {
  const total = videos.reduce((s, v) => s + (v.duration || 0), 0);
  const transcribed = videos.filter((v) => v.steps.subtitles === "done").reduce((s, v) => s + (v.duration || 0), 0);
  const chapters = videos.reduce((s, v) => s + (v.chapters ? v.chapters.length : 0), 0);
  const tile = (ic, value, label) => `<div class="tile">${icon(ic)}<div><strong>${value}</strong><span>${label}</span></div></div>`;
  $("#stats-tiles").innerHTML = tile("film", videos.length, "vídeos") + tile("clock", fmtLong(total), "de contenido") +
    tile("wave", fmtLong(transcribed), "transcrito") + tile("list", chapters, "capítulos");
}

function renderGrid(videos) {
  $("#empty").hidden = videos.length > 0;
  $("#grid").innerHTML = videos.map((v) => {
    const thumb = v.steps.video === "done"
      ? `<img src="/media/${v.id}/thumb.jpg" alt="" loading="lazy">`
      : `<div class="placeholder">${icon("film")}</div>`;
    let status;
    if (v.status === "ready") status = `<span class="status-ok">${icon("check")} Listo</span>`;
    else if (v.status === "error") status = `<span class="status-err" title="${esc(v.error)}">${icon("x")} Error</span>`;
    else {
      const steps = PIPELINE.filter(([k]) => stepState(v, k) !== null)
        .map(([k, ic, label]) => `<span class="s ${stepState(v, k)}" title="${label}">${icon(ic)}</span>`).join("");
      const label = v.status === "queued" ? "En cola" : `${STEP_LABEL[v.step] || "Procesando"} ${Math.round(v.progress)}%`;
      status = `<span class="mini-steps">${steps}<span class="label">${label}</span></span>`;
    }
    const bar = v.status === "processing" ? `<div class="bar"><i style="width:${v.progress}%"></i></div>` : "";
    const q = maxQuality(v);
    return `<article class="card">
      <a class="thumb" href="#/video/${v.id}">${thumb}
        <span class="play">${icon("play")}</span>
        ${q ? `<span class="chip q">${q}</span>` : ""}
        ${v.duration ? `<span class="dur">${fmt(v.duration)}</span>` : ""}</a>
      <div class="body">
        <a class="title" href="#/video/${v.id}">${esc(v.title)}</a>
        <div class="chips">${videoChips(v)}</div>${bar}
        <div class="row">${status}<button class="ghost" data-del="${v.id}" title="Borrar">${icon("trash")}</button></div>
      </div></article>`;
  }).join("");
}

$("#grid").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-del]");
  if (!btn || !confirm("¿Borrar este vídeo y todos sus ficheros?")) return;
  try { await api(`/api/videos/${btn.dataset.del}`, { method: "DELETE" }); } catch (err) { alert(err.message); }
  refreshLibrary();
});

function addMsg(text, isError = false) {
  const el = $("#add-msg");
  el.textContent = text;
  el.classList.toggle("err", isError);
}

// Subida de fichero (con barra de progreso) y arrastrar y soltar
const fileInput = $("#upload-form input[type=file]");
const drop = $("#drop");
fileInput.addEventListener("change", () => {
  $("#drop-text").textContent = fileInput.files[0] ? fileInput.files[0].name : "Arrastra un vídeo aquí";
});
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) { fileInput.files = e.dataTransfer.files; fileInput.dispatchEvent(new Event("change")); }
});

$("#upload-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  if (!fileInput.files.length) { addMsg("Elige primero un vídeo.", true); return; }
  const xhr = new XMLHttpRequest();
  const prog = $("#upload-progress");
  prog.hidden = false;
  prog.value = 0;
  xhr.upload.onprogress = (ev) => {
    if (!ev.lengthComputable) return;
    prog.value = (ev.loaded / ev.total) * 100;
    addMsg(`Subiendo… ${Math.round(prog.value)} % (${fmtBytes(ev.loaded)} de ${fmtBytes(ev.total)})`);
  };
  xhr.onload = () => {
    prog.hidden = true;
    if (xhr.status === 201) {
      form.reset();
      fileInput.dispatchEvent(new Event("change"));
      addMsg("Vídeo subido. Se está procesando en segundo plano.");
      refreshLibrary();
    } else {
      let detail = xhr.statusText;
      try { detail = JSON.parse(xhr.responseText).detail || detail; } catch { /* sin detalle */ }
      addMsg("Error al subir: " + detail, true);
    }
  };
  xhr.onerror = () => { prog.hidden = true; addMsg("No se ha podido conectar con el servidor.", true); };
  xhr.open("POST", "/api/videos");
  xhr.send(new FormData(form));
});

$("#url-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    await api("/api/videos/url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: form.url.value.trim(), title: form.title.value.trim() }),
    });
    form.reset();
    addMsg("Descarga añadida a la cola.");
    refreshLibrary();
  } catch (err) { addMsg(err.message, true); }
});

// Búsqueda en toda la biblioteca
$("#global-search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = e.target.q.value.trim();
  const box = $("#search-results");
  if (!q) { box.hidden = true; return; }
  if (location.hash.startsWith("#/video/")) location.hash = "#/";
  const results = await api(`/api/search?q=${encodeURIComponent(q)}`).catch(() => []);
  const total = results.reduce((n, r) => n + r.hits.length, 0);
  box.innerHTML = `<div class="results-head">
      <h2>${icon("search")} ${total} resultado${total === 1 ? "" : "s"} para «${esc(q)}»</h2>
      <button class="secondary" id="close-results">${icon("x")} Cerrar</button></div>` +
    (results.length ? "" : `<p class="muted">No aparece en ningún vídeo.</p>`) +
    results.map((r) => `<div class="result-video">
        <a href="#/video/${r.id}"><img src="/media/${r.id}/thumb.jpg" alt=""></a>
        <div><a href="#/video/${r.id}"><strong>${esc(r.title)}</strong></a>
          ${r.hits.map((h) => `<a class="hit" href="#/video/${r.id}?t=${h.time}"><time>${fmt(h.time)}</time><span>${highlight(h.text, h.highlights)}</span></a>`).join("")}
        </div></div>`).join("");
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  $("#close-results").onclick = () => { box.hidden = true; e.target.q.value = ""; };
});

// ---------- Reproductor ----------
const video = $("#video");
let current = null;   // metadatos del vídeo abierto
let hls = null;
let pollTimer = null, statsTimer = null, pendingSeek = null, rafId = null;
let loaded = {};
let transcript = [];
let samples = [];     // muestras para la gráfica de streaming adaptativo (una cada 0,5 s)
let spriteInfo = null;
let netLimit = 0;     // kbit/s de la red simulada (0 = sin límite)
let lastLevel = null; // última calidad reproducida, para el registro de cambios
const CHART_SAMPLES = 180;  // 90 s

async function showPlayer(vid, t) {
  $("#view-library").hidden = true;
  $("#view-player").hidden = false;
  clearTimeout(libTimer);
  if (current && current.id === vid && loaded.player) {  // mismo vídeo: solo saltar
    if (t != null) seek(t, true);
    return;
  }
  stopPlayer();
  const meta = await api(`/api/videos/${vid}`).catch(() => null);
  if (!meta) { $("#v-title").textContent = "Vídeo no encontrado"; return; }
  current = meta;
  pendingSeek = t;
  document.title = `${meta.title} · StreamIA`;
  $("#v-title").textContent = meta.title;
  window.scrollTo(0, 0);
  poll();
}

function stopPlayer() {
  clearTimeout(pollTimer);
  clearInterval(statsTimer);
  cancelAnimationFrame(rafId);
  if (hls) { hls.destroy(); hls = null; }
  video.pause();
  video.removeAttribute("src");
  video.removeAttribute("poster");
  video.querySelectorAll("track").forEach((t) => t.remove());
  video.load();
  current = null;
  loaded = {};
  transcript = [];
  samples = [];
  spriteInfo = null;
  lastLevel = null;
  pendingSeek = null;
  for (const id of ["#chapters", "#transcript", "#t-results", "#tl-chapters", "#tl-marks", "#abr-log", "#compression", "#v-chips", "#stats"]) $(id).innerHTML = "";
  $("#quality").innerHTML = `<option value="-1">Auto</option>`;
  $("#summary").hidden = true;
  $("#timeline").hidden = true;
  $("#wave").hidden = true;
  $("#level-badge").hidden = true;
  $("#side-msg").innerHTML = "";
  $("#t-search").value = "";
  showTab("chapters");
}

async function poll() {
  clearTimeout(pollTimer);
  if (!current) return;
  const vid = current.id;
  const meta = await api(`/api/videos/${vid}`).catch(() => null);
  if (!meta || !current || current.id !== vid) return;
  current = meta;
  $("#v-chips").innerHTML = videoChips(meta, true);
  renderProgress(meta);
  if (meta.steps.video === "done" && !loaded.player) initPlayer();
  if (meta.steps.video === "done") { renderCompression(); renderTimeline(); }
  if (meta.steps.subtitles === "done" && !loaded.subs) await loadSubtitles();
  if (["done", "skipped"].includes(meta.steps.chapters) && !loaded.chapters) renderChapters();
  if (meta.status !== "ready" && meta.status !== "error") pollTimer = setTimeout(poll, 1500);
}

function ring(pct, ic) {
  const c = 2 * Math.PI * 26;
  return `<div class="ring"><svg class="r" viewBox="0 0 58 58"><circle class="bg" cx="29" cy="29" r="26"/>
    <circle class="fg" cx="29" cy="29" r="26" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/></svg>${icon(ic)}</div>`;
}

function renderProgress(m) {
  const overlay = $("#processing");
  overlay.hidden = m.steps.video === "done";
  if (!overlay.hidden) {
    const steps = PIPELINE.filter(([k]) => stepState(m, k) !== null).map(([k, ic, label]) => {
      const st = stepState(m, k);
      const pct = st === "done" ? 100 : st === "running" ? m.progress : 0;
      const txt = { done: "Hecho", running: `${Math.round(m.progress)} %`, pending: "En espera", error: "Error", skipped: "—" }[st];
      return `<div class="step ${st}">${ring(pct, st === "done" ? "check" : ic)}<span>${label}</span><span class="pct">${txt}</span></div>`;
    });
    overlay.innerHTML = `<h2>${m.status === "error" ? "Error al procesar el vídeo" : "Procesando el vídeo…"}</h2>
      <div class="pipeline">${steps.join(`<span class="arrow">›</span>`)}</div>
      ${m.error ? `<p class="msg err">${esc(m.error)}</p>` : `<p class="muted small">Podrás verlo en cuanto termine la compresión; los subtítulos se añaden después.</p>`}`;
  }

  let msg = "";
  if (m.status === "error") msg = `${icon("x")} Error: ${esc(m.error)}`;
  else if (m.steps.subtitles === "running") msg = m.progress > 0
    ? `${icon("wave")} Transcribiendo con Whisper… ${Math.round(m.progress)} %`
    : `${icon("wave")} Preparando Whisper (la primera vez descarga el modelo)…`;
  else if (m.steps.subtitles === "pending") msg = `${icon("clock")} Los subtítulos se generarán después de comprimir el vídeo.`;
  else if (m.steps.chapters === "running") msg = `${icon("sparkles")} Generando capítulos…`;
  else if (m.steps.subtitles === "skipped") msg = `${icon("x")} El vídeo no tiene audio: no hay subtítulos ni capítulos.`;
  else if (m.chapters_source === "claude") msg = `${icon("sparkles")} Capítulos y resumen generados con Claude (IA).`;
  else if (m.chapters_source) msg = `${icon("cpu")} Capítulos generados en local (pausas + palabras clave).`;
  $("#side-msg").innerHTML = msg;
}

function initPlayer() {
  loaded.player = true;
  const src = `/media/${current.id}/hls/master.m3u8`;
  video.poster = `/media/${current.id}/thumb.jpg`;
  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({
      startLevel: -1,
      // Búfer corto, como en las plataformas reales: el reproductor sigue pidiendo segmentos
      // mientras se ve el vídeo, así que reacciona en directo si cambia la red.
      maxBufferLength: 12,
      maxMaxBufferLength: 20,
      // Con «Simular red» cada segmento se pide con ?kbps=N y el servidor lo envía despacio.
      xhrSetup: (xhr, url) => {
        if (netLimit && /\.ts($|\?)/.test(url)) xhr.open("GET", url + (url.includes("?") ? "&" : "?") + "kbps=" + netLimit, true);
      },
    });
    hls.loadSource(src);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      $("#quality").innerHTML = `<option value="-1">Auto</option>` +
        hls.levels.map((l, i) => `<option value="${i}">${levelName(l)} · ${fmtKbps(Math.round(l.bitrate / 1000))}</option>`).join("");
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, d) => logLevelChange(d.level));
    hls.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal) return;
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
      else if (d.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
    });
  } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = src;  // Safari reproduce HLS de forma nativa
  }
  video.addEventListener("loadedmetadata", () => {
    if (pendingSeek != null) { seek(pendingSeek, true); pendingSeek = null; }
  }, { once: true });
  statsTimer = setInterval(sampleStats, 500);
}

function levelName(l) {
  if (!l) return "—";
  return l.width && l.height ? `${Math.min(l.width, l.height)}p` : `${Math.round(l.bitrate / 1000)} kb/s`;
}

$("#quality").addEventListener("change", (e) => { if (hls) hls.currentLevel = parseInt(e.target.value, 10); });
$("#net").addEventListener("change", (e) => { netLimit = parseInt(e.target.value, 10); drawChart(); });

// Registro de cambios de calidad (cuándo, hacia dónde y por qué) e indicador sobre el vídeo
function logLevelChange(i) {
  const l = hls.levels[i];
  if (!l || i === lastLevel) return;
  const reason = hls.autoLevelEnabled
    ? `ancho de banda estimado ${fmtKbps(Math.round(hls.bandwidthEstimate / 1000))}` : "elegida a mano";
  const name = `${levelName(l)} (${fmtKbps(Math.round(l.bitrate / 1000))})`;
  const li = document.createElement("li");
  if (lastLevel === null) {
    li.innerHTML = `<time>${fmt(video.currentTime)}</time> Empieza en <b>${name}</b> — ${reason}`;
  } else {
    const up = l.bitrate > hls.levels[lastLevel].bitrate;
    li.innerHTML = `<time>${fmt(video.currentTime)}</time> <span class="${up ? "up" : "down"}">${up ? "▲ Sube" : "▼ Baja"} a ${name}</span> — ${reason}`;
  }
  $("#abr-log").prepend(li);
  lastLevel = i;
  const badge = $("#level-badge");
  badge.innerHTML = `${icon("layers")} ${levelName(l)} <small>${hls.autoLevelEnabled ? "auto" : "manual"}</small>`;
  badge.hidden = false;
  badge.classList.remove("flash");
  void badge.offsetWidth;  // reinicia la animación
  badge.classList.add("flash");
  renderCompression();
}

function bufferAhead() {
  const t = video.currentTime, b = video.buffered;
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && t <= b.end(i)) return b.end(i) - t;
  return 0;
}

function sampleStats() {
  if (!hls) return;
  const l = hls.levels[hls.currentLevel];
  const bw = hls.bandwidthEstimate ? hls.bandwidthEstimate / 1e6 : 0;
  const buf = bufferAhead();
  $("#stats").innerHTML =
    `<span class="stat">${icon("layers")} ${levelName(l)} ${hls.autoLevelEnabled ? "auto" : "manual"}</span>` +
    `<span class="stat">${icon("gauge")} ${bw ? bw.toFixed(1) + " Mb/s" : "—"}</span>` +
    `<span class="stat">${icon("clock")} búfer ${buf.toFixed(1)} s</span>`;
  samples.push({ bw, lv: l ? l.bitrate / 1e6 : null, buf });
  if (samples.length > CHART_SAMPLES) samples.shift();
  drawChart();
}

// Gráfica: ancho de banda estimado, calidad elegida, búfer y red simulada de los últimos 90 s
function drawChart() {
  const c = $("#abr-chart");
  if (!hls || !hls.levels.length || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.documentElement);
  const col = (v) => css.getPropertyValue(v).trim();
  const padL = 64, padR = 8, padT = 8, padB = 8;
  const levels = hls.levels.map((l) => l.bitrate / 1e6);
  const yMax = Math.max(...levels) * 1.6;
  const x = (i) => padL + (i / (CHART_SAMPLES - 1)) * (w - padL - padR);
  const y = (v) => padT + (1 - Math.min(v, yMax) / yMax) * (h - padT - padB);
  const off = CHART_SAMPLES - samples.length;

  // Líneas de referencia: una por calidad
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  hls.levels.forEach((l, i) => {
    const yy = y(levels[i]);
    ctx.strokeStyle = col("--border");
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col("--muted");
    ctx.fillText(`${levelName(l)} ${levels[i].toFixed(1)}`, 4, yy);
  });

  // Búfer (área gris, escala 0-30 s)
  ctx.fillStyle = "rgba(143,151,170,.18)";
  ctx.beginPath();
  ctx.moveTo(x(off), h - padB);
  samples.forEach((s, i) => ctx.lineTo(x(off + i), h - padB - Math.min(s.buf, 30) / 30 * (h - padT - padB) * 0.6));
  ctx.lineTo(x(off + samples.length - 1), h - padB);
  ctx.closePath();
  ctx.fill();

  const line = (key, color, width, step) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
    let started = false;
    samples.forEach((s, i) => {
      if (s[key] == null) return;
      const xx = x(off + i), yy = y(s[key]);
      if (!started) { ctx.moveTo(xx, yy); started = true; }
      else if (step) { ctx.lineTo(xx, ctx._lastY ?? yy); ctx.lineTo(xx, yy); }
      else ctx.lineTo(xx, yy);
      ctx._lastY = yy;
    });
    ctx.stroke();
    ctx._lastY = undefined;
  };
  line("bw", col("--bw"), 2, false);
  line("lv", col("--accent-2"), 3, true);
  ctx.lineWidth = 1;
  if (netLimit) {  // límite de la red simulada
    const yy = y(netLimit / 1000);
    ctx.strokeStyle = col("--warn");
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col("--warn");
    ctx.textAlign = "right";
    ctx.fillText(`red simulada ${fmtKbps(netLimit)}`, w - padR, yy - 8);
    ctx.textAlign = "left";
  }
  // Si el ancho de banda se sale de la escala (por ejemplo, en local), se indica con su valor.
  const last = samples[samples.length - 1];
  if (last && last.bw > yMax) {
    ctx.fillStyle = col("--bw");
    ctx.textAlign = "right";
    ctx.fillText(`${last.bw.toFixed(0)} Mb/s ↑`, w - padR, padT + 12);
    ctx.textAlign = "left";
  }
}

function renderCompression() {
  const m = current;
  if (!m || !m.renditions) return;
  const playing = hls && hls.levels[hls.currentLevel];
  const playingShort = playing && playing.width ? Math.min(playing.width, playing.height) : null;
  const orig = m.source_size, i = m.info || {}, t = m.timings || {};
  const row = (cls, name, sub, size, kbps) => `<div class="comp-row ${cls}">
      <div class="name">${name}<small>${sub}</small></div>
      <div class="track"><div class="fill" style="width:${Math.max(1, (size / orig) * 100)}%"></div></div>
      <div class="num">${fmtBytes(size)}<small>${((size / orig) * 100).toFixed(1)} % · ${fmtKbps(kbps)}</small></div></div>`;
  const rows = [row("orig", "Original", `${i.width}x${i.height} · ${esc(i.video_codec || "?")}${i.audio_codec ? " + " + esc(i.audio_codec) : ""}`, orig, i.bitrate_kbps)]
    .concat(m.renditions.map((r) => row(playingShort === r.short_side ? "playing" : "", r.name,
      `${r.resolution || ""} · objetivo ${fmtKbps(r.video_kbps + r.audio_kbps)}`, r.size, r.measured_kbps)));
  const top = m.renditions[m.renditions.length - 1];
  $("#compression").innerHTML = rows.join("") + `<div class="comp-foot">
      <span class="chip">${icon("film")} H.264 + AAC</span>
      <span class="chip">${icon("layers")} segmentos de 4 s · ${top.segments} por calidad</span>
      <span class="chip">${icon("archive")} ${top.name} = ${(orig / top.size).toFixed(1)}:1 frente al original</span>
      <span class="chip">${icon("clock")} compresión ${t.video ?? "—"} s · transcripción ${t.subtitles ?? "—"} s · capítulos ${t.chapters ?? "—"} s</span></div>`;
}

// ---------- Línea de tiempo ----------
function renderTimeline() {
  if (loaded.timeline || !current.duration) return;
  loaded.timeline = true;
  const tl = $("#timeline");
  tl.hidden = false;
  if (current.waveform) { $("#wave").src = `/media/${current.id}/waveform.png`; $("#wave").hidden = false; }
  if (current.sprite) {
    const img = new Image();
    img.onload = () => {
      const s = current && current.sprite;
      if (!s) return;
      const tileW = img.naturalWidth / s.cols, tileH = img.naturalHeight / s.rows;
      const scale = Math.min(1, 120 / tileH, 192 / tileW);
      spriteInfo = { ...s, url: img.src, w: tileW * scale, h: tileH * scale, sheetW: img.naturalWidth * scale };
    };
    img.src = `/media/${current.id}/sprite.jpg`;
  }
  renderTimelineChapters();
}

function renderTimelineChapters() {
  const chs = (current && current.chapters) || [];
  const dur = (current && current.duration) || 1;
  $("#tl-chapters").innerHTML = chs.map((c, i) =>
    `<div class="seg" data-i="${i}" style="flex-grow:${(c.end - c.start) / dur}"></div>`).join("");
}

function timeAt(e) {
  const r = $("#timeline").getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (current.duration || 0);
}

$("#timeline").addEventListener("mousemove", (e) => {
  if (!current) return;
  const t = timeAt(e), r = $("#timeline").getBoundingClientRect();
  const x = e.clientX - r.left;
  $("#tl-cursor").hidden = false;
  $("#tl-cursor").style.left = x + "px";
  const prev = $("#tl-preview");
  const chs = current.chapters || [];
  const ch = chs[indexAt(chs, t)];
  prev.querySelector(".info").innerHTML = `<b>${fmt(t)}</b>${ch ? esc(ch.title) : ""}`;
  const th = prev.querySelector(".thumb");
  if (spriteInfo) {
    const idx = Math.min(spriteInfo.count - 1, Math.floor(t / spriteInfo.interval));
    th.style.cssText = `width:${spriteInfo.w}px;height:${spriteInfo.h}px;background-image:url('${spriteInfo.url}');` +
      `background-size:${spriteInfo.sheetW}px auto;background-position:-${(idx % spriteInfo.cols) * spriteInfo.w}px -${Math.floor(idx / spriteInfo.cols) * spriteInfo.h}px`;
    th.hidden = false;
  } else th.hidden = true;
  const half = (spriteInfo ? spriteInfo.w : 120) / 2 + 4;
  prev.style.left = Math.max(half, Math.min(r.width - half, x)) + "px";
  prev.hidden = false;
});
$("#timeline").addEventListener("mouseleave", () => { $("#tl-preview").hidden = true; $("#tl-cursor").hidden = true; });
$("#timeline").addEventListener("click", (e) => { if (current) seek(timeAt(e), true); });

function renderMarks(hits) {
  const dur = (current && current.duration) || 1;
  $("#tl-marks").innerHTML = hits.map((h) => `<i style="left:${(h.time / dur) * 100}%"></i>`).join("");
}

// ---------- Subtítulos, transcripción y capítulos ----------
async function loadSubtitles() {
  loaded.subs = true;
  transcript = await api(`/api/videos/${current.id}/transcript`).catch(() => []);
  const track = document.createElement("track");
  track.kind = "subtitles";
  track.srclang = current.language || "es";
  track.label = LANGS[current.language] || current.language || "Subtítulos";
  track.src = `/media/${current.id}/subtitles.vtt`;
  video.appendChild(track);
  applySubtitles();
  $("#transcript").innerHTML = transcript.map((s, i) => {
    const words = s.words && s.words.length
      ? s.words.map((w, j) => `${j ? esc(w.w.match(/^\s*/)[0]) : ""}<span class="w" data-s="${w.s}" data-e="${w.e}">${esc(w.w.trim())}</span>`).join("")
      : esc(s.text);
    return `<div class="line" data-i="${i}" data-t="${s.start}"><time>${fmt(s.start)}</time><span>${words}</span></div>`;
  }).join("") || `<p class="muted">No se ha detectado voz en el vídeo.</p>`;
}

function applySubtitles() {
  const on = $("#subs-toggle").checked;
  for (const t of video.textTracks) if (t.kind === "subtitles" || t.kind === "captions") t.mode = on ? "showing" : "hidden";
}
$("#subs-toggle").addEventListener("change", applySubtitles);

function renderChapters() {
  loaded.chapters = true;
  const chs = current.chapters || [];
  $("#chapters").innerHTML = chs.map((c, i) =>
    `<li data-i="${i}" data-t="${c.start}"><span class="num">${i + 1}</span>
      <div class="ct"><span>${esc(c.title)}</span><time>${fmt(c.start)} – ${fmt(c.end)}</time>
      <div class="cbar"><i></i></div></div></li>`).join("")
    || `<li class="muted">Sin capítulos.</li>`;
  if (current.summary) {
    $("#summary").innerHTML = `${icon("sparkles")}<div><strong>Resumen generado por IA</strong><p>${esc(current.summary)}</p></div>`;
    $("#summary").hidden = false;
  }
  if (loaded.timeline) renderTimelineChapters();
}

// Clic en capítulos, transcripción o resultados → saltar a ese momento
for (const id of ["#chapters", "#transcript", "#t-results"]) {
  $(id).addEventListener("click", (e) => {
    const w = e.target.closest(".w");
    if (w) { seek(parseFloat(w.dataset.s), true); return; }
    const el = e.target.closest("[data-t]");
    if (el) seek(parseFloat(el.dataset.t), true);
  });
}

function seek(t, play) {
  video.currentTime = Math.max(0, t);
  if (play) video.play().catch(() => {});
}

function indexAt(list, t) {
  let idx = -1;
  for (let i = 0; i < list.length; i++) { if (list[i].start <= t + 0.05) idx = i; else break; }
  return idx;
}

function scrollInto(container, el) {
  if (!el || container.hidden) return;
  const top = el.offsetTop, bottom = top + el.offsetHeight;
  if (top < container.scrollTop || bottom > container.scrollTop + container.clientHeight) {
    container.scrollTop = top - container.clientHeight / 3;
  }
}

// Actualiza capítulo actual, línea de tiempo y transcripción (con resaltado palabra a palabra)
function syncUI() {
  if (!current) return;
  const t = video.currentTime;
  const dur = current.duration || 1;
  $("#tl-progress").style.width = `${Math.min(100, (t / dur) * 100)}%`;
  const chs = current.chapters || [];
  const ci = indexAt(chs, t);
  $$("#chapters li[data-i]").forEach((el) => {
    const i = parseInt(el.dataset.i, 10), c = chs[i];
    el.classList.toggle("current", i === ci);
    const pct = t >= c.end ? 100 : t <= c.start ? 0 : ((t - c.start) / (c.end - c.start)) * 100;
    el.querySelector(".cbar i").style.width = pct + "%";
  });
  $$("#tl-chapters .seg").forEach((el) => el.classList.toggle("current", parseInt(el.dataset.i, 10) === ci));

  const ti = indexAt(transcript, t);
  const prev = $("#transcript .line.current");
  const next = $(`#transcript .line[data-i="${ti}"]`);
  if (prev !== next) {
    prev?.classList.remove("current");
    next?.classList.add("current");
    scrollInto($("#transcript"), next);
  }
  if (next) {
    for (const w of next.querySelectorAll(".w")) {
      const s = parseFloat(w.dataset.s), e = parseFloat(w.dataset.e);
      w.classList.toggle("spoken", s <= t);
      w.classList.toggle("now", s <= t && t < e + 0.15);
    }
  }
}
video.addEventListener("timeupdate", syncUI);
video.addEventListener("seeked", syncUI);
function rafLoop() { syncUI(); rafId = requestAnimationFrame(rafLoop); }
video.addEventListener("play", () => { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(rafLoop); });
video.addEventListener("pause", () => cancelAnimationFrame(rafId));

// Pestañas y búsqueda dentro del vídeo
function showTab(name) {
  $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  const searching = $("#t-search").value.trim() !== "";
  $("#chapters").hidden = searching || name !== "chapters";
  $("#transcript").hidden = searching || name !== "transcript";
  $("#t-results").hidden = !searching;
}
$$(".tab").forEach((b) => b.addEventListener("click", () => {
  $("#t-search").value = "";
  renderMarks([]);
  showTab(b.dataset.tab);
}));

$("#t-search").addEventListener("input", debounce(async (e) => {
  const q = e.target.value.trim();
  const active = $(".tab.active").dataset.tab;
  if (!q || !current) { renderMarks([]); showTab(active); return; }
  const hits = await api(`/api/videos/${current.id}/search?q=${encodeURIComponent(q)}`).catch(() => []);
  $("#t-results").innerHTML = `<p class="muted small">${hits.length} coincidencia${hits.length === 1 ? "" : "s"} · marcadas en amarillo en la línea de tiempo</p>` +
    hits.map((h) => `<div class="line" data-t="${Math.max(0, h.time - 0.3)}"><time>${fmt(h.time)}</time><span>${highlight(h.text, h.highlights)}</span></div>`).join("");
  renderMarks(hits);
  showTab(active);
}, 250));

// Atajos de teclado
document.addEventListener("keydown", (e) => {
  if ($("#view-player").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
  if (typing) { if (e.key === "Escape") document.activeElement.blur(); return; }
  const chs = (current && current.chapters) || [];
  const ci = indexAt(chs, video.currentTime);
  switch (e.key.toLowerCase()) {
    case " ": case "k":
      if (document.activeElement === video) return;  // el propio vídeo ya lo gestiona
      e.preventDefault(); video.paused ? video.play() : video.pause(); break;
    case "j": seek(video.currentTime - 10); break;
    case "l": seek(video.currentTime + 10); break;
    case "n": if (ci + 1 < chs.length) seek(chs[ci + 1].start, true); break;
    case "p": if (ci >= 0) seek(chs[video.currentTime - chs[ci].start > 3 || ci === 0 ? ci : ci - 1].start, true); break;
    case "c": $("#subs-toggle").checked = !$("#subs-toggle").checked; applySubtitles(); break;
    case "/": e.preventDefault(); $("#t-search").focus(); break;
  }
});

window.addEventListener("resize", debounce(drawChart, 150));

// ---------- Inicio ----------
api("/api/system").then((s) => {
  $("#sys-badge").innerHTML = `<span class="chip">${icon("cpu")} Whisper ${esc(s.whisper_model)}</span>` +
    (s.claude ? `<span class="chip ai">${icon("sparkles")} Claude activo</span>` : `<span class="chip">${icon("list")} Capítulos locales</span>`);
}).catch(() => {});
route();
