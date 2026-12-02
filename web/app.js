"use strict";

// ---------- Utilidades ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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
// Números con formato español (coma decimal)
const num = (x, dec) => x.toLocaleString("es-ES", { minimumFractionDigits: 0, maximumFractionDigits: dec });
const fmtBytes = (b) => (b >= 1e9 ? num(b / 1e9, 2) + " GB" : b >= 1e6 ? num(b / 1e6, 1) + " MB" : Math.round(b / 1e3) + " kB");
const fmtKbps = (k) => (k == null ? "—" : k >= 1000 ? num(k / 1000, 2) + " Mb/s" : Math.round(k) + " kb/s");
const LANGS = { es: "Español", en: "English", ca: "Català", fr: "Français", de: "Deutsch", it: "Italiano", pt: "Português", gl: "Galego", eu: "Euskara" };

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

// ---------- Navegación ----------
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
function enter(el) { el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }

function route() {
  stopPreview();
  document.body.classList.remove("cinema");
  const m = (location.hash || "").match(/^#\/video\/([a-f0-9]{10})(?:\?t=([\d.]+))?/);
  if (m) { setNav("biblioteca"); showPlayer(m[1], m[2] ? parseFloat(m[2]) : null); return; }
  const slug = ((location.hash || "").match(/^#\/([\w-]*)/) || [])[1] || "";
  stopPlayer();
  showLibrary(PAGES[slug] || "inicio");
}
const PAGES = { "": "inicio", biblioteca: "biblioteca", subir: "subir", estadisticas: "estadisticas", "como-funciona": "como" };
const PAGE_TITLE = { inicio: "StreamIA", biblioteca: "Biblioteca", subir: "Añadir vídeo", estadisticas: "Estadísticas", como: "Cómo funciona" };
function setNav(page) {
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.nav === page));
}
window.addEventListener("hashchange", route);

// ---------- Biblioteca ----------
let libTimer = null;
const STEP_LABEL = { download: "Descargando", video: "Comprimiendo", subtitles: "Transcribiendo", chapters: "Capítulos" };

let currentPage = null;
function showLibrary(page = "inicio") {
  $("#view-player").hidden = true;
  const lib = $("#view-library");
  if (lib.hidden || currentPage !== page) { enter(lib); scrollTo(0, 0); }
  if (currentPage && currentPage !== page) $("#search-results").hidden = true;
  lib.hidden = false;
  currentPage = page;
  lib.dataset.page = page;
  lib.querySelectorAll("[data-pages]").forEach((el) => {
    const pages = el.dataset.pages;
    if (pages !== "*" && el.id !== "continue-panel") el.hidden = !pages.split(" ").includes(page);
  });
  setNav(page);
  document.title = page === "inicio" ? "StreamIA" : `${PAGE_TITLE[page]} · StreamIA`;
  refreshLibrary();
}

const lastStatus = new Map();
async function refreshLibrary() {
  clearTimeout(libTimer);
  if ($("#view-library").hidden) return;
  const videos = await api("/api/videos").catch(() => []);
  for (const v of videos) {
    const before = lastStatus.get(v.id);
    if (before && before !== v.status && v.status === "ready") toast(`«${v.title}» ya está listo para ver`);
    if (before && before !== v.status && v.status === "error") toast(`«${v.title}»: ${v.error || "error al procesar"}`, "err");
    lastStatus.set(v.id, v.status);
  }
  renderGrid(videos);
  if (videos.some((v) => v.status === "queued" || v.status === "processing")) libTimer = setTimeout(refreshLibrary, 1500);
}

function renderStats(videos) {
  const ready = videos.filter((v) => v.status === "ready");
  const seconds = ready.reduce((n, v) => n + (v.duration || 0), 0);
  const chapters = ready.reduce((n, v) => n + (v.chapters?.length || 0), 0);
  // Ahorro de espacio: la calidad más alta de cada vídeo frente a su original
  const orig = ready.reduce((n, v) => n + (v.renditions?.length ? v.source_size || 0 : 0), 0);
  const top = ready.reduce((n, v) => n + (v.renditions?.length ? v.renditions[v.renditions.length - 1].size : 0), 0);
  const tiles = [
    [videos.length, String, videos.length === 1 ? "vídeo" : "vídeos"],
    [seconds, fmt, "de contenido"],
    [chapters, String, "capítulos"],
  ];
  if (orig) tiles.push([Math.round((1 - top / orig) * 100), (n) => `${n} %`, "menos espacio que el original"]);
  const box = $("#lib-stats");
  if (box.children.length !== tiles.length) {
    box.innerHTML = tiles.map(() => `<div class="stat"><b data-v="0">0</b><span></span></div>`).join("");
  }
  tiles.forEach(([value, format, label], i) => {
    const tile = box.children[i];
    tile.querySelector("span").textContent = label;
    countUp(tile.querySelector("b"), value, format);
  });
}

// Cuenta desde el valor anterior hasta el nuevo con una curva suave
function countUp(el, to, format) {
  const from = parseFloat(el.dataset.v) || 0;
  el.dataset.v = to;
  if (from === to || reduceMotion) { el.textContent = format(to); return; }
  const t0 = performance.now(), dur = 1100;
  const step = (now) => {
    if (parseFloat(el.dataset.v) !== to) return;  // llegó otro valor: manda la animación nueva
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
    el.textContent = format(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function cardMeta(v) {
  if (v.status !== "ready") return "";
  const bits = [];
  if (v.renditions?.length) bits.push(v.renditions[v.renditions.length - 1].name);
  if (v.language) bits.push(v.language.toUpperCase());
  if (v.chapters?.length) bits.push(`${v.chapters.length} cap.`);
  if (v.chapters_source === "claude") bits.push("IA");
  return `<div class="meta">${bits.map((b) => `<span>${esc(b)}</span>`).join("")}</div>`;
}

const seenCards = new Set();
let libVideos = [], libFilter = "all";
function renderGrid(videos = libVideos) {
  libVideos = videos;
  stopPreview();
  renderStats(videos);
  $("#lib-count").textContent = videos.length || "";
  let shown = videos.filter((v) => libFilter === "all" || (libFilter === "ready" ? v.status === "ready" : v.status !== "ready"));
  const sort = $("#lib-sort").value;
  if (sort === "long") shown = [...shown].sort((a, b) => (b.duration || 0) - (a.duration || 0));
  if (sort === "az") shown = [...shown].sort((a, b) => a.title.localeCompare(b.title, "es"));
  $("#empty").hidden = shown.length > 0;
  $("#empty b").textContent = videos.length ? "Ningún vídeo con este filtro" : "Todavía no hay vídeos";
  $("#empty span").textContent = videos.length ? "Prueba con «Todos»." : "Sube uno o pega un enlace para empezar.";
  const counter = { n: 0 };
  $("#grid").innerHTML = shown.map((v) => cardHtml(v, seenCards, counter)).join("");
  renderHome(videos);
  renderQueue(videos);
  renderDash(videos);
  const work = videos.filter((v) => v.status === "queued" || v.status === "processing").length;
  $("#nav-lib").textContent = videos.length || "";
  $("#nav-work").textContent = work || "";
}

function cardHtml(v, seen, counter, opts = {}) {
    const hasThumb = v.steps.video === "done";
    const thumb = hasThumb ? `background-image:url('/media/${v.id}/thumb.jpg')` : "";
    const isNew = !seen.has(v.id);
    seen.add(v.id);
    let status;
    if (v.status === "ready") status = `<span class="status ready">Listo</span>`;
    else if (v.status === "error") status = `<span class="status error" title="${esc(v.error)}">Error</span>`;
    else if (v.status === "queued") status = `<span class="status queued">En cola</span>`;
    else status = `<span class="status processing">${STEP_LABEL[v.step] || "Procesando"} ${Math.round(v.progress)}%</span>`;
    const bar = v.status === "processing" ? `<div class="bar"><i style="width:${v.progress}%"></i></div>` : "";
    return `<article class="card${isNew ? " in" : ""}" style="--i:${isNew ? counter.n++ : 0}">
      <a class="thumb${hasThumb ? "" : " empty"}" href="#/video/${v.id}" data-id="${v.id}" data-dur="${v.duration || 0}"${v.status === "ready" ? " data-preview" : ""}><span class="img" style="${thumb}"></span><span class="pbar"></span>${watched(v)}${v.duration ? `<span class="dur">${fmt(v.duration)}</span>` : ""}</a>
      <div class="body">
        <a class="title" href="#/video/${v.id}">${esc(v.title)}</a>${bar}${cardMeta(v)}
        <div class="row">${status}${opts.del === false ? "" : `<button class="icon-btn" data-del="${v.id}" title="Borrar vídeo" aria-label="Borrar «${esc(v.title)}»"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg></button>`}</div>
      </div></article>`;
}


$("#lib-filter").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (!b) return;
  libFilter = b.dataset.f;
  document.querySelectorAll("#lib-filter button").forEach((x) => x.classList.toggle("on", x === b));
  renderGrid();
});
$("#lib-sort").addEventListener("change", () => renderGrid());

// Los eventos de las tarjetas se escuchan en todas las rejillas
function onCards(type, fn) { for (const sel of ["#grid", "#recent", "#continue-grid"]) $(sel).addEventListener(type, fn); }

// Vista previa al pasar el ratón, como en las plataformas de vídeo: la versión 360p, sin sonido,
// desde el 30 % del vídeo. Se crea un reproductor hls.js pequeño y se destruye al salir.
let preview = null, previewTimer = null;
function startPreview(thumb) {
  if (!window.Hls || !Hls.isSupported() || reduceMotion) return;
  stopPreview();
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.loop = true; v.className = "preview";
  const h = new Hls({ startLevel: 0, maxBufferLength: 8, startPosition: (+thumb.dataset.dur || 0) * 0.3 });
  h.loadSource(`/media/${thumb.dataset.id}/hls/master.m3u8`);
  h.attachMedia(v);
  h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = 0; v.play().catch(() => {}); });
  v.addEventListener("playing", () => thumb.classList.add("previewing"), { once: true });
  v.addEventListener("timeupdate", () => thumb.style.setProperty("--pp", `${(v.currentTime / (v.duration || 1)) * 100}%`));
  thumb.appendChild(v);
  preview = { thumb, hls: h, video: v };
}
function stopPreview() {
  clearTimeout(previewTimer);
  if (!preview) return;
  preview.hls.destroy();
  preview.video.remove();
  preview.thumb.classList.remove("previewing");
  preview = null;
}
onCards("pointerover", (e) => {
  const thumb = e.target.closest(".card")?.querySelector(".thumb[data-preview]");
  if (!thumb || preview?.thumb === thumb) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => startPreview(thumb), 450);
});
onCards("pointerleave", stopPreview);
onCards("pointerout", (e) => {
  const card = e.target.closest(".card");
  if (card && !card.contains(e.relatedTarget)) stopPreview();
});

