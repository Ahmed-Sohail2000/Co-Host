/**
 * Original Co-Host Brand Mark (Two Overlapping Speech Bubbles Forming a Play Triangle)
 *
 * Feature Overview:
 * Renders the custom Co-Host vector emblem specified in the brand palette:
 * two overlapping live-chat speech bubbles whose negative-space intersection
 * forms a clean play triangle in electric teal (`#19E3C4`), paired optionally
 * with the Inter Tight wordmark.
 *
 * Use Cases:
 * - Navigation rail home mark, dashboard top header, and Credits screen branding.
 */

interface CoHostLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Render the Co-Host speech-bubble + play-triangle SVG brand mark.
 *
 * @param props - Optional pixel size, wordmark toggle, and extra CSS classes.
 * @returns Accessible inline SVG emblem.
 */
export function CoHostLogo({ size = 34, showWordmark = false, className = '' }: CoHostLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="40" height="40" rx="12" fill="url(#cohostMarkBg)" />
        {/* Back speech bubble (Indigo-tinted glass) */}
        <path
          d="M11 10.5C11 9.11929 12.1193 8 13.5 8H28.5C29.8807 8 31 9.11929 31 10.5V21.5C31 22.8807 29.8807 24 28.5 24H25L29 28.5L21.5 24H13.5C12.1193 24 11 22.8807 11 21.5V10.5Z"
          fill="#5B6CFF"
          fillOpacity="0.45"
        />
        {/* Front speech bubble (Electric Teal) */}
        <path
          d="M8.5 14C8.5 12.6193 9.61929 11.5 11 11.5H25C26.3807 11.5 27.5 12.6193 27.5 14V24.5C27.5 25.8807 26.3807 27 25 27H16.5L10.5 31.5V27H11C9.61929 27 8.5 25.8807 8.5 24.5V14Z"
          fill="#19E3C4"
        />
        {/* Play triangle cut inside overlapping intersection */}
        <path d="M16.2 15.6L22.8 19.3L16.2 23V15.6Z" fill="#0B0D12" />
        <defs>
          <linearGradient id="cohostMarkBg" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1A1E27" />
            <stop offset="1" stopColor="#0B0D12" />
          </linearGradient>
        </defs>
      </svg>
      {showWordmark && (
        <span className="font-display text-base font-bold tracking-tight text-[#12151C] dark:text-white whitespace-nowrap">
          Co-Host
        </span>
      )}
    </span>
  );
}
