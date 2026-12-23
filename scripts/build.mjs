#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const ASSETS_DIR = path.join(ROOT, "assets");
const AUDIO_DIR = path.join(ROOT, "audio");
const DIST_DIR = path.join(ROOT, "dist");
const CONFIG_PATH = path.join(ROOT, "cabinet.config.json");
const CATALOG_PATH = path.join(ROOT, "specimens", "catalog.json");

const PEAK_BARS = 96;

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Parses a standard PCM WAV file to extract exact duration, sample rate,
 * channels, and 96 normalized RMS/peak amplitude bars for waveform plates.
 */
function analyzeWav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }

  let offset = 12;
  let channels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkId === "fmt " && chunkStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(chunkStart + 2);
      sampleRate = buf.readUInt32LE(chunkStart + 4);
      bitsPerSample = buf.readUInt16LE(chunkStart + 14);
    } else if (chunkId === "data") {
      dataOffset = chunkStart;
      dataSize = Math.min(chunkSize, buf.length - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || sampleRate <= 0 || channels <= 0) {
    return null;
  }

  const bytesPerFrame = channels * 2;
  const totalFrames = Math.floor(dataSize / bytesPerFrame);
  const durationSec = totalFrames / sampleRate;
  const framesPerBar = Math.max(1, Math.floor(totalFrames / PEAK_BARS));
  const rawBars = [];

  for (let b = 0; b < PEAK_BARS; b += 1) {
    const startFrame = b * framesPerBar;
    const endFrame = Math.min(totalFrames, startFrame + framesPerBar);
    let sumSq = 0;
    let peak = 0;
    const step = Math.max(1, Math.floor((endFrame - startFrame) / 300));
    let count = 0;

    for (let f = startFrame; f < endFrame; f += step) {
      const sample = buf.readInt16LE(dataOffset + f * bytesPerFrame) / 32768;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSq += sample * sample;
      count += 1;
    }

    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    // Blend RMS + peak for an expressive, tactile archival waveform silhouette
    rawBars.push(rms * 0.65 + peak * 0.35);
  }

  const maxBar = Math.max(...rawBars, 0.001);
  const peaks = rawBars.map((v) =>
    Number(Math.max(0.08, Math.min(1, v / maxBar)).toFixed(3))
  );

  return {
    durationSec: Number(durationSec.toFixed(2)),
    sampleRate,
    channels,
    peaks
  };
}

function fallbackPeaks(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const peaks = [];
  for (let i = 0; i < PEAK_BARS; i += 1) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const n = ((h >>> 0) % 1000) / 1000;
    const env = 0.35 + 0.55 * Math.sin((i / PEAK_BARS) * Math.PI);
    peaks.push(Number(Math.max(0.12, Math.min(0.98, env * (0.45 + n * 0.55))).toFixed(3)));
  }
  return peaks;
}

function buildRss(config, specimens) {
  const siteUrl = (config.siteUrl || "https://solaranoir.github.io/signal-cabinet").replace(/\/$/, "");
  const items = [...specimens]
    .sort((a, b) => b.recordedDate.localeCompare(a.recordedDate))
    .map((s) => {
      const link = `${siteUrl}/#/specimen/${encodeURIComponent(s.id)}`;
      const pubDate = new Date(`${s.recordedDate}T12:00:00Z`).toUTCString();
      return [
        "    <item>",
        `      <title>${escapeXml(s.catalogNo)} · ${escapeXml(s.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(s.id)}</guid>`,
        `      <pubDate>${pubDate}</pubDate>`,
        `      <category>${escapeXml(s.drawer)}</category>`,
        `      <description>${escapeXml(s.notes)}</description>`,
        "    </item>"
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "  <channel>",
    `    <title>${escapeXml(config.title)}</title>`,
    `    <link>${escapeXml(siteUrl)}</link>`,
    `    <description>${escapeXml(config.subtitle)}</description>`,
    `    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>`,
    items,
    "  </channel>",
    "</rss>",
    ""
  ].join("\n");
}

export function buildCabinet() {
  const startMs = Date.now();
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  const rawSpecimens = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

  const specimens = rawSpecimens.map((item) => {
    const audioPath = path.join(AUDIO_DIR, item.audioFile);
    let sizeBytes = 0;
    let analysis = null;

    if (fs.existsSync(audioPath)) {
      sizeBytes = fs.statSync(audioPath).size;
      if (item.audioFile.toLowerCase().endsWith(".wav")) {
        analysis = analyzeWav(audioPath);
      }
    }

    return {
      ...item,
      audioUrl: `./audio/${encodeURIComponent(item.audioFile)}`,
      durationSec: analysis?.durationSec ?? item.durationSec ?? 12,
      sampleRate: analysis?.sampleRate ?? 22050,
      channels: analysis?.channels ?? 1,
      sizeKb: Math.round(sizeBytes / 1024),
      peaks: analysis?.peaks ?? item.peaks ?? fallbackPeaks(item.id)
    };
  });

  const drawers = config.drawers.map((d) => ({
    ...d,
    count: specimens.filter((s) => s.drawer === d.id).length
  }));

  const totalSeconds = Math.round(specimens.reduce((acc, s) => acc + (s.durationSec || 0), 0));

  const cabinetData = {
    generatedAt: new Date().toISOString(),
    config,
    stats: {
      specimenCount: specimens.length,
      drawerCount: drawers.length,
      totalSeconds,
      gardenLinks: specimens.reduce((acc, s) => acc + (s.gardenNotes?.length || 0), 0)
    },
    drawers,
    specimens
  };

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, "data"), { recursive: true });

  copyDirRecursive(SRC_DIR, DIST_DIR);
  copyDirRecursive(ASSETS_DIR, path.join(DIST_DIR, "assets"));
  copyDirRecursive(AUDIO_DIR, path.join(DIST_DIR, "audio"));

  fs.writeFileSync(
    path.join(DIST_DIR, "data", "cabinet.json"),
    JSON.stringify(cabinetData, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(DIST_DIR, "rss.xml"), buildRss(config, specimens), "utf8");
  fs.writeFileSync(path.join(DIST_DIR, ".nojekyll"), "", "utf8");
  fs.copyFileSync(path.join(DIST_DIR, "index.html"), path.join(DIST_DIR, "404.html"));

  console.log(
    `[cabinet] Built ${specimens.length} audio specimens (${totalSeconds}s total, ${PEAK_BARS}-bar waveforms) -> dist/ in ${Date.now() - startMs}ms`
  );
  return cabinetData;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildCabinet();
}
