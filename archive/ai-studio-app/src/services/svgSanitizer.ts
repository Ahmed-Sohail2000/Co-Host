/**
 * Strict SVG Sanitizer for Co-Host (Aikido Security Layer)
 *
 * Feature Overview:
 * Treats every F13-generated, cached, or user-uploaded SVG as untrusted input.
 * Provides both a pure string sanitizer (testable in Node without DOM) and a
 * DOMParser sanitizer for mounting safe SVG elements in the browser.
 * Removes `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`,
 * `<a>`, `<style>` directives containing `@import`/`javascript:`, all inline
 * `on*` event attributes, all `javascript:` / `vbscript:` / `data:text/html`
 * URIs, and any external `href`/`xlink:href` references (only internal `#id`
 * fragments are kept). Normalizes `viewBox` and clears fixed `width`/`height`
 * so the SVG scales responsively inside the host preview and OBS overlay.
 *
 * Use Cases:
 * - Sanitizing every SVG returned by `/api/draw` (product overlays and charts).
 * - Sanitizing cached drawings fetched from `/api/cache/{id}` or uploaded files.
 * - Guaranteeing no executable payloads reach the host panel or OBS overlay.
 */

import { logFunctionCall } from '../utils/logger.ts';

const DANGEROUS_TAG_BLOCK_REGEX =
  /<\s*(script|foreignObject|iframe|object|embed|applet)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_SELF_CLOSING_REGEX =
  /<\s*(script|foreignObject|iframe|object|embed|applet)\b[^>]*\/?\s*>/gi;
const ANCHOR_OPEN_CLOSE_REGEX = /<\/?\s*a\b[^>]*>/gi;
const INLINE_EVENT_ATTR_REGEX = /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const DANGEROUS_URI_ATTR_REGEX =
  /\s+([a-z0-9_:-]+)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi;
const EXTERNAL_HREF_REGEX =
  /\s+(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi;
const STYLE_IMPORT_REGEX = /@import\b[^;]*;?/gi;
const STYLE_EXPR_REGEX = /expression\s*\([^)]*\)/gi;

/**
 * Pure string-based SVG sanitizer usable both in Node unit tests and prior to
 * DOM parsing. Removes dangerous tags, anchor wrappers, event handlers, script
 * URIs, and external `href` links, and ensures a valid `viewBox`.
 *
 * @param rawSvg - Raw untrusted SVG markup string.
 * @returns Sanitized SVG string ready for safe parsing or state syncing.
 */
export function sanitizeSvgString(rawSvg: string): string {
  logFunctionCall('sanitizeSvgString', { length: rawSvg?.length ?? 0 });

  if (!rawSvg || typeof rawSvg !== 'string') {
    throw new Error('SVG content is empty or invalid.');
  }

  let cleaned = rawSvg.trim();

  // Extract the <svg>...</svg> fragment if wrapped in markdown fences or prose.
  const svgMatch = cleaned.match(/<svg\b[\s\S]*<\/svg>/i);
  if (!svgMatch) {
    throw new Error('Input does not contain a valid <svg> element.');
  }
  cleaned = svgMatch[0];

  // Strip dangerous executable or embedded elements and anchor wrappers.
  cleaned = cleaned
    .replace(DANGEROUS_TAG_BLOCK_REGEX, '')
    .replace(DANGEROUS_SELF_CLOSING_REGEX, '')
    .replace(ANCHOR_OPEN_CLOSE_REGEX, '')
    .replace(INLINE_EVENT_ATTR_REGEX, '')
    .replace(DANGEROUS_URI_ATTR_REGEX, '')
    .replace(EXTERNAL_HREF_REGEX, '')
    .replace(STYLE_IMPORT_REGEX, '')
    .replace(STYLE_EXPR_REGEX, '');

  // Ensure root <svg> has viewBox and no rigid width/height attributes.
  cleaned = cleaned.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const hasViewBox = /\bviewBox\s*=/i.test(attrs);
    const widthMatch = attrs.match(/\bwidth\s*=\s*["']?([\d.]+)/i);
    const heightMatch = attrs.match(/\bheight\s*=\s*["']?([\d.]+)/i);

    let nextAttrs = attrs
      .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

    if (!hasViewBox) {
      const w = widthMatch ? parseFloat(widthMatch[1]) || 800 : 800;
      const h = heightMatch ? parseFloat(heightMatch[1]) || 800 : 800;
      nextAttrs += ` viewBox="0 0 ${w} ${h}"`;
    }

    return `<svg${nextAttrs}>`;
  });

  return cleaned;
}

/**
 * Parse and sanitize an untrusted SVG string using the browser's `DOMParser`
 * after running the pure string sanitizer, returning a live `SVGSVGElement`
 * safe to mount in the document.
 *
 * @param rawSvg - Raw SVG string from F13, cache, or file upload.
 * @returns Sanitized `SVGSVGElement` imported into the active document.
 */
export function sanitizeSvgToElement(rawSvg: string): SVGSVGElement {
  logFunctionCall('sanitizeSvgToElement', { length: rawSvg?.length ?? 0 });

  const safeText = sanitizeSvgString(rawSvg);
  const doc = new DOMParser().parseFromString(safeText, 'image/svg+xml');
  const root = doc.documentElement;

  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error('Failed to parse sanitized SVG markup.');
  }

  // Second defense-in-depth pass directly on the parsed DOM tree.
  root
    .querySelectorAll('script, foreignObject, iframe, object, embed, applet')
    .forEach((node) => node.remove());

  root.querySelectorAll('a').forEach((anchor) => {
    anchor.replaceWith(...Array.from(anchor.childNodes));
  });

  root.querySelectorAll('*').forEach((node) => {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      const isEvent = name.startsWith('on');
      const isDangerousScheme = /^(?:javascript|vbscript):|data:text\/html/i.test(val);
      const isExternalHref =
        (name === 'href' || name === 'xlink:href') && !val.startsWith('#');
      if (isEvent || isDangerousScheme || isExternalHref) {
        node.removeAttribute(attr.name);
      }
    }
  });

  if (!root.getAttribute('viewBox')) {
    const w = parseFloat(root.getAttribute('width') || '800') || 800;
    const h = parseFloat(root.getAttribute('height') || '800') || 800;
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  root.removeAttribute('width');
  root.removeAttribute('height');

  return document.importNode(root, true) as unknown as SVGSVGElement;
}
