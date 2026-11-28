let state = null;
const $ = (id) => document.getElementById(id);

async function post(url, body) {
  await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

function getActive() {
  const show = state?.show;
  if (!show?.lots?.length) return { lot: null, card: null, facts: [] };
  const lot = show.lots.find((l) => l.id === state.currentLotId) || show.lots[0];
  const card = show.cards?.[show.cardByLot?.[lot.id]] || null;
  const facts = show.factsByLot?.[lot.id] || [];
  return { lot, card, facts };
}

function render() {
  const { lot, card, facts } = getActive();
  const onAir = state?.onAir;

  $("airPill").textContent = onAir ? "ON AIR" : "OFF AIR";
  $("airPill").className = onAir ? "pill live" : "pill";
  $("lotTitle").textContent = lot ? lot.title : "No show loaded on console";

  const canShow = Boolean(card?.approved && card?.svgPath);
  $("btnShow").disabled = !canShow;
  $("btnShow").onclick = () =>
    post("/api/air", { cardId: card.id, svgUrl: card.svgPath, title: lot.title, highlight: null, caption: "" });

  $("btnHide").onclick = () => post("/api/air", { cardId: null });
  $("btnNext").onclick = () => post("/api/next");

  const factsBox = $("factsBox");
  factsBox.innerHTML = "";
  if (canShow && facts.length) {
    for (const f of facts) {
      const btn = document.createElement("button");
      btn.className = "btn btn-yellow";
      const label = card.factLabelMap?.[f.key] || null;
      btn.innerHTML = `<span class="keycap">${f.key}</span><span>${f.title}</span>`;
      btn.onclick = () =>
        post("/api/air", {
          cardId: card.id,
          svgUrl: card.svgPath,
          title: lot.title,
          highlight: label,
          caption: `${f.title} — ${f.why}`,
        });
      factsBox.appendChild(btn);
    }
  }

  const trayBox = $("trayBox");
  trayBox.innerHTML = "";
  for (const t of (state?.tray || []).slice(0, 4)) {
    const btn = document.createElement("button");
    btn.className = "btn tray-btn";
    btn.disabled = t.status !== "ready";
    btn.innerHTML = `<span>${t.title}</span><span class="pill">${t.status === "ready" ? "SHOW" : t.status}</span>`;
    btn.onclick = () =>
      post("/api/air", { cardId: t.id, svgUrl: t.svgPath, title: t.title, highlight: null, caption: t.question || "" });
    trayBox.appendChild(btn);
  }
}

$("askForm").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("askInput").value.trim();
  if (!q) return;
  $("askInput").value = "";
  await post("/api/ask", { question: q });
};

function connect() {
  const es = new EventSource("/api/events");
  es.onmessage = (e) => {
    state = JSON.parse(e.data);
    render();
  };
  es.onerror = () => {
    es.close();
    setTimeout(connect, 1500);
  };
}
connect();
