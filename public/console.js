import { renderSvgInto, highlightLabel, decorateAllLabels, filterVisibleLabels, applyFlawParts, applyExplode, playIronManAssemble, applyPhotoBlend } from "/svg-stage.js?v=9";

const DEMO_CSV = [
  "Category,Sub Category,Title,Description,Quantity,Type,Price,Shipping Profile,Condition,SKU",
  "Trading Card Games,Pokemon Cards,1999 German Pokemon Glurak (Charizard) 1st Edition Holo 4/102 - CGC Pristine 10,\"Base Set 1st Edition German Holo Charizard (Glurak) #4/102, Illus. Mitsuhiro Arita, graded CGC Pristine 10 (Gold Label, Cert #4251983001).\",1,Auction,1,0-1 oz,Graded - CGC 10,PKM-GLURAK-1ED-CGC10",
  "Men's Fashion,Streetwear,Jacquemus + Nike France Pre-Match Jersey (Blue Nike Stripe),\"Limited Jacquemus x Nike collaboration training jersey for the French National Team (FFF). Blue pinstripe design with embroidered rooster crest and tricolore Jacquemus badge. Size L.\",1,Auction,70,8-12 oz,New with tags,JACQ-NIKE-FR-L",
  "Home & Garden,Kitchen Appliances,Ninja CREAMi Scoop & Swirl 13-in-1 Soft Serve & Ice Cream Maker (NC702EU),\"New generation Ninja CREAMi Scoop & Swirl (Model NC702EU) with Soft Serve Creamify technology, 13 one-touch programs, CreamiFit high-protein mode (<150 kcal), 2x 470ml Swirl tubs and Mix-In tool.\",1,Buy it Now,299,5-10 lbs,New in box,NINJA-NC702EU",
  "Sneakers & Streetwear,Sneakers,Crocs Classic Clog Lightning McQueen (Disney Pixar Cars),\"Iconic red Lightning McQueen #95 Rust-eze Classic Clog with light-up LED headlights and taillights. Authentic, new and verified.\",1,Auction,97,1-2 lbs,New with box,CROCS-LMQ-95",
  "Electronics,Smart Home,Ring Outdoor Camera 2K (Newest Gen - Battery, Black),\"Ring Aussenkamera 2K (newest generation) with 2K HD video, quick-release rechargeable battery, two-way talk, and weather-resistant black housing.\",1,Buy it Now,50,1-2 lbs,New in box,RING-OUTDOOR-2K-BLK",
].join("\n");

let appState = null;
let selectedPreviewHighlight = null;
let queueTab = "recent"; // "recent" | "saved"
let obsUrl = `${window.location.origin}/overlay`;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function showToast(msg, isErr = false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = `toast show${isErr ? " err" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

async function api(url, body, method = "POST") {
  try {
    const opts = { method, headers: { "Content-Type": "application/json" } };
    if (method !== "DELETE") opts.body = JSON.stringify(body ?? {});
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  } catch (err) {
    showToast(err.message || "Request failed", true);
    throw err;
  }
}

window.switchView = function switchView(viewName) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${viewName}`));
  // Re-run highlight & getBBox when Live tab becomes visible!
  if (viewName === "live" && appState?.onAir?.svgUrl) {
    requestAnimationFrame(() => {
      highlightLabel($("liveStage"), appState.onAir.highlight || null, {
        zoom: appState.overlayConfig?.zoom !== false,
      });
    });
  }
};

// Buttons that jump to a view (replaces inline onclick, which the CSP blocks)
document.querySelectorAll("[data-goto]").forEach((el) => {
  el.addEventListener("click", () => window.switchView(el.dataset.goto));
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.onclick = () => window.switchView(btn.dataset.view);
});

$("btnCopyObs").onclick = async () => {
  try {
    await navigator.clipboard.writeText(obsUrl);
    showToast(`Copied OBS URL: ${obsUrl}`);
  } catch {
    prompt("Copy this URL into OBS Browser Source:", obsUrl);
  }
};

// Import & Demo buttons
$("btnToggleImport").onclick = () => { $("importBox").hidden = !$("importBox").hidden; };
$("btnDoImport").onclick = async () => {
  const text = $("importText").value.trim();
  if (!text) return;
  await api("/api/shows/import", { name: $("importShowName").value, text });
  $("importBox").hidden = true;
  showToast("Products imported!");
};

async function loadDemoProducts() {
  await api("/api/shows/import", { name: "Whatnot Multi-Category Demo", text: DEMO_CSV });
  window.switchView("products");
  showToast("Loaded 5 demo products");
}
$("btnLoadDemo").onclick = loadDemoProducts;
$("btnDemoProducts").onclick = loadDemoProducts;

// Ask Co-host & Live controls
async function submitAsk(inputEl) {
  const question = inputEl.value.trim();
  if (!question) return;
  inputEl.value = "";
  window.switchView("live");
  await api("/api/ask", { question });
}
$("homeAskForm").onsubmit = (e) => { e.preventDefault(); submitAsk($("homeAskInput")); };
$("liveAskForm").onsubmit = (e) => { e.preventDefault(); submitAsk($("liveAskInput")); };
$("btnHideTop").onclick = () => api("/api/air", { cardId: null });
$("btnHideLib").onclick = () => api("/api/air", { cardId: null });
$("btnHomePanicHide").onclick = () => api("/api/air", { cardId: null });
$("btnNextTop").onclick = () => api("/api/next");
$("btnPrevTop").onclick = () => api("/api/prev");

$("tabQueueRecent").onclick = () => {
  queueTab = "recent";
  $("tabQueueRecent").classList.add("active");
  $("tabQueueSaved").classList.remove("active");
  renderLiveQueue();
};
$("tabQueueSaved").onclick = () => {
  queueTab = "saved";
  $("tabQueueSaved").classList.add("active");
  $("tabQueueRecent").classList.remove("active");
  renderLiveQueue();
};
$("queueSearch").oninput = () => renderLiveQueue();
$("mainLibSearch").oninput = () => renderLibrary();

// Gradium Realtime STT Voice Cue recorder (24kHz 16-bit mono PCM → /api/voice/cue → Ready Tray)
let voiceRec = null;

function downsampleTo24kPcm(chunks, inputRate) {
  const totalLen = chunks.reduce((a, c) => a + c.length, 0);
  const merged = new Float32Array(totalLen);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }
  const ratio = inputRate / 24000;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, merged[Math.floor(i * ratio)] || 0));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

function setVoiceButtons(recording) {
  for (const [id, idle] of [["btnHomeVoice", "🎙️ Voice Cue"], ["btnLiveVoice", "🎙️ Voice"]]) {
    const btn = $(id);
    if (!btn) continue;
    btn.textContent = recording ? "⏹ Stop & Draw" : idle;
    btn.classList.toggle("btn-red", recording);
    btn.classList.toggle("btn-yellow", !recording);
  }
}