// Inclinación 3D y foco de luz que sigue al ratón
onCards("pointermove", (e) => {
  const card = e.target.closest(".card");
  if (!card || reduceMotion) return;
  const r = card.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
  card.style.setProperty("--mx", `${px * 100}%`);
  card.style.setProperty("--my", `${py * 100}%`);
  card.style.setProperty("--rx", `${(0.5 - py) * 9}deg`);
  card.style.setProperty("--ry", `${(px - 0.5) * 11}deg`);
});
onCards("pointerout", (e) => {
  const card = e.target.closest(".card");
  if (card && !card.contains(e.relatedTarget)) { card.style.setProperty("--rx", "0deg"); card.style.setProperty("--ry", "0deg"); }
});

onCards("click", async (e) => {
  const id = e.target.closest("[data-del]")?.dataset.del;
  if (!id || !confirm("¿Borrar este vídeo y todos sus ficheros?")) return;
  try { await api(`/api/videos/${id}`, { method: "DELETE" }); } catch (err) { alert(err.message); }
  refreshLibrary();
});

function addMsg(text, isError = false) {
  const el = $("#add-msg");
  el.textContent = text;
  el.classList.toggle("err", isError);
  if (!text.startsWith("Subiendo")) toast(text, isError ? "err" : "ok");
}

