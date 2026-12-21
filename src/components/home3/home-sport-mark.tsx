import type { Sport } from "@/lib/sports";

// Local artwork keeps the same colors even on devices without color emoji fonts.
function artwork(sport: Sport | "soccer" | "ufc" | "boxing") {
  switch (sport) {
    case "nfl":
      return (
        <g transform="rotate(-44 12 12)">
          <path fill="#ad5432" d="M.4 12C4 2.5 20 2.5 23.6 12 20 21.5 4 21.5.4 12Z" />
          <path fill="#79371f" d="M.4 12Q12 18 23.6 12C20 21.5 4 21.5.4 12Z" />
          <path stroke="#ffedda" strokeWidth="2" d="M5 7.5v9m14-9v9" />
          <path stroke="#fff" strokeLinecap="round" strokeWidth="1.25" d="M8 11h8m-6-1.5v3m2-3v3m2-3v3" />
        </g>
      );
    case "nba":
      return (
        <g transform="rotate(-26 12 12)">
          <circle cx="12" cy="12" r="11" fill="#e88143" />
          <path fill="#c15b30" d="M2 16Q17 22 21 6A11 11 0 0 1 2 16" />
          <path fill="none" stroke="#512719" strokeWidth="1.4" d="M1 12h22M12 1v22M4 4.5Q13 12 4 19.5M20 4.5Q11 12 20 19.5" />
        </g>
      );
    case "nhl":
      return (
        <>
          <path fill="none" stroke="#e7be98" strokeWidth="3" strokeLinecap="round" d="M20 2 10 18Q9 20 7 20H2" />
          <path stroke="#e5e4ed" strokeWidth="4" strokeLinecap="round" d="M7 20H2" />
          <rect x="14" y="18" width="9" height="4" rx="2" fill="#777486" />
          <ellipse cx="18.5" cy="18" rx="4.5" ry="1.6" fill="#bbb8c4" />
        </>
      );
    case "ncaab":
      return (
        <>
          <path fill="#516478" d="M5 11h14v6Q12 22 5 17Z" />
          <path fill="#364456" stroke="#8697a9" d="m1 9 11-5 11 5-11 5Z" />
          <path fill="none" stroke="#f5bd55" strokeWidth="1.6" d="M12 9 4 12v8" />
        </>
      );
    case "soccer":
      return (
        <>
          <circle cx="12" cy="12" r="11" fill="#f6f3ec" />
          <path fill="#292733" d="m12 7 5 4-2 5H9l-2-5ZM8 2l4 2 4-2Q12 0 8 2M1 10l4 1-1-6ZM23 10l-4 1 1-6ZM3 18h5v4ZM21 18h-5v4Z" />
          <path stroke="#58515b" d="M12 4v4m-8 3h4m8 0h4M8 19l2-4m6 4-2-4" />
        </>
      );
    case "ufc":
    case "boxing":
      return (
        <g transform={sport === "boxing" ? "translate(24 0) scale(-1 1)" : undefined}>
          <path fill="#d63548" d="M6 18C0 14 1 5 7 3Q21 0 19 11Q23 10 22 14L16 19Z" />
          <path fill="none" stroke="#ff8583" strokeWidth="2" strokeLinecap="round" d="M5 9q1-5 7-4" />
          <path fill="#992235" d="M6 17h11v5H6z" />
          <path stroke="#ffe6df" strokeWidth="2" d="M9 19.5h5" />
        </g>
      );
  }
}

export default function HomeSportMark({ sport }: { sport: Parameters<typeof artwork>[0] }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="h3-mark">
      {artwork(sport)}
    </svg>
  );
}
