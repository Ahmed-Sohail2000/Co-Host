// OBS overlay page logic (moved out of overlay.html so the CSP can forbid inline scripts).
import { renderSvgInto, highlightLabel, decorateAllLabels, filterVisibleLabels, applyFlawParts, applyExplode, playIronManAssemble, applyPhotoBlend } from "/svg-stage.js?v=9";

const params = new URLSearchParams(location.search);
const isPreview = params.get("preview") === "1";
const isCardMode = params.get("mode") === "card";
if (isPreview) document.body.classList.add("preview-mode");
if (isCardMode) document.body.classList.add("card-mode");

const cardEl = document.getElementById("card");
const titleEl = document.getElementById("title");
const illusEl = document.getElementById("illusBadge");
const specEl = document.getElementById("specStrip");
const stageEl = document.getElementById("stage");
const captionBar = document.getElementById("captionBar");
const captionPill = document.getElementById("captionPill");
const captionText = document.getElementById("captionText");

let lastSvgKey = "";
let lastCardId = null;
let lastAssembleSeq = 0;
let bootAssetVersion = null;

// Direct mouse drag on /overlay?preview=1 syncs free position straight to OBS!
if (isPreview) {
  let dragging = false;
  let ox = 0, oy = 0;
  cardEl.addEventListener("pointerdown", (e) => {
    dragging = true;
    const r = cardEl.getBoundingClientRect();
    ox = e.clientX - r.left;
    oy = e.clientY - r.top;
    cardEl.setPointerCapture(e.pointerId);
  });
  cardEl.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const x = Math.max(0, Math.min(85, ((e.clientX - ox) / window.innerWidth) * 100));
    const y = Math.max(0, Math.min(82, ((e.clientY - oy) / window.innerHeight) * 100));
    cardEl.style.left = `${x.toFixed(1)}vw`;
    cardEl.style.top = `${y.toFixed(1)}vh`;
  });
  cardEl.addEventListener("pointerup", (e) => {
    if (!dragging) return;
    dragging = false;
    const x = Math.max(0, Math.min(85, ((e.clientX - ox) / window.innerWidth) * 100));
    const y = Math.max(0, Math.min(82, ((e.clientY - oy) / window.innerHeight) * 100));
    fetch("/api/overlay/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x: Math.round(x), y: Math.round(y) }),
    });
  });
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function renderSpecStrip(spec) {
  if (!spec) {
    specEl.hidden = true;
    specEl.style.display = "none";
    specEl.innerHTML = "";
    return;
  }
  const pills = [];
  if (spec.state) {
    pills.push(`<div class="spec-pill ${spec.state === "New" ? "good" : "warn"}"><span class="spec-k">STATE</span><span>${esc(spec.state)}</span></div>`);
  }
  if (spec.grade) {
    pills.push(`<div class="spec-pill accent"><span class="spec-k">GRADE</span><span>${esc(spec.grade)}</span></div>`);
  }
  if (spec.packaging) {
    pills.push(`<div class="spec-pill"><span class="spec-k">BOX</span><span>${esc(spec.packaging)}</span></div>`);
  }
  for (const f of spec.flaws || []) {
    const isClean = /clean/i.test(f);
    pills.push(`<div class="spec-pill ${isClean ? "good" : "flaw"}"><span class="spec-k">${isClean ? "CHECK" : "⚠ FLAW"}</span><span>${esc(f)}</span></div>`);
  }
  if (spec.flawNote) {
    pills.push(`<div class="spec-pill warn"><span class="spec-k">NOTE</span><span>${esc(spec.flawNote)}</span></div>`);
  }
  if (!pills.length) {
    specEl.hidden = true;
    specEl.style.display = "none";
    specEl.innerHTML = "";
    return;
  }
  specEl.innerHTML = pills.join("");
  specEl.hidden = false;
  specEl.style.display = "flex";
}