// Avisos flotantes en la esquina, que desaparecen solos
function toast(text, kind = "ok") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `<i>${kind === "err" ? "!" : "✓"}</i><span>${esc(text)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 400); }, 4200);
}

// Subida de fichero (con barra de progreso) y arrastrar y soltar
const fileInput = $("#upload-form input[type=file]");
const drop = $("#drop");
fileInput.addEventListener("change", () => {
  $("#drop-text").textContent = fileInput.files[0] ? fileInput.files[0].name : "Arrastra un vídeo aquí o elige un fichero";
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
  if (!fileInput.files.length) return;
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
  if (location.hash.startsWith("#/video/")) location.hash = "#/biblioteca";
  const results = await api(`/api/search?q=${encodeURIComponent(q)}`).catch(() => []);
  const total = results.reduce((n, r) => n + r.hits.length, 0);
  box.innerHTML = `<div class="row" style="display:flex;justify-content:space-between;align-items:center">
      <h2>${total} resultado${total === 1 ? "" : "s"} para «${esc(q)}»</h2>
      <button class="ghost" id="close-results">Cerrar</button></div>` +
    (results.length ? "" : `<p class="muted">No aparece en ningún vídeo.</p>`) +
    results.map((r) => `<div class="result-video">
        <a href="#/video/${r.id}"><img src="/media/${r.id}/thumb.jpg" alt=""></a>
        <div><a href="#/video/${r.id}"><strong>${esc(r.title)}</strong></a>
          ${r.hits.map((h) => `<a class="hit" href="#/video/${r.id}?t=${h.time}"><time>${fmt(h.time)}</time><span>${highlight(h.text, h.highlights)}</span></a>`).join("")}
        </div></div>`).join("");
  box.hidden = false;
  $("#close-results").onclick = () => { box.hidden = true; e.target.q.value = ""; };
});

// ---------- Reproductor ----------
const video = $("#video");
let current = null;   // metadatos del vídeo abierto
let hls = null;
let pollTimer = null, statsTimer = null, pendingSeek = null;
let loaded = {};
let transcript = [];
let netLimit = 0;      // kbit/s de la red simulada (0 = sin límite)
let samples = [];      // muestras para la gráfica: {t, bw, level} en kbit/s
let lastLevel = null;  // última calidad reproducida, para el registro de cambios

async function showPlayer(vid, t) {
  $("#view-library").hidden = true;
  if ($("#view-player").hidden) enter($("#view-player"));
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
  const saved = t == null ? savedPos(vid) : null;
  pendingSeek = saved ? saved.t : t;
  if (saved) toast(`Continúas donde lo dejaste: ${fmt(saved.t)}`);
  document.title = `${meta.title} · StreamIA`;
  $("#v-title").textContent = meta.title;
  poll();
}

function stopPlayer() {
  if (modalOpen?.id === "compare") closeModal();
  $("#dl-menu").open = false;
  clearTimeout(pollTimer);
  clearInterval(statsTimer);
  stopAmbient();
  cancelAnimationFrame(specRaf);
  specLevels.fill(0);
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
  lastLevel = null;
  spriteInfo = null;
  pendingSeek = null;
  for (const id of ["#chapters", "#transcript", "#t-results", "#tl-chapters", "#tl-marks", "#abr-log", "#compression"]) $(id).innerHTML = "";
  $("#timeline").hidden = true;
  $("#wave").hidden = true;
  $("#quality").innerHTML = `<option value="-1">Auto</option>`;
  $("#stats").innerHTML = "";
  $("#v-meta").innerHTML = "";
  $("#q-badge").hidden = true;
  $("#q-badge").textContent = "";
  $("#summary").hidden = true;
  $("#side-msg").textContent = "";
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
  renderProgress(meta);
  renderMeta(meta);
  if (meta.steps.video === "done" && !loaded.player) initPlayer();
  if (meta.steps.video === "done") { renderCompression(); renderTimeline(); }
  if (meta.steps.subtitles === "done" && !loaded.subs) await loadSubtitles();
  if (["done", "skipped"].includes(meta.steps.chapters) && !loaded.chapters) renderChapters();
  if (meta.status !== "ready" && meta.status !== "error") pollTimer = setTimeout(poll, 1500);
}

function renderMeta(m) {
  const i = m.info || {};
  const chips = [];
  if (m.duration) chips.push(["Duración", fmt(m.duration)]);
  if (i.width) chips.push(["Original", `${Math.min(i.width, i.height)}p · ${fmtKbps(i.bitrate_kbps)}`]);
  if (m.renditions?.length) chips.push(["HLS", m.renditions.map((r) => r.name).join(" / ")]);
  if (m.language) chips.push(["Idioma", LANGS[m.language] || m.language]);
  if (m.chapters?.length) chips.push(["Capítulos", `${m.chapters.length} · ${m.chapters_source === "claude" ? "Claude" : "método local"}`]);
  $("#v-meta").innerHTML = chips.map(([k, t]) => `<span class="chip">${k} <b>${esc(t)}</b></span>`).join("");
}

function renderProgress(m) {
  const stepState = (k) => {
    if (k !== "download") return m.steps[k];
    if (!m.source_url) return null;
    return m.step === "download" ? (m.status === "error" ? "error" : "running") : m.source ? "done" : "pending";
  };
  const text = (k) => ({ done: "✓", running: `${Math.round(m.progress)} %`, pending: "…", error: "✗", skipped: "—" }[stepState(k)]);
  const items = [["download", "Descarga"], ["video", "Compresión HLS (ffmpeg)"], ["subtitles", "Subtítulos (Whisper)"], ["chapters", "Capítulos y resumen"]];
  const overlay = $("#processing");
  overlay.hidden = m.steps.video === "done";
  overlay.innerHTML = `<strong>${m.status === "error" ? "Error al procesar el vídeo" : "Procesando el vídeo…"}</strong>
    <ul class="steps">${items.filter(([k]) => stepState(k) !== null)
      .map(([k, label]) => `<li class="${stepState(k)}"><span>${label}</span><span>${text(k)}</span></li>`).join("")}</ul>
    ${m.error ? `<p class="msg err">${esc(m.error)}</p>` : ""}`;

  const side = $("#side-msg");
  if (m.status === "error") side.textContent = "Error: " + m.error;
  else if (m.steps.subtitles === "running") side.textContent = `Transcribiendo con Whisper… ${Math.round(m.progress)} %`;
  else if (m.steps.subtitles === "pending") side.textContent = "Los subtítulos se generarán después de comprimir el vídeo.";
  else if (m.steps.chapters === "running") side.textContent = "Generando capítulos…";
  else if (m.steps.subtitles === "skipped") side.textContent = "El vídeo no tiene audio: no hay subtítulos ni capítulos.";
  else if (m.chapters_source) side.textContent = m.chapters_source === "claude"
    ? "Capítulos y resumen generados con Claude (IA)." : "Capítulos generados en local (pausas + palabras clave).";
}

function initPlayer() {
  loaded.player = true;
  const src = `/media/${current.id}/hls/master.m3u8`;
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
    hls.on(Hls.Events.FRAG_LOADED, (_, d) => {
      if (d.frag.type !== "main") return;
      const l = hls.levels[d.frag.level];
      samples.push({ t: performance.now(), bw: hls.bandwidthEstimate / 1000, level: l ? l.bitrate / 1000 : 0 });
      if (samples.length > 400) samples.shift();
    });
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
  statsTimer = setInterval(updateStats, 500);
  startAmbient();
}

// «Ambilight»: una versión diminuta del fotograma actual, muy desenfocada, detrás del vídeo
let ambientTimer = null;
const ambient = $("#ambient");
const ambientCtx = ambient.getContext("2d");
function paintAmbient() {
  if (!current || video.readyState < 2) return;
  try { ambientCtx.drawImage(video, 0, 0, ambient.width, ambient.height); ambient.classList.add("on"); } catch { /* sin fotograma */ }
}
video.addEventListener("seeked", paintAmbient);
video.addEventListener("loadeddata", paintAmbient);
function startAmbient() {
  clearInterval(ambientTimer);
  ambientTimer = setInterval(() => { if (!video.paused) paintAmbient(); }, reduceMotion ? 1000 : 120);
}
function stopAmbient() {
  clearInterval(ambientTimer);
  ambient.classList.remove("on");
  ambientCtx.clearRect(0, 0, ambient.width, ambient.height);
}

// Espectro del audio en directo (Web Audio API): el sonido del <video> pasa por un AnalyserNode
// que da la energía de cada banda de frecuencia (FFT de 256 muestras) en cada fotograma.
let audioCtx = null, analyser = null, specData = null, specRaf = 0;
async function ensureAudio() {
  if (analyser) { if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {}); return; }
  if (!window.AudioContext) return;
  try {
    audioCtx = audioCtx || new AudioContext();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    if (audioCtx.state !== "running") return;  // sin permiso del navegador: el vídeo suena como siempre
    const src = audioCtx.createMediaElementSource(video);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;
    src.connect(analyser);
    analyser.connect(audioCtx.destination);
    specData = new Uint8Array(analyser.frequencyBinCount);
  } catch { /* el navegador no lo permite: se queda sin espectro */ }
}
const specLevels = new Float32Array(48);
function drawSpectrum() {
  const canvas = $("#spectrum");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.offsetWidth, h = canvas.offsetHeight;
  if (!w) return false;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (analyser && !video.paused) analyser.getByteFrequencyData(specData);
  const n = specLevels.length, gap = 3, bw = (w - gap * (n - 1)) / n;
  let alive = false, bass = 0;
  for (let i = 0; i < n; i++) {
    // Bandas hasta unos 10 kHz, más estrechas en graves y medios (donde está la voz), como oye el oído
    const a = Math.floor(Math.pow(i / n, 1.5) * 56) + 1, b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.5) * 56) + 1);
    let v = 0;
    if (analyser && !video.paused) { for (let k = a; k < b; k++) v = Math.max(v, specData[k]); v /= 255; }
    specLevels[i] = Math.max(v, specLevels[i] * 0.9);
    if (specLevels[i] > 0.01) alive = true;
    if (i < 6) bass += specLevels[i] / 6;
  }
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "#ff4d5e"); g.addColorStop(0.5, "#ffc23d"); g.addColorStop(1, "#ff7a1a");
  ctx.fillStyle = g;
  ctx.shadowColor = "rgba(255, 122, 26, .6)"; ctx.shadowBlur = 10;
  const mid = h / 2;
  for (let i = 0; i < n; i++) {
    const bh = Math.max(2, specLevels[i] * (h - 6));
    const x = i * (bw + gap);
    ctx.globalAlpha = 0.95;
    roundRect(ctx, x, mid - bh / 2, bw, bh, Math.min(3, bw / 2));
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  $(".stage").style.setProperty("--beat", bass.toFixed(3));
  return alive;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.fill();
}
function runSpectrum() {
  cancelAnimationFrame(specRaf);
  const loop = () => { if ((drawSpectrum() || !video.paused) && current) specRaf = requestAnimationFrame(loop); };
  loop();
}
video.addEventListener("play", () => { ensureAudio().then(runSpectrum); });
video.addEventListener("pause", runSpectrum);  // deja caer las barras poco a poco

function toggleCinema(on = !document.body.classList.contains("cinema")) {
  document.body.classList.toggle("cinema", on);
  $("#cinema").classList.toggle("on", on);
}
$("#cinema").addEventListener("click", () => toggleCinema());

function levelName(l) {
  if (!l) return "—";
  return l.width && l.height ? `${Math.min(l.width, l.height)}p` : `${Math.round(l.bitrate / 1000)} kb/s`;
}

$("#quality").addEventListener("change", (e) => { if (hls) hls.currentLevel = parseInt(e.target.value, 10); });
$("#net").addEventListener("change", (e) => {
  netLimit = parseInt(e.target.value, 10);
  e.target.classList.toggle("limited", netLimit > 0);
  $("#compression").closest("details").open = true;  // para que se vea la gráfica
});

// Registro de cambios de calidad: cuándo, hacia dónde y por qué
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
  renderCompression();
  // Distintivo sobre el vídeo con la calidad actual; parpadea al cambiar
  const badge = $("#q-badge");
  badge.textContent = (hls.autoLevelEnabled ? "AUTO · " : "") + levelName(l);
  badge.hidden = false;
  badge.classList.remove("flash");
  void badge.offsetWidth;  // reinicia la animación
  badge.classList.add("flash");
}

// Gráfica de los últimos 90 s: ancho de banda estimado frente al bitrate de la calidad elegida
function drawChart() {
  const canvas = $("#abr-chart");
  if (!hls || !canvas.offsetWidth) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.offsetWidth, h = canvas.offsetHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const now = performance.now(), win = 90000;
  // Escala hasta el doble de la calidad más alta: en local la red va a cientos de Mb/s y
  // aplastaría la gráfica, así que lo que pasa de ahí se dibuja pegado arriba.
  const max = Math.max(1000, ...hls.levels.map((l) => l.bitrate / 1000)) * 2;
  const x = (t) => w - ((now - t) / win) * w;
  const y = (v) => h - 16 - (Math.min(v, max) / max) * (h - 26);
  ctx.font = "500 11px 'JetBrains Mono', monospace";
  ctx.lineWidth = 1;
  for (const v of [1000, 2500, 5000, 10000, 20000].filter((v) => v < max)) {
    ctx.strokeStyle = "rgba(255,255,255,.06)";
    ctx.beginPath(); ctx.moveTo(0, y(v)); ctx.lineTo(w, y(v)); ctx.stroke();
    ctx.fillStyle = "#8a8077";
    ctx.fillText(fmtKbps(v), 8, y(v) - 4);
  }
  if (netLimit) {  // límite de la red simulada
    ctx.strokeStyle = "rgba(255, 255, 255, .75)"; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(0, y(netLimit)); ctx.lineTo(w, y(netLimit)); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = "rgba(255, 255, 255, .85)";
    ctx.fillText(`red simulada ${fmtKbps(netLimit)}`, w - 190, y(netLimit) - 5);
  }
  const pts = samples.filter((s) => now - s.t < win);
  const path = (key, step) => {
    ctx.beginPath();
    pts.forEach((s, i) => {
      if (i === 0) ctx.moveTo(x(s.t), y(s[key]));
      else { if (step) ctx.lineTo(x(s.t), y(pts[i - 1][key])); ctx.lineTo(x(s.t), y(s[key])); }
    });
    ctx.lineTo(w, y(pts[pts.length - 1][key]));
  };
  const line = (key, color, fill, step) => {
    if (!pts.length) return;
    path(key, step);  // área degradada bajo la curva
    ctx.lineTo(w, h - 16); ctx.lineTo(x(pts[0].t), h - 16); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, fill); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fill();
    path(key, step);
    ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;  // punto brillante en el valor actual
    ctx.beginPath(); ctx.arc(w - 4, y(pts[pts.length - 1][key]), 3.5, 0, Math.PI * 2); ctx.fill();
  };
  line("bw", "#22d3ee", "rgba(34, 211, 238, .26)", false);
  line("level", "#ff7a1a", "rgba(255, 122, 26, .2)", true);
  ctx.fillStyle = "#8a8077";
  ctx.fillText("últimos 90 s", w - 96, h - 4);
}

function bufferAhead() {
  const t = video.currentTime, b = video.buffered;
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && t <= b.end(i)) return b.end(i) - t;
  return 0;
}

function updateStats() {
  if (!hls) return;
  const l = hls.levels[hls.currentLevel];
  const bw = hls.bandwidthEstimate ? fmtKbps(Math.round(hls.bandwidthEstimate / 1000)) : "—";
  const buf = bufferAhead();
  // Panel de métricas: valor grande, etiqueta y una línea de contexto
  const metric = (label, value, sub, extra = "", cls = "") =>
    `<div class="metric ${cls}"><span>${label}</span><b>${value}</b><small>${sub}</small>${extra}</div>`;
  const low = buf < 2 && !video.paused;
  $("#stats").innerHTML =
    metric("Calidad", levelName(l), hls.autoLevelEnabled ? "elegida automáticamente" : "fijada a mano") +
    metric("Ancho de banda", bw, "estimado por hls.js") +
    metric("Búfer", `${num(buf, 1)} s`, low ? "¡casi vacío!" : "de vídeo por delante",
      `<i class="meter"><i style="width:${Math.min(100, (buf / 20) * 100)}%"></i></i>`, low ? "low" : "") +
    metric("Red", netLimit ? fmtKbps(netLimit) : "Sin límite", netLimit ? "simulada en el servidor" : "conexión real", "", netLimit ? "warn" : "");
  if ($("#q-badge").textContent.startsWith("AUTO") !== hls.autoLevelEnabled && l)
    $("#q-badge").textContent = (hls.autoLevelEnabled ? "AUTO · " : "") + levelName(l);
  drawChart();
}

function renderCompression() {
  const m = current;
  if (!m || !m.renditions) return;
  const playing = hls && hls.levels[hls.currentLevel];
  const playingShort = playing && playing.width ? Math.min(playing.width, playing.height) : null;
  const orig = m.source_size;
  const rows = m.renditions.map((r) => `<tr class="${playingShort === r.short_side ? "playing" : ""}">
      <td>${r.name}</td><td>${r.resolution || "—"}</td><td>${fmtKbps(r.video_kbps + r.audio_kbps)}</td>
      <td>${fmtKbps(r.measured_kbps)}</td><td>${fmtBytes(r.size)}</td><td>${num((r.size / orig) * 100, 1)} %</td><td>${r.segments}</td></tr>`).join("");
  const i = m.info || {};
  const t = m.timings || {};
  const secs = (v) => (v == null ? "—" : num(v, 1) + " s");
  $("#compression").innerHTML = `<thead><tr><th>Versión</th><th>Resolución</th><th>Bitrate objetivo</th><th>Bitrate real</th>
      <th>Tamaño</th><th>% del original</th><th>Segmentos</th></tr></thead><tbody>
      <tr><td>Original (${esc(i.video_codec || "?")}${i.audio_codec ? " + " + esc(i.audio_codec) : ""})</td><td>${i.width}x${i.height}</td><td>—</td>
      <td>${fmtKbps(i.bitrate_kbps)}</td><td>${fmtBytes(orig)}</td><td>100 %</td><td>—</td></tr>${rows}</tbody>
      <caption style="caption-side:bottom;text-align:left;padding-top:.5rem" class="muted">
      H.264 + AAC en segmentos MPEG-TS de 4 s.
      Tiempos: compresión ${secs(t.video)} · transcripción ${secs(t.subtitles)} · capítulos ${secs(t.chapters)}</caption>`;
}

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
  // Cada palabra en su <span> con su instante: así se resalta la que se está diciendo (karaoke)
  const words = (s) => s.words?.length
    ? s.words.map((w) => `<span class="w" data-s="${w.s}">${esc(w.w)}</span>`).join("") : esc(s.text);
  $("#transcript").innerHTML = transcript.map((s, i) =>
    `<div class="line" data-i="${i}" data-t="${s.start}"><time>${fmt(s.start)}</time><span>${words(s)}</span></div>`).join("")
    || `<p class="muted">No se ha detectado voz en el vídeo.</p>`;
}

function applySubtitles() {
  const on = $("#subs-toggle").checked;
  for (const t of video.textTracks) if (t.kind === "subtitles" || t.kind === "captions") t.mode = on ? "showing" : "hidden";
}
$("#subs-toggle").addEventListener("change", applySubtitles);

function renderChapters() {
  loaded.chapters = true;
  const chs = current.chapters || [];
  const dur = current.duration || 1;
  $("#chapters").innerHTML = chs.map((c, i) =>
    `<li data-i="${i}" data-t="${c.start}"><time>${fmt(c.start)}</time><span>${esc(c.title)}</span></li>`).join("")
    || `<li class="muted">Sin capítulos.</li>`;
  if (current.summary) { $("#summary").textContent = current.summary; $("#summary").hidden = false; }
  if (loaded.timeline) renderTimelineChapters(dur);
}

// ---------- Línea de tiempo (forma de onda, capítulos, miniaturas y resultados de búsqueda) ----------
let spriteInfo = null;  // rejilla de miniaturas para la vista previa
function renderTimeline() {
  if (loaded.timeline || !current.duration) return;
  loaded.timeline = true;
  $("#timeline").hidden = false;
  if (!video.poster) video.poster = `/media/${current.id}/thumb.jpg`;
  if (current.waveform) { $("#wave").src = `/media/${current.id}/waveform.png`; $("#wave").hidden = false; }
  if (current.sprite) {  // rejilla de miniaturas generada por el servidor con ffmpeg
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
  renderTimelineChapters(current.duration);
}

function renderTimelineChapters(dur) {
  const chs = (current && current.chapters) || [];
  $("#tl-chapters").innerHTML = chs.map((c, i) =>
    `<div class="seg" data-i="${i}" style="flex-grow:${(c.end - c.start) / dur}"></div>`).join("");
}

function timeAt(e) {
  const r = $("#timeline").getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (current.duration || 0);
}

$("#timeline").addEventListener("mousemove", (e) => {
  if (!current) return;
  const t = timeAt(e), r = $("#timeline").getBoundingClientRect(), x = e.clientX - r.left;
  $("#tl-cursor").hidden = false;
  $("#tl-cursor").style.left = x + "px";
  const prev = $("#tl-preview"), chs = current.chapters || [];
  const ch = chs[indexAt(chs, t)];
  prev.querySelector(".info").innerHTML = `<b>${fmt(t)}</b>${ch ? esc(ch.title) : ""}`;
  const th = prev.querySelector(".thumb");
  if (spriteInfo) {
    const idx = Math.min(spriteInfo.count - 1, Math.floor(t / spriteInfo.interval));
    th.style.cssText = `width:${spriteInfo.w}px;height:${spriteInfo.h}px;background-image:url('${spriteInfo.url}');` +
      `background-size:${spriteInfo.sheetW}px auto;background-position:-${(idx % spriteInfo.cols) * spriteInfo.w}px -${Math.floor(idx / spriteInfo.cols) * spriteInfo.h}px`;
    th.hidden = false;
  } else th.hidden = true;
  const half = (spriteInfo ? spriteInfo.w : 120) / 2 + 6;
  prev.style.left = Math.max(half, Math.min(r.width - half, x)) + "px";
  prev.hidden = false;
});
$("#timeline").addEventListener("mouseleave", () => { $("#tl-preview").hidden = true; $("#tl-cursor").hidden = true; });
$("#timeline").addEventListener("click", (e) => { if (current) seek(timeAt(e), true); });

// Marcas en la línea de tiempo donde aparece lo que se busca
function renderMarks(hits) {
  const dur = (current && current.duration) || 1;
  $("#tl-marks").innerHTML = hits.map((h) => `<i style="left:${(h.time / dur) * 100}%"></i>`).join("");
}

// Clic en capítulos, transcripción o resultados → saltar a ese momento
for (const id of ["#chapters", "#transcript", "#t-results"]) {
  $(id).addEventListener("click", (e) => {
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

let lastSave = 0;
video.addEventListener("timeupdate", () => {
  if (!current) return;
  const t = video.currentTime;
  if (Math.abs(t - lastSave) > 2 && video.duration) { lastSave = t; savePos(current.id, t, video.duration); }
  const chs = current.chapters || [];
  const ci = indexAt(chs, t);
  document.querySelectorAll("#chapters li, #tl-chapters .seg").forEach((el) => {
    el.classList.toggle("current", parseInt(el.dataset.i, 10) === ci);
  });
  $("#tl-progress").style.width = `${Math.min(100, (t / (current.duration || 1)) * 100)}%`;
  const ti = indexAt(transcript, t);
  const prev = $("#transcript .line.current");
  const next = $(`#transcript .line[data-i="${ti}"]`);
  if (prev !== next) {
    prev?.classList.remove("current");
    next?.classList.add("current");
    scrollInto($("#transcript"), next);
  }
  syncWords();
});