async function toggleVoiceCue() {
  if (voiceRec) {
    const rec = voiceRec;
    voiceRec = null;
    setVoiceButtons(false);
    rec.processor.disconnect();
    rec.source.disconnect();
    rec.stream.getTracks().forEach((t) => t.stop());
    const rate = rec.ctx.sampleRate;
    await rec.ctx.close();

    showToast("Transcribing with Gradium STT…");
    window.switchView("live");
    const pcmBase64 = downsampleTo24kPcm(rec.chunks, rate);
    const res = await api("/api/voice/cue", { pcmBase64 });
    if (res?.transcript) {
      showToast(`🎙️ Heard: "${res.transcript}"`);
    }
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    processor.onaudioprocess = (e) => {
      chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    source.connect(processor);
    processor.connect(ctx.destination);
    voiceRec = { stream, ctx, source, processor, chunks };
    setVoiceButtons(true);
    showToast("Listening… click Stop & Draw when done");
  } catch (err) {
    showToast("Mic permission needed for Voice Cue", true);
  }
}

$("btnHomeVoice").onclick = toggleVoiceCue;
$("btnLiveVoice").onclick = toggleVoiceCue;

// Interactive 16:9 Live OBS Monitor: drag anywhere to move, drag ANY of the 4 yellow corners to resize!
let isMonitorDragging = false;
let lastPreviewCardId = null;

(function initObsMonitorDrag() {
  const monitor = $("obsMonitor");
  const proxy = $("obsProxy");
  let mode = null; // "move" | "nw" | "ne" | "sw" | "se"
  let startX = 0, startY = 0, origLeft = 60, origTop = 6, origScale = 100;
  let lastSend = 0;

  function pushCfg(patch, force = false) {
    const now = Date.now();
    if (!force && now - lastSend < 70) return;
    lastSend = now;
    api("/api/overlay/config", patch);
  }

  proxy.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const handle = e.target.closest(".obs-resize-handle");
    mode = handle ? handle.dataset.corner : "move";
    isMonitorDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origLeft = appState?.overlayConfig?.x ?? 60;
    origTop = appState?.overlayConfig?.y ?? 6;
    origScale = appState?.overlayConfig?.scale ?? 100;
    proxy.setPointerCapture(e.pointerId);
  });

  proxy.addEventListener("pointermove", (e) => {
    if (!mode) return;
    const mr = monitor.getBoundingClientRect();
    const dxPct = ((e.clientX - startX) / mr.width) * 100;
    const dyPct = ((e.clientY - startY) / mr.height) * 100;

    if (mode === "move") {
      const x = Math.round(Math.max(0, Math.min(82, origLeft + dxPct)));
      const y = Math.round(Math.max(0, Math.min(78, origTop + dyPct)));
      proxy.style.left = `${x}%`;
      proxy.style.top = `${y}%`;
      pushCfg({ x, y });
    } else {
      const dirX = mode.includes("w") ? -1 : 1;
      const scale = Math.round(Math.max(35, Math.min(340, origScale + dxPct * dirX * 3.57)));
      const patch = { scale };
      if (mode.includes("w")) {
        const wDiff = (28 * (scale - origScale)) / 100;
        const x = Math.round(Math.max(0, Math.min(82, origLeft - wDiff)));
        proxy.style.left = `${x}%`;
        patch.x = x;
      }
      if (mode.includes("n")) {
        const y = Math.round(Math.max(0, Math.min(82, origTop + dyPct)));
        proxy.style.top = `${y}%`;
        patch.y = y;
      }
      proxy.style.width = `${(28 * (scale / 100)).toFixed(1)}%`;
      pushCfg(patch);
    }
  });

  proxy.addEventListener("pointerup", (e) => {
    if (!mode) return;
    const mr = monitor.getBoundingClientRect();
    const dxPct = ((e.clientX - startX) / mr.width) * 100;
    const dyPct = ((e.clientY - startY) / mr.height) * 100;
    if (mode === "move") {
      pushCfg({
        x: Math.round(Math.max(0, Math.min(82, origLeft + dxPct))),
        y: Math.round(Math.max(0, Math.min(82, origTop + dyPct))),
      }, true);
    } else {
      const dirX = mode.includes("w") ? -1 : 1;
      const scale = Math.round(Math.max(35, Math.min(340, origScale + dxPct * dirX * 3.57)));
      const patch = { scale };
      if (mode.includes("w")) patch.x = Math.round(Math.max(0, Math.min(82, origLeft - (28 * (scale - origScale)) / 100)));
      if (mode.includes("n")) patch.y = Math.round(Math.max(0, Math.min(82, origTop + dyPct)));
      pushCfg(patch, true);
    }
    mode = null;
    isMonitorDragging = false;
  });
})();

// Sticker, Macro Zoom, Iron Man Assemble, and Before/After Split-Wipe Photo↔Vector slider
$("chkSticker").onchange = () => api("/api/overlay/config", { sticker: $("chkSticker").checked });
$("chkMacroZoom").onchange = () => api("/api/overlay/config", { zoom: $("chkMacroZoom").checked });
$("btnIronMan").onclick = () => {
  playIronManAssemble($("liveStage"));
  api("/api/overlay/config", { triggerAssemble: true });
};
$("rngPhotoBlend").oninput = () => {
  const val = Number($("rngPhotoBlend").value);
  applyPhotoBlend($("liveStage"), appState?.onAir?.photoUrl || null, val);
  api("/api/overlay/config", { photoBlend: val });
};

let wipeTimer = null;
$("btnWipeAnim").onclick = () => {
  if (!appState?.onAir?.photoUrl) {
    showToast("Redraw this card once (Redraw SVG Only) to generate its aligned photo", true);
    return;
  }
  clearInterval(wipeTimer);
  let step = 0;
  const frames = [0, 12, 26, 42, 58, 74, 88, 100, 100, 100, 86, 70, 52, 34, 18, 0];
  wipeTimer = setInterval(() => {
    const val = frames[step++];
    $("rngPhotoBlend").value = String(val);
    applyPhotoBlend($("liveStage"), appState?.onAir?.photoUrl || null, val);
    api("/api/overlay/config", { photoBlend: val });
    if (step >= frames.length) clearInterval(wipeTimer);
  }, 110);
};

