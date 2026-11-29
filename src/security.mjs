/**
 * Security helpers for Co-host.
 *
 * - sanitizeSvg(): strips executable or external content from any SVG before it is
 *   saved or served (F13 output is trusted to be clean, but this is defence in depth,
 *   because the same files are rendered inside the OBS Browser Source).
 * - Remote key: phone-remote and other non-local clients must send the per-session key
 *   (x-cohost-key header) on every write. The console and OBS overlay run on localhost
 *   and are exempt. The key is only ever shown to localhost (in the QR code).
 * - securityHeaders(): baseline response headers.
 */
import crypto from "node:crypto";

const REMOTE_KEY = (process.env.REMOTE_KEY || "").trim() || crypto.randomBytes(16).toString("hex");

/** @returns {string} the per-session remote key */
export function getRemoteKey() {
  return REMOTE_KEY;
}

/**
 * True when the request comes from this machine (console, OBS Browser Source).
 * Requests relayed by a local tunnel (ngrok, cloudflared) arrive from 127.0.0.1 too,
 * so they only count as local when the Host is localhost and nothing was forwarded.
 * @param {import("express").Request} req
 */
export function isLoopback(req) {
  const ip = String(req.socket?.remoteAddress || "");
  const fromLoopback = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
  const host = String(req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
  const localHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const forwarded = Boolean(req.headers["x-forwarded-for"] || req.headers["forwarded"] || req.headers["cf-connecting-ip"]);
  return fromLoopback && localHost && !forwarded;
}

/**
 * Express middleware: every non-GET /api request from another device needs the remote key.
 * Uses a constant-time comparison.
 */
export function requireRemoteKey(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" || isLoopback(req)) return next();
  const given = Buffer.from(String(req.get("x-cohost-key") || ""));
  const want = Buffer.from(REMOTE_KEY);
  if (given.length === want.length && crypto.timingSafeEqual(given, want)) return next();
  return res.status(401).json({ error: "Remote key missing or wrong. Re-scan the QR code in the console." });
}

/** Express middleware: baseline security headers. */
export function securityHeaders(_req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=()",
  });
  next();
}

/**
 * Removes scripts, foreignObject/iframe/object/embed, event handlers, and javascript:/external
 * references from an SVG string.
 * @param {string} svg
 * @returns {string}
 */
export function sanitizeSvg(svg) {
  let out = String(svg || "");
  out = out.replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, "");
  out = out.replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  for (const tag of ["script", "foreignObject", "iframe", "object", "embed", "handler", "listener"]) {
    out = out.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
    out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), "");
  }
  out = out.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s+(?:xlink:)?href\s*=\s*("|')\s*(?:javascript:|data:text\/html|https?:)[^"']*\1/gi, "");
  out = out.replace(/url\(\s*['"]?\s*(?:javascript:|https?:)[^)]*\)/gi, "none");
  return out;
}
