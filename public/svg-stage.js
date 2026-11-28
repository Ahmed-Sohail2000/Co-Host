// Shared inline SVG renderer & live label highlighter for /overlay and console previews.

const svgCache = new Map();
const SVG_NS = "http://www.w3.org/2000/svg";

function normalize(str) {
  return String(str || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Fetches an SVG from url (with in-memory cache) and renders it inline into container.
 * @param {HTMLElement} container
 * @param {string} svgUrl
 * @returns {Promise<SVGSVGElement|null>}
 */
export async function renderSvgInto(container, svgUrl) {
  if (!svgUrl) {
    container.innerHTML = "";
    delete container.dataset.svgUrl;
    return null;
  }

  let svgEl = container.querySelector("svg");
  if (container.dataset.svgUrl === svgUrl && svgEl) {
    return svgEl;
  }

  let raw = svgCache.get(svgUrl);
  if (!raw) {
    const res = await fetch(svgUrl);
    if (!res.ok) throw new Error(`Failed to load SVG (${res.status})`);
    raw = await res.text();
    svgCache.set(svgUrl, raw);
  }

  container.innerHTML = raw;
  container.dataset.svgUrl = svgUrl;
  svgEl = container.querySelector("svg");
  if (svgEl) {
    svgEl.removeAttribute("width");
    svgEl.removeAttribute("height");
    svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svgEl.style.width = "100%";
    svgEl.style.height = "100%";
    svgEl.style.display = "block";
    // Give breathing room around edge labels so yellow highlight pills never clip
    if (svgEl.viewBox?.baseVal && svgEl.viewBox.baseVal.width > 0) {
      const vb = svgEl.viewBox.baseVal;
      const pad = Math.max(vb.width, vb.height) * 0.04;
      svgEl.setAttribute("viewBox", `${vb.x - pad} ${vb.y - pad} ${vb.width + pad * 2} ${vb.height + pad * 2}`);
    }
  }
  return svgEl;
}

/**
 * Highlights a single <text> label inside an inline SVG using getBBox(),
 * plus its matching F13 leader line & target dot when present.
 * @param {HTMLElement} container
 * @param {string|null} labelText
 * @returns {boolean} Whether a matching label was found.
 */
export function highlightLabel(container, labelText) {
  const svg = container.querySelector("svg");
  if (!svg) return false;

  // Clear previous highlight artifacts
  svg.querySelectorAll(".cohost-hl").forEach((el) => el.remove());
  svg.querySelectorAll(".cohost-hl-text").forEach((el) => el.classList.remove("cohost-hl-text"));
  svg.querySelectorAll(".cohost-dim-text").forEach((el) => el.classList.remove("cohost-dim-text"));

  const target = normalize(labelText);
  if (!target) return false;

  const texts = [...svg.querySelectorAll("text")];
  let matchIdx = texts.findIndex((t) => normalize(t.textContent) === target);
  if (matchIdx === -1) {
    matchIdx = texts.findIndex((t) => normalize(t.textContent).includes(target) || target.includes(normalize(t.textContent)));
  }
  if (matchIdx === -1) return false;

  const textEl = texts[matchIdx];
  texts.forEach((t, i) => {
    if (i !== matchIdx) t.classList.add("cohost-dim-text");
  });
  textEl.classList.add("cohost-hl-text");

  // Draw yellow rounded rect behind the matched <text> via getBBox()
  try {
    const bbox = textEl.getBBox();
    const padX = Math.max(8, bbox.height * 0.35);
    const padY = Math.max(4, bbox.height * 0.22);
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("class", "cohost-hl cohost-hl-pill");
    rect.setAttribute("x", String(bbox.x - padX));
    rect.setAttribute("y", String(bbox.y - padY));
    rect.setAttribute("width", String(bbox.width + padX * 2));
    rect.setAttribute("height", String(bbox.height + padY * 2));
    rect.setAttribute("rx", String(Math.max(6, bbox.height * 0.3)));
    rect.setAttribute("fill", "#FFD23F");
    rect.setAttribute("stroke", "#1D1C18");
    rect.setAttribute("stroke-width", String(Math.max(1.5, bbox.height * 0.08)));
    textEl.parentNode.insertBefore(rect, textEl);
  } catch {
    // getBBox can throw if element is hidden; ignore gracefully
  }

  // Bonus: if F13 emitted parallel leader paths & dots right before the text group, highlight them too
  const parentG = textEl.parentElement;
  if (parentG && parentG.tagName.toLowerCase() === "g") {
    const siblings = [...(parentG.parentElement?.children || [])];
    const gIndex = siblings.indexOf(parentG);
    const dotGroup = gIndex >= 1 ? siblings[gIndex - 1] : null;
    const lineGroup = gIndex >= 2 ? siblings[gIndex - 2] : null;

    const circles = dotGroup ? [...dotGroup.querySelectorAll("circle")] : [];
    if (circles.length === texts.length && circles[matchIdx]) {
      const c = circles[matchIdx];
      const cx = c.getAttribute("cx");
      const cy = c.getAttribute("cy");
      const r = Number(c.getAttribute("r") || 4);
      const ring = document.createElementNS(SVG_NS, "circle");
      ring.setAttribute("class", "cohost-hl cohost-hl-ring");
      ring.setAttribute("cx", cx);
      ring.setAttribute("cy", cy);
      ring.setAttribute("r", String(Math.max(10, r * 3.8)));
      ring.setAttribute("fill", "rgba(255, 210, 63, 0.45)");
      ring.setAttribute("stroke", "#6C55F5");
      ring.setAttribute("stroke-width", String(Math.max(2, r * 0.9)));
      dotGroup.appendChild(ring);
    }

    const paths = lineGroup ? [...lineGroup.querySelectorAll("path")] : [];
    if (paths.length === texts.length && paths[matchIdx]) {
      const clone = paths[matchIdx].cloneNode(false);
      clone.setAttribute("class", "cohost-hl");
      clone.setAttribute("stroke", "#6C55F5");
      clone.setAttribute("stroke-width", "4.5");
      clone.setAttribute("fill", "none");
      lineGroup.appendChild(clone);
    }
  }

  return true;
}
