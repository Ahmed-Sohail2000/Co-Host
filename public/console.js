import { renderSvgInto, highlightLabel } from "/svg-stage.js";

const DEMO_CSV = [
  "Title,Description,Condition,Notes",
  "2023 Germany 2 Euro Elbphilharmonie Hamburg J,Commemorative bi-metallic 2 Euro coin from the Bundesländer II series,UNC,Mint mark J (Hamburg)",
  "2007 Germany 2 Euro Treaty of Rome A,50th Anniversary Treaty of Rome commemorative 2 Euro coin,XF,Mint mark A (Berlin)",
  "1972 Germany 10 Deutsche Mark Munich Olympics D,625 sterling silver commemorative coin for the 1972 Olympic Games,UNC,Mint mark D (Munich) 62.5% silver",
  "2024 Germany 2 Euro Mecklenburg-Vorpommern Königsstuhl F,Chalk cliffs of Rügen commemorative 2 Euro coin,UNC,Mint mark F (Stuttgart)",
  "1990 Germany 5 Deutsche Mark Silver Commemorative G,German unification era coin struck in Karlsruhe,AU,Mint mark G (Karlsruhe)",
].join("\n");

let appState = null;
let selectedPreviewHighlight = null;

const $ = (id) => document.getElementById(id);

async function api(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Navigation
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    btn.classList.add("active");
    $(`view-${btn.dataset.view}`).classList.add("active");
  };
});

// Import & Demo buttons
$("btnToggleImport").onclick = () => { $("importBox").hidden = !$("importBox").hidden; };
$("btnDoImport").onclick = async () => {
  const text = $("importText").value.trim();
  if (!text) return;
  await api("/api/shows/import", { name: $("importShowName").value, text });
  $("importBox").hidden = true;
};

async function loadDemoLots() {
  await api("/api/shows/import", { name: "German Coins Live Show", text: DEMO_CSV });
  document.querySelector('[data-view="lots"]').click();
}
$("btnLoadDemo").onclick = loadDemoLots;
$("btnDemoLots").onclick = loadDemoLots;

// Ask Co-host forms
async function submitAsk(inputEl) {
  const question = inputEl.value.trim();
  if (!question) return;
  inputEl.value = "";
  document.querySelector('[data-view="live"]').click();
  await api("/api/ask", { question });
}
$("homeAskForm").onsubmit = (e) => { e.preventDefault(); submitAsk($("homeAskInput")); };
$("liveAskForm").onsubmit = (e) => { e.preventDefault(); submitAsk($("liveAskInput")); };
$("btnHideTop").onclick = () => api("/api/air", { cardId: null });
$("btnNextTop").onclick = () => api("/api/next");

function getCurrentLotAndCard() {
  const show = appState?.show;
  if (!show?.lots?.length) return { lot: null, card: null, facts: [] };
  const lot = show.lots.find((l) => l.id === appState.currentLotId) || show.lots[0];
  const cardId = show.cardByLot?.[lot.id];
  const card = cardId ? show.cards?.[cardId] : null;
  const facts = show.factsByLot?.[lot.id] || [];
  return { lot, card, facts };
}

function statusPill(card) {
  if (!card) return `<span class="pill">unprepped</span>`;
  if (card.status === "drawing" || card.status === "queued") return `<span class="pill drawing">${card.status}</span>`;
  if (card.status === "failed") return `<span class="pill failed">failed</span>`;
  if (card.approved) return `<span class="pill approved">approved</span>`;
  return `<span class="pill">to review</span>`;
}

function renderHome() {
  const show = appState?.show;
  const lots = show?.lots || [];
  const cards = Object.values(show?.cards || {});
  const approved = cards.filter((c) => c.approved).length;
  const times = [...cards, ...(appState?.library || [])].map((c) => c.drawMs).filter(Boolean);
  const avg = times.length ? `${(times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1)}s` : "—";

  $("statApproved").textContent = `${approved} / ${lots.length}`;
  $("statLibrary").textContent = String((appState?.library || []).length);
  $("statAvgMs").textContent = avg;
  $("navLotCount").textContent = String(lots.length);
  $("navLiveBadge").hidden = !appState?.onAir;
}

function renderLotList(containerId) {
  const el = $(containerId);
  const show = appState?.show;
  if (!show?.lots?.length) {
    el.innerHTML = `<p class="sub" style="font-size:13px">No lots loaded yet.</p>`;
    return;
  }
  el.innerHTML = show.lots
    .map((lot, idx) => {
      const card = show.cards?.[show.cardByLot?.[lot.id]];
      const active = lot.id === appState.currentLotId ? "active" : "";
      return `
        <button class="lot-item ${active}" data-lot-id="${lot.id}">
          <div class="lot-title">${idx + 1}. ${escapeHtml(lot.title)}</div>
          <div class="lot-meta">
            <span>${escapeHtml(lot.condition || lot.notes || "Coin")}</span>
            ${statusPill(card)}
          </div>
        </button>`;
    })
    .join("");
  el.querySelectorAll(".lot-item").forEach((b) => {
    b.onclick = () => {
      selectedPreviewHighlight = null;
      api(`/api/lots/${b.dataset.lotId}/select`);
    };
  });
}