async function loadAnalytics() {
  try {
    const data = await fetch("/api/analytics").then((r) => r.json());
    $("chBackendBadge").textContent = data.backend === "clickhouse" ? "ClickHouse Cloud ✓" : "ClickHouse (local buffer)";
    const top = (data.topHighlights || [])
      .map((r) => `<span class="pill" style="margin:2px 4px 2px 0">${escapeHtml(r.label)} (${r.n})</span>`)
      .join("");
    const kinds = Object.entries(data.byKind || {})
      .map(([k, v]) => `<span><b>${escapeHtml(k)}</b>: ${v}</span>`)
      .join(" · ");
    $("analyticsBody").innerHTML = data.totalEvents
      ? `<div><strong>${data.totalEvents} live events</strong> ${kinds ? `— ${kinds}` : ""}</div>` +
        (top ? `<div style="margin-top:8px">Top highlighted features: ${top}</div>` : "")
      : `Interact with cards &amp; highlights in Live mode to stream real-time events to ClickHouse.`;
  } catch {}
}
$("btnRefreshAnalytics").onclick = loadAnalytics;

$("liveSnapInput").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  showToast("Identifying & vectorizing photo with Gemini + F13…");
  const dataUri = await shrinkImageFile(file);
  await api("/api/ask-photo", { image: dataUri });
  e.target.value = "";
};

function getCurrentProductAndCard() {
  const show = appState?.show;
  if (!show?.lots?.length) return { product: null, card: null, facts: [] };
  const product = show.lots.find((l) => l.id === appState.currentLotId) || show.lots[0];
  const cardId = show.cardByLot?.[product.id];
  const card = cardId ? show.cards?.[cardId] : null;
  const facts = show.factsByLot?.[product.id] || [];
  return { product, card, facts };
}

function statusPill(card) {
  if (!card) return `<span class="pill">unprepped</span>`;
  if (card.status === "drawing" || card.status === "queued") return `<span class="pill drawing">${card.status}</span>`;
  if (card.status === "failed") return `<span class="pill failed">failed</span>`;
  if (card.approved) return `<span class="pill approved">approved</span>`;
  return `<span class="pill">to review</span>`;
}

function renderShowSwitchers() {
  const shows = appState?.shows || [];
  const opts = shows.length
    ? shows
        .map((s) => `<option value="${s.id}" ${s.id === appState.currentShowId ? "selected" : ""}>${escapeHtml(s.name)} (${s.productCount} items, ${s.cardCount} cards)</option>`)
        .join("")
    : `<option value="">No saved shows yet</option>`;

  for (const id of ["showSwitcher", "liveShowSwitcher"]) {
    const sel = $(id);
    if (document.activeElement !== sel) sel.innerHTML = opts;
    sel.onchange = () => {
      if (sel.value) api(`/api/shows/${sel.value}/select`);
    };
  }
}

function renderHome() {
  const show = appState?.show;
  const products = show?.lots || [];
  const cards = Object.values(show?.cards || {});
  const approved = cards.filter((c) => c.approved).length;
  const allOverlays = appState?.allOverlays || [];
  const times = [...cards, ...allOverlays].map((c) => c.drawMs).filter(Boolean);
  const avg = times.length ? `${(times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1)}s` : "—";

  $("statApproved").textContent = `${approved} / ${products.length}`;
  $("statLibrary").textContent = String(allOverlays.length);
  $("statAvgMs").textContent = avg;
  $("navProductCount").textContent = String(products.length);
  $("navLibCount").textContent = String(allOverlays.length);
  $("navLiveBadge").hidden = !appState?.onAir;
  $("btnHomePanicHide").hidden = !appState?.onAir;
}

function renderProductList(containerId) {
  const el = $(containerId);
  const show = appState?.show;
  if (!show?.lots?.length) {
    el.innerHTML = `<p class="sub" style="font-size:13px">No products loaded yet.</p>`;
    return;
  }
  el.innerHTML = show.lots
    .map((p, idx) => {
      const card = show.cards?.[show.cardByLot?.[p.id]];
      const active = p.id === appState.currentLotId ? "active" : "";
      return `
        <button class="lot-item ${active}" data-id="${p.id}">
          <div class="lot-title">${idx + 1}. ${escapeHtml(p.title)}</div>
          <div class="lot-meta">
            <span>${escapeHtml(p.category || p.condition || "Product")}</span>
            ${statusPill(card)}
          </div>
        </button>`;
    })
    .join("");
  el.querySelectorAll(".lot-item").forEach((b) => {
    b.onclick = () => {
      selectedPreviewHighlight = null;
      api(`/api/lots/${b.dataset.id}/select`);
    };
  });
}