async function applyState(state) {
  const onAir = state?.onAir || null;
  const cfg = state?.overlayConfig || { x: 64, y: 6, scale: 100, sticker: false, zoom: true, explode: 0, assembleSeq: 0, photoBlend: 0 };

  // Free position & size — exact 1:1 vw/vh math matching the Console 9:16 Live monitor!
  const wVw = 28 * ((cfg.scale ?? 100) / 100);
  cardEl.style.left = `${cfg.x ?? 60}vw`;
  cardEl.style.top = `${cfg.y ?? 6}vh`;
  cardEl.style.width = `${wVw.toFixed(2)}vw`;
  specEl.classList.toggle("spec-inside", (cfg.x ?? 60) + wVw > 62);
  document.body.classList.toggle("layout-sticker", Boolean(cfg.sticker));

  renderSpecStrip(onAir ? onAir.spec || null : null);

  if (!onAir || !onAir.svgUrl) {
    lastSvgKey = "";
    lastCardId = null;
    cardEl.classList.remove("visible");
    captionBar.classList.remove("visible");
    return;
  }

  titleEl.textContent = onAir.title || "Co-host Card";
  illusEl.hidden = !(onAir.isIllustration || (onAir.photoUrl && (cfg.photoBlend || 0) > 0));

  const svgKey = JSON.stringify({ svgUrl: onAir.svgUrl, highlight: onAir.highlight, flawParts: onAir.flawParts, visibleLabels: onAir.visibleLabels || null, zoom: cfg.zoom });
  const shouldAssemble = Boolean(cfg.assembleSeq && cfg.assembleSeq !== lastAssembleSeq);
  if (shouldAssemble) lastAssembleSeq = cfg.assembleSeq;

  if (svgKey !== lastSvgKey) {
    lastSvgKey = svgKey;
    lastCardId = onAir.cardId;
    try {
      await renderSvgInto(stageEl, onAir.svgUrl);
      cardEl.classList.add("visible");
      const svg = stageEl.querySelector("svg");
      if (svg) {
        svg.classList.remove("cohost-svg-enter");
        decorateAllLabels(svg);
        filterVisibleLabels(svg, onAir.visibleLabels || null, [onAir.highlight, ...(onAir.flawParts || [])].filter(Boolean));
      }
      highlightLabel(stageEl, onAir.highlight || null, { zoom: cfg.zoom !== false });
      applyFlawParts(stageEl, onAir.flawParts || []);
      applyPhotoBlend(stageEl, onAir.photoUrl || null, cfg.photoBlend || 0);
      if (shouldAssemble && !onAir.highlight) {
        setTimeout(() => playIronManAssemble(stageEl), 120);
      }
    } catch (err) {
      console.error("Overlay render error:", err);
    }
  } else {
    cardEl.classList.add("visible");
    applyPhotoBlend(stageEl, onAir.photoUrl || null, cfg.photoBlend || 0);
    if (shouldAssemble) {
      playIronManAssemble(stageEl);
    }
  }

  if (onAir.caption || onAir.highlight) {
    if (onAir.highlight) {
      captionPill.textContent = onAir.highlight;
      captionPill.hidden = false;
    } else {
      captionPill.hidden = true;
    }
    captionText.textContent = onAir.caption || onAir.highlight || "";
    captionBar.classList.add("visible");
  } else {
    captionBar.classList.remove("visible");
  }
}

function connect() {
  const es = new EventSource("/api/events");
  es.onmessage = (e) => {
    try {
      const st = JSON.parse(e.data);
      // OBS keeps this page open for hours: reload once when the front-end code changes
      if (st.assetVersion) {
        if (bootAssetVersion && st.assetVersion !== bootAssetVersion) { es.close(); location.reload(); return; }
        bootAssetVersion = st.assetVersion;
      }
      applyState(st);
    } catch (err) { console.error(err); }
  };
  es.onerror = () => { es.close(); setTimeout(connect, 1500); };
}
connect();
