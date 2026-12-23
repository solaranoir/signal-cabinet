const THEME_KEY = "solara_cabinet_theme_v1";

const ICON_PLAY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>`;
const ICON_PAUSE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>`;

const MIX_PRESETS = [
  {
    id: "midnight-rain-cw",
    label: "Midnight Radio & Rain",
    layers: [
      { id: "rain-on-canvas-creek", volume: 0.68 },
      { id: "40m-greyline-cw-fade", volume: 0.45 }
    ]
  },
  {
    id: "foggy-crossing",
    label: "Foggy Ferry Crossing",
    layers: [
      { id: "puget-sound-diaphone-foghorn", volume: 0.78 },
      { id: "pacific-8682khz-weatherfax", volume: 0.28 }
    ]
  },
  {
    id: "twilight-ridge",
    label: "Twilight Ridge Watch",
    layers: [
      { id: "granite-ridge-pine-wind", volume: 0.72 },
      { id: "wwv-10mhz-midnight-ticks", volume: 0.34 }
    ]
  }
];

const state = {
  cabinet: null,
  drawerFilter: "all",
  searchQuery: "",
  activeId: null,
  isPlaying: false,
  loop: true,
  volume: 0.85,
  rafId: 0,
  toastTimer: null,
  mixChannels: new Map(), // specimenId -> { audio, volume, playing }
  studioAudioUrl: null,
  studioFilename: "",
  studioPeaks: null,
  studioDuration: 0
};

const primaryAudio = new Audio();
primaryAudio.preload = "metadata";
primaryAudio.loop = state.loop;
primaryAudio.volume = state.volume;

const $stage = document.getElementById("main-stage");
const $deck = document.getElementById("transport-deck");
const $deckPlay = document.getElementById("deck-play");
const $deckTitle = document.getElementById("deck-title");
const $deckSub = document.getElementById("deck-sub");
const $deckCur = document.getElementById("deck-cur");
const $deckDur = document.getElementById("deck-dur");
const $deckRange = document.getElementById("deck-range");
const $deckLoop = document.getElementById("deck-loop");
const $deckVol = document.getElementById("deck-volume");
const $deckClose = document.getElementById("deck-close");
const $toast = document.getElementById("toast");

/* ==========================================================================
   Utilities
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function showToast(msg) {
  $toast.textContent = msg;
  $toast.classList.add("is-visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => $toast.classList.remove("is-visible"), 2600);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || "dark";
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
  const icon = document.getElementById("icon-theme");
  if (!icon) return;
  if (theme === "dark") {
    icon.innerHTML =
      '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path>';
  } else {
    icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
  }
  requestAnimationFrame(drawAllVisibleWaveforms);
}

function getSpecimen(id) {
  return state.cabinet?.specimens.find((s) => s.id === id) || null;
}

function getDrawer(id) {
  return state.cabinet?.drawers.find((d) => d.id === id) || null;
}

function gardenEmbedSnippet(specimen) {
  const base = (state.cabinet?.config.siteUrl || "https://solaranoir.github.io/signal-cabinet").replace(/\/$/, "");
  const url = `${base}/#/specimen/${encodeURIComponent(specimen.id)}`;
  return `> [!field]\n> Listen: [${specimen.catalogNo} · ${specimen.title}](${url}) — ${specimen.frequency} · ${specimen.location}`;
}

/* ==========================================================================
   Primary Audio Transport & Waveform Rendering
   ========================================================================== */

function drawWaveformCanvas(canvas, peaks, progress, isActive) {
  if (!canvas || !peaks?.length) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const styles = getComputedStyle(document.documentElement);
  const idleColor = styles.getPropertyValue("--wave-idle").trim() || "rgba(163,182,141,0.34)";
  const playedColor = styles.getPropertyValue("--wave-played").trim() || "#ec935e";
  const sandColor = styles.getPropertyValue("--sand").trim() || "#f2c79d";
  const centerColor = styles.getPropertyValue("--wave-center").trim() || "rgba(163,182,141,0.18)";

  const midY = h / 2;
  // Fine horizon axis
  ctx.strokeStyle = centerColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();

  const count = peaks.length;
  const gap = 2;
  const barW = Math.max(2, (w - gap * (count - 1)) / count);
  const maxBarH = h * 0.86;
  const playX = Math.max(0, Math.min(1, progress)) * w;

  for (let i = 0; i < count; i += 1) {
    const x = i * (barW + gap);
    const barH = Math.max(4, peaks[i] * maxBarH);
    const y = midY - barH / 2;
    const played = isActive && x + barW * 0.5 <= playX;
    ctx.fillStyle = played ? playedColor : idleColor;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, Math.min(2, barW / 2));
    ctx.fill();
  }

  if (isActive && progress > 0) {
    ctx.strokeStyle = sandColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(playX, 2);
    ctx.lineTo(playX, h - 2);
    ctx.stroke();
  }
}

function drawAllVisibleWaveforms() {
  document.querySelectorAll("canvas[data-wave-id]").forEach((canvas) => {
    const id = canvas.getAttribute("data-wave-id");
    const spec = getSpecimen(id);
    if (!spec) return;
    const isActive = state.activeId === id;
    const dur = isActive && primaryAudio.duration ? primaryAudio.duration : spec.durationSec;
    const progress = isActive && dur > 0 ? primaryAudio.currentTime / dur : 0;
    drawWaveformCanvas(canvas, spec.peaks, progress, isActive);
  });
}