async function renderProductDetail() {
  const box = $("productDetail");
  // SSE Input Guard: never clobber #editReq or select while the user is actively editing it
  if (document.activeElement && box.contains(document.activeElement) && ["TEXTAREA", "INPUT", "SELECT"].includes(document.activeElement.tagName)) {
    return;
  }

  const { product, card, facts } = getCurrentProductAndCard();
  $("productProgress").textContent = `${appState?.show?.lots?.length || 0} products`;

  if (!product) {
    box.innerHTML = `<p class="sub">Import products or choose a saved show above to start prepping cards.</p>`;
    return;
  }

  const labelOptions = card?.labels || [];
  const factsHtml = facts.length
    ? facts
        .map((f, idx) => {
          const hk = String(idx + 1);
          const mapped = card?.factLabelMap?.[f.key] || "";
          const selectHtml = labelOptions.length
            ? `<select class="map-select" data-key="${f.key}" style="margin-top:6px;font-size:12px;padding:4px 8px">
                 <option value="">— No label highlight —</option>
                 ${labelOptions.map((l) => `<option value="${escapeAttr(l)}" ${l === mapped ? "selected" : ""}>Highlight: ${escapeHtml(l)}</option>`).join("")}
               </select>`
            : "";
          const srcHtml = (f.sources || [])
            .map((s) => `<a href="${escapeAttr(s.url)}" target="_blank" rel="noreferrer">${escapeHtml(s.title.slice(0, 34))} ↗</a>`)
            .join("");
          return `
            <div class="fact-card">
              <div class="fact-head">
                <span class="keycap">${hk}</span>
                <span>${escapeHtml(f.title)}</span>
                ${mapped ? `<button class="btn btn-sm btn-yellow test-hl" data-label="${escapeAttr(mapped)}" style="margin-left:auto">Test</button>` : ""}
              </div>
              <div class="fact-why">${escapeHtml(f.why)}</div>
              ${selectHtml}
              ${srcHtml ? `<div class="fact-sources">${srcHtml}</div>` : ""}
            </div>`;
        })
        .join("")
    : `<p class="sub" style="font-size:13px">Click <b>Research &amp; Draw Card</b> to fetch Tavily sources and generate a labelled F13 vector card.</p>`;

  const spec = product.spec || { state: "", grade: "", packaging: "", flaws: [], flawNote: "" };
  const STATES = ["New", "Refurbished", "Used"];
  const GRADES = ["Mint / Sealed", "Like New", "Excellent", "Good", "Fair"];
  const PACKS = ["Original Box", "Graded Slab", "No Box"];
  const FLAWS = ["Clean ✓", "Light Scratches", "Dent / Ding", "Spots / Patina", "Box Wear"];

  const specHtml = `
    <div class="spec-box">
      <div class="spec-row"><span class="spec-lbl">Condition</span>${STATES.map((v) => `<button type="button" class="spec-chip ${spec.state === v ? "active" : ""}" data-field="state" data-val="${v}">${v}</button>`).join("")}</div>
      <div class="spec-row"><span class="spec-lbl">Grade</span>${GRADES.map((v) => `<button type="button" class="spec-chip ${spec.grade === v ? "active" : ""}" data-field="grade" data-val="${v}">${v}</button>`).join("")}</div>
      <div class="spec-row"><span class="spec-lbl">Packaging</span>${PACKS.map((v) => `<button type="button" class="spec-chip ${spec.packaging === v ? "active" : ""}" data-field="packaging" data-val="${v}">${v}</button>`).join("")}</div>
      <div class="spec-row"><span class="spec-lbl">Flaws</span>${FLAWS.map((v) => `<button type="button" class="spec-chip ${/clean/i.test(v) ? "clean" : "flaw"} ${(spec.flaws || []).includes(v) ? "active" : ""}" data-field="flaws" data-val="${v}">${v}</button>`).join("")}</div>
    </div>`;

  box.innerHTML = `
    <div class="row">
      <div>
        <h2 style="margin:0">${escapeHtml(product.title)}</h2>
        <div class="sub" style="margin:3px 0 0">${escapeHtml(product.description || product.notes || "")}</div>
      </div>
      <div class="spacer"></div>
      <select id="prepLang" style="width:auto;padding:6px 10px">
        <option value="en" ${card?.language === "de" ? "" : "selected"}>EN labels</option>
        <option value="de" ${card?.language === "de" ? "selected" : ""}>DE labels</option>
      </select>
      <label class="btn btn-sm" style="cursor:pointer">
        ${product.hasImage ? "📷 Photo attached ✓" : "📷 Attach Product Photo"}
        <input id="productPhotoInput" type="file" accept="image/*" hidden />
      </label>
      ${product.hasImage ? `<button id="btnRemovePhoto" class="btn btn-sm btn-red" title="Remove attached photo">✕</button>` : ""}
      <button id="btnPrepareProduct" class="btn btn-primary">${card ? "Re-research &amp; Draw" : "Research &amp; Draw Card"}</button>
    </div>
    ${specHtml}
    ${
      product.photoWarning
        ? `<div style="margin-top:10px;padding:10px 12px;border-radius:9px;background:#FDE2E4;border:1.5px solid var(--red);color:var(--red-dark);font-size:13px;display:flex;align-items:center;gap:10px">
            <span><b>⚠️ Wrong photo?</b> Detected: <em>${escapeHtml(product.photoWarning.detected || "different item")}</em> — ${escapeHtml(product.photoWarning.reason)}</span>
            <button id="btnWarnRemovePhoto" class="btn btn-sm btn-red" style="margin-left:auto;flex-shrink:0">Remove Photo</button>
          </div>`
        : ""
    }

    <div class="report-grid">
      <div>
        <h3>Notable facts &amp; Evidence</h3>
        ${factsHtml}
      </div>

      <div>
        <div class="row" style="margin-bottom:8px">
          <h3 style="margin:0">F13 Vector Card</h3>
          <div class="spacer"></div>
          ${statusPill(card)}
          ${card?.drawMs ? `<span class="mono" style="font-size:11px;color:var(--muted)">${(card.drawMs / 1000).toFixed(1)}s</span>` : ""}
        </div>

        <div id="detailSvgBox" class="svg-box">
          ${card?.status === "drawing" || card?.status === "queued" ? `<div>Drawing vector card with F13 Espresso…</div>` : ""}
          ${card?.status === "failed" ? `<div style="color:var(--red)">${escapeHtml(card.error || "Draw failed")}</div>` : ""}
          ${!card ? `<div style="color:var(--muted)">No card yet</div>` : ""}
        </div>

        ${
          labelOptions.length
            ? `<div class="label-chips">${labelOptions
                .map((l) => `<button class="chip ${selectedPreviewHighlight === l ? "active" : ""}" data-label="${escapeAttr(l)}">${escapeHtml(l)}</button>`)
                .join("")}</div>`
            : ""
        }

        ${
          card
            ? `<div style="margin-top:12px">
                <h3>F13 Request</h3>
                <textarea id="editReq" style="min-height:58px">${escapeHtml(card.request || "")}</textarea>
                <div class="row" style="margin-top:8px">
                  <button id="btnRedraw" class="btn btn-sm" title="Keeps researched facts and only re-calls F13 with the edited prompt above">Redraw SVG Only</button>
                  <div class="spacer"></div>
                  <button id="btnApprove" class="btn btn-green" ${card.status !== "ready" ? "disabled" : ""}>${card.approved ? "✓ Approved (in Library)" : "Approve Card"}</button>
                </div>
              </div>`
            : ""
        }
      </div>
    </div>
  `;

  if (card?.svgPath && card.status === "ready") {
    const svgBox = $("detailSvgBox");
    await renderSvgInto(svgBox, card.svgPath);
    if (selectedPreviewHighlight) highlightLabel(svgBox, selectedPreviewHighlight, { zoom: true });
  }

  $("btnPrepareProduct").onclick = async () => {
    $("btnPrepareProduct").disabled = true;
    $("btnPrepareProduct").textContent = "Researching…";
    const res = await api(`/api/lots/${product.id}/prepare`, { language: $("prepLang").value, forceRedraw: Boolean(card) });
    if (res?.reused) showToast("♻️ Reused approved overlay from Library (0s)!");
    else if (res?.usedWebImage) showToast("🖼️ Found verified web photo → drawing accurate F13 vector…");
  };

  $("productPhotoInput").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    showToast("Checking photo against product…");
    const dataUri = await shrinkImageFile(file);
    const res = await api(`/api/lots/${product.id}/image`, { image: dataUri });
    if (res?.photoWarning) {
      showToast(`⚠️ Photo mismatch: looks like ${res.photoWarning.detected}`, true);
    } else {
      showToast("Product photo verified & attached ✓");
    }
  };

  const clearPhoto = async () => {
    await api(`/api/lots/${product.id}/image`, { image: null });
    showToast("Attached photo removed");
  };
  if ($("btnRemovePhoto")) $("btnRemovePhoto").onclick = clearPhoto;
  if ($("btnWarnRemovePhoto")) $("btnWarnRemovePhoto").onclick = clearPhoto;

  box.querySelectorAll(".spec-chip").forEach((el) => {
    el.onclick = () => {
      const next = { state: spec.state || "", grade: spec.grade || "", packaging: spec.packaging || "", flaws: [...(spec.flaws || [])], flawNote: spec.flawNote || "" };
      const { field, val } = el.dataset;
      if (field === "flaws") {
        if (/clean/i.test(val)) {
          next.flaws = next.flaws.includes(val) ? [] : [val];
        } else {
          next.flaws = next.flaws.filter((f) => !/clean/i.test(f));
          next.flaws = next.flaws.includes(val) ? next.flaws.filter((f) => f !== val) : [...next.flaws, val];
        }
      } else {
        next[field] = next[field] === val ? "" : val;
      }
      api(`/api/lots/${product.id}/condition`, next);
    };
  });

  box.querySelectorAll(".chip, .test-hl").forEach((el) => {
    el.onclick = () => {
      selectedPreviewHighlight = selectedPreviewHighlight === el.dataset.label ? null : el.dataset.label;
      highlightLabel($("detailSvgBox"), selectedPreviewHighlight, { zoom: true });
      box.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.label === selectedPreviewHighlight));
    };
  });

  box.querySelectorAll(".map-select").forEach((sel) => {
    sel.onchange = () => api(`/api/cards/${card.id}/map-label`, { key: sel.dataset.key, label: sel.value || null });
  });

  if (card) {
    $("btnRedraw").onclick = () => api(`/api/cards/${card.id}/redraw`, { request: $("editReq").value, language: $("prepLang").value });
    $("btnApprove").onclick = () => api(`/api/cards/${card.id}/approve`, { saveToLibrary: true });
  }
}

