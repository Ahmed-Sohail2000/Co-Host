let state = null;
let errTimer = null;
let voiceRec = null;
let activeTab = "show";
const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function showError(msg) {
  const el = $("errBanner");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(errTimer);
  errTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

const REMOTE_KEY = (() => {
  const fromUrl = new URLSearchParams(location.search).get("k");
  if (fromUrl) {
    sessionStorage.setItem("cohost.remoteKey", fromUrl);
    history.replaceState(null, "", location.pathname);
  }
  return sessionStorage.getItem("cohost.remoteKey") || "";
})();

async function req(url, body, method = "POST") {
  try {
    const opts = { method, headers: { "Content-Type": "application/json", "x-cohost-key": REMOTE_KEY } };
    if (method !== "DELETE") opts.body = JSON.stringify(body ?? {});
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  } catch (err) {
    showError(err.message || "Connection error");
    return null;
  }
}

function switchTab(which) {
  activeTab = which;
  $("tabShow").classList.toggle("active", which === "show");
  $("tabAsk").classList.toggle("active", which === "ask");
  $("tabLib").classList.toggle("active", which === "lib");
  $("paneShow").classList.toggle("active", which === "show");
  $("paneAsk").classList.toggle("active", which === "ask");
  $("paneLib").classList.toggle("active", which === "lib");
  $("navDockRow").style.display = which === "show" ? "grid" : "none";
}
$("tabShow").onclick = () => switchTab("show");
$("tabAsk").onclick = () => switchTab("ask");
$("tabLib").onclick = () => switchTab("lib");

function getActive() {
  const show = state?.show;
  if (!show?.lots?.length) return { product: null, card: null, facts: [] };
  const product = show.lots.find((l) => l.id === state.currentLotId) || show.lots[0];
  const card = show.cards?.[show.cardByLot?.[product.id]] || null;
  const facts = show.factsByLot?.[product.id] || [];
  return { product, card, facts };
}

function renderCardRows(containerEl, items, query) {
  const q = (query || "").trim().toLowerCase();
  const list = q ? items.filter((t) => `${t.title || ""} ${t.question || ""}`.toLowerCase().includes(q)) : items;
  const onAir = state?.onAir;

  containerEl.innerHTML = list.length
    ? list
        .map((t) => {
          const isLive = onAir?.cardId === t.id;
          const ready = !t.status || t.status === "ready";
          const thumb = t.svgPath ? `<img class="tray-thumb" src="${escapeHtml(t.svgPath)}" alt="" />` : "";
          return `
            <div class="card-row ${isLive ? "live" : ""}">
              ${thumb}
              <span class="tray-title">${escapeHtml(t.title)}</span>
              <button class="mini-btn ${isLive ? "hide" : ""} r-toggle" data-id="${escapeHtml(t.id)}" ${ready ? "" : "disabled"}>${isLive ? "Hide" : ready ? "Show" : escapeHtml(t.status)}</button>
              <button class="mini-btn del r-del" data-id="${escapeHtml(t.id)}" title="Delete">×</button>
            </div>`;
        })
        .join("")
    : `<div class="sub-status" style="text-align:center;padding:12px">No items match.</div>`;

  containerEl.querySelectorAll(".r-toggle").forEach((b) => {
    const item = list.find((x) => x.id === b.dataset.id);
    b.onclick = () => {
      if (onAir?.cardId === item.id) req("/api/air", { cardId: null });
      else req("/api/air", { cardId: item.id, svgUrl: item.svgPath, title: item.title, highlight: null, caption: item.question || "" });
    };
  });
  containerEl.querySelectorAll(".r-del").forEach((b) => {
    b.onclick = () => req(`/api/overlays/${b.dataset.id}`, null, "DELETE");
  });
}

function render() {
  const { product, card, facts } = getActive();
  const onAir = state?.onAir;

  const zoomOn = state?.overlayConfig?.zoom !== false;
  $("btnZoomToggle").textContent = zoomOn ? "🔍 3× ON" : "🔍 3× OFF";
  $("btnZoomToggle").style.background = zoomOn ? "#FFD23F" : "#E9E7DF";
  $("btnZoomToggle").onclick = () => req("/api/overlay/config", { zoom: !zoomOn });

  const isOtherOnAir = Boolean(onAir && (!card || onAir.cardId !== card.id));
  $("airPill").textContent = onAir ? "ON AIR" : "OFF AIR";
  $("airPill").className = onAir ? "pill live" : "pill";
  $("productTitle").textContent = isOtherOnAir
    ? `${onAir.title} (Library / Live)`
    : product
      ? product.title
      : "No show loaded on console";

  // Condition pills on active product card
  const spec = onAir?.spec || product?.spec;
  const pills = [];
  if (spec?.state) pills.push(`<span class="spec-pill">${escapeHtml(spec.state)}</span>`);
  if (spec?.grade) pills.push(`<span class="spec-pill">${escapeHtml(spec.grade)}</span>`);
  if (spec?.packaging) pills.push(`<span class="spec-pill">${escapeHtml(spec.packaging)}</span>`);
  for (const f of spec?.flaws || []) {
    pills.push(`<span class="spec-pill ${/clean/i.test(f) ? "" : "flaw"}">${escapeHtml(f)}</span>`);
  }
  $("specPills").innerHTML = pills.join("");

  $("airDetail").textContent = onAir
    ? `OBS: ${onAir.title}${onAir.highlight ? " · Zoomed: " + onAir.highlight : ""}`
    : card?.approved
      ? "Ready — tap Show Product"
      : "Approve card on console first";

  // Unified bottom dock: switches to "Zoom Out" whenever a highlight is zoomed in!
  const canShow = Boolean(card?.approved && card?.svgPath);
  const primaryBtn = $("btnPrimaryDock");
  if (onAir?.highlight) {
    primaryBtn.disabled = false;
    primaryBtn.textContent = "🔍 Zoom Out";
    primaryBtn.onclick = () =>
      req("/api/air", { cardId: onAir.cardId, svgUrl: onAir.svgUrl, title: onAir.title, highlight: null, caption: "" });
  } else {
    primaryBtn.disabled = !canShow;
    primaryBtn.textContent = "Show Product";
    primaryBtn.onclick = () =>
      req("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: product.title, highlight: null, caption: "" });
  }

  $("btnHide").onclick = () => req("/api/air", { cardId: null });
  $("btnPrev").onclick = () => req("/api/prev");
  $("btnNext").onclick = () => req("/api/next");

  // 1-4 Highlight buttons: if OBS is showing a Library/Ask card, bind 1-4 to THAT card's labels!
  const factsBox = $("factsBox");
  factsBox.innerHTML = "";

  if (isOtherOnAir && onAir?.labels?.length) {
    onAir.labels.slice(0, 4).forEach((lbl, idx) => {
      const isZoomed = onAir.highlight === lbl;
      const btn = document.createElement("button");
      btn.className = "btn btn-yellow";
      if (isZoomed) btn.style.outline = "3px solid #6C55F5";
      btn.innerHTML = `<span class="keycap">${idx + 1}</span><span>${escapeHtml(lbl)}${isZoomed ? " (tap to zoom out)" : ""}</span>`;
      btn.onclick = () =>
        req("/api/air", {
          cardId: onAir.cardId,
          svgUrl: onAir.svgUrl,
          title: onAir.title,
          highlight: isZoomed ? null : lbl,
          caption: isZoomed ? "" : lbl,
        });
      factsBox.appendChild(btn);
    });
  } else if (canShow && facts.length) {
    facts.slice(0, 4).forEach((f, idx) => {
      const label = card.factLabelMap?.[f.key] || null;
      const isZoomed = Boolean(onAir?.cardId === card.id && onAir?.highlight && onAir.highlight === label);
      const btn = document.createElement("button");
      btn.className = "btn btn-yellow";
      if (isZoomed) btn.style.outline = "3px solid #6C55F5";
      const displayTitle = label ? `${label} · ${f.title}` : f.title;
      btn.innerHTML = `<span class="keycap">${idx + 1}</span><span>${escapeHtml(displayTitle)}${isZoomed ? " (zoom out)" : ""}</span>`;
      btn.onclick = () =>
        req("/api/air", {
          cardId: card.id,
          svgUrl: card.svgPath,
          title: product.title,
          highlight: isZoomed ? null : label,
          caption: isZoomed ? "" : `${f.title} — ${f.why}`,
        });
      factsBox.appendChild(btn);
    });
  }

  // Collapsible Spec & Flaws + Red Spot Marker inside Show tab
  const liveSpec = onAir?.spec || product?.spec || { state: "", grade: "", packaging: "", flaws: [] };
  const STATES = ["New", "Refurbished", "Used"];
  const GRADES = ["Mint / Sealed", "Like New", "Excellent", "Good", "Fair"];
  const PACKS = ["Original Box", "Graded Slab", "No Box"];
  const FLAWS = ["Clean ✓", "Light Scratches", "Dent / Ding", "Spots / Patina", "Box Wear"];
  const liveLabels = onAir?.labels || [];
  const activeFlaws = onAir?.flawParts || [];

  const specBox = $("remoteSpecBox");
  const rBlend = state?.overlayConfig?.photoBlend ?? 0;
  const rHasPhoto = Boolean(onAir?.photoUrl);
  specBox.innerHTML = `
    <div class="spec-group">
      <div class="lot-label">Vector FX (OBS Live)</div>
      <button type="button" id="rBtnAssemble" class="s-chip active" style="padding:8px;width:100%">🧲 Iron Man Assemble</button>
      <label style="font-size:11px;display:flex;align-items:center;gap:8px;opacity:${rHasPhoto ? 1 : 0.45}">🎨 Vector ↔ 📷 Photo <input id="rRngPhoto" type="range" min="0" max="100" value="${rBlend}" ${rHasPhoto ? "" : "disabled"} style="flex:1" /></label>
    </div>
    <div class="spec-group"><div class="lot-label">State</div><div class="spec-chips">${STATES.map((v) => `<button type="button" class="s-chip r-spec ${liveSpec.state === v ? "active" : ""}" data-field="state" data-val="${v}">${v}</button>`).join("")}</div></div>
    <div class="spec-group"><div class="lot-label">Grade</div><div class="spec-chips">${GRADES.map((v) => `<button type="button" class="s-chip r-spec ${liveSpec.grade === v ? "active" : ""}" data-field="grade" data-val="${v}">${v}</button>`).join("")}</div></div>
    <div class="spec-group"><div class="lot-label">Packaging</div><div class="spec-chips">${PACKS.map((v) => `<button type="button" class="s-chip r-spec ${liveSpec.packaging === v ? "active" : ""}" data-field="packaging" data-val="${v}">${v}</button>`).join("")}</div></div>
    <div class="spec-group"><div class="lot-label">Flaws</div><div class="spec-chips">${FLAWS.map((v) => `<button type="button" class="s-chip r-spec ${/clean/i.test(v) ? "clean" : "flaw"} ${(liveSpec.flaws || []).includes(v) ? "active" : ""}" data-field="flaws" data-val="${v}">${v}</button>`).join("")}</div></div>
    ${
      onAir && liveLabels.length
        ? `<div class="spec-group"><div class="lot-label">🔴 Mark Red Flaw Spot on Vector</div><div class="spec-chips">${liveLabels.map((l) => `<button type="button" class="s-chip flaw r-flawpart ${activeFlaws.includes(l) ? "active" : ""}" data-label="${escapeHtml(l)}">${activeFlaws.includes(l) ? "⚠ " : ""}${escapeHtml(l)}</button>`).join("")}</div></div>`
        : ""
    }
  `;
  if ($("rBtnAssemble")) $("rBtnAssemble").onclick = () => req("/api/overlay/config", { triggerAssemble: true });
  if ($("rRngPhoto")) $("rRngPhoto").onchange = () => req("/api/overlay/config", { photoBlend: Number($("rRngPhoto").value) });

  specBox.querySelectorAll(".r-spec").forEach((el) => {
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
      req("/api/air/spec", next);
    };
  });
  specBox.querySelectorAll(".r-flawpart").forEach((el) => {
    el.onclick = () => {
      const lbl = el.dataset.label;
      const next = activeFlaws.includes(lbl) ? activeFlaws.filter((x) => x !== lbl) : [...activeFlaws, lbl];
      req("/api/air/flaw-parts", { flawParts: next });
    };
  });

  // Clean top product dropdown switcher (no misplaced search bar in middle of Show tab)
  const lots = state?.show?.lots || [];
  const sel = $("remoteProductSelect");
  if (sel && document.activeElement !== sel) {
    sel.innerHTML = lots
      .map((l, idx) => `<option value="${l.id}" ${l.id === product?.id ? "selected" : ""}>${idx + 1}. ${escapeHtml(l.title.slice(0, 30))}</option>`)
      .join("");
    sel.onchange = () => { if (sel.value) req(`/api/lots/${sel.value}/select`); };
  }

  // Tab 2 (Ask Co-host recent) & Tab 3 (Full Library)
  renderCardRows($("trayBox"), state?.tray || [], $("askSearch")?.value);
  renderCardRows($("libBox"), (state?.allOverlays || []).filter((c) => c.approved !== false), $("libSearch")?.value);
}

$("askSearch").oninput = render;
$("libSearch").oninput = render;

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
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

$("btnVoice").onclick = async () => {
  if (voiceRec) {
    const rec = voiceRec;
    voiceRec = null;
    $("btnVoice").textContent = "🎙️ Voice";
    $("btnVoice").classList.remove("btn-red");
    $("btnVoice").classList.add("btn-yellow");
    rec.processor.disconnect();
    rec.source.disconnect();
    rec.stream.getTracks().forEach((t) => t.stop());
    const rate = rec.ctx.sampleRate;
    await rec.ctx.close();
    const pcmBase64 = downsampleTo24kPcm(rec.chunks, rate);
    await req("/api/voice/cue", { pcmBase64 });
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showError("iOS/Chrome blocks live mic on plain http:// LAN IPs — open /remote via an HTTPS tunnel (cloudflared/ngrok) for phone Voice.");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    processor.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(processor);
    processor.connect(ctx.destination);
    voiceRec = { stream, ctx, source, processor, chunks };
    $("btnVoice").textContent = "⏹ Stop & Draw";
    $("btnVoice").classList.remove("btn-yellow");
    $("btnVoice").classList.add("btn-red");
  } catch {
    showError("Mic permission denied (requires HTTPS on phone).");
  }
};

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
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = reject;
    img.src = url;
  });
}