function syncTransportUi() {
  const spec = getSpecimen(state.activeId);
  if (!spec) {
    $deck.classList.add("hidden");
    document.body.classList.remove("has-deck");
    return;
  }

  $deck.classList.remove("hidden");
  document.body.classList.add("has-deck");
  $deckTitle.textContent = `${spec.catalogNo} · ${spec.title}`;
  $deckTitle.href = `#/specimen/${encodeURIComponent(spec.id)}`;
  $deckSub.textContent = `${spec.frequency} · ${spec.location}`;
  $deckPlay.innerHTML = state.isPlaying ? ICON_PAUSE : ICON_PLAY;
  $deckPlay.classList.toggle("is-playing", state.isPlaying);
  $deckLoop.classList.toggle("is-on", state.loop);
  $deckLoop.setAttribute("aria-pressed", String(state.loop));

  const dur = primaryAudio.duration || spec.durationSec || 1;
  const cur = primaryAudio.currentTime || 0;
  $deckCur.textContent = formatTime(cur);
  $deckDur.textContent = formatTime(dur);
  $deckRange.value = String(Math.round((cur / dur) * 1000));

  // Sync play buttons & card states in DOM
  document.querySelectorAll("[data-play-btn]").forEach((btn) => {
    const id = btn.getAttribute("data-play-btn");
    const active = id === state.activeId && state.isPlaying;
    btn.innerHTML = active ? ICON_PAUSE : ICON_PLAY;
    btn.classList.toggle("is-playing", active);
    btn.setAttribute("aria-label", active ? "Pause specimen" : "Play specimen");
  });

  document.querySelectorAll("[data-card-id]").forEach((card) => {
    card.classList.toggle("is-active", card.getAttribute("data-card-id") === state.activeId);
  });

  document.querySelectorAll("[data-time-id]").forEach((el) => {
    const id = el.getAttribute("data-time-id");
    const s = getSpecimen(id);
    if (!s) return;
    if (id === state.activeId) {
      el.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    } else {
      el.textContent = `0:00 / ${formatTime(s.durationSec)}`;
    }
  });

  drawAllVisibleWaveforms();
}

function tickPlayback() {
  if (!state.isPlaying) {
    state.rafId = 0;
    return;
  }
  syncTransportUi();
  state.rafId = requestAnimationFrame(tickPlayback);
}

async function playSpecimen(id, seekRatio = null) {
  const spec = getSpecimen(id);
  if (!spec) return;

  if (state.activeId !== id) {
    state.activeId = id;
    primaryAudio.src = spec.audioUrl;
    primaryAudio.load();
  }

  if (seekRatio !== null) {
    const targetSec = Math.max(0, Math.min(0.995, seekRatio)) * (primaryAudio.duration || spec.durationSec);
    if (Number.isFinite(targetSec)) {
      try {
        primaryAudio.currentTime = targetSec;
      } catch {
        // Wait for metadata if needed
        primaryAudio.addEventListener(
          "loadedmetadata",
          () => {
            primaryAudio.currentTime = seekRatio * (primaryAudio.duration || spec.durationSec);
          },
          { once: true }
        );
      }
    }
  }

  try {
    await primaryAudio.play();
    state.isPlaying = true;
    syncTransportUi();
    if (!state.rafId) state.rafId = requestAnimationFrame(tickPlayback);
  } catch (err) {
    state.isPlaying = false;
    syncTransportUi();
    showToast("Click Play to enable audio playback");
    console.warn("[cabinet] Playback blocked:", err);
  }
}

function toggleSpecimen(id) {
  if (state.activeId === id && state.isPlaying) {
    primaryAudio.pause();
    state.isPlaying = false;
    syncTransportUi();
  } else {
    playSpecimen(id);
  }
}

/* ==========================================================================
   Ambient Mix Bench Engine
   ========================================================================== */

function ensureMixChannel(id) {
  if (state.mixChannels.has(id)) return state.mixChannels.get(id);
  const spec = getSpecimen(id);
  if (!spec) return null;
  const audio = new Audio(spec.audioUrl);
  audio.loop = true;
  audio.volume = 0.6;
  const ch = { id, audio, volume: 0.6, playing: false };
  state.mixChannels.set(id, ch);
  return ch;
}

async function toggleMixLayer(id, forceState = null, customVolume = null) {
  const ch = ensureMixChannel(id);
  if (!ch) return;
  if (customVolume !== null) {
    ch.volume = customVolume;
    ch.audio.volume = customVolume;
  }
  const wantPlay = forceState !== null ? forceState : !ch.playing;
  if (wantPlay) {
    try {
      await ch.audio.play();
      ch.playing = true;
    } catch {
      ch.playing = false;
      showToast("Click Play to start ambient layer");
    }
  } else {
    ch.audio.pause();
    ch.playing = false;
  }
  updateMixNavBadge();
}

function stopAllMixLayers() {
  for (const ch of state.mixChannels.values()) {
    ch.audio.pause();
    ch.playing = false;
  }
  updateMixNavBadge();
}

function activeMixCount() {
  let c = 0;
  for (const ch of state.mixChannels.values()) if (ch.playing) c += 1;
  return c;
}

function updateMixNavBadge() {
  const link = document.getElementById("nav-mixer");
  if (!link) return;
  const n = activeMixCount();
  link.textContent = n > 0 ? `Mix Bench (${n})` : "Mix Bench";
}

/* ==========================================================================
   Router
   ========================================================================== */

function parseRoute() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const segments = raw.split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
  if (segments[0] === "specimen" && segments[1]) return { name: "specimen", id: segments[1] };
  if (segments[0] === "mixer") return { name: "mixer" };
  if (segments[0] === "studio") return { name: "studio" };
  if (segments[0] === "about") return { name: "about" };
  return { name: "home" };
}

function renderCurrentRoute() {
  if (!state.cabinet) return;
  const route = parseRoute();

  document.querySelectorAll(".primary-nav .nav-link").forEach((el) => {
    const target = el.getAttribute("data-route");
    el.classList.toggle("is-active", target === route.name || (route.name === "specimen" && target === "home"));
  });

  switch (route.name) {
    case "specimen":
      renderSpecimenDetail(route.id);
      break;
    case "mixer":
      renderMixerView();
      break;
    case "studio":
      renderStudioView();
      break;
    case "about":
      renderAboutView();
      break;
    default:
      renderHomeView();
      break;
  }

  requestAnimationFrame(syncTransportUi);
  window.scrollTo({ top: 0, behavior: "instant" });
}

