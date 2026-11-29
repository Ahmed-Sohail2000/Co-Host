import { makeId } from "./store.mjs";

function parseCsvLine(line, sep = ",") {
  const cells = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function pick(row, candidates) {
  for (const key of Object.keys(row)) {
    const norm = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (candidates.includes(norm) && row[key]) return row[key];
  }
  return "";
}

/**
 * Parses either a Whatnot CSV export or a plain newline-separated list into Lot objects.
 * Keeps the raw row on every lot for traceability.
 * @param {string} text
 * @returns {Array<{ id: string, title: string, description: string, category: string, condition: string, priceFormat: string, notes: string, raw: object }>}
 */
export function parseLotsInput(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  const first = lines[0];
  const sep = first.includes(";") && !first.includes(",") ? ";" : ",";
  const looksLikeCsv = lines.length >= 2 && first.includes(sep) && /title|name|lot|item|product|description/i.test(first);

  if (!looksLikeCsv) {
    return lines.map((line) => ({
      id: makeId("prod"),
      title: line.replace(/^[-*•\d.)\s]+/, "").trim(),
      description: "",
      category: "Product",
      condition: "",
      priceFormat: "",
      notes: "",
      raw: { line },
    }));
  }

  const headers = parseCsvLine(first, sep);
  const lots = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i], sep);
    const raw = {};
    headers.forEach((h, idx) => {
      raw[h || `col_${idx}`] = vals[idx] || "";
    });
    const title = pick(raw, ["title", "name", "productname", "itemname", "lot", "lottitle"]) || vals[0] || `Product ${i}`;
    if (!title.trim()) continue;
    lots.push({
      id: makeId("prod"),
      title: title.trim(),
      description: pick(raw, ["description", "desc", "details"]),
      category: pick(raw, ["category", "subcategory"]) || "Product",
      condition: pick(raw, ["condition", "grade", "quality"]),
      priceFormat: pick(raw, ["price", "startingbid", "priceformat", "listingtype", "format"]),
      notes: pick(raw, ["notes", "note", "sku", "mint", "year"]),
      raw,
    });
  }
  return lots;
}