$("snapInput").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const dataUri = await shrinkImageFile(file);
    await req("/api/ask-photo", { image: dataUri });
  } catch (err) {
    showError(err.message || "Could not process photo");
  }
  e.target.value = "";
};

$("askForm").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("askInput").value.trim();
  if (!q) return;
  $("askInput").value = "";
  await req("/api/ask", { question: q });
};

async function loadStateNow() {
  try {
    const r = await fetch("/api/state", { cache: "no-store" });
    if (r.ok) {
      state = await r.json();
      render();
    }
  } catch {}
}

function connect() {
  loadStateNow();
  const es = new EventSource("/api/events");
  es.onopen = () => {
    $("connBadge").textContent = "● Connected";
    $("connBadge").style.color = "#1E8E5A";
  };
  es.onmessage = (e) => {
    state = JSON.parse(e.data);
    render();
  };
  es.onerror = () => {
    $("connBadge").textContent = "○ Reconnecting…";
    $("connBadge").style.color = "#D9363E";
    es.close();
    setTimeout(connect, 1500);
  };
}
// Refresh state right after any remote POST too (handles proxy-buffered SSE cleanly)
const _origReq = req;
req = async (url, body, method = "POST") => {
  const out = await _origReq(url, body, method);
  if (out) loadStateNow();
  return out;
};
connect();