/* ==========================================================================
   View 1: Signal Cabinet Home
   ========================================================================== */

function specimenCardHtml(spec) {
  const drawer = getDrawer(spec.drawer);
  const gardenBase = (state.cabinet.config.ecosystem?.garden?.url || "https://solaranoir.github.io/digital-garden/").replace(/\/$/, "");
  const isPlaying = state.activeId === spec.id && state.isPlaying;
  const inMix = state.mixChannels.get(spec.id)?.playing;

  const gardenPills = (spec.gardenNotes || [])
    .map(
      (gn) =>
        `<a class="garden-link-pill" href="${escapeHtml(gardenBase)}/#/note/${encodeURIComponent(gn.slug)}" target="_blank" rel="noopener noreferrer">Garden: ${escapeHtml(gn.title)} ↗</a>`
    )
    .join("");

  return `
    <article class="specimen-card${state.activeId === spec.id ? " is-active" : ""}" data-card-id="${escapeHtml(spec.id)}">
      <div class="specimen-top">
        <div class="specimen-id-group">
          <span class="catalog-code">${escapeHtml(spec.catalogNo)}</span>
          <span class="drawer-dot" style="background:${escapeHtml(drawer?.color || "#a3b68d")}"></span>
          <span>${escapeHtml((drawer?.name || spec.drawer).toUpperCase())}</span>
        </div>
        <span class="freq-badge">${escapeHtml(spec.frequency)}</span>
      </div>

      <div class="specimen-head-row">
        <button type="button" class="play-circle${isPlaying ? " is-playing" : ""}" data-play-btn="${escapeHtml(spec.id)}" aria-label="${isPlaying ? "Pause specimen" : "Play specimen"}">
          ${isPlaying ? ICON_PAUSE : ICON_PLAY}
        </button>
        <div class="specimen-title-block">
          <h3 class="specimen-title"><a href="#/specimen/${encodeURIComponent(spec.id)}">${escapeHtml(spec.title)}</a></h3>
          <div class="specimen-loc">${escapeHtml(spec.location)} · ${escapeHtml(spec.recordedDate)}</div>
        </div>
      </div>

      <div class="waveform-plate" data-scrub-id="${escapeHtml(spec.id)}" title="Click anywhere on waveform to play & seek">
        <canvas class="waveform-canvas" data-wave-id="${escapeHtml(spec.id)}"></canvas>
        <div class="waveform-meta-row">
          <span data-time-id="${escapeHtml(spec.id)}">0:00 / ${formatTime(spec.durationSec)}</span>
          <span>${escapeHtml(spec.coordinates)}</span>
        </div>
      </div>

      <p class="specimen-notes">${escapeHtml(spec.notes)}</p>

      <div class="specimen-specs">
        <span>Gear: ${escapeHtml(spec.gear)}</span>
        ${spec.weather ? `<span>· ${escapeHtml(spec.weather)}</span>` : ""}
      </div>

      ${gardenPills ? `<div class="garden-links-row">${gardenPills}</div>` : ""}

      <div class="specimen-footer">
        <div class="specimen-footer-actions">
          <button type="button" class="btn btn-sm btn-ghost${inMix ? " is-on" : ""}" data-quick-mix="${escapeHtml(spec.id)}">${inMix ? "In Mix ✓" : "+ Layer in Mix"}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-copy-garden="${escapeHtml(spec.id)}">Copy for Garden</button>
        </div>
        <a href="#/specimen/${encodeURIComponent(spec.id)}" class="section-link">Inspect Plate →</a>
      </div>
    </article>
  `;
}

function renderHomeView() {
  const { config, stats, drawers, specimens } = state.cabinet;
  document.title = config.title;

  const q = state.searchQuery.trim().toLowerCase();
  const visible = specimens.filter((s) => {
    const okDrawer = state.drawerFilter === "all" || s.drawer === state.drawerFilter;
    if (!okDrawer) return false;
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.notes.toLowerCase().includes(q) ||
      s.location.toLowerCase().includes(q) ||
      s.frequency.toLowerCase().includes(q) ||
      (s.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const drawerButtons = [
    `<button type="button" class="filter-pill${state.drawerFilter === "all" ? " is-active" : ""}" data-drawer-filter="all">All Drawers <span style="opacity:.75;font-family:var(--font-mono);font-size:.72rem;">${specimens.length}</span></button>`,
    ...drawers.map(
      (d) =>
        `<button type="button" class="filter-pill${state.drawerFilter === d.id ? " is-active" : ""}" data-drawer-filter="${escapeHtml(d.id)}">
          <span class="drawer-dot" style="background:${escapeHtml(d.color)}"></span>
          <span>${escapeHtml(d.name)}</span>
          <span style="opacity:.75;font-family:var(--font-mono);font-size:.72rem;">${d.count}</span>
        </button>`
    )
  ].join("");

  $stage.innerHTML = `
    <section class="cabinet-hero" aria-label="Signal Cabinet overview">
      <div>
        <div class="hero-kicker">${escapeHtml(config.kicker)}</div>
        <h1 class="hero-title">${escapeHtml(config.title)}</h1>
        <p class="hero-subtitle">${escapeHtml(config.subtitle)}</p>

        <div class="hero-metrics">
          <div class="metric-item">
            <span class="metric-val">${specimens.length}</span>
            <span class="metric-label">Specimens</span>
          </div>
          <div class="metric-item">
            <span class="metric-val">${drawers.length}</span>
            <span class="metric-label">Drawers</span>
          </div>
          <div class="metric-item">
            <span class="metric-val">${formatTime(stats.totalSeconds)}</span>
            <span class="metric-label">Archive Tape</span>
          </div>
          <div class="metric-item">
            <span class="metric-val">${stats.gardenLinks}</span>
            <span class="metric-label">Garden Links</span>
          </div>
        </div>

        <div class="hero-cta-row">
          <a href="#/mixer" class="btn btn-primary">Open Ambient Mix Bench</a>
          <a href="#/studio" class="btn">+ Add / Record Clip</a>
          <a href="${escapeHtml(config.ecosystem?.garden?.url || "#")}" class="btn btn-ghost" target="_blank" rel="noopener noreferrer">Field Garden ↗</a>
        </div>
      </div>

      <figure class="hero-plate">
        <div class="hero-plate-frame">
          <img src="${escapeHtml(config.heroImage)}" alt="Nocturnal archival illustration of handheld stereo field recorder, headphones, acoustic waveforms, pine branches, and coastal lighthouse" />
        </div>
        <figcaption>
          <span>${escapeHtml(config.heroCaption)}</span>
          <span>PCM Audio · Loop Ready</span>
        </figcaption>
      </figure>
    </section>

    <section aria-label="Audio specimens">
      <div class="section-header">
        <div>
          <div class="section-kicker">WAVEFORM PLATES</div>
          <h2 class="section-title">Archival Sound Drawers</h2>
        </div>
        <a href="#/mixer" class="section-link">Layer multiple clips →</a>
      </div>

      <div class="filter-bar">
        <div class="filter-pills" role="group" aria-label="Filter by drawer">${drawerButtons}</div>
        <label class="search-inline">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input id="cabinet-search" type="search" placeholder="Filter frequency, place, tag…" value="${escapeHtml(state.searchQuery)}" />
        </label>
      </div>

      <div class="specimens-grid">
        ${
          visible.length
            ? visible.map(specimenCardHtml).join("")
            : `<p style="color:var(--ink-muted);padding:32px 0;">No audio specimens match your filter.</p>`
        }
      </div>
    </section>
  `;

  bindSpecimenInteractions($stage);

  $stage.querySelectorAll("[data-drawer-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.drawerFilter = btn.getAttribute("data-drawer-filter");
      renderHomeView();
    });
  });

  const searchInput = document.getElementById("cabinet-search");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      state.searchQuery = searchInput.value;
      const pos = searchInput.selectionStart;
      renderHomeView();
      const nextInput = document.getElementById("cabinet-search");
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });
  }
}

