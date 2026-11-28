import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getRootDir } from "./env.mjs";

const DATA_DIR = path.join(getRootDir(), "data");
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

/** Single source of truth for the live session. */
export const state = {
  currentShowId: persisted.currentShowId || null,
  currentLotId: persisted.currentLotId || null,
  onAir: persisted.onAir || null, // { cardId, highlight, caption, isIllustration } | null
  jobs: [],
  tray: persisted.tray || [], // cardIds generated via Ask Co-host
  pingText: "Ready — click Test Broadcast on / to verify SSE.",
};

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
    tray: state.tray,
  });
}

/**
 * Loads the current show object (lots + facts + cards map) or null.
 * @param {string|null} [showId]
 * @returns {object|null}
 */
export function getShow(showId = state.currentShowId) {
  if (!showId) return null;
  return readJson(path.join(SHOWS_DIR, `${showId}.json`), null);
}

/**
 * Saves a show object to data/shows/<id>.json.
 * @param {object} show
 */
export function saveShow(show) {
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
 * Saves an SVG string to data/cards/<cardId>.svg and returns its public URL path.
 * @param {string} cardId
 * @param {string} svg
 * @returns {string}
 */
export function saveCardSvg(cardId, svg) {
  writeFileSync(path.join(CARDS_DIR, `${cardId}.svg`), svg, "utf8");
  return `/cards/${cardId}.svg`;
}

/**
 * Saves a base64 PNG photo to data/cards/<cardId>.png and returns its public URL path.
 * @param {string} cardId
 * @param {string} b64
 * @returns {string}
 */
export function saveCardPhoto(cardId, b64) {
  writeFileSync(path.join(CARDS_DIR, `${cardId}.png`), Buffer.from(b64, "base64"));
  return `/cards/${cardId}.png`;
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
  const show = getShow();
  return {
    currentShowId: state.currentShowId,
    currentLotId: state.currentLotId,
    onAir: state.onAir,
    jobs: state.jobs,
    tray: state.tray,
    pingText: state.pingText,
    show,
    library: getLibrary(),
  };
}

/**
 * Registers an Express response as an SSE client and immediately pushes the current state.
 * @param {import("express").Response} res
 */
export function addSseClient(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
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
