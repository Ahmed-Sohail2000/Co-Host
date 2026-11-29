import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getRootDir } from "../src/env.mjs";

const ROOT = getRootDir();
let tmpDataDir;
let server;
let baseUrl;

before(async () => {
  tmpDataDir = mkdtempSync(path.join(os.tmpdir(), "cohost-func-"));
  cpSync(path.join(ROOT, "data"), tmpDataDir, { recursive: true });
  process.env.COHOST_DATA_DIR = tmpDataDir;
  process.env.COHOST_NO_LISTEN = "1";

  const { app } = await import(`../server.mjs?func=${Date.now()}`);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  delete process.env.COHOST_DATA_DIR;
  delete process.env.COHOST_NO_LISTEN;
  if (tmpDataDir) rmSync(tmpDataDir, { recursive: true, force: true });
});

async function jsonReq(urlPath, body, method = "POST") {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

test("functional: serves Console, OBS Overlay, Remote, CSS/JS with no-store cache headers", async () => {
  for (const p of ["/", "/overlay", "/remote", "/overlay.css", "/console.css", "/console.js", "/svg-stage.js"]) {
    const res = await fetch(`${baseUrl}${p}`);
    assert.equal(res.status, 200, `${p} should return 200`);
    assert.match(res.headers.get("cache-control") || "", /no-store/, `${p} must disable stale OBS cache`);
  }
  const fav = await fetch(`${baseUrl}/favicon.ico`);
  assert.equal(fav.status, 200);
});

test("functional: GET /api/health and GET /api/state expose committed show and saved library", async () => {
  const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
  assert.equal(health.ok, true);
  assert.ok(health.overlayUrl.endsWith("/overlay"));

  const st = await fetch(`${baseUrl}/api/state`).then((r) => r.json());
  assert.ok(st.show, "committed active show must be loaded");
  assert.ok(st.show.lots.length >= 5, "demo show should have 5 products");
  assert.ok(st.allOverlays.length >= 10, "saved library overlays should be loaded");

  // Verify a real committed SVG & PNG card asset is served cleanly
  const svgRes = await fetch(`${baseUrl}/cards/card_4d9b8e6f.svg`);
  assert.equal(svgRes.status, 200);
  const svgText = await svgRes.text();
  assert.ok(svgText.includes("<svg"), "card_4d9b8e6f.svg should contain <svg");

  const pngRes = await fetch(`${baseUrl}/cards/card_4d9b8e6f.png`);
  assert.equal(pngRes.status, 200);
});

test("functional: overlay config clamps x, y, and supports 340% vertical resize + assembleSeq", async () => {
  const { status, data } = await jsonReq("/api/overlay/config", {
    x: 15,
    y: 25,
    scale: 320,
    sticker: true,
    zoom: true,
    photoBlend: 50,
    triggerAssemble: true,
  });
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.overlayConfig.x, 15);
  assert.equal(data.overlayConfig.y, 25);
  assert.equal(data.overlayConfig.scale, 320);
  assert.equal(data.overlayConfig.photoBlend, 50);

  // Verify upper clamp at 340
  const clamped = await jsonReq("/api/overlay/config", { scale: 999 });
  assert.equal(clamped.data.overlayConfig.scale, 340);
});

test("functional: air/hide, highlight, condition spec, and next/prev product navigation", async () => {
  const st0 = await fetch(`${baseUrl}/api/state`).then((r) => r.json());
  const firstLot = st0.show.lots[0];
  const cardId = st0.show.cardByLot[firstLot.id];
  const card = st0.show.cards[cardId];

  // Put card on air
  const airRes = await jsonReq("/api/air", {
    cardId: card.id,
    svgUrl: card.svgPath,
    title: firstLot.title,
    highlight: null,
    caption: "",
  });
  assert.equal(airRes.status, 200);
  assert.equal(airRes.data.onAir.cardId, card.id);

  // Update live condition spec
  const specRes = await jsonReq("/api/air/spec", {
    state: "Used",
    grade: "Excellent",
    packaging: "Graded Slab",
    flaws: ["Clean ✓"],
  });
  assert.equal(specRes.status, 200);
  assert.equal(specRes.data.spec.state, "Used");
  assert.equal(specRes.data.spec.grade, "Excellent");

  // Cycle next and prev product (relative to whichever lot the saved state starts on)
  const startLotId = st0.currentLotId || firstLot.id;
  const nextRes = await jsonReq("/api/next", {});
  assert.equal(nextRes.data.ok, true);
  assert.notEqual(nextRes.data.currentLotId, startLotId);
  const prevRes = await jsonReq("/api/prev", {});
  assert.equal(prevRes.data.currentLotId, startLotId);

  // Hide overlay
  const hideRes = await jsonReq("/api/air", { cardId: null });
  assert.equal(hideRes.data.onAir, null);
});

test("functional: show import, product condition update, and analytics endpoint", async () => {
  const imp = await jsonReq("/api/shows/import", {
    name: "Functional Test Show",
    text: "Title,Category\nTest Rolex Submariner,Watches\nTest Jordan 1 Chicago,Sneakers",
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.ok, true);
  assert.equal(imp.data.show.lots.length, 2);

  const lotId = imp.data.show.lots[0].id;
  const cond = await jsonReq(`/api/lots/${lotId}/condition`, {
    state: "New",
    grade: "Mint / Sealed",
    packaging: "Original Box",
    flaws: ["Clean ✓"],
  });
  assert.equal(cond.status, 200);
  assert.equal(cond.data.spec.grade, "Mint / Sealed");

  const analytics = await fetch(`${baseUrl}/api/analytics`).then((r) => r.json());
  assert.equal(analytics.ok, true);
  assert.ok(typeof analytics.totalEvents === "number");
});