// Karaoke: dentro de la frase actual, marca las palabras ya dichas y la que suena ahora.
// timeupdate solo llega unas 4 veces por segundo, así que mientras se reproduce se usa
// requestAnimationFrame para que el resaltado vaya al ritmo de la voz.
let wordRaf = 0;
function syncWords() {
  const line = $("#transcript .line.current");
  if (!line) return;
  const t = video.currentTime;
  let now = null;
  for (const w of line.querySelectorAll(".w")) {
    const said = parseFloat(w.dataset.s) <= t + 0.05;
    w.classList.toggle("said", said);
    if (said) now = w;
  }
  const prev = $("#transcript .w.now");
  if (prev !== now) { prev?.classList.remove("now"); now?.classList.add("now"); }
}
video.addEventListener("play", () => {
  cancelAnimationFrame(wordRaf);
  const loop = () => { syncWords(); if (!video.paused && current) wordRaf = requestAnimationFrame(loop); };
  loop();
});

// Pestañas y búsqueda dentro del vídeo
function showTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  const searching = $("#t-search").value.trim() !== "";
  $("#chapters").hidden = searching || name !== "chapters";
  $("#transcript").hidden = searching || name !== "transcript";
  $("#t-results").hidden = !searching;
}
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
  $("#t-search").value = "";
  renderMarks([]);
  showTab(b.dataset.tab);
}));

