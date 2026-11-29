/**
 * Built-In OBS Studio Browser Source Relay Service
 *
 * Feature Overview:
 * Implements an out-of-the-box OBS Studio Browser Source endpoint directly on
 * Co-Host's Express server following official OBS Browser Source specifications
 * (`https://obsproject.com/browser-source`):
 * - `GET  /obs/overlay` — Serves a transparent (`rgba(0,0,0,0)`), zero-margin
 *   HTML5 overlay page for OBS Browser Source supporting both `1080×1920`
 *   vertical (`?layout=vertical`) and `1920×1080` landscape (`?layout=landscape`)
 *   canvases, real-time Server-Sent Events (`/api/obs/stream`), progressive
 *   animated F13 SVG stroke builds, pulsing `#19E3C4` part spotlight rings,
 *   high-contrast broadcast Answer Cards (`>= 28px`), and `window.obsstudio`
 *   visibility integration.
 * - `GET  /api/obs/state` — Returns the current live overlay state + version.
 * - `POST /api/obs/state` — Updates the live overlay state and broadcasts it
 *   immediately to all connected OBS Browser Source SSE clients.
 * - `GET  /api/obs/stream` — Server-Sent Events stream with keep-alive pings.
 *
 * Security (Aikido-Compliant):
 * - Zero `innerHTML` usage anywhere in the overlay script; all dynamic strings
 *   use `textContent` and all F13 SVG markup is parsed & sanitized via
 *   `DOMParser` (`image/svg+xml`) stripping scripts, foreignObject, iframes,
 *   anchors, and inline `on*` event handlers before mounting.
 *
 * Use Cases:
 * - Pasting `http://localhost:3000/obs/overlay` directly into OBS Studio ->
 *   Sources -> Browser Source with zero external proxy setup.
 */

import express, { type Request, type Response, type Router } from 'express';
import type { OverlayStatePayload } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

interface StoredObsState {
  v: number;
  updatedAt: number;
  state: OverlayStatePayload;
}

const DEFAULT_OBS_STATE: OverlayStatePayload = {
  visible: false,
  product: { id: '', name: 'Co-Host Ready', price: '' },
  svg: '',
  svgId: null,
  highlight: null,
  card: null,
  chat: null,
  askedBy: null,
  lang: 'en',
  layout: 'vertical',
  animateBuild: false,
  photoDataUrl: null,
};

let currentObsState: StoredObsState = {
  v: 1,
  updatedAt: Date.now(),
  state: { ...DEFAULT_OBS_STATE },
};

const sseClients = new Set<Response>();

/**
 * Push a serialized state snapshot to every connected OBS Browser Source SSE client.
 *
 * @param snapshot - Current versioned OBS state object.
 */