async function renderLotDetail() {
  const box = $("lotDetail");
  const { lot, card, facts } = getCurrentLotAndCard();
  $("lotProgress").textContent = `${appState?.show?.lots?.length || 0} lots`;

  if (!lot) {
    box.innerHTML = `<p class="sub">Import or load lots on the left to start prepping cards.</p>`;
    return;
  }

  const labelOptions = card?.labels || [];
  const factsHtml = facts.length
    ? facts
        .map((f) => {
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
                <span class="keycap">${escapeHtml(f.key)}</span>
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

  box.innerHTML = `
    <div class="row">
      <div>
        <h2 style="margin:0">${escapeHtml(lot.title)}</h2>
        <div class="sub" style="margin:3px 0 0">${escapeHtml(lot.description || lot.notes || "")}</div>
      </div>
      <div class="spacer"></div>
      <select id="prepLang" style="width:auto;padding:6px 10px">
        <option value="en" ${card?.language === "de" ? "" : "selected"}>EN labels</option>
        <option value="de" ${card?.language === "de" ? "selected" : ""}>DE labels</option>
      </select>
      <label class="btn btn-sm" style="cursor:pointer">
        ${lot.imageDataUri ? "📷 Photo attached" : "📷 Attach Coin Photo"}
        <input id="lotPhotoInput" type="file" accept="image/*" hidden />
      </label>
      <button id="btnPrepareLot" class="btn btn-primary">${card ? "Re-research &amp; Draw" : "Research &amp; Draw Card"}</button>
    </div>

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
                  <button id="btnRedraw" class="btn btn-sm">Redraw</button>
                  <div class="spacer"></div>
                  <button id="btnApprove" class="btn btn-green" ${card.status !== "ready" ? "disabled" : ""}>${card.approved ? "✓ Approved" : "Approve Card"}</button>
                  <button id="btnApproveLib" class="btn btn-sm" ${card.status !== "ready" ? "disabled" : ""}>Approve + Library</button>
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
    if (selectedPreviewHighlight) highlightLabel(svgBox, selectedPreviewHighlight);
  }

  $("btnPrepareLot").onclick = async () => {
    $("btnPrepareLot").disabled = true;
    $("btnPrepareLot").textContent = "Researching…";
    try {
      await api(`/api/lots/${lot.id}/prepare`, { language: $("prepLang").value });
    } catch (err) {
      alert(err.message);
    }
  };

  $("lotPhotoInput").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUri = await shrinkImageFile(file);
    await api(`/api/lots/${lot.id}/image`, { image: dataUri });
  };

  box.querySelectorAll(".chip, .test-hl").forEach((el) => {
    el.onclick = () => {
      selectedPreviewHighlight = selectedPreviewHighlight === el.dataset.label ? null : el.dataset.label;
      highlightLabel($("detailSvgBox"), selectedPreviewHighlight);
      box.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.label === selectedPreviewHighlight));
    };
  });

  box.querySelectorAll(".map-select").forEach((sel) => {
    sel.onchange = () => api(`/api/cards/${card.id}/map-label`, { key: sel.dataset.key, label: sel.value || null });
  });

  if (card) {
    $("btnRedraw").onclick = () => api(`/api/cards/${card.id}/redraw`, { request: $("editReq").value, language: $("prepLang").value });
    $("btnApprove").onclick = () => api(`/api/cards/${card.id}/approve`, { saveToLibrary: false });
    $("btnApproveLib").onclick = () => api(`/api/cards/${card.id}/approve`, { saveToLibrary: true });
  }
}

async function renderLive() {
  renderLotList("liveRunList");
  const { lot, card, facts } = getCurrentLotAndCard();
  const onAir = appState?.onAir;

  $("liveAirStatus").textContent = onAir ? `ON AIR · ${onAir.title}` : "OFF AIR";
  $("liveAirStatus").className = onAir ? "pill live" : "pill";

  const stage = $("liveStage");
  if (onAir?.svgUrl) {
    await renderSvgInto(stage, onAir.svgUrl);
    requestAnimationFrame(() => highlightLabel(stage, onAir.highlight || null));
    $("liveCaptionPreview").textContent = onAir.caption || (onAir.highlight ? `Highlighting: ${onAir.highlight}` : "");
  } else {
    stage.innerHTML = `<span style="color:var(--muted)">Overlay hidden — press [1] to put the active card on stream</span>`;
    $("liveCaptionPreview").textContent = "";
  }

  // Dynamic hotkey buttons for active lot
  const hkBox = $("liveHotkeys");
  if (card && card.approved && card.svgPath) {
    const factBtns = facts
      .map((f) => {
        const label = card.factLabelMap?.[f.key];
        return `<button class="btn btn-yellow live-hk" data-key="${f.key}" data-label="${escapeAttr(label || "")}" data-caption="${escapeAttr(f.title + " — " + f.why)}"><span class="keycap">${f.key}</span> ${escapeHtml(f.title.slice(0, 26))}</button>`;
      })
      .join("");
    hkBox.innerHTML = `
      <button id="btnAirShow" class="btn btn-primary"><span class="keycap">1</span> Show Card</button>
      ${factBtns}
    `;
    $("btnAirShow").onclick = () => api("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: lot.title, highlight: null, caption: "" });
    hkBox.querySelectorAll(".live-hk").forEach((b) => {
      b.onclick = () =>
        api("/api/air", {
          cardId: card.id,
          svgUrl: card.svgPath,
          title: lot.title,
          highlight: b.dataset.label || null,
          caption: b.dataset.caption,
        });
    });
  } else {
    hkBox.innerHTML = `<span class="sub" style="margin:0">Approve this lot's card in <b>Lots &amp; cards</b> to unlock live hotkeys.</span>`;
  }

  // Ready tray
  const tray = appState?.tray || [];
  $("trayList").innerHTML = tray.length
    ? tray
        .map((t) => {
          const drawing = t.status === "drawing" || t.status === "queued";
          const pct = drawing ? Math.min(92, Math.round(((Date.now() - (t.createdAt || Date.now())) / 12000) * 100)) : 100;
          return `
            <div class="tray-item">
              <div class="row">
                <strong style="font-size:13px">${escapeHtml(t.title)}</strong>
                <div class="spacer"></div>
                <span class="pill ${t.status === "ready" ? "approved" : "drawing"}">${t.source === "library" ? "instant" : t.status}</span>
              </div>
              ${drawing ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
              ${
                t.status === "ready" && t.svgPath
                  ? `<div class="row">
                      <button class="btn btn-sm btn-primary tray-show" data-id="${t.id}">Show on Air</button>
                      <span class="mono" style="font-size:11px;color:var(--muted)">${t.drawMs ? (t.drawMs / 1000).toFixed(1) + "s" : "cached"}</span>
                    </div>`
                  : ""
              }
            </div>`;
        })
        .join("")
    : `<p class="sub" style="font-size:12px">Type a live request above — library hits appear instantly, new F13 draws land here.</p>`;

  $("trayList").querySelectorAll(".tray-show").forEach((b) => {
    const item = tray.find((t) => t.id === b.dataset.id);
    b.onclick = () => api("/api/air", { cardId: item.id, svgUrl: item.svgPath, title: item.title, highlight: null, caption: item.question || "" });
  });

  // Instant library quick buttons
  const lib = appState?.library || [];
  $("libraryQuickList").innerHTML = lib
    .map((c) => `<button class="chip lib-show" data-id="${c.id}">${escapeHtml(c.title)}</button>`)
    .join("");
  $("libraryQuickList").querySelectorAll(".lib-show").forEach((b) => {
    const item = lib.find((c) => c.id === b.dataset.id);
    b.onclick = () => api("/api/air", { cardId: item.id, svgUrl: item.svgPath, title: item.title, highlight: null, caption: "" });
  });
}

// Keyboard hotkeys on Live view
window.addEventListener("keydown", (e) => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  if (!$("view-live").classList.contains("active")) return;
  const k = e.key.toUpperCase();
  const { lot, card, facts } = getCurrentLotAndCard();
  if (k === "0") return api("/api/air", { cardId: null });
  if (k === "N") return api("/api/next");
  if (k === "1" && card?.approved && card.svgPath) {
    return api("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: lot.title, highlight: null, caption: "" });
  }
  const fact = facts.find((f) => f.key === k);
  if (fact && card?.approved && card.svgPath) {
    return api("/api/air", {
      cardId: card.id,
      svgUrl: card.svgPath,
      title: lot.title,
      highlight: card.factLabelMap?.[fact.key] || null,
      caption: `${fact.title} — ${fact.why}`,
    });
  }
});

// Image shrinker for F13 image input (max 1024px)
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
  renderHome();
  renderLotList("lotList");
  await renderLotDetail();
  await renderLive();
}

// Health check
fetch("/api/health")
  .then((r) => r.json())
  .then((h) => {
    $("dotF13").className = `dot ${h.keys?.espresso ? "ok" : "err"}`;
    $("dotGemini").className = `dot ${h.keys?.gemini ? "ok" : "err"}`;
    $("dotTavily").className = `dot ${h.keys?.tavily ? "ok" : "err"}`;
    if (h.remoteUrl) {
      $("remoteLink").href = h.remoteUrl;
      $("remoteUrlText").textContent = h.remoteUrl;
    }
  })
  .catch(() => {});

// SSE live sync
function connectSse() {
  const es = new EventSource("/api/events");
  es.onmessage = (e) => {
    appState = JSON.parse(e.data);
    renderAll();
  };
  es.onerror = () => {
    es.close();
    setTimeout(connectSse, 1500);
  };
}
connectSse();