$("#t-search").addEventListener("input", debounce(async (e) => {
  const q = e.target.value.trim();
  const active = $(".tab.active").dataset.tab;
  if (!q || !current) { renderMarks([]); showTab(active); return; }
  const hits = await api(`/api/videos/${current.id}/search?q=${encodeURIComponent(q)}`).catch(() => []);
  $("#t-results").innerHTML = `<p class="muted">${hits.length} coincidencia${hits.length === 1 ? "" : "s"} · marcadas en la línea de tiempo</p>` +
    hits.map((h) => `<div class="line" data-t="${Math.max(0, h.time - 0.3)}"><time>${fmt(h.time)}</time><span>${highlight(h.text, h.highlights)}</span></div>`).join("");
  renderMarks(hits);
  showTab(active);
}, 250));

// Atajos de teclado
document.addEventListener("keydown", (e) => {
  if (!modalOpen && $("#view-player").hidden && e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
    e.preventDefault(); $("#global-search input").focus(); return;
  }
  if (modalOpen || $("#view-player").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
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
    case "p": if (ci > 0) seek(chs[video.currentTime - chs[ci].start > 3 ? ci : ci - 1].start, true); break;
    case "t": toggleCinema(); break;
    case "<": case ",": { const i = SPEEDS.indexOf(video.playbackRate); setSpeed(SPEEDS[Math.max(0, (i < 0 ? 2 : i) - 1)]); toast(`Velocidad ${num(video.playbackRate, 2)}×`); break; }
    case ">": case ".": { const i = SPEEDS.indexOf(video.playbackRate); setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, (i < 0 ? 2 : i) + 1)]); toast(`Velocidad ${num(video.playbackRate, 2)}×`); break; }
    case "escape": toggleCinema(false); break;
    case "c": $("#subs-toggle").checked = !$("#subs-toggle").checked; applySubtitles(); break;
    case "/": e.preventDefault(); $("#t-search").focus(); break;
  }
});



