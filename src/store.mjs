import { sanitizeSvg } from "./security.mjs";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getRootDir } from "./env.mjs";
import { getAssetVersion } from "./assetVersion.mjs";

const DATA_DIR = process.env.COHOST_DATA_DIR
  ? path.resolve(process.env.COHOST_DATA_DIR)
  : path.join(getRootDir(), "data");
const SHOWS_DIR = path.join(DATA_DIR, "shows");
const CARDS_DIR = path.join(DATA_DIR, "cards");
const LIBRARY_FILE = path.join(DATA_DIR, "library.json");
const STATE_FILE = path.join(DATA_DIR, "state.json");

mkdirSync(SHOWS_DIR, { recursive: true });
mkdirSync(CARDS_DIR, { recursive: true });

const sseClients = new Set();

function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

const persisted = readJson(STATE_FILE, {});
const savedCfg = persisted.overlayConfig || {};

/** Single source of truth for the live session. */
export const state = {
  currentShowId: persisted.currentShowId || null,
  currentLotId: persisted.currentLotId || null,
  onAir: persisted.onAir || null,
  overlayConfig: {
    x: Number.isFinite(savedCfg.x) ? savedCfg.x : 64,
    y: Number.isFinite(savedCfg.y) ? savedCfg.y : 6,
    scale: Number.isFinite(savedCfg.scale) ? savedCfg.scale : 100,
    sticker: savedCfg.sticker !== undefined ? Boolean(savedCfg.sticker) : true,
    zoom: savedCfg.zoom !== false,
    explode: Number.isFinite(savedCfg.explode) ? savedCfg.explode : 0,
    assembleSeq: Number(savedCfg.assembleSeq) || 0,
    photoBlend: Number.isFinite(savedCfg.photoBlend) ? savedCfg.photoBlend : 0,
  },
  jobs: [],
  tray: persisted.tray || [],
  pingText: "Ready",
};

// Keep SSE connections alive through proxies, OBS Browser Source, and mobile Wi-Fi
setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(": heartbeat\n\n");
    } catch {
      sseClients.delete(client);
    }
  }
}, 25_000).unref();

/**
 * Generates a short random ID with an optional prefix.
 * @param {string} [prefix]
 * @returns {string}
 */
export function makeId(prefix = "id") {
  return `${prefix}_${crypto.randomBytes(4).toString("hex")}`;
}

/**
 * Persists lightweight session pointers to data/state.json.
 */
export function saveSessionState() {
  writeJson(STATE_FILE, {
    currentShowId: state.currentShowId,
    currentLotId: state.currentLotId,
    onAir: state.onAir,
    overlayConfig: state.overlayConfig,
    tray: state.tray,
  });
}

/**
 * Loads a show object by ID (defaults to currentShowId).
 * @param {string|null} [showId]
 * @returns {object|null}
 */
export function getShow(showId = state.currentShowId) {
  if (!showId) return null;
  if (!isSafeId(showId)) return null;
  const baseFull = path.resolve(SHOWS_DIR);
  const target = path.join(baseFull, `${showId}.json`);
  const rel = path.relative(baseFull, target);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error("Invalid file path");
  }
  return readJson(target, null);
}

/**
 * Returns a client-safe show object with heavy base64 imageDataUri stripped out.
 * @param {object|null} show
 * @returns {object|null}
 */
function sanitizeShowForClient(show) {
  if (!show) return null;
  return {
    ...show,
    lots: (show.lots || []).map((l) => {
      const { imageDataUri, ...rest } = l;
      return { ...rest, hasImage: Boolean(imageDataUri) };
    }),
  };
}

/**
 * Lists lightweight summaries of all saved shows in data/shows/, newest first.
 * @returns {Array<{ id: string, name: string, createdAt: number, productCount: number, cardCount: number }>}
 */
