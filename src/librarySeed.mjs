import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { getRootDir } from "./env.mjs";
import { extractSvgLabels } from "./f13.mjs";
import { getCardAssetPath, getLibrary, saveLibrary } from "./store.mjs";
import { readFileSync } from "node:fs";

const SEED_ENTRIES = [
  {
    id: "lib_german_mints",
    sampleFile: "03-german-mints-map.svg",
    title: "German Euro Mints (A, D, F, G, J)",
    kind: "map",
    tags: ["mints", "germany", "map", "hamburg", "berlin", "munich", "stuttgart", "karlsruhe", "mint mark", "A", "D", "F", "G", "J"],
    request: "map of Germany with Berlin, Munich, Stuttgart, Karlsruhe and Hamburg marked as German euro mints",
    drawMs: 4100,
  },
  {
    id: "lib_2euro_de",
    sampleFile: "02-coin-drawing-de.svg",
    title: "2 Euro Coin Anatomy (DE)",
    kind: "drawing",
    tags: ["2 euro", "coin", "anatomy", "parts", "außenring", "innenkreis", "rand", "stern", "german"],
    request: "a 2 euro coin",
    drawMs: 16300,
  },
  {
    id: "lib_mintage_bar",
    sampleFile: "04-bar-chart.svg",
    title: "German 2€ Mintage by Mint Mark",
    kind: "chart",
    tags: ["mintage", "bar chart", "mint", "rarity", "comparison", "berlin", "hamburg", "karlsruhe"],
    request: "bar chart of German 2 Euro coin mintage by mint mark in millions: A Berlin 6, D Munich 6.3, F Stuttgart 7.2, G Karlsruhe 4.2, J Hamburg 6.3",
    drawMs: 1600,
  },
  {
    id: "lib_silver_trend",
    sampleFile: "05-line-chart.svg",
    title: "1 oz Silver Coin Price Trend (2020–2025)",
    kind: "chart",
    tags: ["silver", "price", "line chart", "bullion", "trend", "eur"],
    request: "line chart of 1 oz silver coin price in EUR: 2020 22, 2021 25, 2022 24, 2023 26, 2024 31, 2025 34",
    drawMs: 1900,
  },
  {
    id: "lib_minting_flow",
    sampleFile: "06-flowchart.svg",
    title: "How a Coin is Minted",
    kind: "chart",
    tags: ["minting", "process", "flowchart", "planchet", "dies", "strike", "how coins are made"],
    request: "flowchart of how a coin is minted: blank metal strip, punch planchet, anneal and polish, strike with dies, quality inspection",
    drawMs: 1600,
  },
];

/**
 * Seeds data/library.json from Phase 0 sample SVGs if the library is currently empty.
 */
export function ensureSeedLibrary() {
  const existing = getLibrary();
  if (existing.length > 0) return;

  const samplesDir = path.join(getRootDir(), "samples");
  const seeded = [];

  for (const entry of SEED_ENTRIES) {
    const src = path.join(samplesDir, entry.sampleFile);
    if (!existsSync(src)) continue;
    const dst = getCardAssetPath(`${entry.id}.svg`);
    copyFileSync(src, dst);
    const svg = readFileSync(dst, "utf8");
    seeded.push({
      id: entry.id,
      lotId: null,
      title: entry.title,
      kind: entry.kind,
      tags: entry.tags,
      request: entry.request,
      svgPath: `/cards/${entry.id}.svg`,
      photoPath: null,
      labels: extractSvgLabels(svg),
      factLabelMap: {},
      status: "ready",
      approved: true,
      drawMs: entry.drawMs,
    });
  }

  if (seeded.length) saveLibrary(seeded);
}