// ---------- Continuar viendo (posición guardada en este navegador) ----------
const POS_KEY = "streamia:pos";
function readPos() { try { return JSON.parse(localStorage.getItem(POS_KEY)) || {}; } catch { return {}; } }
function savePos(id, t, d) {
  const all = readPos();
  if (t < 5 || t > d - 5) delete all[id];  // al principio o casi acabado: no hay nada que continuar
  else all[id] = { t: Math.round(t), d: Math.round(d), at: Date.now() };
  try { localStorage.setItem(POS_KEY, JSON.stringify(all)); } catch { /* sin almacenamiento */ }
}
function savedPos(id) { return readPos()[id] || null; }
function watched(v) {
  const p = savedPos(v.id);
  return p ? `<span class="watched" title="Visto hasta ${fmt(p.t)}"><i style="width:${Math.min(100, (p.t / p.d) * 100)}%"></i></span>` : "";
}

// ---------- Inicio: continuar viendo y recientes ----------
const homeSeen = new Set(), contSeen = new Set();
function renderHome(videos) {
  const ready = videos.filter((v) => v.status === "ready");
  const pos = readPos();
  const cont = ready.filter((v) => pos[v.id]).sort((a, b) => pos[b.id].at - pos[a.id].at).slice(0, 4);
  $("#continue-panel").hidden = currentPage !== "inicio" || !cont.length;
  $("#continue-grid").innerHTML = cont.map((v) => cardHtml(v, contSeen, { n: 0 }, { del: false })).join("");
  const recent = videos.slice(0, 4);
  $("#recent").innerHTML = recent.map((v) => cardHtml(v, homeSeen, { n: 0 }, { del: false })).join("");
  $("#recent-empty").hidden = videos.length > 0;
}

// ---------- Añadir: cola de procesado ----------
function renderQueue(videos) {
  const work = videos.filter((v) => v.status !== "ready").slice(0, 12);
  $("#queue-count").textContent = work.length || "";
  const steps = [["download", "Descarga"], ["video", "Compresión"], ["subtitles", "Transcripción"], ["chapters", "Capítulos"]];
  const state = (v, k) => {
    if (k === "download") return v.source_url ? (v.source ? "done" : v.step === "download" ? "running" : "pending") : null;
    return v.steps[k];
  };
  $("#queue").innerHTML = work.length ? work.map((v) => `
    <article class="q-item ${v.status}">
      <div class="q-main">
        <a class="q-title" href="#/video/${v.id}">${esc(v.title)}</a>
        <span class="status ${v.status}">${v.status === "error" ? "Error" : v.status === "queued" ? "En cola" : `${STEP_LABEL[v.step] || "Procesando"} ${Math.round(v.progress)} %`}</span>
      </div>
      <ol class="q-steps">${steps.filter(([k]) => state(v, k) !== null).map(([k, label]) =>
        `<li class="${state(v, k) || "pending"}"><i></i>${label}</li>`).join("")}</ol>
      ${v.status === "processing" ? `<div class="bar"><i style="width:${v.progress}%"></i></div>` : ""}
      ${v.error ? `<p class="msg err">${esc(v.error)}</p>` : ""}
    </article>`).join("")
    : `<div class="empty"><b>No hay nada procesándose</b><span class="muted">Los vídeos que añadas aparecerán aquí con el progreso de cada paso.</span></div>`;
}