function bindSpecimenInteractions(container) {
  container.querySelectorAll("[data-play-btn]").forEach((btn) => {
    btn.addEventListener("click", () => toggleSpecimen(btn.getAttribute("data-play-btn")));
  });

  container.querySelectorAll("[data-scrub-id]").forEach((plate) => {
    plate.addEventListener("click", (e) => {
      const id = plate.getAttribute("data-scrub-id");
      const rect = plate.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      playSpecimen(id, ratio);
    });
  });

  container.querySelectorAll("[data-copy-garden]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const spec = getSpecimen(btn.getAttribute("data-copy-garden"));
      if (!spec) return;
      const snippet = gardenEmbedSnippet(spec);
      try {
        await navigator.clipboard.writeText(snippet);
        showToast(`Copied Digital Garden callout for ${spec.catalogNo}`);
      } catch {
        showToast("Could not access clipboard");
      }
    });
  });

  container.querySelectorAll("[data-quick-mix]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-quick-mix");
      await toggleMixLayer(id);
      const isLive = state.mixChannels.get(id)?.playing;
      btn.classList.toggle("is-on", Boolean(isLive));
      btn.textContent = isLive ? "In Mix ✓" : "+ Layer in Mix";
      showToast(isLive ? "Added to Ambient Mix Bench" : "Removed from Mix Bench");
    });
  });

  requestAnimationFrame(drawAllVisibleWaveforms);
}

/* ==========================================================================
   View 2: Specimen Detail Folio
   ========================================================================== */

