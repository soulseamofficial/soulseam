import { useId } from "react";

/** The SoulBadge medal. Gold when earned, dark outline when not. */
export default function SoulBadgeIcon({ size = 72, locked = false, className = "" }) {
  const id = useId();
  const gold = `url(#${id}-gold)`;
  const ink = locked ? "rgba(255,255,255,0.22)" : "#3b2503";
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      {!locked && (
        <defs>
          <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff3c4" />
            <stop offset="0.3" stopColor="#f0c14b" />
            <stop offset="0.55" stopColor="#a86f12" />
            <stop offset="0.8" stopColor="#f6d778" />
            <stop offset="1" stopColor="#8a5a0c" />
          </linearGradient>
          <radialGradient id={`${id}-face`} cx="0.35" cy="0.28" r="0.85">
            <stop offset="0" stopColor="#fff6d2" />
            <stop offset="0.45" stopColor="#e9b949" />
            <stop offset="1" stopColor="#9c6510" />
          </radialGradient>
        </defs>
      )}
      {/* Stitched edge: 16 petals, like a seam */}
      <g fill={locked ? "rgba(255,255,255,0.05)" : gold} stroke={locked ? "rgba(255,255,255,0.14)" : "none"}>
        {Array.from({ length: 16 }, (_, i) => (
          <circle key={i} cx="50" cy="10" r="8.5" transform={`rotate(${i * 22.5} 50 50)`} />
        ))}
      </g>
      <circle cx="50" cy="50" r="39" fill={locked ? "#121212" : gold} />
      <circle cx="50" cy="50" r="33.5" fill={locked ? "#0b0b0b" : `url(#${id}-face)`} />
      <circle cx="50" cy="50" r="30" fill="none" stroke={ink} strokeWidth="1.3" strokeDasharray="4 3" opacity="0.75" />
      <text
        x="50" y="63" textAnchor="middle" fontSize="38" fontWeight="700" fill={ink}
        style={{ fontFamily: "var(--font-display), serif" }}
      >
        S
      </text>
      <path d="M50 23l1.6 3.4 3.7.4-2.8 2.5.8 3.7-3.3-1.9-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z" fill={ink} />
    </svg>
  );
}