function broadcastObsState(snapshot: StoredObsState): void {
  const payload = `event: state\ndata: ${JSON.stringify(snapshot)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

/**
 * Render the standalone, transparent OBS Studio Browser Source HTML page.
 * Strictly uses DOMParser + textContent (zero innerHTML) for Aikido safety.
 *
 * @param defaultLayout - Default canvas layout (`vertical` or `landscape`).
 * @returns Complete HTML5 document string for OBS Browser Source.
 */
function renderObsOverlayHtml(defaultLayout: 'vertical' | 'landscape'): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Co-Host OBS Browser Source Overlay</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500;600&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background-color: rgba(0, 0, 0, 0);
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      color: #E8EAF0;
    }
    #stage {
      position: relative;
      width: 100vw;
      height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      gap: 24px;
      padding: 36px;
      pointer-events: none;
      opacity: 0;
      transform: translateY(14px);
      transition: opacity 260ms cubic-bezier(0.16, 1, 0.3, 1), transform 260ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    #stage.visible {
      opacity: 1;
      transform: translateY(0);
    }
    #stage.landscape {
      flex-direction: row-reverse;
      align-items: flex-end;
      justify-content: space-between;
      gap: 32px;
      padding: 40px 48px;
    }
    .glass {
      background: rgba(18, 21, 28, 0.84);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.10);
      border-radius: 16px;
    }
    #svg-panel {
      position: relative;
      width: 52%;
      max-width: 560px;
      margin-left: auto;
      padding: 16px;
      background: rgba(18, 21, 28, 0.72);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 18px;
      overflow: hidden;
      transform-style: preserve-3d;
      transition: transform 280ms cubic-bezier(0.16, 1, 0.3, 1), background 220ms ease;
    }
    #svg-panel.card-light {
      background: rgba(255, 255, 255, 0.86);
      border-color: rgba(15, 18, 24, 0.12);
    }
    #svg-panel.mode-explode svg path,
    #svg-panel.mode-explode svg rect,
    #svg-panel.mode-explode svg circle {
      transform: translateZ(18px);
    }
    #svg-panel.mode-explode svg text {
      transform: translateZ(42px);
    }
    #stage.landscape #svg-panel {
      margin: 0;
      width: 34%;
      max-width: 620px;
    }
    #svg-mount {
      position: relative;
      width: 100%;
      aspect-ratio: 1 / 1;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      border-radius: 12px;
      overflow: hidden;
    }
    #svg-mount svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    #photo-wipe {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: none;
      clip-path: inset(0 100% 0 0);
      transition: clip-path 120ms ease-out;
      pointer-events: none;
    }
    #photo-wipe-line {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      background: #14B8A6;
      box-shadow: 0 0 10px rgba(20, 184, 166, 0.8);
      display: none;
      pointer-events: none;
    }
    #svg-mount.animate-build path,
    #svg-mount.animate-build line,
    #svg-mount.animate-build polyline,
    #svg-mount.animate-build polygon,
    #svg-mount.animate-build rect,
    #svg-mount.animate-build circle {
      stroke-dasharray: 1200;
      animation: drawStroke 1.2s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes drawStroke {
      from { stroke-dashoffset: 1200; opacity: 0.2; }
      to { stroke-dashoffset: 0; opacity: 1; }
    }
    #spotlight-ring {
      position: absolute;
      width: 58px;
      height: 58px;
      border-radius: 9999px;
      border: 4px solid #14B8A6;
      background: rgba(20, 184, 166, 0.18);
      box-shadow: 0 0 24px rgba(20, 184, 166, 0.72);
      transform: translate(-50%, -50%);
      display: none;
      animation: pulseRing 1.2s ease-in-out infinite;
    }
    @keyframes pulseRing {
      0%, 100% { transform: translate(-50%, -50%) scale(1); opacity: 0.92; }
      50% { transform: translate(-50%, -50%) scale(1.22); opacity: 1; }
    }
    #lower-stack {
      display: flex;
      flex-direction: column;
      gap: 14px;
      width: 100%;
      max-width: 780px;
      margin: 0 auto;
    }
    #stage.landscape #lower-stack {
      margin: 0;
      flex: 1;
      max-width: 720px;
    }
    #answer-card {
      display: none;
      padding: 20px 24px;
    }
    #answer-card.show { display: block; }
    #answer-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 8px;
      font-size: 20px;
      color: #8A91A3;
    }
    #answer-part {
      color: #14B8A6;
      font-family: 'Space Grotesk', sans-serif;
      font-weight: 700;
    }
    #answer-source {
      color: #F5B544;
      font-family: 'JetBrains Mono', monospace;
      font-size: 18px;
      font-weight: 500;
    }
    #answer-text {
      margin: 0;
      font-size: 30px;
      line-height: 1.32;
      font-weight: 600;
      color: #E8EAF0;
    }
    #product-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 18px 24px;
      gap: 18px;
    }
    #product-name {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 28px;
      font-weight: 700;
      color: #E8EAF0;
    }
    #product-price {
      font-family: 'JetBrains Mono', monospace;
      font-size: 28px;
      font-weight: 600;
      color: #F5B544;
    }
    #standby-hint {
      position: fixed;
      top: 24px;
      right: 24px;
      padding: 10px 16px;
      font-size: 14px;
      font-family: 'JetBrains Mono', monospace;
      color: #8A91A3;
      opacity: 0.72;
      display: none;
    }
    #standby-hint.show { display: block; }
  </style>
</head>
<body>
  <div id="standby-hint" class="glass">OBS Browser Source Connected · Waiting for Co-Host Studio</div>
  <main id="stage" class="${defaultLayout}" data-obs-ready="true">
    <section id="svg-panel">
      <div id="svg-mount"></div>
      <img id="photo-wipe" alt="Aligned F13 product photo" />
      <div id="photo-wipe-line"></div>
      <div id="spotlight-ring"></div>
    </section>
    <section id="lower-stack">
      <article id="answer-card" class="glass">
        <div id="answer-meta">
          <span id="answer-part"></span>
          <span id="answer-source"></span>
        </div>
        <p id="answer-text"></p>
      </article>
      <footer id="product-bar" class="glass">
        <span id="product-name"></span>
        <span id="product-price"></span>
      </footer>
    </section>
  </main>

  <script>
    (function () {
      var params = new URLSearchParams(window.location.search);
      var forcedLayout = params.get('layout');
      var showStandby = params.get('preview') === '1';
      var stageEl = document.getElementById('stage');
      var svgMountEl = document.getElementById('svg-mount');
      var photoWipeEl = document.getElementById('photo-wipe');
      var photoLineEl = document.getElementById('photo-wipe-line');
      var ringEl = document.getElementById('spotlight-ring');
      var cardEl = document.getElementById('answer-card');
      var partEl = document.getElementById('answer-part');
      var sourceEl = document.getElementById('answer-source');
      var textEl = document.getElementById('answer-text');
      var nameEl = document.getElementById('product-name');
      var priceEl = document.getElementById('product-price');
      var standbyEl = document.getElementById('standby-hint');

      var lastSvgMarkup = '';

      function clearNode(node) {
        while (node.firstChild) {
          node.removeChild(node.firstChild);
        }
      }

      function sanitizeAndMountSvg(rawSvg, animate) {
        clearNode(svgMountEl);
        if (!rawSvg || rawSvg.indexOf('<svg') === -1) {
          return;
        }
        var parser = new DOMParser();
        var doc = parser.parseFromString(rawSvg, 'image/svg+xml');
        var svg = doc.querySelector('svg');
        if (!svg) return;

        var blocked = svg.querySelectorAll('script, foreignObject, iframe, object, embed, a');
        for (var i = 0; i < blocked.length; i++) {
          blocked[i].remove();
        }
        var all = svg.querySelectorAll('*');
        for (var j = 0; j < all.length; j++) {
          var attrs = Array.prototype.slice.call(all[j].attributes);
          for (var k = 0; k < attrs.length; k++) {
            var n = attrs[k].name.toLowerCase();
            var v = attrs[k].value.toLowerCase().trim();
            if (n.indexOf('on') === 0 || v.indexOf('javascript:') === 0) {
              all[j].removeAttribute(attrs[k].name);
            }
          }
        }
        var imported = document.importNode(svg, true);
        svgMountEl.classList.remove('animate-build');
        svgMountEl.appendChild(imported);
        if (animate) {
          void svgMountEl.offsetWidth;
          svgMountEl.classList.add('animate-build');
        }
      }

      function spotlightLabel(highlightText) {
        ringEl.style.display = 'none';
        var svg = svgMountEl.querySelector('svg');
        if (!svg || !highlightText) return;
        var target = highlightText.trim().toLowerCase();
        var texts = svg.querySelectorAll('text');
        var matched = null;
        for (var i = 0; i < texts.length; i++) {
          var t = (texts[i].textContent || '').trim().toLowerCase();
          if (t === target || t.indexOf(target) !== -1) {
            matched = texts[i];
            break;
          }
        }
        if (!matched) return;
        matched.style.fill = '#14B8A6';
        matched.style.fontWeight = '700';
        var rect = matched.getBoundingClientRect();
        var parentRect = svgMountEl.getBoundingClientRect();
        if (parentRect.width > 0 && parentRect.height > 0) {
          var cx = ((rect.left + rect.width / 2 - parentRect.left) / parentRect.width) * 100;
          var cy = ((rect.top + rect.height / 2 - parentRect.top) / parentRect.height) * 100;
          ringEl.style.left = Math.max(8, Math.min(92, cx)) + '%';
          ringEl.style.top = Math.max(8, Math.min(92, cy)) + '%';
          ringEl.style.display = 'block';
        }
      }

      var svgPanelEl = document.getElementById('svg-panel');
      var lastBuildCounter = 0;

      function applyState(payload) {
        if (!payload || !payload.state) return;
        var st = payload.state;
        var view = st.view || null;
        var layout = forcedLayout || st.layout || '${defaultLayout}';
        stageEl.classList.toggle('landscape', layout === 'landscape');
        stageEl.classList.toggle('visible', Boolean(st.visible));
        standbyEl.classList.toggle('show', !st.visible && showStandby);

        if (svgPanelEl) {
          var cardLight = view && view.theme === 'light';
          svgPanelEl.classList.toggle('card-light', Boolean(cardLight));
          svgPanelEl.classList.toggle('mode-explode', Boolean(view && view.mode === 'explode'));
          var scale = view && typeof view.scale === 'number' ? Math.max(0.4, Math.min(1.8, view.scale)) : 1;
          var rx = view && (view.mode === 'tilt' || view.mode === 'explode') ? (view.rx || 0) : 0;
          var ry = view && (view.mode === 'tilt' || view.mode === 'explode') ? (view.ry || 0) : 0;
          svgPanelEl.style.transform =
            rx !== 0 || ry !== 0
              ? 'perspective(1100px) scale(' + scale + ') rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)'
              : 'scale(' + scale + ')';
        }

        nameEl.textContent = (st.product && st.product.name) ? st.product.name : '';
        priceEl.textContent = (st.product && st.product.price) ? st.product.price : '';

        var buildChanged = view && typeof view.build === 'number' && view.build !== lastBuildCounter;
        if (buildChanged) lastBuildCounter = view.build;
        if (st.svg !== lastSvgMarkup || st.animateBuild || buildChanged) {
          lastSvgMarkup = st.svg || '';
          sanitizeAndMountSvg(lastSvgMarkup, Boolean(st.animateBuild || buildChanged));
        }

        var blend = typeof st.photoBlendPct === 'number' ? Math.max(0, Math.min(100, st.photoBlendPct)) : 0;
        if (st.photoDataUrl && blend > 0) {
          if (photoWipeEl.getAttribute('src') !== st.photoDataUrl) {
            photoWipeEl.setAttribute('src', st.photoDataUrl);
          }
          photoWipeEl.style.display = 'block';
          photoWipeEl.style.clipPath = 'inset(0 ' + (100 - blend) + '% 0 0)';
          if (blend < 100) {
            photoLineEl.style.display = 'block';
            photoLineEl.style.left = blend + '%';
          } else {
            photoLineEl.style.display = 'none';
          }
        } else {
          photoWipeEl.style.display = 'none';
          photoLineEl.style.display = 'none';
        }

        if (st.card && (st.card.a || st.card.text)) {
          partEl.textContent = st.highlight || (st.askedBy ? 'Asked by ' + st.askedBy : 'Co-Host');
          sourceEl.textContent = st.card.source ? 'Verified · ' + st.card.source : 'Seller facts';
          textEl.textContent = st.card.a || st.card.text;
          cardEl.classList.add('show');
        } else {
          cardEl.classList.remove('show');
        }

        window.requestAnimationFrame(function () {
          applyDetachedParts(view && view.parts ? view.parts : null);
          spotlightLabel(st.highlight);
        });
      }

      function applyDetachedParts(partsMap) {
        var svg = svgMountEl.querySelector('svg');
        if (!svg) return;
        var allTagged = svg.querySelectorAll('[data-part-id]');
        for (var i = 0; i < allTagged.length; i++) {
          var pid = allTagged[i].getAttribute('data-part-id');
          var off = partsMap && pid ? partsMap[pid] : null;
          if (off && (off.dx || off.dy)) {
            allTagged[i].setAttribute('transform', 'translate(' + off.dx + ', ' + off.dy + ')');
          } else {
            allTagged[i].removeAttribute('transform');
          }
        }
        // Fallback: translate matching text elements by index if data-part-id isn't baked into raw SVG.
        if (allTagged.length === 0 && partsMap) {
          var texts = svg.querySelectorAll('text');
          var keys = Object.keys(partsMap);
          for (var j = 0; j < keys.length; j++) {
            var key = keys[j];
            var idx = parseInt(key.replace(/^L/, ''), 10);
            var delta = partsMap[key];
            if (!isNaN(idx) && texts[idx] && delta && (delta.dx || delta.dy)) {
              texts[idx].setAttribute('transform', 'translate(' + delta.dx + ', ' + delta.dy + ')');
            }
          }
        }
      }

      fetch('/api/obs/state')
        .then(function (r) { return r.json(); })
        .then(applyState)
        .catch(function () {});

      if (typeof EventSource !== 'undefined') {
        var es = new EventSource('/api/obs/stream');
        es.addEventListener('state', function (ev) {
          try {
            applyState(JSON.parse(ev.data));
          } catch (e) {}
        });
      }

      // Official OBS Browser Source JS API visibility integration (https://obsproject.com/browser-source)
      if (window.obsstudio) {
        window.addEventListener('obsSourceVisibleChanged', function (ev) {
          if (ev && ev.detail && ev.detail.visible === false) {
            stageEl.classList.remove('visible');
          }
        });
      }
    })();
  </script>
</body>
</html>`;
}

