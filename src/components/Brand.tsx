import Link from "next/link";

/**
 * The AuxDuel mark: two waveforms meeting head-on (Song A pink from the left, Song B cyan from the
 * right) with a gold spark where they clash. Pure SVG, crisp at any size.
 */
export function DuelMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  // Bar heights (out of 24) for each side, tallest next to the clash point.
  const a = [6, 10, 7, 14, 18];
  const b = [18, 14, 7, 10, 6];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="8" fill="#201C2A" stroke="#3A3449" />
      {a.map((h, i) => (
        <rect key={`a${i}`} x={3 + i * 2.4} y={16 - h / 2} width="1.6" height={h} rx="0.8" fill="#F45B93" />
      ))}
      {b.map((h, i) => (
        <rect key={`b${i}`} x={18.6 + i * 2.4} y={16 - h / 2} width="1.6" height={h} rx="0.8" fill="#62D8F5" />
      ))}
      <path d="M16 7.5 L17.6 14.4 L16 13.6 L17.2 24.5 L14.4 15.8 L16 16.6 Z" fill="#FFD166" />
    </svg>
  );
}

/** Mark + wordmark, linking home. */
export function Wordmark({ size = "md", href = "/" }: { size?: "sm" | "md" | "lg"; href?: string | null }) {
  const px = size === "lg" ? 44 : size === "md" ? 30 : 24;
  const text = size === "lg" ? "text-4xl sm:text-5xl" : size === "md" ? "text-xl" : "text-lg";
  const inner = (
    <span className="inline-flex items-center gap-2">
      <DuelMark size={px} />
      <span className={`font-display font-bold ${text}`}>
        <span className="text-side-a">Aux</span>
        <span className="text-side-b">Duel</span>
      </span>
    </span>
  );
  return href ? (
    <Link href={href} aria-label="AuxDuel home" className="shrink-0">
      {inner}
    </Link>
  ) : (
    inner
  );
}
