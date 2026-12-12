/** The line icon for a sport: the NFL football, the NHL stick and puck, a soccer ball, a UFC glove, a boxing glove, a ball for the rest. */
export default function SportIcon({ sport, className }: { sport: string; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      {sport === "nfl" ? (
        <g transform="rotate(38 16 16)">
          <ellipse cx="16" cy="16" rx="8" ry="13" />
          <path d="M16 9v14M12 12h8M12 16h8M12 20h8" />
        </g>
      ) : sport === "nhl" ? (
        <>
          <path d="m25 4-13 20H4v4h10L28 6" />
          <ellipse cx="25" cy="27" rx="4" ry="2" />
        </>
      ) : sport === "ufc" ? (
        <>
          <path d="M9 14V9a4 4 0 0 1 4-4h6a5 5 0 0 1 5 5v7a7 7 0 0 1-7 7h-3a5 5 0 0 1-5-5z" />
          <path d="M9 14h9M13 5v4M9 24v4h11v-4" />
        </>
      ) : sport === "boxing" ? (
        <>
          <path d="M10 15a8 8 0 0 1 8-8h3a6 6 0 0 1 6 6v6a7 7 0 0 1-7 7h-6a4 4 0 0 1-4-4z" />
          <path d="M10 15a4 4 0 0 1 4-4h2M11 26v3h10v-3M17 11v5" />
        </>
      ) : sport === "soccer" ? (
        <>
          <circle cx="16" cy="16" r="13" />
          <path d="m16 11 4.8 3.5-1.8 5.6h-6l-1.8-5.6zM16 11V3.5M20.8 14.5l7-2.3M19 20.1l4.3 6M13 20.1l-4.3 6M11.2 14.5l-7-2.3" />
        </>
      ) : (
        <>
          <circle cx="16" cy="16" r="13" />
          <path d="M3 16h26M16 3v26M7 6c12 6 12 14 0 20M25 6c-12 6-12 14 0 20" />
        </>
      )}
    </svg>
  );
}
