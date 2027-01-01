import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { getRootDir } from "./env.mjs";

const PUBLIC_DIR = path.join(getRootDir(), "public");
let cached = { at: 0, version: "0" };

/**
 * Returns a version string for the front-end files in public/ (latest mtime).
 * Long-lived pages such as the OBS Browser source compare it and reload themselves
 * when the code changes, so OBS never keeps running a stale overlay.
 * Cached for 2 s because it is read on every SSE broadcast.
 * @returns {string}
 */
export function getAssetVersion() {
  const now = Date.now();
  if (now - cached.at < 2000) return cached.version;
  let latest = 0;
  try {
    for (const name of readdirSync(PUBLIC_DIR)) {
      if (!/\.(html|js|css)$/.test(name)) continue;
      latest = Math.max(latest, statSync(path.join(PUBLIC_DIR, name)).mtimeMs);
    }
  } catch {
    return cached.version;
  }
  cached = { at: now, version: String(Math.round(latest)) };
  return cached.version;
}
