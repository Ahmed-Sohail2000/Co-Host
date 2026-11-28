import express from "express";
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
  makeId,
  saveLibrary,
  saveShow,
  state,
} from "./src/store.mjs";
import { checkEspressoKey } from "./src/f13.mjs";
import { parseLotsInput } from "./src/csvImport.mjs";
import { researchLotFacts } from "./src/research.mjs";
import { routeLiveAsk, writeF13Request } from "./src/requestWriter.mjs";
import { enqueueDrawJob } from "./src/jobs.mjs";
import { ensureSeedLibrary } from "./src/librarySeed.mjs";

loadEnv();
ensureSeedLibrary();

const app = express();
const PORT = Number(process.env.PORT || 3013);
const PUBLIC_DIR = path.join(getRootDir(), "public");
const SAMPLES_DIR = path.join(getRootDir(), "samples");

app.use(express.json({ limit: "12mb" }));
app.use(express.static(PUBLIC_DIR));
app.use("/samples", express.static(SAMPLES_DIR));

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

// Health & LAN IP (for QR / phone remote)
app.get("/api/health", async (_req, res) => {
  const f13 = await checkEspressoKey();
  res.json({
    ok: true,
    port: PORT,
    lanIp: getLanIp(),
    remoteUrl: `http://${getLanIp()}:${PORT}/remote`,
    overlayUrl: `http://localhost:${PORT}/overlay`,
    keys: {
      espresso: f13.ok,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      tavily: Boolean(process.env.TAVILY_API_KEY),
    },
  });
});

// Import CSV or pasted list → show with lots
app.post("/api/shows/import", (req, res) => {
  const { name, text } = req.body || {};
  const lots = parseLotsInput(text);
  if (!lots.length) return res.status(400).json({ ok: false, error: "No lots found in input." });

  const show = {
    id: makeId("show"),
    name: String(name || "Coin Live Show").trim(),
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

// Attach a real coin photo (data URI) to a lot for F13 image input
app.post("/api/lots/:id/image", (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Lot not found" });
  lot.imageDataUri = req.body?.image || null;
  saveShow(show);
  broadcast();
  res.json({ ok: true });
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

// Prep a single lot: research (Tavily + Gemini) → F13 request → non-blocking draw job
app.post("/api/lots/:id/prepare", async (req, res) => {
  const show = getShow();
  const lot = show?.lots.find((l) => l.id === req.params.id);
  if (!lot) return res.status(404).json({ ok: false, error: "Lot not found" });

  const language = req.body?.language === "de" ? "de" : "en";
  const usePhoto = Boolean(req.body?.photo);

  try {
    const facts = await researchLotFacts(lot);
    const f13Spec = await writeF13Request(lot, facts, { language, hasImage: Boolean(lot.imageDataUri) });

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
      usedInputImage: Boolean(lot.imageDataUri),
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
      image: lot.imageDataUri || undefined,
      facts,
    });

    res.json({ ok: true, facts, card, job });
  } catch (err) {
    console.error("Prepare lot failed:", err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
});

// Approve card
app.post("/api/cards/:id/approve", (req, res) => {
  const show = getShow();
  const card = show?.cards?.[req.params.id];
  if (!card) return res.status(404).json({ ok: false, error: "Card not found" });
  card.approved = true;
  saveShow(show);

  if (req.body?.saveToLibrary && card.svgPath) {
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

// Live "Ask Co-host": check library first (instant), else enqueue F13 draw job → ready tray
app.post("/api/ask", async (req, res) => {
  const question = String(req.body?.question || "").trim();
  if (!question) return res.status(400).json({ ok: false, error: "Ask something first." });

  try {
    const library = getLibrary();
    const route = await routeLiveAsk(question, library);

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

    const job = enqueueDrawJob({
      cardId,
      lotId: null,
      kind: route.kind,
      request: route.request,
      labels: route.labels,
      language: route.language,
      addToTray: true,
    });

    res.json({ ok: true, instant: false, item: trayItem, job });
  } catch (err) {
    console.error("Ask Co-host failed:", err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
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

  state.onAir = {
    cardId: body.cardId,
    svgUrl: body.svgUrl || card?.svgPath || `/cards/${body.cardId}.svg`,
    highlight: body.highlight || null,
    caption: body.caption || "",
    title: body.title || card?.title || "Co-host",
    isIllustration: Boolean(body.isIllustration ?? card?.photoPath),
  };
  broadcast();
  res.json({ ok: true, onAir: state.onAir });
});

// Next lot in run of show
app.post("/api/next", (_req, res) => {
  const show = getShow();
  if (!show?.lots?.length) return res.json({ ok: false, error: "No show loaded" });
  const idx = show.lots.findIndex((l) => l.id === state.currentLotId);
  const nextLot = show.lots[(idx + 1) % show.lots.length];
  state.currentLotId = nextLot.id;
  broadcast();
  res.json({ ok: true, currentLotId: nextLot.id });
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

app.listen(PORT, "0.0.0.0", () => {
  const ip = getLanIp();
  console.log(`\n  Co-host running:`);
  console.log(`  Console : http://localhost:${PORT}/`);
  console.log(`  Overlay : http://localhost:${PORT}/overlay`);
  console.log(`  Remote  : http://${ip}:${PORT}/remote\n`);
});