function renderSpecimenDetail(id) {
  const spec = getSpecimen(id);
  if (!spec) {
    window.location.hash = "#/";
    return;
  }

  const drawer = getDrawer(spec.drawer);
  const gardenBase = (state.cabinet.config.ecosystem?.garden?.url || "https://solaranoir.github.io/digital-garden/").replace(/\/$/, "");
  const isPlaying = state.activeId === spec.id && state.isPlaying;
  const snippet = gardenEmbedSnippet(spec);

  document.title = `${spec.catalogNo} · ${spec.title} · ${state.cabinet.config.title}`;

  $stage.innerHTML = `
    <div class="breadcrumb-row">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="#/">Cabinet</a>
        <span>/</span>
        <span>${escapeHtml(drawer?.name || spec.drawer)}</span>
        <span>/</span>
        <span>${escapeHtml(spec.catalogNo)}</span>
      </nav>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="${escapeHtml(spec.audioUrl)}" download="${escapeHtml(spec.audioFile)}" class="btn btn-sm">Download Audio</a>
        <a href="#/mixer" class="btn btn-sm btn-ghost">Mix Bench →</a>
      </div>
    </div>

    <div class="detail-grid">
      <section class="folio-panel">
        <div class="specimen-top">
          <div class="specimen-id-group">
            <span class="catalog-code">${escapeHtml(spec.catalogNo)}</span>
            <span class="drawer-dot" style="background:${escapeHtml(drawer?.color || "#a3b68d")}"></span>
            <span>${escapeHtml((drawer?.name || spec.drawer).toUpperCase())}</span>
          </div>
          <span class="freq-badge">${escapeHtml(spec.frequency)}</span>
        </div>

        <div class="specimen-head-row" style="margin-bottom:20px;">
          <button type="button" class="play-circle${isPlaying ? " is-playing" : ""}" data-play-btn="${escapeHtml(spec.id)}" aria-label="${isPlaying ? "Pause" : "Play"}">
            ${isPlaying ? ICON_PAUSE : ICON_PLAY}
          </button>
          <div>
            <h1 class="section-title" style="font-size:1.85rem;margin-bottom:4px;">${escapeHtml(spec.title)}</h1>
            <div class="specimen-loc">${escapeHtml(spec.location)} · ${escapeHtml(spec.recordedDate)}</div>
          </div>
        </div>

        <div class="waveform-plate" data-scrub-id="${escapeHtml(spec.id)}">
          <canvas class="waveform-canvas waveform-canvas-lg" data-wave-id="${escapeHtml(spec.id)}"></canvas>
          <div class="waveform-meta-row">
            <span data-time-id="${escapeHtml(spec.id)}">0:00 / ${formatTime(spec.durationSec)}</span>
            <span>${spec.sampleRate} Hz · ${spec.sizeKb || "—"} KB</span>
          </div>
        </div>

        <h2 class="section-kicker" style="margin-top:22px;">FIELD OBSERVATION</h2>
        <p style="font-size:0.98rem;line-height:1.68;color:var(--ink-secondary);margin:6px 0 18px;">${escapeHtml(spec.notes)}</p>

        <h2 class="section-kicker">DROP INTO DIGITAL GARDEN</h2>
        <p style="font-size:0.84rem;color:var(--ink-muted);margin:4px 0 8px;">Paste this callout into any Markdown note inside <code>solaranoir/digital-garden</code>:</p>
        <div class="embed-box">${escapeHtml(snippet)}</div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-copy-garden="${escapeHtml(spec.id)}">Copy Markdown Callout</button>
          <button type="button" class="btn btn-sm" data-quick-mix="${escapeHtml(spec.id)}">+ Layer in Mix Bench</button>
        </div>
      </section>

      <aside style="display:grid;gap:18px;">
        <div class="folio-panel">
          <h2 class="section-kicker" style="margin-bottom:12px;">ARCHIVAL METADATA</h2>
          <dl class="spec-dl">
            <div class="spec-row"><dt>Catalog</dt><dd>${escapeHtml(spec.catalogNo)}</dd></div>
            <div class="spec-row"><dt>Recorded</dt><dd>${escapeHtml(spec.recordedDate)}</dd></div>
            <div class="spec-row"><dt>Coordinates</dt><dd>${escapeHtml(spec.coordinates)}</dd></div>
            <div class="spec-row"><dt>Band / Acoustics</dt><dd>${escapeHtml(spec.frequency)}</dd></div>
            <div class="spec-row"><dt>Rig / Mic</dt><dd>${escapeHtml(spec.gear)}</dd></div>
            <div class="spec-row"><dt>Conditions</dt><dd>${escapeHtml(spec.weather || "—")}</dd></div>
            <div class="spec-row"><dt>Duration</dt><dd>${formatTime(spec.durationSec)}</dd></div>
          </dl>
        </div>

        <div class="folio-panel">
          <h2 class="section-kicker" style="margin-bottom:10px;">LINKED GARDEN NOTES</h2>
          ${
            spec.gardenNotes?.length
              ? `<div style="display:grid;gap:8px;">
                  ${spec.gardenNotes
                    .map(
                      (gn) => `
                      <a class="garden-link-pill" style="padding:8px 11px;justify-content:space-between;" href="${escapeHtml(gardenBase)}/#/note/${encodeURIComponent(gn.slug)}" target="_blank" rel="noopener noreferrer">
                        <span>${escapeHtml(gn.title)}</span>
                        <span>↗</span>
                      </a>
                    `
                    )
                    .join("")}
                </div>`
              : `<p style="font-size:0.84rem;color:var(--ink-muted);margin:0;">No linked garden notes yet.</p>`
          }
        </div>
      </aside>
    </div>
  `;

  bindSpecimenInteractions($stage);
}

/* ==========================================================================
   View 3: Ambient Mix Bench (Multi-Layer Loop Console)
   ========================================================================== */

function renderMixerView() {
  document.title = `Ambient Mix Bench · ${state.cabinet.config.title}`;
  const { specimens } = state.cabinet;

  const presetsHtml = MIX_PRESETS.map(
    (p) => `<button type="button" class="btn btn-sm" data-mix-preset="${escapeHtml(p.id)}">▶ ${escapeHtml(p.label)}</button>`
  ).join("");

  const channelsHtml = specimens
    .map((spec) => {
      const drawer = getDrawer(spec.drawer);
      const ch = state.mixChannels.get(spec.id);
      const playing = Boolean(ch?.playing);
      const volPct = Math.round((ch?.volume ?? 0.6) * 100);
      return `
        <div class="mix-channel${playing ? " is-live" : ""}" data-mix-card="${escapeHtml(spec.id)}">
          <div class="mix-channel-top">
            <div class="mix-channel-left">
              <button type="button" class="play-circle play-circle-sm${playing ? " is-playing" : ""}" data-mix-toggle="${escapeHtml(spec.id)}" aria-label="${playing ? "Mute layer" : "Start layer"}">
                ${playing ? ICON_PAUSE : ICON_PLAY}
              </button>
              <div>
                <h3 class="mix-channel-title">${escapeHtml(spec.title)}</h3>
                <div class="mix-channel-sub">
                  <span class="drawer-dot" style="display:inline-block;background:${escapeHtml(drawer?.color || "#a3b68d")};margin-right:4px;"></span>
                  ${escapeHtml(spec.catalogNo)} · ${escapeHtml(spec.frequency)}
                </div>
              </div>
            </div>
            <span class="catalog-code" data-mix-vol-label="${escapeHtml(spec.id)}">${volPct}%</span>
          </div>
          <div class="mix-slider-row">
            <span>Level</span>
            <input type="range" class="range-slider" min="0" max="100" value="${volPct}" data-mix-slider="${escapeHtml(spec.id)}" aria-label="Volume for ${escapeHtml(spec.title)}" />
          </div>
        </div>
      `;
    })
    .join("");

  $stage.innerHTML = `
    <header class="section-header">
      <div>
        <div class="section-kicker">AMBIENT LAYERING CONSOLE</div>
        <h1 class="section-title">Mix Bench</h1>
      </div>
      <button id="btn-mix-stop-all" type="button" class="btn btn-ghost btn-sm">Silence All Layers</button>
    </header>

    <p style="color:var(--ink-secondary);margin:0 0 18px;max-width:68ch;">
      Layer two or three field recordings together on seamless loops while writing fiction, tending your Digital Garden, or working late at night.
    </p>

    <div class="presets-row">
      <span class="section-kicker" style="margin:0 6px 0 0;">PRESETS:</span>
      ${presetsHtml}
    </div>

    <div class="mixer-grid">${channelsHtml}</div>
  `;

  $stage.querySelectorAll("[data-mix-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-mix-toggle");
      await toggleMixLayer(id);
      renderMixerView();
    });
  });

  $stage.querySelectorAll("[data-mix-slider]").forEach((slider) => {
    slider.addEventListener("input", () => {
      const id = slider.getAttribute("data-mix-slider");
      const val = Number(slider.value) / 100;
      const ch = ensureMixChannel(id);
      if (ch) {
        ch.volume = val;
        ch.audio.volume = val;
      }
      const lbl = $stage.querySelector(`[data-mix-vol-label="${id}"]`);
      if (lbl) lbl.textContent = `${slider.value}%`;
    });
  });

  $stage.querySelectorAll("[data-mix-preset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const preset = MIX_PRESETS.find((p) => p.id === btn.getAttribute("data-mix-preset"));
      if (!preset) return;
      stopAllMixLayers();
      for (const layer of preset.layers) {
        await toggleMixLayer(layer.id, true, layer.volume);
      }
      showToast(`Playing preset: ${preset.label}`);
      renderMixerView();
    });
  });

  document.getElementById("btn-mix-stop-all")?.addEventListener("click", () => {
    stopAllMixLayers();
    showToast("Silenced all ambient layers");
    renderMixerView();
  });
}