function renderLibrary() {
  const grid = $("libraryGrid");
  const q = ($("mainLibSearch")?.value || "").trim().toLowerCase();
  const all = appState?.allOverlays || [];
  const overlays = q
    ? all.filter((c) => `${c.title || ""} ${c.kind || ""} ${(c.labels || []).join(" ")}`.toLowerCase().includes(q))
    : all;
  if (!overlays.length) {
    grid.innerHTML = `<p class="sub">${q ? "No saved overlays match your search." : "No saved overlays yet. Draw a product card or ask Co-host to create one!"}</p>`;
    return;
  }
  grid.innerHTML = overlays
    .map((c) => {
      const isLive = appState?.onAir?.cardId === c.id;
      const needsApproval = c.approved === false;
      return `
        <div class="lib-card">
          <div class="lib-thumb"><img src="${escapeAttr(c.svgPath)}" alt="${escapeAttr(c.title)}" loading="lazy" /></div>
          <div style="font-weight:600;font-size:13px">${escapeHtml(c.title)}</div>
          <div class="row" style="font-size:11px;color:var(--muted)">
            <span class="pill">${escapeHtml(c.kind || "svg")}</span>
            ${needsApproval ? `<span class="pill drawing">unapproved</span>` : `<span>${escapeHtml(c.origin || "")}</span>`}
            <div class="spacer"></div>
            <span>${(c.labels || []).length} labels</span>
          </div>
          <div class="row">
            <button class="btn btn-sm ${isLive ? "btn-red" : needsApproval ? "btn-green" : "btn-primary"} lib-air" data-id="${c.id}" style="flex:1">
              ${isLive ? "Hide from Stream" : needsApproval ? "Approve & Show" : "Show on Air"}
            </button>
            <button class="btn btn-sm lib-del" data-id="${c.id}" title="Remove from Library">✕</button>
          </div>
        </div>`;
    })
    .join("");

  grid.querySelectorAll(".lib-air").forEach((b) => {
    const item = overlays.find((c) => c.id === b.dataset.id);
    b.onclick = async () => {
      if (appState?.onAir?.cardId === item.id) {
        await api("/api/air", { cardId: null });
      } else {
        if (item.approved === false) {
          await api(`/api/cards/${item.id}/approve`, { showId: item.showId, saveToLibrary: true });
        }
        await api("/api/air", { cardId: item.id, svgUrl: item.svgPath, title: item.title, highlight: null, caption: "" });
      }
    };
  });
  grid.querySelectorAll(".lib-del").forEach((b) => {
    b.onclick = () => api(`/api/overlays/${b.dataset.id}`, null, "DELETE");
  });
}