export function listShows() {
  if (!existsSync(SHOWS_DIR)) return [];
  const files = readdirSync(SHOWS_DIR).filter((f) => f.endsWith(".json"));
  const shows = [];
  for (const f of files) {
    const s = readJson(path.join(SHOWS_DIR, f), null);
    if (!s?.id) continue;
    const readyCards = Object.values(s.cards || {}).filter((c) => c.svgPath).length;
    shows.push({
      id: s.id,
      name: s.name || "Untitled Show",
      createdAt: s.createdAt || 0,
      productCount: (s.lots || []).length,
      cardCount: readyCards,
    });
  }
  return shows.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Saves a show object to data/shows/<id>.json.
 * @param {object} show
 */
export function saveShow(show) {
  if (!isSafeId(show?.id)) throw new Error("Invalid show id");
  writeJson(path.join(SHOWS_DIR, `${show.id}.json`), show);
}

/**
 * Reads the reusable card library from data/library.json.
 * @returns {object[]}
 */
export function getLibrary() {
  return readJson(LIBRARY_FILE, []);
}

/**
 * Saves the reusable card library to data/library.json.
 * @param {object[]} items
 */
export function saveLibrary(items) {
  writeJson(LIBRARY_FILE, items);
}

/**
 * Returns every available overlay card across library.json, all saved shows, and the live tray,
 * deduplicated by normalized title so repeated test runs don't clutter the library.
 * @returns {object[]}
 */
export function listAllOverlays() {
  const byId = new Map();
  for (const item of getLibrary()) {
    if (item?.id && item?.svgPath) byId.set(item.id, { ...item, approved: true, origin: "library" });
  }
  for (const s of listShows()) {
    const full = getShow(s.id);
    for (const c of Object.values(full?.cards || {})) {
      if (c?.id && c?.svgPath && !byId.has(c.id)) {
        byId.set(c.id, { ...c, showId: s.id, origin: s.name || "show" });
      }
    }
  }
  for (const t of state.tray || []) {
    if (t?.id && t?.svgPath && !byId.has(t.id)) {
      byId.set(t.id, { ...t, approved: true, origin: "live" });
    }
  }

  // Deduplicate by normalized title (prefer approved / library items)
  const byTitle = new Map();
  for (const item of byId.values()) {
    const norm = String(item.title || item.id).trim().toLowerCase();
    const existing = byTitle.get(norm);
    if (!existing || (item.approved && !existing.approved)) {
      byTitle.set(norm, item);
    }
  }
  return [...byTitle.values()];
}

/**
 * Removes an overlay card from library.json, the live tray, AND all saved shows so it never resurfaces.
 * @param {string} cardId
 */
export function removeOverlay(cardId) {
  const lib = getLibrary().filter((c) => c.id !== cardId);
  saveLibrary(lib);
  state.tray = (state.tray || []).filter((t) => t.id !== cardId);
  if (state.onAir?.cardId === cardId) state.onAir = null;

  for (const s of listShows()) {
    const full = getShow(s.id);
    if (!full?.cards?.[cardId]) continue;
    delete full.cards[cardId];
    for (const [lotId, cid] of Object.entries(full.cardByLot || {})) {
      if (cid === cardId) delete full.cardByLot[lotId];
    }
    saveShow(full);
  }
}

/**
 * Saves an SVG string to data/cards/<cardId>.svg and returns its cache-busted public URL path.
 * @param {string} cardId
 * @param {string} svg
 * @returns {string}
 */
export function saveCardSvg(cardId, svg) {
  writeFileSync(path.join(CARDS_DIR, `${cardId}.svg`), sanitizeSvg(svg), "utf8");
  return `/cards/${cardId}.svg?v=${Date.now()}`;
}

/**
 * Saves a base64 PNG photo to data/cards/<cardId>.png and returns its cache-busted public URL path.
 * @param {string} cardId
 * @param {string} b64
 * @returns {string}
 */
export function saveCardPhoto(cardId, b64) {
  writeFileSync(path.join(CARDS_DIR, `${cardId}.png`), Buffer.from(b64, "base64"));
  return `/cards/${cardId}.png?v=${Date.now()}`;
}

/**
 * Resolves the absolute filesystem path for a stored card asset.
 * @param {string} filename
 * @returns {string}
 */
export function getCardAssetPath(filename) {
  const safe = path.basename(filename);
  return path.join(CARDS_DIR, safe);
}

/**
 * Builds the full state snapshot sent to SSE clients and GET /api/state.
 * @returns {object}
 */
export function getSnapshot() {
  return {
    assetVersion: getAssetVersion(),
    currentShowId: state.currentShowId,
    currentLotId: state.currentLotId,
    onAir: state.onAir,
    overlayConfig: state.overlayConfig,
    jobs: state.jobs,
    tray: state.tray,
    show: sanitizeShowForClient(getShow()),
    shows: listShows(),
    library: getLibrary(),
    allOverlays: listAllOverlays(),
  };
}

/**
 * Registers an Express response as an SSE client and immediately pushes the current state.
 * @param {import("express").Response} res
 */
export function addSseClient(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify(getSnapshot())}\n\n`);
  sseClients.add(res);
  res.on("close", () => sseClients.delete(res));
}

/**
 * Broadcasts the current state snapshot to all connected SSE clients.
 */
export function broadcast() {
  saveSessionState();
  const payload = `data: ${JSON.stringify(getSnapshot())}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

/**
 * Ids used in file names must be plain tokens (blocks path traversal like "../../etc").
 * @param {unknown} id
 * @returns {boolean}
 */
export function isSafeId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
}
