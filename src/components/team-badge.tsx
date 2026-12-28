/**
 * Original Vegas Quant team emblems, drawn from the shared model in lib/team-emblem.ts (the
 * same model server-side exports use). Identity rules, palettes, shapes and motifs live there;
 * this component only renders them. Nothing is fetched and no league or club mark is used.
 */
import { useId } from "react";
import { emblemModel } from "@/lib/team-emblem";

export { badgeText, emblemKey, emblemModel } from "@/lib/team-emblem";

export default function TeamBadge({
  name,
  abbr,
  sport,
  espnId,
  size = 40,
  className,
}: {
  name: string;
  abbr?: string | null;
  /** The team's league, so the same code in two sports gets two emblems. */
  sport?: string | null;
  /** ESPN's team ID: the identity for college and soccer teams (ignored for NFL/NBA/NHL codes). */
  espnId?: string | number | null;
  size?: number;
  /** Extra classes for the host layout, so older desk rules keep sizing the mark. */
  className?: string;
}) {
  const clip = `vqe${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const m = emblemModel({ name, abbr, sport, espnId });
  const cls = className ? `vq-team-badge ${className}` : "vq-team-badge";
  if (m.unknown)
    // No verified identity: the neutral VQ emblem with the team's letters, never an invented look.
    return (
      <svg className={cls} data-unknown="" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        <circle cx={20} cy={20} r={18} fill="#22131A" stroke="#D4A24C" strokeWidth={1.5} strokeDasharray="3 2.5" />
        <text
          x={20}
          y={20.5}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#D4A24C"
          fontSize={m.fontSize}
          textLength={m.textLength ?? undefined}
          lengthAdjust={m.textLength == null ? undefined : "spacingAndGlyphs"}
          fontWeight={800}
        >
          {m.label}
        </text>
      </svg>
    );
  return (
    <svg className={cls} data-emblem={m.key} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <path d={m.shape} />
        </clipPath>
      </defs>
      <path d={m.shape} fill={m.field} />
      <g clipPath={`url(#${clip})`}>
        {m.motif.map(({ tag: Tag, attrs }, i) => {
          const { "stroke-width": strokeWidth, ...rest } = attrs;
          return <Tag key={i} {...rest} strokeWidth={strokeWidth} />;
        })}
      </g>
      <path d={m.shape} fill="none" stroke={m.accent} strokeWidth={1.6} />
      <text
        x={20}
        y={20.5}
        textAnchor="middle"
        dominantBaseline="central"
        fill={m.ink}
        stroke={m.field}
        strokeWidth={2.4}
        paintOrder="stroke"
        fontSize={m.fontSize}
        textLength={m.textLength ?? undefined}
        lengthAdjust={m.textLength == null ? undefined : "spacingAndGlyphs"}
        fontWeight={850}
      >
        {m.label}
      </text>
    </svg>
  );
}
