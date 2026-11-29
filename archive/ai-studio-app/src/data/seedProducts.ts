/**
 * Seed Product Catalog and Bundled Sample F13 SVG for Co-Host
 *
 * Feature Overview:
 * Supplies the initial three live-shopping products required for first-run demos
 * when `localStorage` is empty:
 * - Leather backpack (€129) — pre-loaded with the bundled F13-format labelled
 *   sample backpack SVG (6 parts with leader lines, including multi-line
 *   "Laptop pocket" and "Padded strap").
 * - Wireless headphones (€89) — 5 seller facts, ready for "Make overlay" or
 *   "Use saved drawing".
 * - Espresso machine (€249) — 5 seller facts, ready for "Make overlay" or
 *   "Use saved drawing".
 *
 * Use Cases:
 * - Immediate offline demo capability on the LIVE screen without waiting for
 *   the local F13 server.
 * - Resetting or initializing the seller's catalog in `localStorage`.
 */

import type { Product } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

/**
 * Bundled sample F13 backpack SVG (sourced directly from the Co-Host kit's
 * `sample-backpack.svg`, with multi-line labels and leader lines intact).
 */
export const SAMPLE_BACKPACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" font-family="Helvetica, Arial, sans-serif" font-size="22" fill="#16171d">
<rect width="800" height="800" fill="#ffffff"/>
<path d="M330 150q70-60 140 0" fill="none" stroke="#5b3a29" stroke-width="16" stroke-linecap="round"/>
<rect x="250" y="160" width="300" height="470" rx="70" fill="#9c6b4e" stroke="#3d271b" stroke-width="5"/>
<path d="M265 260q135-50 270 0" fill="none" stroke="#3d271b" stroke-width="5"/>
<circle cx="400" cy="244" r="9" fill="#d9b44a" stroke="#3d271b" stroke-width="3"/>
<rect x="300" y="390" width="200" height="170" rx="30" fill="#b07c5c" stroke="#3d271b" stroke-width="5"/>
<path d="M300 430h200" stroke="#3d271b" stroke-width="4"/>
<rect x="268" y="290" width="18" height="300" rx="9" fill="#d7c7b9" stroke="#3d271b" stroke-width="3"/>
<path d="M550 200q60 120 30 380" fill="none" stroke="#5b3a29" stroke-width="22" stroke-linecap="round"/>
<rect x="255" y="590" width="290" height="40" rx="18" fill="#4a2f21"/>
<line x1="330" y1="120" x2="160" y2="74" stroke="#16171d" stroke-width="2"/><text x="40" y="80">Top handle</text>
<line x1="400" y1="244" x2="620" y2="150" stroke="#16171d" stroke-width="2"/><text x="630" y="152">Main zip</text>
<line x1="277" y1="330" x2="100" y2="294" stroke="#16171d" stroke-width="2"/><text x="20" y="280">Laptop</text><text x="20" y="306">pocket</text>
<line x1="580" y1="420" x2="660" y2="420" stroke="#16171d" stroke-width="2"/><text x="668" y="414">Padded</text><text x="668" y="440">strap</text>
<line x1="400" y1="480" x2="140" y2="520" stroke="#16171d" stroke-width="2"/><text x="20" y="528">Front pocket</text>
<line x1="400" y1="612" x2="560" y2="700" stroke="#16171d" stroke-width="2"/><text x="566" y="708">Leather base</text>
</svg>`;

/**
 * Create a fresh copy of the three seeded Co-Host demo products, each with
 * 5 seller-verified specification facts and a plain-text buy link.
 *
 * @returns An array of three seeded `Product` objects.
 */
export function createSeedProducts(): Product[] {
  logFunctionCall('createSeedProducts');
  return [
    {
      id: 'bag',
      name: 'Leather backpack',
      price: '€129',
      buyLink: 'shop.cohost.demo/leather-backpack',
      facts: [
        'Laptop pocket fits 15 inch laptops with fleece lining',
        'Main zip is heavy-duty YKK solid brass metal',
        'Padded strap uses breathable air-mesh foam',
        'Full-grain leather base is water resistant',
        'Front pocket holds phone, wallet, and keys',
      ],
      generatedPhotoDataUrl: '/assets/backpack_studio_photo.jpg',
      svgs: {
        en: SAMPLE_BACKPACK_SVG,
      },
    },
    {
      id: 'hp',
      name: 'Wireless headphones',
      price: '€89',
      buyLink: 'shop.cohost.demo/wireless-headphones',
      facts: [
        'Bluetooth 5.3 with dual-device multipoint pairing',
        'Active noise cancellation reduces ambient noise up to 38 dB',
        'Up to 40 hours battery life with USB-C fast charge',
        'Memory-foam ear cushions fold flat for travel',
        'Dual-mic beamforming for clear voice calls',
      ],
      svgs: {},
    },
    {
      id: 'esp',
      name: 'Espresso machine',
      price: '€249',
      buyLink: 'shop.cohost.demo/espresso-machine',
      facts: [
        '15-bar Italian pressure pump for rich crema',
        'Stainless steel steam wand froths microfoam for lattes',
        'Fast thermoblock heater reaches brew temp in 35 seconds',
        'Removable 1.4 L water tank with level window',
        '58 mm stainless portafilter with single and double baskets',
      ],
      svgs: {},
    },
  ];
}
