# Solara Signal Cabinet

A quiet, zero-dependency archival cabinet of short field recordings, shortwave radio static, foghorns, pine wind, and atmospheric sound plates — visually coordinated with [Solara Radio Network](https://solararadio.netlify.app/) and built to dovetail directly with [Solara Field Garden](https://github.com/solaranoir/digital-garden).

## Features

- **Interactive Waveform Plates**: Every specimen displays real 96-bar PCM amplitude peaks extracted directly from `audio/*.wav` at build time — click anywhere along a waveform to play and scrub smoothly.
- **Persistent Transport Deck**: Keep listening on loop while browsing drawers, inspecting archival metadata, or switching views (`Space` toggles play/pause).
- **Ambient Mix Bench (`#/mixer`)**: Layer multiple field recordings simultaneously with independent volume sliders and 1-click presets (*Midnight Radio & Rain*, *Foggy Ferry Crossing*, *Twilight Ridge Watch*).
- **Digital Garden Bridge**: Every specimen links to its companion Markdown notes in `solaranoir/digital-garden`, and **Copy for Garden** copies a ready-to-paste `> [!field]` Markdown callout straight into your clipboard.
- **In-Browser Field Clip Studio (`#/studio`)**: Drag-and-drop your own `.wav`/`.mp3`/`.ogg`/`.m4a` clips (or record live from your microphone), auto-extract real waveform peaks via Web Audio, preview live in the cabinet, and download an updated `specimens/catalog.json`.
- **Solara Midnight & Daylight Paper Themes + RSS Feed (`rss.xml`)**.

## Starter Audio Specimens

| Catalog | Specimen | Drawer | Band / Acoustics |
| :--- | :--- | :--- | :--- |
| `SC-01` | 40m Grey-Line CW & Ionospheric Fade | Shortwave & HF | `7.030 MHz CW` |
| `SC-02` | Puget Sound Diaphone Foghorn & Ferry Wake | Coastal & Maritime | `186 Hz → 140 Hz Acoustic` |
| `SC-03` | WWV 10.000 MHz Midnight Time Signal | Shortwave & HF | `10.000 MHz AM` |
| `SC-04` | Granite Ridge Pine Wind at Dusk | Ridge & Forest | `Field Ambient` |
| `SC-05` | Rain on Canvas & Distant Creek | Rain & Shelter | `Field Ambient` |
| `SC-06` | 8.682 MHz Pacific Marine Weatherfax | Shortwave & HF | `8.682 MHz USB · 120 LPM` |

## Quick Start (Zero `npm install` Required)

```bash
# Start local preview server (with HTTP Range audio scrubbing + live watch)
npm run dev

# Build static archive into dist/
npm run build
```

## Adding Your Own Field Recordings

1. Drop your audio clip (`.wav`, `.mp3`, `.ogg`, or `.m4a`) into `audio/`.
2. Add an entry to `specimens/catalog.json` (or use the in-browser **Add Clip** studio to generate and download it).
3. Push to `main` — `.github/workflows/pages.yml` automatically extracts waveform peaks and deploys to GitHub Pages.

## Publishing Live with GitHub Pages

1. Open your repository on GitHub → **Settings** → **Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Every push to `main` publishes automatically to `https://solaranoir.github.io/signal-cabinet/`.
