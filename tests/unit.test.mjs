import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseLotsInput } from "../src/csvImport.mjs";
import { extractSvgLabels } from "../src/f13.mjs";
import { getRootDir } from "../src/env.mjs";

const ROOT = getRootDir();

test("csvImport: parses Whatnot CSV with headers and quoted commas", () => {
  const csv = [
    "Title,Category,Description,Quantity,Starting Bid",
    '"1999 Pokemon Charizard, 1st Ed",Trading Card Games,"Holo, CGC 10",1,500',
    "Ninja CREAMi Swirl,Home & Garden,13-in-1 soft serve maker,2,180",
  ].join("\n");

  const lots = parseLotsInput(csv);
  assert.equal(lots.length, 2);
  assert.equal(lots[0].title, "1999 Pokemon Charizard, 1st Ed");
  assert.equal(lots[0].category, "Trading Card Games");
  assert.equal(lots[0].description, "Holo, CGC 10");
  assert.equal(lots[1].title, "Ninja CREAMi Swirl");
  assert.equal(lots[1].category, "Home & Garden");
});

test("csvImport: parses plain line-by-line product list and ignores blanks", () => {
  const raw = "\nCrocs Lightning McQueen\n\nRing Outdoor Camera 2K\n";
  const lots = parseLotsInput(raw);
  assert.equal(lots.length, 2);
  assert.equal(lots[0].title, "Crocs Lightning McQueen");
  assert.equal(lots[1].title, "Ring Outdoor Camera 2K");
  assert.equal(parseLotsInput("   \n  ").length, 0);
});

test("f13.extractSvgLabels: extracts and deduplicates readable SVG text labels", () => {
  const svg = `<svg viewBox="0 0 400 400">
    <text x="10" y="20">Charizard wing</text>
    <text x="10" y="40"><tspan>grade label</tspan></text>
    <text x="10" y="60">Charizard wing</text>
    <text x="10" y="80">   </text>
  </svg>`;
  const labels = extractSvgLabels(svg);
  assert.deepEqual(labels, ["Charizard wing", "grade label"]);
  assert.deepEqual(extractSvgLabels(""), []);
});

test("store: isolated save/load, snapshot image stripping, and cross-store removeOverlay", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "cohost-unit-"));
  process.env.COHOST_DATA_DIR = tmpDir;
  try {
    // Dynamic import with cache-buster query so store binds to tmpDir
    const store = await import(`../src/store.mjs?unit=${Date.now()}`);
    const id = store.makeId("prod");
    assert.ok(id.startsWith("prod_"));

    const show = {
      id: "show_test1",
      name: "Unit Test Show",
      createdAt: Date.now(),
      lots: [{ id: "lot_1", title: "Test Sneaker", imageDataUri: "data:image/png;base64,AAAA" }],
      cards: {
        card_1: { id: "card_1", title: "Test Sneaker", svgPath: "/cards/card_1.svg", approved: true, labels: ["sole"] },
      },
      cardByLot: { lot_1: "card_1" },
      factsByLot: {},
    };
    store.saveShow(show);
    store.state.currentShowId = show.id;
    store.saveLibrary([{ id: "card_1", title: "Test Sneaker", svgPath: "/cards/card_1.svg", approved: true, labels: ["sole"] }]);

    assert.equal(store.getShow("show_test1").name, "Unit Test Show");
    assert.equal(store.listShows().length, 1);

    const snap = store.getSnapshot();
    assert.equal(snap.show.lots[0].imageDataUri, undefined);
    assert.equal(snap.show.lots[0].hasImage, true);
    assert.equal(snap.allOverlays.length, 1);

    store.removeOverlay("card_1");
    assert.equal(store.getLibrary().length, 0);
    assert.equal(store.listAllOverlays().length, 0);
  } finally {
    delete process.env.COHOST_DATA_DIR;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("committed data integrity: shows, library, state, and referenced SVG/PNG assets exist", () => {
  const dataDir = path.join(ROOT, "data");
  const cardsDir = path.join(dataDir, "cards");
  const showsDir = path.join(dataDir, "shows");

  assert.ok(existsSync(path.join(dataDir, "state.json")), "data/state.json must exist");
  assert.ok(existsSync(path.join(dataDir, "library.json")), "data/library.json must exist");

  const state = JSON.parse(readFileSync(path.join(dataDir, "state.json"), "utf8"));
  const library = JSON.parse(readFileSync(path.join(dataDir, "library.json"), "utf8"));
  assert.ok(Array.isArray(library) && library.length > 0, "library.json should contain saved overlays");

  const checkAsset = (urlPath, ctx) => {
    if (!urlPath) return;
    const clean = urlPath.split("?")[0];
    assert.ok(clean.startsWith("/cards/"), `${ctx}: unexpected asset path ${urlPath}`);
    const full = path.join(cardsDir, path.basename(clean));
    assert.ok(existsSync(full), `${ctx}: missing asset file ${full}`);
  };

  for (const item of library) {
    checkAsset(item.svgPath, `library:${item.id}`);
    checkAsset(item.photoPath, `library:${item.id}:photo`);
  }

  const showFiles = readdirSync(showsDir).filter((f) => f.endsWith(".json"));
  assert.ok(showFiles.length > 0, "data/shows must contain at least one show");
  for (const f of showFiles) {
    const show = JSON.parse(readFileSync(path.join(showsDir, f), "utf8"));
    assert.ok(show.id, `${f} missing id`);
    for (const card of Object.values(show.cards || {})) {
      checkAsset(card.svgPath, `${f}:${card.id}`);
      checkAsset(card.photoPath, `${f}:${card.id}:photo`);
    }
  }

  if (state.currentShowId) {
    assert.ok(existsSync(path.join(showsDir, `${state.currentShowId}.json`)), "active currentShowId must exist");
  }
  if (state.onAir?.svgUrl) checkAsset(state.onAir.svgUrl, "state.onAir.svgUrl");
  if (state.onAir?.photoUrl) checkAsset(state.onAir.photoUrl, "state.onAir.photoUrl");
});