/* ==========================================================================
   View 4: Add / Record Field Clip Studio
   ========================================================================== */

async function extractPeaksFromBlob(blob) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const arrayBuf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const chan = audioBuf.getChannelData(0);
    const barCount = 96;
    const step = Math.max(1, Math.floor(chan.length / barCount));
    const raw = [];
    for (let i = 0; i < barCount; i += 1) {
      let sum = 0;
      let peak = 0;
      const start = i * step;
      const end = Math.min(chan.length, start + step);
      const stride = Math.max(1, Math.floor((end - start) / 200));
      let n = 0;
      for (let j = start; j < end; j += stride) {
        const a = Math.abs(chan[j]);
        if (a > peak) peak = a;
        sum += chan[j] * chan[j];
        n += 1;
      }
      const rms = n ? Math.sqrt(sum / n) : 0;
      raw.push(rms * 0.65 + peak * 0.35);
    }
    const maxV = Math.max(...raw, 0.001);
    const peaks = raw.map((v) => Number(Math.max(0.08, Math.min(1, v / maxV)).toFixed(3)));
    const duration = Number(audioBuf.duration.toFixed(2));
    await ctx.close();
    return { peaks, duration };
  } catch {
    return {
      peaks: Array.from({ length: 96 }, (_, i) => Number((0.25 + 0.5 * Math.abs(Math.sin(i * 0.25))).toFixed(3))),
      duration: 12
    };
  }
}