// ---------- Estadísticas ----------
function renderDash(videos) {
  const ready = videos.filter((v) => v.status === "ready" && v.renditions?.length);
  const secs = ready.reduce((n, v) => n + (v.duration || 0), 0);
  const orig = ready.reduce((n, v) => n + (v.source_size || 0), 0);
  const hlsAll = ready.reduce((n, v) => n + v.renditions.reduce((m, r) => m + r.size, 0), 0);
  const proc = ready.reduce((n, v) => n + Object.values(v.timings || {}).reduce((m, x) => m + (x || 0), 0), 0);
  const words = ready.reduce((n, v) => n + (v.chapters?.length || 0), 0);
  const langs = [...new Set(ready.map((v) => v.language).filter(Boolean))];
  const kpi = (label, value, sub) => `<div class="kpi"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
  $("#kpis").innerHTML = ready.length ? [
    kpi("Vídeos procesados", ready.length, `${videos.length - ready.length} en proceso o con error`),
    kpi("Contenido", fmt(secs), "duración total"),
    kpi("HLS generado", fmtBytes(hlsAll), `todas las calidades; original: ${fmtBytes(orig)}`),
    kpi("Tiempo de procesado", `${num(proc, 0)} s`, secs ? `${num(proc / secs, 1)} s por cada segundo de vídeo` : ""),
    kpi("Capítulos", words, `${langs.length} idioma${langs.length === 1 ? "" : "s"}: ${langs.map((l) => (LANGS[l] || l)).join(", ") || "—"}`),
  ].join("") : `<div class="empty"><b>Aún no hay datos</b><span class="muted">Procesa un vídeo para ver sus estadísticas.</span></div>`;

  // Tamaño de cada versión en % del original (una sola serie: un solo color y etiquetas directas)
  const rows = ready.map((v) => ({ v, rs: v.renditions.map((r) => ({ r, pct: (r.size / v.source_size) * 100 })) }));
  const maxPct = Math.max(100, ...rows.flatMap((x) => x.rs.map((y) => y.pct)));
  $("#chart-size").innerHTML = rows.map(({ v, rs }) => `
    <div class="hc-group"><div class="hc-title">${esc(v.title)} <small>original ${fmtBytes(v.source_size)}</small></div>
      ${rs.map(({ r, pct }) => `<div class="hc-row" title="${esc(v.title)} · ${r.name}: ${fmtBytes(r.size)} (${num(pct, 1)} % del original)">
        <span class="hc-label">${r.name}</span>
        <span class="hc-track"><i class="hc-bar" style="width:${(pct / maxPct) * 100}%"></i><i class="hc-ref" style="left:${(100 / maxPct) * 100}%"></i></span>
        <span class="hc-value">${num(pct, 1)} %</span></div>`).join("")}
    </div>`).join("") || `<p class="muted">Sin datos.</p>`;

  // Tiempo de procesado: barras apiladas (compresión, transcripción, capítulos)
  const parts = [["video", "Compresión", "#ff7a1a"], ["subtitles", "Transcripción", "#22d3ee"], ["chapters", "Capítulos", "#ff4d5e"]];
  const total = (v) => parts.reduce((n, [k]) => n + (v.timings?.[k] || 0), 0);
  const maxT = Math.max(1, ...ready.map(total));
  $("#chart-time").innerHTML = ready.map((v) => `
    <div class="hc-row tall">
      <span class="hc-label wide" title="${esc(v.title)}">${esc(v.title)}</span>
      <span class="hc-track stack">${parts.map(([k, name, color]) => {
        const x = v.timings?.[k] || 0;
        return x > 0 ? `<i class="hc-seg" style="width:${(x / maxT) * 100}%;background:${color}" title="${name}: ${num(x, 1)} s"></i>` : "";
      }).join("")}</span>
      <span class="hc-value">${num(total(v), 1)} s</span></div>`).join("") || `<p class="muted">Sin datos.</p>`;

  $("#dash-table").innerHTML = ready.length ? `<thead><tr><th>Vídeo</th><th>Duración</th><th>Original</th><th>Calidades</th><th>HLS (todas)</th><th>Compresión</th><th>Transcripción</th><th>Idioma</th></tr></thead><tbody>` +
    ready.map((v) => `<tr><td>${esc(v.title)}</td><td>${fmt(v.duration)}</td><td>${fmtBytes(v.source_size)}</td>
      <td>${v.renditions.map((r) => r.name).join(" · ")}</td><td>${fmtBytes(v.renditions.reduce((m, r) => m + r.size, 0))}</td>
      <td>${num(v.timings?.video || 0, 1)} s</td><td>${num(v.timings?.subtitles || 0, 1)} s</td><td>${LANGS[v.language] || v.language || "—"}</td></tr>`).join("") + "</tbody>" : "";
}

// ---------- Ventanas modales ----------
let modalOpen = null, modalReturn = null;
function openModal(sel) {
  closeModal();
  modalReturn = document.activeElement;
  modalOpen = $(sel);
  modalOpen.hidden = false;
  requestAnimationFrame(() => modalOpen?.classList.add("open"));
  (modalOpen.querySelector("input") || modalOpen.querySelector("button"))?.focus();
}
function closeModal() {
  if (!modalOpen) return;
  const m = modalOpen;
  modalOpen = null;
  m.classList.remove("open");
  m.hidden = true;
  m.dispatchEvent(new Event("closed"));
  modalReturn?.focus?.();
}
document.addEventListener("click", (e) => {
  if (e.target.classList?.contains("modal") || e.target.closest("[data-close]")) closeModal();
  if (!e.target.closest("#dl-menu")) $("#dl-menu").open = false;
});

// ---------- Paleta de comandos (Ctrl+K) ----------
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
let palItems = [], palShown = [], palIndex = 0;
async function openPalette() {
  const videos = await api("/api/videos").catch(() => []);
  const net = [["Sin límite", 0], ["8 Mb/s (fibra)", 8000], ["3,5 Mb/s (4G)", 3500], ["1,5 Mb/s (3G)", 1500], ["1,1 Mb/s (mala)", 1100]];
  palItems = [
    ...(current ? (current.chapters || []).map((c) => ({ group: "Capítulos de este vídeo", label: c.title, hint: fmt(c.start), run: () => seek(c.start, true) })) : []),
    ...(current && hls ? [
      { group: "Este vídeo", label: "Comparar calidades", hint: "", run: openCompare },
      { group: "Este vídeo", label: "Modo cine", hint: "T", run: () => toggleCinema() },
      { group: "Este vídeo", label: "Copiar enlace a este momento", hint: fmt(video.currentTime), run: shareMoment },
      { group: "Este vídeo", label: "Imagen en imagen", hint: "", run: togglePip },
      { group: "Este vídeo", label: "Descargar la transcripción", hint: ".txt", run: downloadTxt },
      ...net.map(([name, v]) => ({ group: "Simular red", label: `Red: ${name}`, hint: netLimit === v ? "actual" : "", run: () => setNet(v) })),
    ] : []),
    ...videos.map((v) => ({ group: "Vídeos", label: v.title, hint: v.status === "ready" ? fmt(v.duration) : "procesando", run: () => { location.hash = `#/video/${v.id}`; } })),
    { group: "Ir a", label: "Inicio", hint: "", run: () => { location.hash = "#/"; } },
    { group: "Ir a", label: "Biblioteca", hint: "", run: () => { location.hash = "#/biblioteca"; } },
    { group: "Ir a", label: "Añadir un vídeo", hint: "", run: () => { location.hash = "#/subir"; } },
    { group: "Ir a", label: "Estadísticas", hint: "", run: () => { location.hash = "#/estadisticas"; } },
    { group: "Ir a", label: "Cómo funciona", hint: "", run: () => { location.hash = "#/como-funciona"; } },
    { group: "General", label: "Atajos de teclado", hint: "?", run: () => openModal("#shortcuts") },
  ];
  $("#pal-input").value = "";
  palIndex = 0;
  renderPalette();
  openModal("#palette");
}
function renderPalette() {
  const words = norm($("#pal-input").value).split(/\s+/).filter(Boolean);
  palShown = palItems.filter((it) => words.every((w) => norm(it.label + " " + it.group).includes(w))).slice(0, 60);
  palIndex = Math.min(palIndex, Math.max(0, palShown.length - 1));
  let group = null;
  $("#pal-list").innerHTML = palShown.map((it, i) => {
    const head = it.group !== group ? `<div class="pal-group">${esc((group = it.group))}</div>` : "";
    return head + `<div class="pal-item${i === palIndex ? " on" : ""}" role="option" data-i="${i}"><span>${esc(it.label)}</span><small>${esc(it.hint || "")}</small></div>`;
  }).join("") || `<p class="pal-empty">Sin resultados</p>`;
  $("#pal-list .pal-item.on")?.scrollIntoView({ block: "nearest" });
}
function runPalette(i) {
  const it = palShown[i];
  if (!it) return;
  closeModal();
  it.run();
}
$("#pal-input").addEventListener("input", () => { palIndex = 0; renderPalette(); });
$("#pal-input").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); palIndex = (palIndex + 1) % Math.max(1, palShown.length); renderPalette(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); palIndex = (palIndex - 1 + palShown.length) % Math.max(1, palShown.length); renderPalette(); }
  else if (e.key === "Enter") { e.preventDefault(); runPalette(palIndex); }
});
$("#pal-list").addEventListener("mousemove", (e) => {
  const el = e.target.closest(".pal-item");
  if (el && +el.dataset.i !== palIndex) { palIndex = +el.dataset.i; renderPalette(); }
});
$("#pal-list").addEventListener("click", (e) => { const el = e.target.closest(".pal-item"); if (el) runPalette(+el.dataset.i); });
$("#cmdk-btn").addEventListener("click", openPalette);

// ---------- Acciones del vídeo ----------
function setNet(v) { $("#net").value = String(v); $("#net").dispatchEvent(new Event("change")); }

