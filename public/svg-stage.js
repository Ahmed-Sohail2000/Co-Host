// Shared inline SVG renderer, lossless viewBox macro-zoom, and semantic vector highlighter.
import DOMPurify from "/vendor/dompurify/purify.es.mjs";

const svgCache = new Map();
const animTimers = new WeakMap();
const SVG_NS = "http://www.w3.org/2000/svg";

function normalize(str) {
  return String(str || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function parseViewBox(svg) {
  const raw = svg.getAttribute("viewBox");
  if (raw) {
    const nums = raw.trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      return { x: nums[0], y: nums[1], w: nums[2], h: nums[3] };
    }
  }
  const w = Number(svg.getAttribute("width")) || 1000;
  const h = Number(svg.getAttribute("height")) || 1000;
  return { x: 0, y: 0, w, h };
}

function animateViewBox(svg, target, duration = 380) {
  const prev = animTimers.get(svg);
  if (prev) cancelAnimationFrame(prev);

  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const start = parseViewBox(svg);
  if (reduced || duration <= 0) {
    svg.setAttribute("viewBox", `${target.x} ${target.y} ${target.w} ${target.h}`);
    return;
  }

  const t0 = performance.now();
  function step(now) {
    const p = Math.min(1, (now - t0) / duration);
    const ease = 1 - Math.pow(1 - p, 3);
    const x = start.x + (target.x - start.x) * ease;
    const y = start.y + (target.y - start.y) * ease;
    const w = start.w + (target.w - start.w) * ease;
    const h = start.h + (target.h - start.h) * ease;
    svg.setAttribute("viewBox", `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    if (p < 1) {
      animTimers.set(svg, requestAnimationFrame(step));
    } else {
      animTimers.delete(svg);
    }
  }
  animTimers.set(svg, requestAnimationFrame(step));
}

function buildValidatedUrl(baseUrl) {
  try {
    if (baseUrl.includes("/../") || /\/%2e%2e\//i.test(baseUrl) || baseUrl.endsWith("/..")) {
      throw new Error("Invalid path");
    }
    const url = new URL(baseUrl, window.location.origin);
    const allowedDomains = [window.location.hostname];
    if (!allowedDomains.includes(url.hostname)) {
      throw new Error("Invalid host");
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Invalid protocol");
    }
    return url.href;
  } catch {
    throw new Error("Invalid URL");
  }
}

/**
 * Parses SVG markup with DOMParser and removes anything executable or external
 * (script, foreignObject, iframe/object/embed, on* handlers, javascript:/http(s) links).
 * @param {string} raw
 * @returns {SVGSVGElement|null}
 */
export function sanitizeSvgElement(raw) {
  const doc = new DOMParser().parseFromString(String(raw || ""), "image/svg+xml");
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
  svg.querySelectorAll("script, foreignObject, iframe, object, embed").forEach((n) => n.remove());
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if ((name === "href" || name === "xlink:href") && /^(javascript:|data:text\/html|https?:)/.test(val)) el.removeAttribute(attr.name);
    }
  }
  return svg;
}

/**
 * Fetches an SVG from url (with cache-busting support via ?v=...) and renders it inline.
 * @param {HTMLElement} container
 * @param {string} svgUrl
 * @returns {Promise<SVGSVGElement|null>}
 */
export async function renderSvgInto(container, svgUrl) {
  if (!svgUrl) {
    container.replaceChildren();
    delete container.dataset.svgUrl;
    return null;
  }

  let svgEl = container.querySelector("svg");
  if (container.dataset.svgUrl === svgUrl && svgEl) {
    return svgEl;
  }

  let raw = svgCache.get(svgUrl);
  if (!raw) {
    const res = await fetch(buildValidatedUrl(svgUrl));
    if (!res.ok) throw new Error(`Failed to load SVG (${res.status})`);
    raw = await res.text();
    if (svgCache.size > 40) svgCache.clear();
    svgCache.set(svgUrl, raw);
  }

  // Aikido SAST: never insert untrusted markup unsanitised (SVG profile keeps <text>, paths and filters)
  container.innerHTML = DOMPurify.sanitize(raw, { USE_PROFILES: { svg: true, svgFilters: true } });
  container.dataset.svgUrl = svgUrl;
  svgEl = container.querySelector("svg");
  if (svgEl) {
    svgEl.removeAttribute("width");
    svgEl.removeAttribute("height");
    svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svgEl.style.width = "100%";
    svgEl.style.height = "100%";
    svgEl.style.display = "block";
    svgEl.classList.add("cohost-svg-enter");

    const vb = parseViewBox(svgEl);
    svgEl.dataset.rawVb = JSON.stringify(vb);
    const pad = Math.max(vb.w, vb.h) * 0.06;
    const base = { x: vb.x - pad, y: vb.y - pad, w: vb.w + pad * 2, h: vb.h + pad * 2 };
    svgEl.dataset.baseVb = JSON.stringify(base);
    svgEl.setAttribute("viewBox", `${base.x} ${base.y} ${base.w} ${base.h}`);
    requestAnimationFrame(() => decorateAllLabels(svgEl));
  }
  return svgEl;
}

/**
 * Returns the animatable vector component groups in an F13 SVG (<g id="component-N"> or artwork shapes).
 * @param {SVGSVGElement} svg
 * @returns {SVGGraphicsElement[]}
 */
function getAnimatableParts(svg) {
  let parts = [...svg.querySelectorAll('g[id^="component-"]')];
  if (parts.length < 2) {
    // Fallback for SVGs without component-N IDs: take top-level artwork groups that don't hold <text>
    parts = [...svg.children].filter((el) => {
      const tag = el.tagName.toLowerCase();
      if (!["g", "path", "rect", "circle", "polygon"].includes(tag)) return false;
      if (el.classList.contains("cohost-photo-layer") || el.classList.contains("cohost-hl") || el.classList.contains("cohost-flaw")) return false;
      if (el.querySelector && el.querySelector("text")) return false;
      return true;
    });
  }
  return parts;
}

function getPartVectors(svg, parts) {
  const base = svg.dataset.baseVb ? JSON.parse(svg.dataset.baseVb) : parseViewBox(svg);
  const midX = base.x + base.w / 2;
  const midY = base.y + base.h / 2;
  const unit = Math.min(base.w, base.h);

  return parts.map((el, i) => {
    if (!el.dataset.vecX) {
      let dx = 0;
      let dy = 0;
      try {
        const b = el.getBBox();
        dx = b.x + b.width / 2 - midX;
        dy = b.y + b.height / 2 - midY;
      } catch {}
      const dist = Math.hypot(dx, dy);
      // Give center parts a clean deterministic radial angle so every part separates dramatically
      const angle = dist > unit * 0.03 ? Math.atan2(dy, dx) : (i * 2.39996);
      const mag = Math.max(dist * 1.15, unit * 0.16);
      el.dataset.vecX = String(Math.cos(angle) * mag);
      el.dataset.vecY = String(Math.sin(angle) * mag);
      el.dataset.vecRot = String(((i % 2 === 0 ? 1 : -1) * (8 + (i % 5) * 4)));
    }
    return {
      el,
      vx: Number(el.dataset.vecX),
      vy: Number(el.dataset.vecY),
      rot: Number(el.dataset.vecRot),
    };
  });
}

/**
 * Smoothly explodes/decomposes F13 vector parts radially (0 = assembled, 100 = fully exploded).
 * @param {HTMLElement} container
 * @param {number} percent 0..100
 */
export function applyExplode(container, percent = 0) {
  const svg = container.querySelector("svg");
  if (!svg) return;
  const p = Math.max(0, Math.min(100, Number(percent) || 0)) / 100;
  const parts = getAnimatableParts(svg);
  const vecs = getPartVectors(svg, parts);

  for (const { el, vx, vy, rot } of vecs) {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "center";
    el.style.transition = "transform 420ms cubic-bezier(0.22, 1.12, 0.36, 1), opacity 300ms ease";
    el.style.opacity = "1";
    if (p <= 0.001) {
      el.style.transform = "";
    } else {
      el.style.transform = `translate(${(vx * p * 1.15).toFixed(1)}px, ${(vy * p * 1.15).toFixed(1)}px) rotate(${(rot * p).toFixed(1)}deg)`;
    }
  }
}

/**
 * Plays a staggered "Iron Man suit" fly-in assembly animation where every vector part snaps together,
 * followed by a smooth fade-in of the labels and leader lines right as assembly finishes!
 * @param {HTMLElement} container
 */
export function playIronManAssemble(container) {
  const svg = container.querySelector("svg");
  if (!svg) return;
  const parts = getAnimatableParts(svg);
  if (!parts.length) return;
  const vecs = getPartVectors(svg, parts);

  // Identify label/leader annotation groups (everything with <text> or parallel leader lines/dots)
  const labelGroups = [];
  const textParent = svg.querySelector("text")?.parentElement;
  if (textParent && textParent.parentElement === svg) {
    const siblings = [...svg.children];
    const idx = siblings.indexOf(textParent);
    // Include text group + preceding dot/line/white-halo groups
    for (let j = Math.max(0, idx - 3); j <= idx; j++) {
      if (!parts.includes(siblings[j])) labelGroups.push(siblings[j]);
    }
  }

  // 1) Instantly scatter all product parts outward & hide labels
  for (const { el, vx, vy, rot } of vecs) {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "center";
    el.style.transition = "none";
    el.style.opacity = "0";
    el.style.transform = `translate(${(vx * 1.8).toFixed(1)}px, ${(vy * 1.8).toFixed(1)}px) rotate(${(rot * 1.8).toFixed(1)}deg) scale(0.75)`;
  }
  for (const lg of labelGroups) {
    lg.style.transition = "none";
    lg.style.opacity = "0";
  }

  // Force reflow
  void svg.getBoundingClientRect();

  // 2) Fly every part back into exact assembled position with kinetic stagger!
  const stepMs = Math.min(30, Math.max(12, Math.floor(720 / Math.max(1, vecs.length))));
  vecs.forEach(({ el }, idx) => {
    const delay = idx * stepMs;
    el.style.transition = `transform 640ms cubic-bezier(0.18, 1.16, 0.32, 1) ${delay}ms, opacity 320ms ease ${delay}ms`;
    el.style.opacity = "1";
    el.style.transform = "translate(0px, 0px) rotate(0deg) scale(1)";
  });

  // 3) Smoothly fade in all labels & leader lines right after parts snap together!
  const labelDelay = Math.min(920, vecs.length * stepMs + 340);
  for (const lg of labelGroups) {
    lg.style.transition = `opacity 480ms ease ${labelDelay}ms`;
    lg.style.opacity = "1";
  }
}

/**
 * Live Before/After split-screen wipe between F13 photorealistic PNG (left) and F13 SVG vector (right),
 * with a crisp vertical white divider + ◀▶ handle (keeps all vector <text> labels sharp on top!).
 * @param {HTMLElement} container
 * @param {string|null} photoUrl
 * @param {number} blendPercent 0..100
 */
export function applyPhotoBlend(container, photoUrl, blendPercent = 0) {
  const svg = container.querySelector("svg");
  if (!svg) return;
  const p = photoUrl ? Math.max(0, Math.min(100, Number(blendPercent) || 0)) / 100 : 0;

  // Always keep vector artwork at full opacity (the photo wipes cleanly over it via clipPath!)
  for (const part of getAnimatableParts(svg)) {
    part.style.opacity = "1";
  }

  svg.querySelectorAll(".cohost-wipe-ui").forEach((el) => el.remove());

  let imgEl = svg.querySelector("image.cohost-photo-layer");
  if (!photoUrl || p <= 0.001) {
    if (imgEl) imgEl.remove();
    return;
  }

  const raw = svg.dataset.rawVb ? JSON.parse(svg.dataset.rawVb) : parseViewBox(svg);
  const unit = Math.min(raw.w, raw.h);
  const clipId = "cohost-wipe-clip";

  let defs = svg.querySelector("defs");
  if (!defs) {
    defs = document.createElementNS(SVG_NS, "defs");
    svg.insertBefore(defs, svg.firstChild);
  }
  let clip = defs.querySelector(`#${clipId}`);
  if (!clip) {
    clip = document.createElementNS(SVG_NS, "clipPath");
    clip.setAttribute("id", clipId);
    const r = document.createElementNS(SVG_NS, "rect");
    clip.appendChild(r);
    defs.appendChild(clip);
  }
  const clipRect = clip.querySelector("rect");
  const wipeW = raw.w * p;
  clipRect.setAttribute("x", String(raw.x));
  clipRect.setAttribute("y", String(raw.y));
  clipRect.setAttribute("width", String(wipeW));
  clipRect.setAttribute("height", String(raw.h));

  if (!imgEl) {
    imgEl = document.createElementNS(SVG_NS, "image");
    imgEl.setAttribute("class", "cohost-photo-layer");
    imgEl.setAttribute("x", String(raw.x));
    imgEl.setAttribute("y", String(raw.y));
    imgEl.setAttribute("width", String(raw.w));
    imgEl.setAttribute("height", String(raw.h));
    imgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
    imgEl.setAttribute("clip-path", `url(#${clipId})`);
    imgEl.style.pointerEvents = "none";
    // Insert right before the <text> group so vector labels stay razor-sharp on top!
    const textGroup = svg.querySelector("text")?.parentElement;
    if (textGroup && textGroup.parentElement === svg) {
      svg.insertBefore(imgEl, textGroup);
    } else {
      svg.appendChild(imgEl);
    }
  }
  if (imgEl.getAttribute("href") !== photoUrl) {
    imgEl.setAttribute("href", photoUrl);
  }
  imgEl.style.opacity = "1";

  // Draw sleek vertical scan line (no arrow knob) when between 1% and 99%
  if (p > 0.01 && p < 0.99) {
    const splitX = raw.x + wipeW;
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "cohost-wipe-ui");
    g.style.pointerEvents = "none";

    const shadow = document.createElementNS(SVG_NS, "line");
    shadow.setAttribute("x1", String(splitX));
    shadow.setAttribute("y1", String(raw.y));
    shadow.setAttribute("x2", String(splitX));
    shadow.setAttribute("y2", String(raw.y + raw.h));
    shadow.setAttribute("stroke", "rgba(0,0,0,0.45)");
    shadow.setAttribute("stroke-width", String(unit * 0.012));
    g.appendChild(shadow);

    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", String(splitX));
    line.setAttribute("y1", String(raw.y));
    line.setAttribute("x2", String(splitX));
    line.setAttribute("y2", String(raw.y + raw.h));
    line.setAttribute("stroke", "#FFFFFF");
    line.setAttribute("stroke-width", String(unit * 0.006));
    g.appendChild(line);

    svg.appendChild(g);
  }
}

/**
 * Wraps every readable SVG <text> label in a crisp, proportionally scaled pill badge
 * so labels stand out like a broadcast-grade infographic (skips pure chart axis numbers).
 * @param {SVGSVGElement} svg
 */
export function decorateAllLabels(svg) {
  if (!svg || svg.dataset.decorated === "1") return;
  const base = svg.dataset.baseVb ? JSON.parse(svg.dataset.baseVb) : parseViewBox(svg);
  const unit = Math.min(base.w, base.h);
  let wrappedAny = false;

  for (const t of svg.querySelectorAll("text")) {
    const txt = (t.textContent || "").trim();
    if (!txt || /^[\d.,€$%\-–+\sKM]+$/i.test(txt)) continue;
    try {
      const b = t.getBBox();
      if (b.width <= 0 || b.height <= 0 || b.width > base.w * 0.65) continue;
      const padX = Math.max(b.height * 0.3, unit * 0.007);
      const padY = Math.max(b.height * 0.16, unit * 0.004);
      const rx = Math.max(b.height * 0.28, unit * 0.006);
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("class", "cohost-label-bg");
      rect.setAttribute("x", String(b.x - padX));
      rect.setAttribute("y", String(b.y - padY));
      rect.setAttribute("width", String(b.width + padX * 2));
      rect.setAttribute("height", String(b.height + padY * 2));
      rect.setAttribute("rx", String(rx));
      rect.setAttribute("fill", "#FAF9F5");
      rect.setAttribute("fill-opacity", "0.94");
      rect.setAttribute("stroke", "#1D1C18");
      rect.setAttribute("stroke-opacity", "0.35");
      rect.setAttribute("stroke-width", String(Math.max(b.height * 0.055, unit * 0.0018)));
      t.parentNode.insertBefore(rect, t);
      wrappedAny = true;
    } catch {}
  }
  if (wrappedAny) svg.dataset.decorated = "1";
}

/**
 * Keeps ALL <g id="component-N"> parts intact for Iron Man assemble & animations,
 * while showing ONLY the curated key feature labels (plus any active highlight or red flaw spot)
 * and hiding noisy minor callout texts & their parallel leader lines/dots.
 * @param {SVGSVGElement} svg
 * @param {string[]|null} visibleLabels - null/empty shows all labels
 * @param {string[]} [alwaysShowLabels] - active highlight or flaw labels to force-show
 */
export function filterVisibleLabels(svg, visibleLabels = null, alwaysShowLabels = []) {
  if (!svg) return;
  const texts = [...svg.querySelectorAll("text")];
  if (!texts.length) return;

  const hasFilter = Array.isArray(visibleLabels) && visibleLabels.length > 0;
  const allowSet = hasFilter
    ? new Set([...visibleLabels, ...(alwaysShowLabels || [])].map(normalize).filter(Boolean))
    : null;

  // Locate F13's parallel leader-line & anchor-dot sibling groups (matched 1:1 by index with <text>)
  const parallelGroups = [];
  const textParent = texts[0].parentElement;
  if (textParent && textParent.parentElement === svg) {
    const siblings = [...svg.children];
    const tIdx = siblings.indexOf(textParent);
    for (let j = Math.max(0, tIdx - 6); j < tIdx; j++) {
      const g = siblings[j];
      if (g.tagName?.toLowerCase() !== "g") continue;
      if (g.children.length === texts.length) {
        parallelGroups.push(g);
      } else {
        for (const sub of g.querySelectorAll(":scope > g")) {
          if (sub.children.length === texts.length) parallelGroups.push(sub);
        }
      }
    }
  }

  texts.forEach((t, i) => {
    const txt = normalize(t.textContent);
    const keep = !allowSet || allowSet.has(txt);
    const disp = keep ? "" : "none";
    t.style.display = disp;
    const prev = t.previousElementSibling;
    if (prev && prev.classList.contains("cohost-label-bg")) {
      prev.style.display = disp;
    }
    for (const pg of parallelGroups) {
      if (pg.children[i]) pg.children[i].style.display = disp;
    }
  });
}

/**
 * Live-recolors specific F13 vector parts (<g id="component-N"> + label + leader line) red
 * so sellers can visually pinpoint scratches, dents, or wear spots directly on the live SVG!
 * @param {HTMLElement} container
 * @param {string[]} flawLabels
 */
export function applyFlawParts(container, flawLabels = []) {
  const svg = container.querySelector("svg");
  if (!svg) return;

  svg.querySelectorAll(".cohost-flaw").forEach((el) => el.remove());
  svg.querySelectorAll(".cohost-flaw-part").forEach((el) => el.classList.remove("cohost-flaw-part"));
  svg.querySelectorAll(".cohost-flaw-text").forEach((el) => el.classList.remove("cohost-flaw-text"));

  if (!flawLabels?.length) return;
  const base = svg.dataset.baseVb ? JSON.parse(svg.dataset.baseVb) : parseViewBox(svg);
  const unit = Math.min(base.w, base.h);
  const texts = [...svg.querySelectorAll("text")];

  for (const labelText of flawLabels) {
    const target = normalize(labelText);
    if (!target) continue;
    let idx = texts.findIndex((t) => normalize(t.textContent) === target);
    if (idx === -1) idx = texts.findIndex((t) => normalize(t.textContent).includes(target));
    if (idx === -1) continue;

    const textEl = texts[idx];
    textEl.classList.add("cohost-flaw-text");

    try {
      const b = textEl.getBBox();
      if (b.width > 0 && b.height > 0) {
        const padX = Math.max(b.height * 0.34, unit * 0.008);
        const padY = Math.max(b.height * 0.2, unit * 0.005);
        const rect = document.createElementNS(SVG_NS, "rect");
        rect.setAttribute("class", "cohost-flaw");
        rect.setAttribute("x", String(b.x - padX));
        rect.setAttribute("y", String(b.y - padY));
        rect.setAttribute("width", String(b.width + padX * 2));
        rect.setAttribute("height", String(b.height + padY * 2));
        rect.setAttribute("rx", String(Math.max(b.height * 0.3, unit * 0.006)));
        rect.setAttribute("fill", "#D9363E");
        rect.setAttribute("stroke", "#1D1C18");
        rect.setAttribute("stroke-width", String(Math.max(b.height * 0.07, unit * 0.0022)));
        textEl.parentNode.insertBefore(rect, textEl);
      }
    } catch {}

    // Find matching leader path & target dot (parallel index OR nearest spatial leader endpoint)
    let hitX = null;
    let hitY = null;
    const parentG = textEl.parentElement;
    if (parentG && parentG.tagName.toLowerCase() === "g") {
      const siblings = [...(parentG.parentElement?.children || [])];
      const gIndex = siblings.indexOf(parentG);
      const dotGroup = gIndex >= 1 ? siblings[gIndex - 1] : null;
      const lineGroup = gIndex >= 2 ? siblings[gIndex - 2] : null;
      const circles = dotGroup ? [...dotGroup.querySelectorAll("circle")] : [];
      const paths = lineGroup ? [...lineGroup.querySelectorAll("path")] : [];

      if (paths.length === texts.length && paths[idx]) {
        const clone = paths[idx].cloneNode(false);
        clone.setAttribute("class", "cohost-flaw");
        clone.setAttribute("stroke", "#D9363E");
        clone.setAttribute("stroke-width", String(Math.max(unit * 0.005, 0.5)));
        clone.setAttribute("fill", "none");
        lineGroup.appendChild(clone);
      }

      if (circles.length === texts.length && circles[idx]) {
        hitX = Number(circles[idx].getAttribute("cx"));
        hitY = Number(circles[idx].getAttribute("cy"));
      }
    }

    // Spatial fallback when SVG leader groups don't match 1:1 index (e.g. Ninja CREAMi)
    if (hitX === null || hitY === null) {
      try {
        const tb = textEl.getBBox();
        const tcx = tb.x + tb.width / 2;
        const tcy = tb.y + tb.height / 2;
        let bestPath = null;
        let bestDist = Infinity;
        let farPt = null;
        for (const p of svg.querySelectorAll("path")) {
          if (p.classList.contains("cohost-flaw") || p.classList.contains("cohost-hl")) continue;
          const dAttr = p.getAttribute("d") || "";
          const m = dAttr.match(/M\s*([-\d.]+)[,\s]+([-\d.]+)\s*L\s*([-\d.]+)[,\s]+([-\d.]+)/i);
          if (!m) continue;
          const x1 = Number(m[1]), y1 = Number(m[2]), x2 = Number(m[3]), y2 = Number(m[4]);
          const d1 = Math.hypot(x1 - tcx, y1 - tcy);
          const d2 = Math.hypot(x2 - tcx, y2 - tcy);
          const near = Math.min(d1, d2);
          if (near < bestDist && near < unit * 0.18) {
            bestDist = near;
            bestPath = p;
            farPt = d1 < d2 ? { x: x2, y: y2 } : { x: x1, y: y1 };
          }
        }
        if (bestPath && farPt) {
          const clone = bestPath.cloneNode(false);
          clone.setAttribute("class", "cohost-flaw");
          clone.setAttribute("stroke", "#D9363E");
          clone.setAttribute("stroke-width", String(Math.max(unit * 0.005, 0.5)));
          clone.setAttribute("fill", "none");
          bestPath.parentNode.appendChild(clone);
          hitX = farPt.x;
          hitY = farPt.y;
        }
      } catch {}
    }

    // Always draw the clear crimson target circle on the exact part spot (Image 1 style!)
    if (hitX !== null && hitY !== null) {
      const spot = document.createElementNS(SVG_NS, "circle");
      spot.setAttribute("class", "cohost-flaw cohost-hl-ring");
      spot.setAttribute("cx", String(hitX));
      spot.setAttribute("cy", String(hitY));
      spot.setAttribute("r", String(unit * 0.044));
      spot.setAttribute("fill", "rgba(217, 54, 62, 0.34)");
      spot.setAttribute("stroke", "#D9363E");
      spot.setAttribute("stroke-width", String(Math.max(unit * 0.008, 0.8)));
      svg.appendChild(spot);
    }
  }
}

/**
 * Highlights a <text> label inside an inline SVG with proportional unit scaling,
 * semantic/spatial part glow (works on drawings, maps, and charts), and optional lossless viewBox macro-zoom.
 * @param {HTMLElement} container
 * @param {string|null} labelText
 * @param {{ zoom?: boolean }} [opts]
 * @returns {boolean}
 */
export function highlightLabel(container, labelText, opts = {}) {
  const svg = container.querySelector("svg");
  if (!svg) return false;

  const base = svg.dataset.baseVb ? JSON.parse(svg.dataset.baseVb) : parseViewBox(svg);
  const unit = Math.min(base.w, base.h);

  // Clear previous highlight artifacts
  svg.querySelectorAll(".cohost-hl").forEach((el) => el.remove());
  svg.querySelectorAll(".cohost-hl-text").forEach((el) => el.classList.remove("cohost-hl-text"));
  svg.querySelectorAll(".cohost-dim-text").forEach((el) => el.classList.remove("cohost-dim-text"));
  svg.querySelectorAll(".cohost-part-glow").forEach((el) => el.classList.remove("cohost-part-glow"));

  const target = normalize(labelText);
  if (!target) {
    animateViewBox(svg, base, 340);
    return false;
  }

  const texts = [...svg.querySelectorAll("text")];
  let matchIdx = texts.findIndex((t) => normalize(t.textContent) === target);
  if (matchIdx === -1) {
    matchIdx = texts.findIndex((t) => normalize(t.textContent).includes(target) || target.includes(normalize(t.textContent)));
  }
  if (matchIdx === -1) {
    animateViewBox(svg, base, 340);
    return false;
  }

  const textEl = texts[matchIdx];
  texts.forEach((t, i) => {
    if (i !== matchIdx) t.classList.add("cohost-dim-text");
  });
  textEl.classList.add("cohost-hl-text");

  let focusBox = null;
  let textCenter = null;

  try {
    const bbox = textEl.getBBox();
    if (bbox.width > 0 && bbox.height > 0) {
      // Scale pill geometry proportionally to text & viewBox (fixes 100x100 map blowup!)
      const padX = Math.max(bbox.height * 0.32, unit * 0.008);
      const padY = Math.max(bbox.height * 0.18, unit * 0.005);
      const strokeW = Math.max(bbox.height * 0.07, unit * 0.0022);
      const rx = Math.max(bbox.height * 0.28, unit * 0.006);

      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("class", "cohost-hl cohost-hl-pill");
      rect.setAttribute("x", String(bbox.x - padX));
      rect.setAttribute("y", String(bbox.y - padY));
      rect.setAttribute("width", String(bbox.width + padX * 2));
      rect.setAttribute("height", String(bbox.height + padY * 2));
      rect.setAttribute("rx", String(rx));
      rect.setAttribute("fill", "#FFD23F");
      rect.setAttribute("stroke", "#1D1C18");
      rect.setAttribute("stroke-width", String(strokeW));
      textEl.parentNode.insertBefore(rect, textEl);

      focusBox = { x1: bbox.x - padX, y1: bbox.y - padY, x2: bbox.x + bbox.width + padX, y2: bbox.y + bbox.height + padY };
      textCenter = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 };
    }
  } catch {
    // getBBox throws if container is display:none
  }

  let anchorPoint = null;

  // 1) F13 drawings: parallel leader <path> & target <circle> groups right before text <g>
  const parentG = textEl.parentElement;
  if (parentG && parentG.tagName.toLowerCase() === "g") {
    const siblings = [...(parentG.parentElement?.children || [])];
    const gIndex = siblings.indexOf(parentG);
    const dotGroup = gIndex >= 1 ? siblings[gIndex - 1] : null;
    const lineGroup = gIndex >= 2 ? siblings[gIndex - 2] : null;

    const circles = dotGroup ? [...dotGroup.querySelectorAll("circle")] : [];
    if (circles.length === texts.length && circles[matchIdx]) {
      const c = circles[matchIdx];
      const cx = Number(c.getAttribute("cx"));
      const cy = Number(c.getAttribute("cy"));
      const r = Number(c.getAttribute("r") || unit * 0.004);
      const ring = document.createElementNS(SVG_NS, "circle");
      ring.setAttribute("class", "cohost-hl cohost-hl-ring");
      ring.setAttribute("cx", String(cx));
      ring.setAttribute("cy", String(cy));
      ring.setAttribute("r", String(Math.max(r * 3.5, unit * 0.016)));
      ring.setAttribute("fill", "rgba(255, 210, 63, 0.45)");
      ring.setAttribute("stroke", "#6C55F5");
      ring.setAttribute("stroke-width", String(Math.max(r * 0.85, unit * 0.0035)));
      dotGroup.appendChild(ring);
      anchorPoint = { x: cx, y: cy };
    }

    const paths = lineGroup ? [...lineGroup.querySelectorAll("path")] : [];
    if (paths.length === texts.length && paths[matchIdx]) {
      const clone = paths[matchIdx].cloneNode(false);
      clone.setAttribute("class", "cohost-hl");
      clone.setAttribute("stroke", "#6C55F5");
      clone.setAttribute("stroke-width", String(Math.max(unit * 0.0045, 0.4)));
      clone.setAttribute("fill", "none");
      lineGroup.appendChild(clone);
    }
  }

  // 2) Maps & Charts fallback: highlight nearest <circle> pin or <rect> bar spatially
  if (!anchorPoint && textCenter) {
    let bestEl = null;
    let bestDist = unit * 0.22;
    for (const el of svg.querySelectorAll("circle, rect")) {
      if (el.classList.contains("cohost-hl")) continue;
      try {
        const b = el.getBBox();
        if (b.width <= 0 || b.height <= 0 || b.width > base.w * 0.7) continue;
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const d = Math.hypot(cx - textCenter.x, cy - textCenter.y);
        if (d < bestDist) {
          bestDist = d;
          bestEl = { el, b, cx, cy };
        }
      } catch {}
    }
    if (bestEl) {
      bestEl.el.classList.add("cohost-part-glow");
      const ring = document.createElementNS(SVG_NS, "circle");
      ring.setAttribute("class", "cohost-hl cohost-hl-ring");
      ring.setAttribute("cx", String(bestEl.cx));
      ring.setAttribute("cy", String(bestEl.cy));
      ring.setAttribute("r", String(Math.max(Math.min(bestEl.b.width, bestEl.b.height) * 0.7, unit * 0.018)));
      ring.setAttribute("fill", "rgba(255, 210, 63, 0.38)");
      ring.setAttribute("stroke", "#6C55F5");
      ring.setAttribute("stroke-width", String(unit * 0.004));
      bestEl.el.parentNode.appendChild(ring);
      anchorPoint = { x: bestEl.cx, y: bestEl.cy };
    }
  }

  // 3) Semantic F13 <g id="component-N"> part glow near the anchor point
  if (anchorPoint) {
    let bestComp = null;
    let bestArea = Infinity;
    for (const g of svg.querySelectorAll('g[id^="component-"]')) {
      try {
        const b = g.getBBox();
        const pad = unit * 0.02;
        if (
          anchorPoint.x >= b.x - pad && anchorPoint.x <= b.x + b.width + pad &&
          anchorPoint.y >= b.y - pad && anchorPoint.y <= b.y + b.height + pad
        ) {
          const area = b.width * b.height;
          if (area > 0 && area < bestArea && area < base.w * base.h * 0.45) {
            bestArea = area;
            bestComp = g;
          }
        }
      } catch {}
    }
    if (bestComp) bestComp.classList.add("cohost-part-glow");
  }

  // 4) Lossless viewBox Macro Zoom (~2.3x) centered on label + anchor point
  if (opts.zoom && focusBox) {
    if (anchorPoint) {
      focusBox.x1 = Math.min(focusBox.x1, anchorPoint.x);
      focusBox.y1 = Math.min(focusBox.y1, anchorPoint.y);
      focusBox.x2 = Math.max(focusBox.x2, anchorPoint.x);
      focusBox.y2 = Math.max(focusBox.y2, anchorPoint.y);
    }
    const fcx = (focusBox.x1 + focusBox.x2) / 2;
    const fcy = (focusBox.y1 + focusBox.y2) / 2;
    const neededW = (focusBox.x2 - focusBox.x1) * 1.25;
    const neededH = (focusBox.y2 - focusBox.y1) * 1.25;
    const zoomFactor = 3.0;
    let zw = Math.max(base.w / zoomFactor, neededW);
    let zh = Math.max(base.h / zoomFactor, neededH);
    // Preserve base aspect ratio
    const aspect = base.w / base.h;
    if (zw / zh > aspect) zh = zw / aspect;
    else zw = zh * aspect;
    zw = Math.min(zw, base.w);
    zh = Math.min(zh, base.h);

    let zx = Math.max(base.x, Math.min(base.x + base.w - zw, fcx - zw / 2));
    let zy = Math.max(base.y, Math.min(base.y + base.h - zh, fcy - zh / 2));
    animateViewBox(svg, { x: zx, y: zy, w: zw, h: zh }, 380);
  } else {
    animateViewBox(svg, base, 340);
  }

  return true;
}
