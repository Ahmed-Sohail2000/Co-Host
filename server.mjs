import express from "express";
import helmet from "helmet";
import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { loadEnv, getRootDir } from "./src/env.mjs";
import {
  addSseClient,
  broadcast,
  getCardAssetPath,
  getLibrary,
  getShow,
  getSnapshot,
  listAllOverlays,
  makeId,
  removeOverlay,
  saveLibrary,
  saveShow,
  state,
} from "./src/store.mjs";
import { checkEspressoKey } from "./src/f13.mjs";
import { parseLotsInput } from "./src/csvImport.mjs";
import { fetchVerifiedReferenceImage, researchLotFacts, searchLiveQuery, searchLotSources } from "./src/research.mjs";
import { mapFactsToLabels, routeLiveAsk, writeF13Request } from "./src/requestWriter.mjs";
import { enqueueDrawJob } from "./src/jobs.mjs";
import { ensureSeedLibrary } from "./src/librarySeed.mjs";
import { isGradiumConfigured, transcribeGradiumAudio } from "./src/gradium.mjs";
import { checkClickHouseHealth, getAnalyticsSummary, recordEvent } from "./src/clickhouse.mjs";
import { identifySnappedProduct, verifyPhotoMatchesProduct } from "./src/llm.mjs";
import { getRemoteKey, isLoopback, requireRemoteKey } from "./src/security.mjs";
import QRCode from "qrcode";

loadEnv();
ensureSeedLibrary();

const app = express();
const PORT = Number(process.env.PORT || 3013);
const PUBLIC_DIR = path.join(getRootDir(), "public");
const SAMPLES_DIR = path.join(getRootDir(), "samples");

app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
        "img-src": ["'self'", "data:", "blob:"],
        "media-src": ["'self'", "blob:"],
        "connect-src": ["'self'"],
        "object-src": ["'none'"],
        "frame-ancestors": ["'self'"],
        "upgrade-insecure-requests": null, // the phone remote runs over plain http on the LAN
      },
    },
    strictTransportSecurity: false, // local http server; a tunnel provides its own TLS
  })
);
app.use(express.json({ limit: "12mb" }));
app.use("/api", requireRemoteKey);
app.use((req, res, next) => {
  if (req.path === "/" || req.path === "/overlay" || req.path === "/remote" || /\.(html|css|js)$/i.test(req.path)) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  }
  next();
});
app.use(express.static(PUBLIC_DIR, { etag: false, lastModified: false }));
app.use("/samples", express.static(SAMPLES_DIR));
// DOMPurify for the browser, served from node_modules (no bundler)
app.use("/vendor/dompurify", express.static(path.join(getRootDir(), "node_modules", "dompurify", "dist")));

// Favicon (eliminates 404 console noise)
app.get("/favicon.ico", (_req, res) => {
  res.type("image/svg+xml").send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#6C55F5"/><text x="16" y="22" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="18" fill="#fff">C</text></svg>`);
});

// Pages
app.get("/", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
app.get("/overlay", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "overlay.html")));
app.get("/remote", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "remote.html")));

// Stored card SVG/PNG assets
app.get("/cards/:file", (req, res) => {
  const filePath = getCardAssetPath(req.params.file);
  if (!existsSync(filePath)) return res.status(404).send("Card asset not found");
  res.sendFile(filePath);
});

// SSE + State
app.get("/api/events", (req, res) => addSseClient(res));
app.get("/api/state", (_req, res) => res.json(getSnapshot()));

