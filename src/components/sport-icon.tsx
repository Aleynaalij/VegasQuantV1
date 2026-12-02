/** The line icon for a sport: the NFL football, the NHL stick and puck, a ball for the rest. */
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
      ) : (
        <>
          <circle cx="16" cy="16" r="13" />
          <path d="M3 16h26M16 3v26M7 6c12 6 12 14 0 20M25 6c-12 6-12 14 0 20" />
        </>
      )}
    </svg>
  );
}