function renderObsSpecProxy(spec) {
  const el = $("obsSpecProxy");
  if (!el) return;
  if (!spec) {
    el.hidden = true;
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  const pills = [];
  if (spec.state) {
    pills.push(`<div class="obs-spec-pill ${spec.state === "New" ? "good" : "warn"}"><span class="obs-spec-k">STATE</span><span>${escapeHtml(spec.state)}</span></div>`);
  }
  if (spec.grade) {
    pills.push(`<div class="obs-spec-pill accent"><span class="obs-spec-k">GRADE</span><span>${escapeHtml(spec.grade)}</span></div>`);
  }
  if (spec.packaging) {
    pills.push(`<div class="obs-spec-pill"><span class="obs-spec-k">BOX</span><span>${escapeHtml(spec.packaging)}</span></div>`);
  }
  for (const f of spec.flaws || []) {
    const isClean = /clean/i.test(f);
    pills.push(`<div class="obs-spec-pill ${isClean ? "good" : "flaw"}"><span class="obs-spec-k">${isClean ? "CHECK" : "⚠ FLAW"}</span><span>${escapeHtml(f)}</span></div>`);
  }
  if (spec.flawNote) {
    pills.push(`<div class="obs-spec-pill warn"><span class="obs-spec-k">NOTE</span><span>${escapeHtml(spec.flawNote)}</span></div>`);
  }
  if (!pills.length) {
    el.hidden = true;
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  el.innerHTML = pills.join("");
  el.hidden = false;
  el.style.display = "flex";
}

async function renderLive() {
  renderProductList("liveRunList");
  const { product, card, facts } = getCurrentProductAndCard();
  const onAir = appState?.onAir;
  const cfg = appState?.overlayConfig || { sticker: false, zoom: true, photoBlend: 0 };

  $("chkSticker").checked = Boolean(cfg.sticker);
  $("chkMacroZoom").checked = cfg.zoom !== false;
  if (document.activeElement !== $("rngPhotoBlend")) $("rngPhotoBlend").value = String(cfg.photoBlend ?? 0);
  const hasPhoto = Boolean(onAir?.photoUrl);
  $("rngPhotoBlend").disabled = !hasPhoto;
  $("btnWipeAnim").disabled = !hasPhoto;
  $("photoBlendWrap").style.opacity = hasPhoto ? "1" : "0.5";
  $("photoBlendWrap").title = hasPhoto ? "Split-screen wipe between F13 photorealistic PNG and SVG vector" : "Redraw this card once (Redraw SVG Only) to generate its aligned photo";

  $("liveAirStatus").textContent = onAir ? `ON AIR · ${onAir.title}` : "OFF AIR";
  $("liveAirStatus").className = onAir ? "pill live" : "pill";

  const stage = $("liveStage");
  const proxy = $("obsProxy");
  const capEl = $("liveCaptionPreview");

  if (!isMonitorDragging) {
    const wPct = 28 * ((cfg.scale ?? 100) / 100);
    proxy.style.left = `${cfg.x ?? 60}%`;
    proxy.style.top = `${cfg.y ?? 6}%`;
    proxy.style.width = `${wPct.toFixed(1)}%`;
    $("obsSpecProxy")?.classList.toggle("spec-inside", (cfg.x ?? 60) + wPct > 62);
  }
  proxy.classList.toggle("sticker", Boolean(cfg.sticker));

  if (onAir?.svgUrl) {
    const isNewPreviewCard = onAir.cardId !== lastPreviewCardId;
    lastPreviewCardId = onAir.cardId;
    proxy.hidden = false;
    await renderSvgInto(stage, onAir.svgUrl);
    requestAnimationFrame(() => {
      const svg = stage.querySelector("svg");
      if (svg) {
        decorateAllLabels(svg);
        filterVisibleLabels(svg, onAir.visibleLabels || null, [onAir.highlight, ...(onAir.flawParts || [])].filter(Boolean));
      }
      highlightLabel(stage, onAir.highlight || null, { zoom: cfg.zoom !== false });
      applyFlawParts(stage, onAir.flawParts || []);
      applyPhotoBlend(stage, onAir.photoUrl || null, cfg.photoBlend || 0);
      if (isNewPreviewCard && !onAir.highlight) playIronManAssemble(stage);
    });
    const cap = onAir.caption || (onAir.highlight ? `Highlighting: ${onAir.highlight}` : "");
    capEl.textContent = cap;
    capEl.hidden = !cap;
    renderObsSpecProxy(onAir.spec || null);
  } else {
    lastPreviewCardId = null;
    proxy.hidden = true;
    capEl.hidden = true;
    renderObsSpecProxy(null);
  }

  // Dynamic Live Condition Bar — reflects the actual ON AIR card's spec (Ask Co-host OR Run-of-Show)
  const liveSpec = onAir ? (onAir.spec || { state: "", grade: "", packaging: "", flaws: [] }) : (product?.spec || { state: "", grade: "", packaging: "", flaws: [] });
  const liveCond = $("liveConditionBar");
  const L_STATES = ["New", "Refurbished", "Used"];
  const L_GRADES = ["Mint / Sealed", "Like New", "Excellent", "Good", "Fair"];
  const L_PACKS = ["Original Box", "Graded Slab", "No Box"];
  const L_FLAWS = ["Clean ✓", "Light Scratches", "Dent / Ding", "Spots / Patina", "Box Wear"];
  liveCond.innerHTML = `
    <div class="spec-row"><span class="spec-lbl">State</span>${L_STATES.map((v) => `<button type="button" class="spec-chip live-spec ${liveSpec.state === v ? "active" : ""}" data-field="state" data-val="${v}">${v}</button>`).join("")}</div>
    <div class="spec-row"><span class="spec-lbl">Grade</span>${L_GRADES.map((v) => `<button type="button" class="spec-chip live-spec ${liveSpec.grade === v ? "active" : ""}" data-field="grade" data-val="${v}">${v}</button>`).join("")}</div>
    <div class="spec-row"><span class="spec-lbl">Packaging</span>${L_PACKS.map((v) => `<button type="button" class="spec-chip live-spec ${liveSpec.packaging === v ? "active" : ""}" data-field="packaging" data-val="${v}">${v}</button>`).join("")}</div>
    <div class="spec-row"><span class="spec-lbl">Flaws</span>${L_FLAWS.map((v) => `<button type="button" class="spec-chip live-spec ${/clean/i.test(v) ? "clean" : "flaw"} ${(liveSpec.flaws || []).includes(v) ? "active" : ""}" data-field="flaws" data-val="${v}">${v}</button>`).join("")}</div>`;
  liveCond.querySelectorAll(".live-spec").forEach((el) => {
    el.onclick = () => {
      const next = { state: liveSpec.state || "", grade: liveSpec.grade || "", packaging: liveSpec.packaging || "", flaws: [...(liveSpec.flaws || [])] };
      const { field, val } = el.dataset;
      if (field === "flaws") {
        if (/clean/i.test(val)) next.flaws = next.flaws.includes(val) ? [] : [val];
        else {
          next.flaws = next.flaws.filter((f) => !/clean/i.test(f));
          next.flaws = next.flaws.includes(val) ? next.flaws.filter((f) => f !== val) : [...next.flaws, val];
        }
      } else {
        next[field] = next[field] === val ? "" : val;
      }
      api("/api/air/spec", next);
    };
  });

  // Live SVG Flaw-Part Recolor chips (click any label on the live vector card to tint that exact SVG part red!)
  const flawBox = $("liveFlawParts");
  const liveLabels = onAir?.labels || [];
  const activeFlaws = onAir?.flawParts || [];
  if (onAir && liveLabels.length) {
    flawBox.innerHTML = `
      <div class="row" style="margin-bottom:4px">
        <span style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase">🔴 Mark Flaw Spot on Vector (recolors SVG part live):</span>
        ${activeFlaws.length ? `<button id="btnClearFlaws" class="btn btn-sm" style="padding:2px 8px;margin-left:auto">Clear Red</button>` : ""}
      </div>
      <div class="label-chips">${liveLabels
        .map((l) => `<button class="spec-chip flaw flaw-part-btn ${activeFlaws.includes(l) ? "active" : ""}" data-label="${escapeAttr(l)}">${activeFlaws.includes(l) ? "⚠ " : ""}${escapeHtml(l)}</button>`)
        .join("")}</div>`;
    flawBox.querySelectorAll(".flaw-part-btn").forEach((b) => {
      b.onclick = () => {
        const lbl = b.dataset.label;
        const next = activeFlaws.includes(lbl) ? activeFlaws.filter((x) => x !== lbl) : [...activeFlaws, lbl];
        api("/api/air/flaw-parts", { flawParts: next });
      };
    });
    if ($("btnClearFlaws")) $("btnClearFlaws").onclick = () => api("/api/air/flaw-parts", { flawParts: [] });
  } else {
    flawBox.innerHTML = "";
  }

  const hkBox = $("liveHotkeys");
  const isShowingOtherCard = Boolean(onAir && (!card || onAir.cardId !== card.id));

  // If OBS is showing a Library / Ask Co-host card, bind 1-4 directly to THAT on-air card's key visible labels!
  if (isShowingOtherCard && (onAir?.visibleLabels?.length || onAir?.labels?.length)) {
    const topLabels = (onAir.visibleLabels?.length ? onAir.visibleLabels : onAir.labels).slice(0, 4);
    hkBox.innerHTML = `
      <span class="pill drawing">OBS: ${escapeHtml(onAir.title.slice(0, 24))}</span>
      ${topLabels
        .map(
          (l, idx) =>
            `<button class="btn btn-yellow live-onair-hk" data-label="${escapeAttr(l)}"><span class="keycap">${idx + 1}</span> ${escapeHtml(l)}</button>`
        )
        .join("")}
      ${card?.approved ? `<button id="btnSwitchActive" class="btn btn-primary btn-sm">Switch to Active Product</button>` : ""}
    `;
    hkBox.querySelectorAll(".live-onair-hk").forEach((b) => {
      b.onclick = () =>
        api("/api/air", {
          cardId: onAir.cardId,
          svgUrl: onAir.svgUrl,
          title: onAir.title,
          highlight: onAir.highlight === b.dataset.label ? null : b.dataset.label,
          caption: onAir.highlight === b.dataset.label ? "" : b.dataset.label,
        });
    });
    if ($("btnSwitchActive")) {
      $("btnSwitchActive").onclick = () =>
        api("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: product.title, highlight: null, caption: "" });
    }
  } else if (card && card.approved && card.svgPath) {
    const factBtns = facts
      .slice(0, 4)
      .map((f, idx) => {
        const hk = String(idx + 1);
        const label = card.factLabelMap?.[f.key];
        const btnText = label ? `${label} (${f.title.slice(0, 18)})` : f.title.slice(0, 24);
        return `<button class="btn btn-yellow live-hk" data-label="${escapeAttr(label || "")}" data-caption="${escapeAttr((label ? label + ": " : "") + f.title + " — " + f.why)}"><span class="keycap">${hk}</span> ${escapeHtml(btnText)}</button>`;
      })
      .join("");
    hkBox.innerHTML = `
      <button id="btnAirShow" class="btn btn-primary"><span class="keycap">Space</span> Show Card</button>
      ${factBtns}
    `;
    $("btnAirShow").onclick = () => api("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: product.title, highlight: null, caption: "" });
    hkBox.querySelectorAll(".live-hk").forEach((b) => {
      b.onclick = () =>
        api("/api/air", {
          cardId: card.id,
          svgUrl: card.svgPath,
          title: product.title,
          highlight: b.dataset.label || null,
          caption: b.dataset.caption,
        });
    });
  } else if (card && card.status === "ready" && !card.approved) {
    hkBox.innerHTML = `
      <span class="sub" style="margin:0">Card ready for review:</span>
      <button id="btnInlineApproveShow" class="btn btn-green">Approve &amp; Show Now</button>
    `;
    $("btnInlineApproveShow").onclick = async () => {
      await api(`/api/cards/${card.id}/approve`, { saveToLibrary: true });
      await api("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: product.title, highlight: null, caption: "" });
    };
  } else if (card && (card.status === "drawing" || card.status === "queued")) {
    hkBox.innerHTML = `<span class="pill drawing">Drawing ${escapeHtml(product.title.slice(0, 26))}…</span>`;
  } else if (product) {
    hkBox.innerHTML = `
      <span class="sub" style="margin:0">No card prepped for this product yet.</span>
      <button id="btnInlineQuickDraw" class="btn btn-primary">Quick Draw Now</button>
    `;
    $("btnInlineQuickDraw").onclick = async () => {
      $("btnInlineQuickDraw").disabled = true;
      $("btnInlineQuickDraw").textContent = "Drawing…";
      await api(`/api/lots/${product.id}/prepare`, { language: "en" });
    };
  } else {
    hkBox.innerHTML = `<span class="sub" style="margin:0">Load or import products to unlock live hotkeys.</span>`;
  }

  renderLiveQueue();
}

function renderLiveQueue() {
  const q = ($("queueSearch")?.value || "").trim().toLowerCase();
  const list =
    queueTab === "recent"
      ? appState?.tray || []
      : (appState?.allOverlays || []).filter((c) => c.approved !== false);

  const filtered = q
    ? list.filter((t) => `${t.title || ""} ${t.question || ""}`.toLowerCase().includes(q))
    : list;

  $("trayList").innerHTML = filtered.length
    ? filtered
        .map((t) => {
          const drawing = t.status === "drawing" || t.status === "queued";
          const failed = t.status === "failed";
          const isLive = appState?.onAir?.cardId === t.id;
          const pct = drawing ? Math.min(92, Math.round(((Date.now() - (t.createdAt || Date.now())) / 10000) * 100)) : 100;
          return `
            <div class="tray-item">
              <div class="row">
                ${t.svgPath ? `<img class="tray-thumb" src="${escapeAttr(t.svgPath)}" alt="" />` : ""}
                <strong style="font-size:13px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.title)}</strong>
                <span class="pill ${failed ? "failed" : t.status === "ready" || !t.status ? "approved" : "drawing"}">${escapeHtml(t.source === "library" ? "saved" : t.status || "saved")}</span>
                <button class="btn btn-sm tray-del" data-id="${t.id}" title="Dismiss" style="padding:2px 6px">×</button>
              </div>
              ${t.question && t.source === "voice" ? `<div style="font-size:11px;color:var(--muted)">🎙️ “${escapeHtml(t.question)}”</div>` : ""}
              ${failed ? `<div style="font-size:11px;color:var(--red)">${escapeHtml(t.error || "Draw failed")}</div>` : ""}
              ${drawing ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
              ${
                (t.status === "ready" || !t.status) && t.svgPath
                  ? `<div class="row">
                      <button class="btn btn-sm ${isLive ? "btn-red" : "btn-primary"} tray-show" data-id="${t.id}">${isLive ? "Hide" : "Show on Air"}</button>
                      <span class="mono" style="font-size:11px;color:var(--muted)">${t.drawMs ? (t.drawMs / 1000).toFixed(1) + "s" : "ready"}</span>
                    </div>`
                  : ""
              }
            </div>`;
        })
        .join("")
    : `<p class="sub" style="font-size:12px;margin-top:8px">${queueTab === "recent" ? "Ask, speak, or snap above — live cards appear here." : "No saved overlays match your filter."}</p>`;

  $("trayList").querySelectorAll(".tray-show").forEach((b) => {
    const item = filtered.find((t) => t.id === b.dataset.id);
    b.onclick = () => {
      b.blur();
      if (appState?.onAir?.cardId === item.id) {
        lastAirTarget = { cardId: item.id, svgUrl: item.svgPath, title: item.title, caption: item.question || "", lotId: appState?.currentLotId || null };
        api("/api/air", { cardId: null });
      } else {
        lastAirTarget = { cardId: item.id, svgUrl: item.svgPath, title: item.title, caption: item.question || "", lotId: appState?.currentLotId || null };
        api("/api/air", { cardId: item.id, svgUrl: item.svgPath, title: item.title, highlight: null, caption: item.question || "" });
      }
    };
  });
  $("trayList").querySelectorAll(".tray-del").forEach((b) => {
    b.onclick = () => api(`/api/overlays/${b.dataset.id}`, null, "DELETE");
  });
}

let lastAirTarget = null;
// Which Run-of-Show product was selected when the current on-air card went up
let airedOnLotId = null;
let lastSeenAirCardId = null;

/** Remembers the selected product at the moment a new card goes on air (called on every SSE update). */
function trackAirContext(st) {
  const id = st?.onAir?.cardId || null;
  if (id && id !== lastSeenAirCardId) airedOnLotId = st.currentLotId || null;
  lastSeenAirCardId = id;
}

// One-hand German QWERTZ-friendly hotkeys on Live view
window.addEventListener("keydown", (e) => {
  const el = document.activeElement;
  const isTextTyping =
    el && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el.tagName === "INPUT" && !["range", "checkbox", "button"].includes(el.type)));
  if (isTextTyping) return;
  if (!$("view-live").classList.contains("active")) return;
  const { product, card, facts } = getCurrentProductAndCard();

  if (e.key === "Escape") {
    e.preventDefault();
    return api("/api/air", { cardId: null });
  }
  if (e.key === "ArrowRight") {
    e.preventDefault();
    lastAirTarget = null;
    return api("/api/next");
  }
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    lastAirTarget = null;
    return api("/api/prev");
  }
  if (e.code === "Space") {
    e.preventDefault();
    e.stopPropagation();
    if (el && el.tagName === "BUTTON") el.blur();
    const onAir = appState?.onAir;
    const lotId = appState?.currentLotId || null;
    const lotCard = card?.approved && card.svgPath ? card : null;
    const showLotCard = () => api("/api/air", { cardId: lotCard.id, svgUrl: lotCard.svgPath, title: product.title, highlight: null, caption: "" });
    if (onAir?.cardId) {
      // Seller picked another product while a card is on air → switch straight to it
      if (lotCard && lotCard.id !== onAir.cardId && lotId !== airedOnLotId) return showLotCard();
      lastAirTarget = { cardId: onAir.cardId, svgUrl: onAir.svgUrl, title: onAir.title, caption: onAir.caption || "", lotId };
      if (onAir.highlight) {
        return api("/api/air", { cardId: onAir.cardId, svgUrl: onAir.svgUrl, title: onAir.title, highlight: null, caption: "" });
      }
      return api("/api/air", { cardId: null });
    }
    // Re-show the card that was just hidden, unless the seller has since picked another product
    if (lastAirTarget?.cardId && lastAirTarget.svgUrl && (lastAirTarget.lotId === lotId || !lotCard)) {
      return api("/api/air", { cardId: lastAirTarget.cardId, svgUrl: lastAirTarget.svgUrl, title: lastAirTarget.title, highlight: null, caption: "" });
    }
    if (lotCard) return showLotCard();
  }
  if (["1", "2", "3", "4"].includes(e.key)) {
    const onAir = appState?.onAir;
    const isOtherOnAir = Boolean(onAir && (!card || onAir.cardId !== card.id));
    const hkLabels = onAir?.visibleLabels?.length ? onAir.visibleLabels : onAir?.labels || [];
    if (isOtherOnAir && hkLabels.length) {
      const lbl = hkLabels[Number(e.key) - 1];
      if (lbl) {
        e.preventDefault();
        return api("/api/air", {
          cardId: onAir.cardId,
          svgUrl: onAir.svgUrl,
          title: onAir.title,
          highlight: onAir.highlight === lbl ? null : lbl,
          caption: onAir.highlight === lbl ? "" : lbl,
        });
      }
    }
    if (card?.approved && card.svgPath) {
      const fact = facts[Number(e.key) - 1];
      if (fact) {
        e.preventDefault();
        return api("/api/air", {
          cardId: card.id,
          svgUrl: card.svgPath,
          title: product.title,
          highlight: card.factLabelMap?.[fact.key] || null,
          caption: `${fact.title} — ${fact.why}`,
        });
      }
    }
  }
});

function shrinkImageFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = reject;
    img.src = url;
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

async function renderAll() {
  renderShowSwitchers();
  renderHome();
  renderProductList("productList");
  await renderProductDetail();
  renderLibrary();
  await renderLive();
}

let lanRemoteUrl = "";
let remoteKey = "";

function updateRemoteQr(rawTunnel) {
  const cleaned = String(rawTunnel || "").trim().replace(/\/+$/, "");
  let targetUrl = lanRemoteUrl;
  if (/^https?:\/\//i.test(cleaned)) {
    targetUrl = cleaned.endsWith("/remote") ? cleaned : `${cleaned}/remote`;
    if (remoteKey) targetUrl += `?k=${encodeURIComponent(remoteKey)}`;
  }
  if (!targetUrl) return;
  $("remoteLink").href = targetUrl;
  $("remoteUrlText").textContent = targetUrl;
  $("qrImg").src = `/api/remote-qr.svg?url=${encodeURIComponent(targetUrl)}`;
  $("qrWrap").hidden = false;
}

const savedTunnel = localStorage.getItem("cohost.tunnelUrl") || "";
$("tunnelUrlInput").value = savedTunnel;
$("tunnelUrlInput").oninput = () => {
  const val = $("tunnelUrlInput").value.trim();
  localStorage.setItem("cohost.tunnelUrl", val);
  updateRemoteQr(val);
};

fetch("/api/health")
  .then((r) => r.json())
  .then((h) => {
    $("dotF13").className = `dot ${h.keys?.espresso ? "ok" : "err"}`;
    $("dotGemini").className = `dot ${h.keys?.gemini ? "ok" : "err"}`;
    $("dotTavily").className = `dot ${h.keys?.tavily ? "ok" : "err"}`;
    $("dotGradium").className = `dot ${h.keys?.gradium ? "ok" : ""}`;
    $("dotClickHouse").className = `dot ${h.keys?.clickhouse ? "ok" : ""}`;
    if (h.overlayUrl) obsUrl = h.overlayUrl;
    if (h.remoteKey) remoteKey = h.remoteKey;
    if (h.remoteUrl) {
      lanRemoteUrl = h.remoteUrl;
      updateRemoteQr($("tunnelUrlInput").value);
    }
  })
  .catch(() => {});
loadAnalytics();

function connectSse() {
  const es = new EventSource("/api/events");
  es.onmessage = (e) => {
    appState = JSON.parse(e.data);
    trackAirContext(appState);
    renderAll();
  };
  es.onerror = () => {
    es.close();
    setTimeout(connectSse, 1500);
  };
}
connectSse();