// Health & LAN IP (for QR / phone remote + all 5 partner tech statuses)
// QR code for the phone remote, generated locally (the URL holds the remote key, so it never goes to a third-party QR service)
app.get("/api/remote-qr.svg", async (req, res) => {
  if (!isLoopback(req)) return res.status(403).end();
  const target = String(req.query.url || "").slice(0, 300);
  if (!/^https?:\/\//i.test(target)) return res.status(400).end();
  const svg = await QRCode.toString(target, { type: "svg", margin: 1, width: 140 });
  res.type("image/svg+xml").send(svg);
});

app.get("/api/health", async (req, res) => {
  const [f13, ch] = await Promise.all([checkEspressoKey(), checkClickHouseHealth()]);
  res.json({
    ok: true,
    port: PORT,
    lanIp: getLanIp(),
    remoteUrl: isLoopback(req) ? `http://${getLanIp()}:${PORT}/remote?k=${getRemoteKey()}` : null,
    remoteKey: isLoopback(req) ? getRemoteKey() : undefined,
    overlayUrl: `http://localhost:${PORT}/overlay`,
    keys: {
      espresso: f13.ok,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      tavily: Boolean(process.env.TAVILY_API_KEY),
      gradium: isGradiumConfigured(),
      clickhouse: ch.ok,
      clickhouseConfigured: ch.configured,
    },
  });
});

// Gradium Realtime STT Voice Cue: mic PCM → Gradium ASR → library hit or live F13 vector card in Ready Tray
app.post("/api/voice/cue", async (req, res) => {
  const { pcmBase64, language } = req.body || {};
  if (!pcmBase64) return res.status(400).json({ ok: false, error: "No audio recorded." });

  try {
    const show = getShow();
    const keywords = (show?.lots || []).flatMap((l) => String(l.title || "").split(/\s+/)).filter((w) => w.length >= 4);
    const stt = await transcribeGradiumAudio(pcmBase64, { language, keywords });
    if (!stt.ok || !stt.transcript) {
      return res.status(422).json({ ok: false, error: stt.reason || "Could not transcribe audio." });
    }

    const question = stt.transcript;
    const library = getLibrary();
    // Always run Tavily web search first for richer product descriptions & studio web images before Gemini optimizes the prompt
    const { sources, images } = await searchLiveQuery(question);
    const route = await routeLiveAsk(question, library, { sources });

    if (route.matchId) {
      const hit = library.find((c) => c.id === route.matchId);
      const trayItem = { ...hit, question, source: "voice", status: "ready", createdAt: Date.now() };
      state.tray = [trayItem, ...state.tray.filter((t) => t.id !== hit.id)].slice(0, 10);
      recordEvent({ kind: "voice_cue", product_id: hit.id, product_title: hit.title, label: question, source: "gradium_stt" });
      broadcast();
      return res.json({ ok: true, transcript: question, instant: true, item: trayItem });
    }

    const cardId = makeId("voice");
    const trayItem = {
      id: cardId,
      lotId: null,
      title: route.title,
      question,
      kind: route.kind,
      request: route.request,
      source: "voice",
      svgPath: null,
      photoPath: null,
      labels: [],
      status: "queued",
      approved: true,
      createdAt: Date.now(),
    };
    state.tray = [trayItem, ...state.tray].slice(0, 10);
    recordEvent({ kind: "voice_cue", product_id: cardId, product_title: route.title, label: question, source: "gradium_stt" });
    broadcast();

    let refImage = undefined;
    if ((route.kind === "drawing" || route.kind === "diagram") && images.length) {
      try {
        refImage = (await fetchVerifiedReferenceImage({ title: route.title, category: "Product" }, images)) || undefined;
      } catch {}
    }

    const job = enqueueDrawJob({
      cardId,
      lotId: null,
      kind: route.kind,
      request: route.request,
      labels: route.labels,
      language: route.language,
      photo: route.kind === "drawing" || route.kind === "diagram",
      image: refImage,
      addToTray: true,
    });

    res.json({ ok: true, transcript: question, instant: false, item: trayItem, job });
  } catch (err) {
    console.error("Voice cue failed:", err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
});

// ClickHouse Real-Time Live-Show Analytics
app.get("/api/analytics", async (_req, res) => {
  const summary = await getAnalyticsSummary();
  res.json({ ok: true, ...summary });
});

// Import CSV or pasted list → show with products
app.post("/api/shows/import", (req, res) => {
  const { name, text } = req.body || {};
  const lots = parseLotsInput(text);
  if (!lots.length) return res.status(400).json({ ok: false, error: "No products found in input." });

  const show = {
    id: makeId("show"),
    name: String(name || "Live Show").trim(),
    createdAt: Date.now(),
    lots,
    factsByLot: {},
    cards: {},
    cardByLot: {},
  };
  saveShow(show);
  state.currentShowId = show.id;
  state.currentLotId = lots[0].id;
  broadcast();
  res.json({ ok: true, show });
});

// Switch between previously saved shows
app.post("/api/shows/:id/select", (req, res) => {
  const show = getShow(req.params.id);
  if (!show) return res.status(404).json({ ok: false, error: "Show not found" });
  state.currentShowId = show.id;
  state.currentLotId = show.lots?.[0]?.id || null;
  broadcast();
  res.json({ ok: true, show });
});

// Attach or remove a real product photo (with Gemini Vision mismatch guardrail!)
app.post("/api/lots/:id/image", async (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Product not found" });

  const img = req.body?.image || null;
  lot.imageDataUri = img;
  lot.photoWarning = null;

  if (img) {
    const check = await verifyPhotoMatchesProduct(lot, img);
    if (!check.matches) {
      lot.photoWarning = { detected: check.detected, reason: check.reason };
    }
  }

  saveShow(show);
  broadcast();
  res.json({ ok: true, photoWarning: lot.photoWarning });
});

// Save product condition/grade/packaging/flaws spec (updates OBS live if on air!)
app.post("/api/lots/:id/condition", (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Product not found" });

  const b = req.body || {};
  lot.spec = {
    state: String(b.state || "").slice(0, 30),
    grade: String(b.grade || "").slice(0, 30),
    packaging: String(b.packaging || "").slice(0, 30),
    flaws: Array.isArray(b.flaws) ? b.flaws.map((f) => String(f).slice(0, 40)).slice(0, 6) : [],
    flawNote: String(b.flawNote || "").trim().slice(0, 80),
  };
  saveShow(show);

  const cardId = show.cardByLot?.[lot.id];
  if (state.onAir && cardId && state.onAir.cardId === cardId) {
    state.onAir.spec = lot.spec;
  }
  broadcast();
  res.json({ ok: true, spec: lot.spec });
});

// Select active lot
app.post("/api/lots/:id/select", (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Lot not found" });
  state.currentLotId = lot.id;
  broadcast();
  res.json({ ok: true, currentLotId: lot.id });
});

// Prep a single product: auto-reuse approved library overlay if present, else Tavily (+ verified web photo) → F13
app.post("/api/lots/:id/prepare", async (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Product not found" });

  const language = req.body?.language === "de" ? "de" : "en";
  const usePhoto = req.body?.photo !== false; // Always request pixel-aligned photo:true for Vector↔Photo slider!
  const forceRedraw = Boolean(req.body?.forceRedraw);

  try {
    const { facts, images } = await researchLotFacts(lot);

    // 1) Auto-reuse an existing approved library overlay if the exact product was already drawn!
    if (!forceRedraw && !lot.imageDataUri) {
      const normTitle = lot.title.trim().toLowerCase();
      const existing = listAllOverlays().find(
        (c) => c.approved !== false && c.svgPath && String(c.title || "").trim().toLowerCase() === normTitle
      );
      if (existing) {
        const factLabelMap = existing.labels?.length ? await mapFactsToLabels(facts, existing.labels) : {};
        const card = {
          id: existing.id,
          lotId: lot.id,
          title: lot.title,
          kind: existing.kind || "drawing",
          request: existing.request || lot.title,
          labelsRequested: true,
          language,
          photoRequested: false,
          usedInputImage: Boolean(existing.usedInputImage),
          svgPath: existing.svgPath,
          photoPath: existing.photoPath || null,
          labels: existing.labels || [],
          factLabelMap,
          status: "ready",
          approved: true,
          drawMs: existing.drawMs || 0,
          reusedFromLibrary: true,
          error: null,
        };
        show.factsByLot[lot.id] = facts;
        show.cards[card.id] = card;
        show.cardByLot[lot.id] = card.id;
        saveShow(show);
        broadcast();
        return res.json({ ok: true, reused: true, facts, card });
      }
    }

    // 2) Auto web reference image (verified by Gemini Vision) when no manual photo is attached
    let inputImage = lot.imageDataUri || null;
    if (!inputImage && images?.length) {
      inputImage = await fetchVerifiedReferenceImage(lot, images);
    }

    const f13Spec = await writeF13Request(lot, facts, { language, hasImage: Boolean(inputImage) });

    const cardId = show.cardByLot[lot.id] || makeId("card");
    const card = {
      id: cardId,
      lotId: lot.id,
      title: lot.title,
      kind: f13Spec.kind,
      request: f13Spec.request,
      labelsRequested: f13Spec.labels,
      language: f13Spec.language,
      photoRequested: usePhoto,
      usedInputImage: Boolean(inputImage),
      svgPath: null,
      photoPath: null,
      labels: [],
      factLabelMap: {},
      status: "queued",
      approved: false,
      drawMs: null,
      error: null,
    };

    show.factsByLot[lot.id] = facts;
    show.cards[cardId] = card;
    show.cardByLot[lot.id] = cardId;
    saveShow(show);

    const job = enqueueDrawJob({
      cardId,
      lotId: lot.id,
      kind: card.kind,
      request: card.request,
      labels: card.labelsRequested,
      language: card.language,
      photo: usePhoto,
      image: inputImage || undefined,
      facts,
    });

    res.json({ ok: true, reused: false, usedWebImage: Boolean(!lot.imageDataUri && inputImage), facts, card, job });
  } catch (err) {
    console.error("Prepare product failed:", err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
});

// Approve card (supports approving cards from any show, auto-saves to library)
app.post("/api/cards/:id/approve", (req, res) => {
  const show = getShow(req.body?.showId || state.currentShowId);
  const card = show?.cards?.[req.params.id];
  if (!card) return res.status(404).json({ ok: false, error: "Card not found" });
  card.approved = true;
  saveShow(show);

  if (req.body?.saveToLibrary !== false && card.svgPath) {
    const lib = getLibrary();
    if (!lib.some((c) => c.id === card.id)) {
      lib.unshift({ ...card, tags: [card.title, card.kind, ...(card.labels || [])] });
      saveLibrary(lib);
    }
  }
  broadcast();
  res.json({ ok: true, card });
});

// Redraw card with edited request/options
app.post("/api/cards/:id/redraw", (req, res) => {
  const show = getShow();
  const card = show?.cards?.[req.params.id];
  if (!card) return res.status(404).json({ ok: false, error: "Card not found" });

  const lot = show.lots.find((l) => l.id === card.lotId);
  const facts = show.factsByLot[card.lotId] || [];

  if (typeof req.body?.request === "string" && req.body.request.trim()) {
    card.request = req.body.request.trim();
  }
  if (typeof req.body?.labels === "boolean") card.labelsRequested = req.body.labels;
  if (req.body?.language) card.language = req.body.language;
  if (typeof req.body?.photo === "boolean") card.photoRequested = req.body.photo;
  else card.photoRequested = card.kind === "drawing" || card.kind === "diagram";
  card.approved = false;
  card.status = "queued";
  card.error = null;
  saveShow(show);

  const job = enqueueDrawJob({
    cardId: card.id,
    lotId: card.lotId,
    kind: card.kind,
    request: card.request,
    labels: card.labelsRequested,
    language: card.language,
    photo: card.photoRequested,
    image: lot?.imageDataUri || undefined,
    facts,
  });

  res.json({ ok: true, card, job });
});

// Update manual fact→label mapping (constrained strictly to extracted SVG labels)
app.post("/api/cards/:id/map-label", (req, res) => {
  const show = getShow();
  const card = show?.cards?.[req.params.id];
  if (!card) return res.status(404).json({ ok: false, error: "Card not found" });
  const { key, label } = req.body || {};
  if (!key) return res.status(400).json({ ok: false, error: "Missing key" });
  if (!label) {
    delete card.factLabelMap[key];
  } else if ((card.labels || []).includes(label)) {
    card.factLabelMap[key] = label;
  } else {
    return res.status(400).json({ ok: false, error: "Label not present in SVG" });
  }
  saveShow(show);
  broadcast();
  res.json({ ok: true, factLabelMap: card.factLabelMap });
});

// Live "Ask Co-host" (Text): Tavily web search first → Gemini optimizes prompt → F13 draw job → ready tray
app.post("/api/ask", async (req, res) => {
  const question = String(req.body?.question || "").trim();
  if (!question) return res.status(400).json({ ok: false, error: "Ask something first." });

  try {
    const library = getLibrary();
    const { sources, images } = await searchLiveQuery(question);
    const route = await routeLiveAsk(question, library, { sources });

    if (route.matchId) {
      const hit = library.find((c) => c.id === route.matchId);
      const trayItem = {
        ...hit,
        question,
        source: "library",
        status: "ready",
        createdAt: Date.now(),
      };
      state.tray = [trayItem, ...state.tray.filter((t) => t.id !== hit.id)].slice(0, 10);
      recordEvent({ kind: "ask_library", product_id: hit.id, product_title: hit.title, label: question, source: "library" });
      broadcast();
      return res.json({ ok: true, instant: true, item: trayItem });
    }

    const cardId = makeId("live");
    const trayItem = {
      id: cardId,
      lotId: null,
      title: route.title,
      question,
      kind: route.kind,
      request: route.request,
      source: "f13",
      svgPath: null,
      photoPath: null,
      labels: [],
      status: "queued",
      approved: true,
      createdAt: Date.now(),
    };
    state.tray = [trayItem, ...state.tray].slice(0, 10);
    broadcast();

    let refImage = undefined;
    if ((route.kind === "drawing" || route.kind === "diagram") && images.length) {
      try {
        refImage = (await fetchVerifiedReferenceImage({ title: route.title, category: "Product" }, images)) || undefined;
      } catch {}
    }

    const job = enqueueDrawJob({
      cardId,
      lotId: null,
      kind: route.kind,
      request: route.request,
      labels: route.labels,
      language: route.language,
      photo: route.kind === "drawing" || route.kind === "diagram",
      image: refImage,
      addToTray: true,
    });

    res.json({ ok: true, instant: false, item: trayItem, job });
  } catch (err) {
    console.error("Ask Co-host failed:", err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
});

// Live Camera Snap (Phone Remote / Console): Gemini identifies → Tavily web search (text + studio photos) → Gemini optimizes F13 prompt → F13 vectorizes
app.post("/api/ask-photo", async (req, res) => {
  const image = req.body?.image;
  const fallbackTitle = `Snap ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  const rawTitle = String(req.body?.title || "").trim();
  const useAutoName = !rawTitle || /^live camera snap$/i.test(rawTitle);
  const language = req.body?.language === "de" ? "de" : "en";
  if (typeof image !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(image)) {
    return res.status(400).json({ ok: false, error: "Valid image photo required." });
  }

  let title = rawTitle || fallbackTitle;
  if (useAutoName) {
    title = await Promise.race([
      identifySnappedProduct(image),
      new Promise((r) => setTimeout(() => r(fallbackTitle), 3500)),
    ]);
  }
  title = String(title || fallbackTitle).slice(0, 60);

  // Always run Tavily web search first to gather product descriptions & cleaner studio photos before Gemini optimizes the F13 prompt
  let refImage = image;
  let webSources = [];
  if (title && !title.startsWith("Snap ")) {
    try {
      const { sources, images } = await searchLiveQuery(title);
      webSources = sources;
      const studioImg = await fetchVerifiedReferenceImage({ title, category: "Product" }, images);
      if (studioImg) refImage = studioImg;
    } catch {}
  }

  let request = String(req.body?.request || "").trim();
  if (!request) {
    try {
      const webFacts = webSources.slice(0, 4).map((s, i) => ({ key: String(i + 1), title: s.title, why: s.content.slice(0, 220) }));
      const optimized = await writeF13Request(
        { title, category: "Product", description: webSources[0]?.content?.slice(0, 300) || "" },
        webFacts,
        { language, hasImage: true }
      );
      request = optimized.request;
    } catch {
      request = `a clean studio vector drawing of a ${title}, isolated on a plain white background, no person, no hands, with key product parts labelled`;
    }
  }

  const cardId = makeId("snap");
  const trayItem = {
    id: cardId,
    lotId: null,
    title,
    question: title,
    kind: "drawing",
    request,
    source: "snap",
    svgPath: null,
    photoPath: null,
    labels: [],
    status: "queued",
    approved: true,
    createdAt: Date.now(),
  };
  state.tray = [trayItem, ...state.tray].slice(0, 10);
  recordEvent({ kind: "camera_snap", product_id: cardId, product_title: title, source: "snap" });
  broadcast();

  const job = enqueueDrawJob({
    cardId,
    lotId: null,
    kind: "drawing",
    request,
    labels: true,
    language,
    photo: true,
    image: refImage,
    addToTray: true,
  });

  res.json({ ok: true, item: trayItem, job });
});

// OBS overlay free positioning (x%, y%, scale%), sticker mode, macro zoom, Iron Man explode/assemble, and Vector↔Photo blend
app.post("/api/overlay/config", (req, res) => {
  const b = req.body || {};
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));
  if (Number.isFinite(Number(b.x))) state.overlayConfig.x = clamp(b.x, 0, 88);
  if (Number.isFinite(Number(b.y))) state.overlayConfig.y = clamp(b.y, 0, 85);
  if (Number.isFinite(Number(b.scale))) state.overlayConfig.scale = clamp(b.scale, 35, 340);
  if (typeof b.sticker === "boolean") state.overlayConfig.sticker = b.sticker;
  if (typeof b.zoom === "boolean") state.overlayConfig.zoom = b.zoom;
  if (Number.isFinite(Number(b.explode))) state.overlayConfig.explode = clamp(b.explode, 0, 100);
  if (b.triggerAssemble) {
    state.overlayConfig.explode = 0;
    state.overlayConfig.assembleSeq = (state.overlayConfig.assembleSeq || 0) + 1;
  }
  if (Number.isFinite(Number(b.photoBlend))) state.overlayConfig.photoBlend = clamp(b.photoBlend, 0, 100);
  broadcast();
  res.json({ ok: true, overlayConfig: state.overlayConfig });
});

// Dismiss a tray item or remove an overlay from the library
app.delete("/api/overlays/:id", (req, res) => {
  removeOverlay(req.params.id);
  broadcast();
  res.json({ ok: true });
});

// Toggle live condition spec directly on whatever is ON AIR (works for Run-of-Show AND Ask Co-host / Library cards!)
app.post("/api/air/spec", (req, res) => {
  const b = req.body || {};
  const spec = {
    state: String(b.state || "").slice(0, 30),
    grade: String(b.grade || "").slice(0, 30),
    packaging: String(b.packaging || "").slice(0, 30),
    flaws: Array.isArray(b.flaws) ? b.flaws.map((f) => String(f).slice(0, 40)).slice(0, 6) : [],
    flawNote: String(b.flawNote || "").trim().slice(0, 80),
  };
  const show = getShow();
  if (state.onAir) {
    state.onAir.spec = spec;
    const trayCard = state.tray.find((t) => t.id === state.onAir.cardId);
    if (trayCard) trayCard.spec = spec;
    const showCard = show?.cards?.[state.onAir.cardId];
    if (showCard) {
      const lot = show.lots?.find((l) => l.id === showCard.lotId);
      if (lot) {
        lot.spec = spec;
        saveShow(show);
      }
    }
  } else {
    const lot = show?.lots?.find((l) => l.id === state.currentLotId);
    if (lot) {
      lot.spec = spec;
      saveShow(show);
    }
  }
  broadcast();
  res.json({ ok: true, spec });
});

// Toggle live SVG flaw-part tinting (recolors the exact F13 vector component red/amber on OBS!)
app.post("/api/air/flaw-parts", (req, res) => {
  if (!state.onAir) return res.status(400).json({ ok: false, error: "Nothing is ON AIR right now." });
  const parts = Array.isArray(req.body?.flawParts)
    ? req.body.flawParts.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
    : [];
  state.onAir.flawParts = parts;
  broadcast();
  res.json({ ok: true, flawParts: parts });
});

// Put card or highlight on air (or hide with cardId: null)
app.post("/api/air", (req, res) => {
  const body = req.body;
  if (!body || body.cardId === null) {
    state.onAir = null;
    broadcast();
    return res.json({ ok: true, onAir: null });
  }

  const show = getShow();
  const showCard = show?.cards?.[body.cardId];
  const trayCard = state.tray.find((t) => t.id === body.cardId);
  const libCard = getLibrary().find((c) => c.id === body.cardId);
  const card = showCard || trayCard || libCard;

  if (showCard && !showCard.approved) {
    return res.status(403).json({ ok: false, error: "Approve card before putting it on air." });
  }

  const lot = showCard ? show.lots.find((l) => l.id === showCard.lotId) : null;

  const sameCard = state.onAir?.cardId === body.cardId;
  const allLabels = card?.labels || (sameCard ? state.onAir?.labels : []) || [];
  let visibleLabels = null;
  if (card?.kind !== "map" && card?.kind !== "chart" && allLabels.length > 5) {
    if (Array.isArray(card?.keyLabels) && card.keyLabels.length) {
      visibleLabels = card.keyLabels;
    } else {
      const mapped = [...new Set(Object.values(card?.factLabelMap || {}).filter(Boolean))];
      visibleLabels = mapped.length >= 2 ? mapped.slice(0, 5) : allLabels.slice(0, 5);
    }
  }

  state.onAir = {
    cardId: body.cardId,
    svgUrl: body.svgUrl || card?.svgPath || `/cards/${body.cardId}.svg`,
    photoUrl: body.photoUrl ?? card?.photoPath ?? (sameCard ? state.onAir?.photoUrl : null) ?? null,
    highlight: body.highlight || null,
    caption: body.caption || "",
    title: body.title || card?.title || "Co-host",
    isIllustration: Boolean(body.isIllustration ?? card?.photoPath),
    spec: body.spec || (sameCard ? state.onAir?.spec : null) || card?.spec || lot?.spec || null,
    labels: allLabels,
    visibleLabels,
    flawParts: Array.isArray(body.flawParts) ? body.flawParts : sameCard ? state.onAir?.flawParts || [] : [],
  };
  // Automatically trigger Iron Man Assemble on every new card reveal using the exact same proven assembleSeq path!
  if (!sameCard && !body.highlight) {
    state.overlayConfig.assembleSeq = (state.overlayConfig.assembleSeq || 0) + 1;
  }
  recordEvent({
    kind: body.highlight ? "highlight" : "show_card",
    product_id: body.cardId,
    product_title: state.onAir.title,
    label: body.highlight || "",
    source: "live",
  });
  broadcast();
  res.json({ ok: true, onAir: state.onAir });
});

// Next / Previous product in run of show
app.post("/api/next", (_req, res) => {
  const show = getShow();
  if (!show?.lots?.length) return res.json({ ok: false, error: "No show loaded" });
  const idx = show.lots.findIndex((l) => l.id === state.currentLotId);
  const nextLot = show.lots[(idx + 1) % show.lots.length];
  state.currentLotId = nextLot.id;
  broadcast();
  res.json({ ok: true, currentLotId: nextLot.id });
});

app.post("/api/prev", (_req, res) => {
  const show = getShow();
  if (!show?.lots?.length) return res.json({ ok: false, error: "No show loaded" });
  const idx = show.lots.findIndex((l) => l.id === state.currentLotId);
  const prevLot = show.lots[(idx - 1 + show.lots.length) % show.lots.length];
  state.currentLotId = prevLot.id;
  broadcast();
  res.json({ ok: true, currentLotId: prevLot.id });
});

// Phase 1 test ping (kept harmlessly for diagnostics)
app.post("/api/ping", (req, res) => {
  state.pingText = String(req.body?.text || `Ping at ${new Date().toLocaleTimeString()}`);
  broadcast();
  res.json({ ok: true, pingText: state.pingText });
});

function getLanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal) return a.address;
    }
  }
  return "localhost";
}

export { app };

if (process.env.COHOST_NO_LISTEN !== "1") {
  app.listen(PORT, "0.0.0.0", () => {
    const ip = getLanIp();
    console.log(`\n  Co-host running:`);
    console.log(`  Console : http://localhost:${PORT}/`);
    console.log(`  Overlay : http://localhost:${PORT}/overlay`);
    console.log(`  Remote  : http://${ip}:${PORT}/remote\n`);
  });
}