/**
 * Create and return the Express router for OBS Browser Source relay routes:
 * - `GET  /obs/overlay`
 * - `GET  /api/obs/state`
 * - `POST /api/obs/state`
 * - `GET  /api/obs/stream`
 *
 * @returns Configured Express Router.
 */
export function createObsRelayRouter(): Router {
  logFunctionCall('createObsRelayRouter');
  const router = express.Router();

  router.get('/obs/overlay', (req: Request, res: Response) => {
    const layout = req.query.layout === 'landscape' ? 'landscape' : 'vertical';
    logFunctionCall('GET /obs/overlay', { layout });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'self';"
    );
    res.send(renderObsOverlayHtml(layout));
  });

  router.get('/api/obs/state', (_req: Request, res: Response) => {
    res.json({
      ...currentObsState,
      connectedClients: sseClients.size,
    });
  });

  router.post('/api/obs/state', (req: Request, res: Response) => {
    const incoming = (req.body ?? {}) as Partial<OverlayStatePayload>;
    logFunctionCall('POST /api/obs/state', {
      visible: Boolean(incoming.visible),
      product: incoming.product?.name ?? '',
      highlight: incoming.highlight ?? null,
      layout: incoming.layout ?? 'vertical',
      animateBuild: Boolean(incoming.animateBuild),
    });

    currentObsState = {
      v: currentObsState.v + 1,
      updatedAt: Date.now(),
      state: {
        ...DEFAULT_OBS_STATE,
        ...incoming,
        product: {
          id: String(incoming.product?.id ?? ''),
          name: String(incoming.product?.name ?? ''),
          price: String(incoming.product?.price ?? ''),
        },
        svg: typeof incoming.svg === 'string' ? incoming.svg : '',
      },
    };

    broadcastObsState(currentObsState);
    res.json({
      ok: true,
      v: currentObsState.v,
      connectedClients: sseClients.size,
    });
  });

  router.get('/api/obs/stream', (req: Request, res: Response) => {
    logFunctionCall('GET /api/obs/stream', { clients: sseClients.size + 1 });
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(currentObsState)}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  return router;
}