async function shareMoment() {
  if (!current) return;
  const t = Math.floor(video.currentTime);
  const url = `${location.origin}/#/video/${current.id}?t=${t}`;
  try { await navigator.clipboard.writeText(url); toast(`Enlace copiado: abre el vídeo en el ${fmt(t)}`); }
  catch { toast(url); }
}

async function togglePip() {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
  } catch { toast("El navegador no permite imagen en imagen ahora mismo", "err"); }
}
if (!document.pictureInPictureEnabled) $("#btn-pip").hidden = true;

function saveFile(name, blobOrUrl) {
  const a = document.createElement("a");
  a.href = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof blobOrUrl !== "string") setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileName = (ext) => `${(current?.title || "video").replace(/[\\/:*?"<>|]+/g, "").trim() || "video"}.${ext}`;
function downloadTxt() {
  if (!transcript.length) { toast("Este vídeo aún no tiene transcripción", "err"); return; }
  const text = `${current.title}\n\n` + transcript.map((s) => `[${fmt(s.start)}] ${s.text.trim()}`).join("\n") + "\n";
  saveFile(fileName("txt"), new Blob([text], { type: "text/plain;charset=utf-8" }));
}
function downloadVtt() {
  if (!loaded.subs) { toast("Los subtítulos aún se están generando", "err"); return; }
  saveFile(fileName("vtt"), `/media/${current.id}/subtitles.vtt`);
}
$("#btn-share").addEventListener("click", shareMoment);
$("#btn-pip").addEventListener("click", togglePip);
$("#btn-compare").addEventListener("click", () => openCompare());
$("#dl-txt").addEventListener("click", () => { $("#dl-menu").open = false; downloadTxt(); });
$("#dl-vtt").addEventListener("click", () => { $("#dl-menu").open = false; downloadVtt(); });

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
function setSpeed(v) {
  video.playbackRate = v;
  $("#speed").value = String(v);
}
$("#speed").addEventListener("change", (e) => setSpeed(parseFloat(e.target.value)));
video.addEventListener("loadedmetadata", () => { video.playbackRate = parseFloat($("#speed").value); });

// ---------- Comparador de calidades ----------
// Dos reproductores hls.js fijados cada uno a una calidad, en el mismo instante; el de la izquierda
// se recorta con clip-path hasta la línea. La lupa amplía los dos a la vez en el mismo punto.
const cmp = { a: null, b: null, sync: 0, t: 0 };
function renditionOf(level) {
  const short = level && level.width ? Math.min(level.width, level.height) : null;
  return (current.renditions || []).find((r) => r.short_side === short);
}
function loadSide(side, level) {
  const el = $(side === "a" ? "#cmp-a" : "#cmp-b");
  cmp[side]?.destroy();
  const other = $(side === "a" ? "#cmp-b" : "#cmp-a");
  const t = other.readyState > 0 ? other.currentTime : cmp.t;  // el mismo instante que el otro lado
  const h = new Hls({ startLevel: level, startPosition: t, maxBufferLength: 10, capLevelToPlayerSize: false });
  h.loadSource(`/media/${current.id}/hls/master.m3u8`);
  h.attachMedia(el);
  h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = level; });
  cmp[side] = h;
  const l = hls.levels[level], r = renditionOf(l);
  $(`#cmp-label-${side}`).innerHTML = `<b>${levelName(l)}</b>${r ? ` ${fmtKbps(r.measured_kbps)} · ${fmtBytes(r.size)}` : ""}`;
}
function openCompare() {
  if (!current || !hls || hls.levels.length < 2 || !window.Hls) { toast("Este vídeo aún no se puede comparar", "err"); return; }
  video.pause();
  const opts = hls.levels.map((l, i) => `<option value="${i}">${levelName(l)} · ${fmtKbps(Math.round(l.bitrate / 1000))}</option>`).join("");
  $("#cmp-left").innerHTML = opts;
  $("#cmp-right").innerHTML = opts;
  $("#cmp-left").value = "0";
  $("#cmp-right").value = String(hls.levels.length - 1);
  $("#cmp-stage").style.setProperty("--x", "50%");
  $("#cmp-stage").classList.remove("zoom");
  $("#cmp-zoom").classList.remove("on");
  cmp.a = cmp.b = null;
  cmp.t = video.currentTime;
  $("#cmp-a").removeAttribute("src"); $("#cmp-b").removeAttribute("src");
  loadSide("a", 0);
  loadSide("b", hls.levels.length - 1);
  setCmpPlaying(false);
  openModal("#compare");
}
function setCmpPlaying(on) {
  const a = $("#cmp-a"), b = $("#cmp-b");
  clearInterval(cmp.sync);
  if (on) {
    b.currentTime = a.currentTime;
    a.play().catch(() => {}); b.play().catch(() => {});
    cmp.sync = setInterval(() => { if (Math.abs(a.currentTime - b.currentTime) > 0.12) b.currentTime = a.currentTime; }, 400);
  } else {
    a.pause(); b.pause();
    if (a.readyState) b.currentTime = a.currentTime;
  }
  $("#cmp-play span").textContent = on ? "Pausar" : "Reproducir";
  $("#cmp-play").classList.toggle("playing", on);
}
$("#cmp-play").addEventListener("click", () => setCmpPlaying($("#cmp-a").paused));
$("#cmp-left").addEventListener("change", (e) => { loadSide("a", +e.target.value); setCmpPlaying(false); });
$("#cmp-right").addEventListener("change", (e) => { loadSide("b", +e.target.value); setCmpPlaying(false); });
$("#cmp-zoom").addEventListener("click", () => {
  const on = $("#cmp-stage").classList.toggle("zoom");
  $("#cmp-zoom").classList.toggle("on", on);
});
$("#compare").addEventListener("closed", () => {
  clearInterval(cmp.sync);
  cmp.a?.destroy(); cmp.b?.destroy();
  cmp.a = cmp.b = null;
});
(() => {
  const stage = $("#cmp-stage");
  let dragging = false;
  const pos = (e) => {
    const r = stage.getBoundingClientRect();
    return [Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))];
  };
  stage.addEventListener("pointerdown", (e) => { dragging = true; stage.setPointerCapture(e.pointerId); stage.style.setProperty("--x", pos(e)[0] + "%"); });
  stage.addEventListener("pointermove", (e) => {
    const [x, y] = pos(e);
    if (dragging) stage.style.setProperty("--x", x + "%");
    stage.style.setProperty("--ox", x + "%");
    stage.style.setProperty("--oy", y + "%");
  });
  stage.addEventListener("pointerup", () => { dragging = false; });
  $("#cmp-handle").addEventListener("keydown", (e) => {
    const x = parseFloat(stage.style.getPropertyValue("--x")) || 50;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      stage.style.setProperty("--x", Math.min(100, Math.max(0, x + (e.key === "ArrowLeft" ? -5 : 5))) + "%");
    }
  });
})();

// Teclas globales: Ctrl+K, ? y Esc
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); modalOpen?.id === "palette" ? closeModal() : openPalette(); return; }
  if (e.key === "Escape" && modalOpen) { e.preventDefault(); e.stopImmediatePropagation(); closeModal(); return; }
  const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
  if (!typing && !modalOpen && e.key === "?") { e.preventDefault(); openModal("#shortcuts"); }
}, true);

// ---------- Inicio ----------
api("/api/system").then((s) => {
  $("#sys-badge").textContent = `Whisper ${s.whisper_model} · capítulos: ${s.claude ? "Claude" : "método local"}`;
}).catch(() => {});
route();