function renderStudioView() {
  document.title = `Add Clip · ${state.cabinet.config.title}`;
  const { drawers, specimens } = state.cabinet;
  const nextNo = `SC-${String(specimens.length + 1).padStart(2, "0")}`;
  const today = new Date().toISOString().slice(0, 10);

  $stage.innerHTML = `
    <header class="section-header">
      <div>
        <div class="section-kicker">FIELD CLIP STUDIO</div>
        <h1 class="section-title">Archive a New Recording</h1>
      </div>
      <a href="#/" class="section-link">← Back to Cabinet</a>
    </header>

    <div class="studio-grid">
      <section class="folio-panel">
        <div id="studio-dropzone" class="dropzone">
          <div style="font-family:var(--font-serif);font-size:1.1rem;color:var(--ink-heading);margin-bottom:6px;">
            Drop a field recording here (.wav, .mp3, .ogg, .m4a)
          </div>
          <p style="font-size:0.84rem;color:var(--ink-muted);margin:0 0 14px;">
            Real 96-bar waveform peaks are extracted automatically right in your browser.
          </p>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
            <label class="btn btn-primary btn-sm" style="cursor:pointer;">
              Choose Audio File
              <input id="studio-file" type="file" accept="audio/*" hidden />
            </label>
            <button id="studio-record-btn" type="button" class="btn btn-sm">● Record Microphone</button>
          </div>
          <div id="studio-file-status" style="margin-top:12px;font-family:var(--font-mono);font-size:0.74rem;color:var(--moss);"></div>
        </div>

        <div class="form-grid">
          <div class="field-group span-2">
            <label class="field-label" for="st-title">Specimen Title</label>
            <input id="st-title" class="field-input" type="text" placeholder="e.g., 20m Summit POTA Call & Raven Calls" />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-drawer">Drawer</label>
            <select id="st-drawer" class="field-select">
              ${drawers.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="st-freq">Frequency / Acoustics</label>
            <input id="st-freq" class="field-input" type="text" placeholder="14.060 MHz CW" />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-loc">Location</label>
            <input id="st-loc" class="field-input" type="text" placeholder="Cascade Pass Overlook, WA" />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-coords">Coordinates</label>
            <input id="st-coords" class="field-input" type="text" placeholder="48.468° N, 121.059° W" />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-gear">Rig / Recorder</label>
            <input id="st-gear" class="field-input" type="text" placeholder="Handheld XY Recorder" />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-garden">Digital Garden Note Slug</label>
            <input id="st-garden" class="field-input" type="text" placeholder="portable-pota-antenna-experiments" />
          </div>
          <div class="field-group span-2">
            <label class="field-label" for="st-notes">Field Notes</label>
            <textarea id="st-notes" class="field-textarea" placeholder="What was happening when you pressed record?"></textarea>
          </div>
        </div>

        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;">
          <button id="st-add-live" type="button" class="btn btn-primary">Add to Cabinet Preview</button>
          <button id="st-download-catalog" type="button" class="btn">Download catalog.json</button>
        </div>
      </section>

      <aside class="folio-panel">
        <div class="section-kicker">LIVE PLATE PREVIEW · ${escapeHtml(nextNo)}</div>
        <h2 class="section-title" style="font-size:1.3rem;margin:6px 0 14px;" id="st-preview-title">Untitled Specimen</h2>
        <div class="waveform-plate">
          <canvas id="st-preview-wave" class="waveform-canvas"></canvas>
          <div class="waveform-meta-row">
            <span id="st-preview-dur">Load or record audio to extract waveform</span>
            <span>${escapeHtml(today)}</span>
          </div>
        </div>

        <h3 class="section-kicker" style="margin-top:20px;">COMMITTING TO GITHUB</h3>
        <ol style="font-size:0.86rem;color:var(--ink-secondary);padding-left:1.25em;line-height:1.6;">
          <li>Drop your audio file into <code>audio/</code> in <code>solaranoir/signal-cabinet</code>.</li>
          <li>Replace <code>specimens/catalog.json</code> with the downloaded catalog JSON (or paste the generated entry).</li>
          <li>Push to <code>main</code> — GitHub Actions computes exact PCM peaks and publishes automatically.</li>
        </ol>
      </aside>
    </div>
  `;

  const $file = document.getElementById("studio-file");
  const $drop = document.getElementById("studio-dropzone");
  const $status = document.getElementById("studio-file-status");
  const $title = document.getElementById("st-title");
  const $previewTitle = document.getElementById("st-preview-title");
  const $previewWave = document.getElementById("st-preview-wave");
  const $previewDur = document.getElementById("st-preview-dur");
  const $recBtn = document.getElementById("studio-record-btn");

  async function ingestAudioBlob(blob, filename) {
    if (state.studioAudioUrl) URL.revokeObjectURL(state.studioAudioUrl);
    state.studioAudioUrl = URL.createObjectURL(blob);
    state.studioFilename = filename;
    $status.textContent = `Analyzing ${filename}…`;
    const { peaks, duration } = await extractPeaksFromBlob(blob);
    state.studioPeaks = peaks;
    state.studioDuration = duration;
    $status.textContent = `Loaded ${filename} (${formatTime(duration)})`;
    $previewDur.textContent = `${filename} · ${formatTime(duration)}`;
    drawWaveformCanvas($previewWave, peaks, 0, false);
    if (!$title.value.trim()) {
      const clean = filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      $title.value = clean.charAt(0).toUpperCase() + clean.slice(1);
      $previewTitle.textContent = $title.value;
    }
  }

  $title.addEventListener("input", () => {
    $previewTitle.textContent = $title.value.trim() || "Untitled Specimen";
  });

  $file.addEventListener("change", () => {
    if ($file.files?.[0]) ingestAudioBlob($file.files[0], $file.files[0].name);
  });

  $drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    $drop.classList.add("is-dragover");
  });
  $drop.addEventListener("dragleave", () => $drop.classList.remove("is-dragover"));
  $drop.addEventListener("drop", (e) => {
    e.preventDefault();
    $drop.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) ingestAudioBlob(file, file.name);
  });

  let mediaRec = null;
  let recChunks = [];
  $recBtn.addEventListener("click", async () => {
    if (mediaRec && mediaRec.state === "recording") {
      mediaRec.stop();
      $recBtn.textContent = "● Record Microphone";
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks = [];
      mediaRec = new MediaRecorder(stream);
      mediaRec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunks.push(ev.data);
      };
      mediaRec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunks, { type: mediaRec.mimeType || "audio/webm" });
        ingestAudioBlob(blob, `field-recording-${Date.now()}.webm`);
      };
      mediaRec.start();
      $recBtn.textContent = "■ Stop Recording";
      $status.textContent = "Recording from microphone…";
    } catch {
      showToast("Microphone access unavailable in this browser");
    }
  });

  function buildNewSpecimenEntry() {
    const title = $title.value.trim() || "Untitled Field Recording";
    const id = slugify(title) || `clip-${Date.now()}`;
    const gardenSlug = slugify(document.getElementById("st-garden").value.trim());
    return {
      id,
      catalogNo: nextNo,
      title,
      drawer: document.getElementById("st-drawer").value,
      audioFile: state.studioFilename || `${id}.wav`,
      audioUrl: state.studioAudioUrl || state.cabinet.specimens[0]?.audioUrl || "",
      recordedDate: today,
      location: document.getElementById("st-loc").value.trim() || "Field Location",
      coordinates: document.getElementById("st-coords").value.trim() || "—",
      frequency: document.getElementById("st-freq").value.trim() || "Field Ambient",
      gear: document.getElementById("st-gear").value.trim() || "Handheld Recorder",
      weather: "",
      tags: [document.getElementById("st-drawer").value],
      notes: document.getElementById("st-notes").value.trim() || "Recorded in the field.",
      gardenNotes: gardenSlug ? [{ slug: gardenSlug, title: gardenSlug.replace(/-/g, " ") }] : [],
      durationSec: state.studioDuration || 12,
      sampleRate: 22050,
      sizeKb: 0,
      peaks:
        state.studioPeaks ||
        Array.from({ length: 96 }, (_, i) => Number((0.25 + 0.5 * Math.abs(Math.sin(i * 0.2))).toFixed(3)))
    };
  }

  document.getElementById("st-add-live")?.addEventListener("click", () => {
    const entry = buildNewSpecimenEntry();
    state.cabinet.specimens.unshift(entry);
    const d = getDrawer(entry.drawer);
    if (d) d.count += 1;
    showToast(`Added ${entry.catalogNo} live to your Cabinet`);
    window.location.hash = `#/specimen/${encodeURIComponent(entry.id)}`;
  });

  document.getElementById("st-download-catalog")?.addEventListener("click", () => {
    const cleanList = state.cabinet.specimens.map(
      ({ id, catalogNo, title, drawer, audioFile, recordedDate, location, coordinates, frequency, gear, weather, tags, notes, gardenNotes }) => ({
        id, catalogNo, title, drawer, audioFile, recordedDate, location, coordinates, frequency, gear, weather, tags, notes, gardenNotes
      })
    );
    const blob = new Blob([JSON.stringify(cleanList, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "catalog.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded updated specimens/catalog.json");
  });
}

/* ==========================================================================
   View 5: About & Solara Ecosystem
   ========================================================================== */

function renderAboutView() {
  const { config } = state.cabinet;
  document.title = `About · ${config.title}`;

  $stage.innerHTML = `
    <article class="about-folio">
      <div class="section-kicker">ABOUT SIGNAL CABINET</div>
      <h1 class="section-title" style="font-size:2.1rem;margin-bottom:14px;">A Quiet Drawer for Sounds Worth Keeping</h1>
      <p style="font-size:1.02rem;line-height:1.68;color:var(--ink-secondary);margin:0 0 20px;">
        Signal Cabinet is a zero-dependency archival audio shelf for short field recordings and radio moments—40m grey-line CW, marine foghorns, shortwave time ticks, pine wind on granite ridges, and rain on tent canvas. Drop clips into <code>audio/</code>, list metadata in <code>specimens/catalog.json</code>, and push to GitHub Pages.
      </p>

      <h2 class="section-kicker" style="margin-top:28px;">THE SOLARA CONSTELLATION</h2>
      <div class="ecosystem-grid">
        <a class="ecosystem-card" href="${escapeHtml(config.ecosystem.radio.url)}" target="_blank" rel="noopener noreferrer">
          <span class="section-kicker" style="margin:0;">LIVE SIGNALS</span>
          <strong style="font-family:var(--font-serif);font-size:1.15rem;color:var(--ink-heading);">${escapeHtml(config.ecosystem.radio.label)} ↗</strong>
          <span style="font-size:0.86rem;color:var(--ink-secondary);">Real-time propagation, POTA spots, satellite passes, and backcountry radio tools.</span>
        </a>

        <a class="ecosystem-card" href="${escapeHtml(config.ecosystem.garden.url)}" target="_blank" rel="noopener noreferrer">
          <span class="section-kicker" style="margin:0;">EVERGREEN IDEAS</span>
          <strong style="font-family:var(--font-serif);font-size:1.15rem;color:var(--ink-heading);">${escapeHtml(config.ecosystem.garden.label)} ↗</strong>
          <span style="font-size:0.86rem;color:var(--ink-secondary);">Plain Markdown digital garden across writing, coding, art, radio, trails, dogs, stars &amp; books.</span>
        </a>

        <a class="ecosystem-card" href="${escapeHtml(config.ecosystem.yearbook.url)}" target="_blank" rel="noopener noreferrer">
          <span class="section-kicker" style="margin:0;">CHRONOLOGICAL ARCHIVE</span>
          <strong style="font-family:var(--font-serif);font-size:1.15rem;color:var(--ink-heading);">${escapeHtml(config.ecosystem.yearbook.label)} ↗</strong>
          <span style="font-size:0.86rem;color:var(--ink-secondary);">Yearly almanac chapters of moodboards, photographs, art projects, and timeline milestones.</span>
        </a>

        <a class="ecosystem-card" href="#/">
          <span class="section-kicker" style="margin:0;">SOUND SPECIMENS</span>
          <strong style="font-family:var(--font-serif);font-size:1.15rem;color:var(--copper);">Solara Signal Cabinet</strong>
          <span style="font-size:0.86rem;color:var(--ink-secondary);">Waveform plates, ambient mix bench, and copyable audio callouts for Digital Garden notes.</span>
        </a>
      </div>
    </article>
  `;
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

async function bootstrap() {
  initTheme();

  document.getElementById("btn-theme-toggle")?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  document.getElementById("btn-random-signal")?.addEventListener("click", () => {
    if (!state.cabinet?.specimens.length) return;
    const pool = state.cabinet.specimens.filter((s) => s.id !== state.activeId);
    const list = pool.length ? pool : state.cabinet.specimens;
    const pick = list[Math.floor(Math.random() * list.length)];
    playSpecimen(pick.id, 0);
    showToast(`Tuned to ${pick.catalogNo} · ${pick.title}`);
  });

  $deckPlay.addEventListener("click", () => {
    if (state.activeId) toggleSpecimen(state.activeId);
  });
  $deckLoop.addEventListener("click", () => {
    state.loop = !state.loop;
    primaryAudio.loop = state.loop;
    syncTransportUi();
  });
  $deckRange.addEventListener("input", () => {
    const dur = primaryAudio.duration || getSpecimen(state.activeId)?.durationSec || 0;
    if (dur > 0) primaryAudio.currentTime = (Number($deckRange.value) / 1000) * dur;
    syncTransportUi();
  });
  $deckVol.addEventListener("input", () => {
    state.volume = Number($deckVol.value) / 100;
    primaryAudio.volume = state.volume;
  });
  $deckClose.addEventListener("click", () => {
    primaryAudio.pause();
    state.isPlaying = false;
    state.activeId = null;
    syncTransportUi();
  });

  primaryAudio.addEventListener("ended", () => {
    if (!state.loop) {
      state.isPlaying = false;
      syncTransportUi();
    }
  });
  primaryAudio.addEventListener("loadedmetadata", syncTransportUi);

  window.addEventListener("resize", drawAllVisibleWaveforms);
  window.addEventListener("hashchange", renderCurrentRoute);
  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "Space" && state.activeId) {
      e.preventDefault();
      toggleSpecimen(state.activeId);
    }
  });

  try {
    const res = await fetch("./data/cabinet.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.cabinet = await res.json();
    document.getElementById("footer-stats").textContent =
      `${state.cabinet.stats.specimenCount} specimens · ${formatTime(state.cabinet.stats.totalSeconds)} archival tape`;
    renderCurrentRoute();
  } catch (err) {
    $stage.innerHTML = `<div class="loading-folio">Run <code>npm run dev</code> or <code>npm run build</code> to generate <code>data/cabinet.json</code>.</div>`;
    console.error("[cabinet] Failed to load cabinet.json:", err);
  }
}

bootstrap();
