import { designFixturesEnabled } from "@/lib/burgundy-preview-policy";
import { notFound } from "next/navigation";
import TeamBadge, { emblemKey } from "@/components/team-badge";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

// Representative identifiers per sport, for reviewing the emblem system at real sizes. These are
// the same short factual identifiers the live boards already show; no marks or images.
const SPORTS: [string, string, [string, string][]][] = [
  ["nfl", "NFL", [["Kansas City", "KC"], ["Buffalo", "BUF"], ["Philadelphia", "PHI"], ["Dallas", "DAL"], ["Green Bay", "GB"], ["Baltimore", "BAL"], ["Cleveland", "CLE"], ["Atlanta", "ATL"]]],
  ["nba", "NBA", [["Boston", "BOS"], ["Miami", "MIA"], ["Denver", "DEN"], ["Los Angeles", "LAL"], ["New York", "NYK"], ["Golden State", "GSW"], ["Milwaukee", "MIL"], ["Phoenix", "PHX"]]],
  ["nhl", "NHL", [["Boston", "BOS"], ["Carolina", "CAR"], ["Edmonton", "EDM"], ["Toronto", "TOR"], ["New York", "NYR"], ["Vegas", "VGK"], ["Dallas", "DAL"], ["Florida", "FLA"]]],
  ["ncaab", "NCAAB", [["Alcorn State", ""], ["Florida Gulf Coast", "FGCU"], ["Western Carolina", "WCU"], ["Virginia", "UVA"], ["Duke", "DUKE"], ["Gonzaga", "GONZ"], ["Western Illinois Leathernecks", ""], ["Indiana Hoosiers", "IND"]]],
  ["soccer", "Soccer", [["Arsenal", "ARS"], ["Liverpool", "LIV"], ["Real Madrid", "RMA"], ["Bayern", "FCB"], ["Inter", "INT"], ["PSG", "PSG"], ["Ajax", "AJA"], ["Porto", "POR"]]],
];

/**
 * Design review only: the original VQ team emblems at board size (40px) and small size (30px),
 * per sport, plus the neutral emblem used when a team is genuinely unknown.
 * Off everywhere unless the server sets VQ_DESIGN_FIXTURES=1 (never set in production).
 */
export default function DesignPreviewEmblems() {
  if (!designFixturesEnabled()) notFound();
  return (
    <main className="vq-emblem-review" style={{ maxWidth: 1100, margin: "0 auto", padding: 16, color: "#F5F1F3" }}>
      <h1 style={{ fontSize: 22 }}>VQ team emblems · design review</h1>
      <p style={{ color: "#A998A0" }}>Original shapes, motifs and palettes, keyed by sport + identifier. Same team, same emblem, everywhere.</p>
      {SPORTS.map(([sport, label, teams]) => (
        <section key={sport} aria-label={label} style={{ margin: "18px 0" }}>
          <h2 style={{ fontSize: 13, letterSpacing: ".08em", color: "#A998A0" }}>{label}</h2>
          <ul style={{ display: "flex", flexWrap: "wrap", gap: 14, listStyle: "none", padding: 0 }}>
            {teams.map(([name, abbr]) => (
              <li key={name} data-key={emblemKey({name, abbr, sport}) ?? ""} style={{ display: "grid", justifyItems: "center", gap: 4, width: 70 }}>
                <TeamBadge name={name} abbr={abbr || null} sport={sport} size={40} />
                <TeamBadge name={name} abbr={abbr || null} sport={sport} size={30} />
                <small style={{ fontSize: 10, color: "#A998A0", textAlign: "center" }}>{name}</small>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-label="Unknown" style={{ margin: "18px 0" }}>
        <h2 style={{ fontSize: 13, letterSpacing: ".08em", color: "#A998A0" }}>Unknown team</h2>
        <TeamBadge name="TBD" sport="nfl" size={40} /> <TeamBadge name="" size={30} />
      </section>
    </main>
  );
}


