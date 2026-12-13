"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import {
  nbaBox,
  nbaPlayText,
  type NbaEvent,
  type NbaReplay,
} from "@/lib/game-sim/nba-replay";
import { frameMs, seek, SPEEDS, step, START, toggle, type Playback, type Speed } from "@/lib/game-sim/playback";
import { matchKits, NBA_COLORS, type Kit } from "@/lib/team-colors";

/**
 * NBA game replay (REPLAY-003): the court, every shot where it was taken, the ball to the rim,
 * the score, a lead chart, the box score and the plays, all from the recorded play-by-play.
 * Only what the plays record is drawn: shots have locations; rebounds, fouls and turnovers don't,
 * so they show as the play on screen, not as a spot on the floor.
 */
const RIM = 41.75;
const periodText = (p: number) => (p <= 4 ? `Q${p}` : p === 5 ? "OT" : `OT${p - 4}`);
const clockText = (s: number) => {
  const whole = Math.floor(s);
  if (s < 60 && s % 1) return `${s.toFixed(1)}`;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};
const lastName = (n: string) => n.split(" ").slice(1).join(" ") || n;
const initials = (n: string) =>
  n
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
const headshot = (id: string) => `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return reduced;
}

export default function NbaReplayView({
  replay,
  initial,
}: {
  replay: NbaReplay;
  initial?: Playback;
}) {
  const { events } = replay;
  const { home, away } = replay.game.teams;
  const kits = useMemo(() => matchKits(NBA_COLORS, home.abbr, away.abbr), [home.abbr, away.abbr]);
  const [pb, setPb] = useState<Playback>(initial ?? START);
  const [speed, setSpeed] = useState<Speed>(2);
  const systemReduced = useReducedMotion();
  const [reduceChoice, setReduceChoice] = useState<boolean | null>(null);
  const reduced = reduceChoice ?? systemReduced;
  const [tab, setTab] = useState<"box" | "plays">("box");
  const [shotsOf, setShotsOf] = useState<"both" | "home" | "away">("both");
  const frame = useRef(0);
  const { index, progress, playing } = pb;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      setPb((s) => step(s, frameMs(dt), speed, events.length));
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, speed, events.length]);

  const go = (i: number) => setPb(seek(i, events.length));
  const t = reduced ? 1 : Math.min(1, Math.max(0, progress));
  const done = reduced || progress >= 1;
  const event = events[index];
  const score = done ? event.score_after : event.score_before;
  const clock = done ? event.clock_after_s : event.clock_before_s;
  const final = done && index === events.length - 1;
  const box = useMemo(() => nbaBox(replay, done ? index : index - 1), [replay, index, done]);
  const recent = events.slice(Math.max(0, index - 4), index).reverse();
  const periods = [...new Set(events.map((e) => e.period))];
  const shots = useMemo(
    () => events.slice(0, index).filter((e) => e.kind === "shot" && e.x != null && e.team && (shotsOf === "both" || e.team === shotsOf)),
    [events, index, shotsOf],
  );
  const scoringRun = done && event.made && event.team ? event.score_after[event.team] - event.score_before[event.team] : 0;

  return (
    <section className="sim nba" aria-label="NBA game replay">
      <header className="nba-head">
        <span className="nba-mode">Game replay</span>
        <h2>
          {away.abbr} at {home.abbr}
        </h2>
        <p>
          {away.name} at {home.name}
        </p>
      </header>

      <div className="nba-board" aria-live="polite">
        <TeamScore kit={kits.away} abbr={away.abbr} score={score.away} lead={score.away > score.home} />
        <div className="nba-clock">
          <b>{final ? "Final" : periodText(event.period)}</b>
          <span>{final ? (event.period > 4 ? periodText(event.period) : "") : clockText(clock)}</span>
        </div>
        <TeamScore kit={kits.home} abbr={home.abbr} score={score.home} lead={score.home > score.away} />
      </div>
      <p className="sim-final" role="status">
        {final ? (
          <>
            Final · {away.abbr} {replay.game.final.away}, {home.abbr} {replay.game.final.home}
          </>
        ) : (
          <button type="button" onClick={() => go(events.length - 1)}>
            Skip to final
          </button>
        )}
      </p>

      <div className="nba-stage">
        <Court
          replay={replay}
          kits={kits}
          event={event}
          t={t}
          done={done}
          shots={shots}
          scored={scoringRun}
        />
        <PlayPill replay={replay} kits={kits} event={event} />
      </div>

      <div className="nba-filter" role="radiogroup" aria-label="Shots shown">
        {(
          [
            ["both", "All shots"],
            ["away", away.abbr],
            ["home", home.abbr],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={shotsOf === id}
            className={shotsOf === id ? "on" : ""}
            onClick={() => setShotsOf(id)}
          >
            {label}
          </button>
        ))}
        <span className="nba-legend" aria-hidden="true">
          <i className="made" /> made <i className="miss">×</i> missed
        </span>
      </div>

      <div className="sim-ticker" aria-live="polite">
        <p className="sim-now">
          <span>
            {periodText(event.period)} {clockText(event.clock_after_s)}
          </span>{" "}
          {nbaPlayText(replay, event)}
        </p>
        {recent.length > 0 && (
          <ol className="sim-recent" aria-label="Previous plays">
            {recent.map((e) => (
              <li key={e.sequence}>{nbaPlayText(replay, e)}</li>
            ))}
          </ol>
        )}
      </div>

      <div className="sim-controls" role="group" aria-label="Playback">
        <button type="button" aria-label="Previous play" onClick={() => go(index - 1)} disabled={index === 0}>
          <SkipBack size={18} />
        </button>
        <button
          type="button"
          className="sim-play"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => setPb((s) => toggle(s, events.length))}
        >
          {playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <button
          type="button"
          aria-label="Next play"
          onClick={() => go(index + 1)}
          disabled={index >= events.length - 1}
        >
          <SkipForward size={18} />
        </button>
        <div className="sim-speed" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={speed === s}
              className={speed === s ? "on" : ""}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
        <button
          type="button"
          className="sim-motion"
          aria-label="Reduce motion"
          aria-pressed={reduced}
          onClick={() => setReduceChoice(!reduced)}
        >
          {reduced ? "Still" : "Motion"}
        </button>
      </div>
      <label className="sim-scrub">
        <span>
          Play {index + 1} of {events.length}
        </span>
        <input
          type="range"
          min={0}
          max={events.length - 1}
          value={index}
          aria-label="Choose play"
          onChange={(e) => go(Number(e.target.value))}
        />
      </label>
      <div className="sim-quarters" role="group" aria-label="Jump to quarter">
        {periods.map((q) => (
          <button
            key={q}
            type="button"
            className={event.period === q ? "on" : ""}
            onClick={() => go(events.findIndex((e) => e.period === q))}
          >
            {periodText(q)}
          </button>
        ))}
      </div>

      <LeadChart replay={replay} kits={kits} index={index} onPick={go} />

      <div className="sim-tabs" role="tablist" aria-label="Game details">
        {(
          [
            ["box", "Box score"],
            ["plays", `All ${events.length} plays`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="nba-panel"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="nba-panel" role="tabpanel" className="nba-panel">
        {tab === "box" ? (
          (["away", "home"] as const).map((s) => (
            <BoxTable
              key={s}
              name={replay.game.teams[s].name}
              kit={kits[s]}
              lines={box.filter((l) => l.team === s)}
            />
          ))
        ) : (
          <ol className="nba-plays">
            {events.map((e) => (
              <li key={e.sequence} className={e.sequence === index ? "on" : ""}>
                <button type="button" onClick={() => go(e.sequence)}>
                  <span>
                    {periodText(e.period)} {clockText(e.clock_after_s)}
                  </span>
                  <span>{nbaPlayText(replay, e)}</span>
                  <b>
                    {e.score_after.away}-{e.score_after.home}
                  </b>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <footer className="sim-meta">
        <p className="sim-credit">
          Play-by-play data:{" "}
          <a href={replay.source.url} rel="noreferrer" target="_blank">
            {replay.source.provider}
          </a>{" "}
          ({replay.source.license}), collected from ESPN · retrieved {replay.source.retrieved_at.slice(0, 10)}
        </p>
        <p>
          Play descriptions are written from the data, not copied. Not affiliated with or endorsed by the NBA, ESPN or
          SportsDataverse.
        </p>
        <p>Replay of a finished game · not a pick · no prediction.</p>
      </footer>
    </section>
  );
}

function TeamScore({ kit, abbr, score, lead }: { kit: Kit; abbr: string; score: number; lead: boolean }) {
  return (
    <div className={`nba-team${lead ? " lead" : ""}`} style={{ "--kit": kit.fill, "--trim": kit.trim, "--ink": kit.text } as React.CSSProperties}>
      <span>{abbr}</span>
      <b>{score}</b>
    </div>
  );
}

function Avatar({ id, name, kit, r, cx, cy }: { id: string; name: string; kit: Kit; r: number; cx: number; cy: number }) {
  const clip = `nba-clip-${id}-${r}`;
  return (
    <g className="nba-avatar">
      <clipPath id={clip}>
        <circle cx={cx} cy={cy} r={r} />
      </clipPath>
      <circle cx={cx} cy={cy} r={r + 0.35} style={{ fill: kit.trim }} />
      <circle cx={cx} cy={cy} r={r} style={{ fill: kit.fill }} />
      <text x={cx} y={cy} className="nba-avatar-ini" style={{ fill: kit.text, fontSize: r * 0.9 }}>
        {initials(name)}
      </text>
      <image
        href={headshot(id)}
        x={cx - r * 1.35}
        y={cy - r * 1.05}
        width={r * 2.7}
        height={r * 2}
        clipPath={`url(#${clip})`}
        preserveAspectRatio="xMidYMin slice"
      />
    </g>
  );
}

function Court({
  replay,
  kits,
  event,
  t,
  done,
  shots,
  scored,
}: {
  replay: NbaReplay;
  kits: { home: Kit; away: Kit };
  event: NbaEvent;
  t: number;
  done: boolean;
  shots: NbaEvent[];
  scored: number;
}) {
  const { home, away } = replay.game.teams;
  const live = (event.kind === "shot" || event.kind === "free_throw") && event.x != null && event.y != null && event.team;
  const shooter = live ? event.players.find((p) => p.role === "shooter") : undefined;
  const rimX = event.x != null && event.x >= 0 ? RIM : -RIM;
  // The ball flies from the shot spot to the rim; a miss kicks off the rim at the end.
  const k = Math.min(1, t / 0.8);
  const bx = live ? event.x! + (rimX - event.x!) * k : 0;
  const by = live ? event.y! * (1 - k) : 0;
  const lift = Math.sin(Math.PI * k);
  const off = live && !event.made && t > 0.8 ? (t - 0.8) * 5 : 0;
  const label = shooter
    ? `${lastName(shooter.name)} ${event.kind === "free_throw" ? "free throw" : event.value === 3 ? "3PT" : "2PT"}`
    : "";
  return (
    <svg
      className="nba-court"
      viewBox="-48 -26 96 52"
      role="img"
      aria-label={
        live && shooter
          ? `${shooter.name} ${event.made ? "makes" : "misses"} a shot`
          : `${away.abbr} at ${home.abbr} court`
      }
    >
      <defs>
        <linearGradient id="nba-wood" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#d9a466" />
          <stop offset="0.5" stopColor="#c98f52" />
          <stop offset="1" stopColor="#b97d43" />
        </linearGradient>
        <radialGradient id="nba-glow">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="-48" y="-26" width="96" height="52" rx="1.5" className="nba-apron" />
      <rect x="-47" y="-25" width="94" height="50" fill="url(#nba-wood)" />
      {Array.from({ length: 33 }, (_, i) => (
        <line key={i} className="nba-plank" x1="-47" x2="47" y1={-25 + i * 1.5625} y2={-25 + i * 1.5625} />
      ))}
      {/* Each team's paint in its colors, at the basket it shoots at. */}
      <rect x="28" y="-8" width="19" height="16" style={{ fill: kits.home.fill }} className="nba-paint" />
      <rect x="-47" y="-8" width="19" height="16" style={{ fill: kits.away.fill }} className="nba-paint" />
      <circle cx="0" cy="0" r="6" style={{ fill: kits.home.fill }} className="nba-paint" />
      <g className="nba-lines">
        <rect x="-47" y="-25" width="94" height="50" />
        <line x1="0" x2="0" y1="-25" y2="25" />
        <circle cx="0" cy="0" r="6" />
        <circle cx="0" cy="0" r="2" />
        <rect x="28" y="-8" width="19" height="16" />
        <rect x="-47" y="-8" width="19" height="16" />
        <path d="M28,-6 A6,6 0 0 0 28,6" />
        <path d="M-28,-6 A6,6 0 0 1 -28,6" />
        <path d="M28,-6 A6,6 0 0 1 28,6" className="dash" />
        <path d="M-28,-6 A6,6 0 0 0 -28,6" className="dash" />
        <path d="M47,-22 L32.8,-22 A23.75,23.75 0 0 0 32.8,22 L47,22" />
        <path d="M-47,-22 L-32.8,-22 A23.75,23.75 0 0 1 -32.8,22 L-47,22" />
        <path d="M41.75,-4 A4,4 0 0 0 41.75,4" />
        <path d="M-41.75,-4 A4,4 0 0 1 -41.75,4" />
        <line x1="43" x2="43" y1="-3" y2="3" className="board" />
        <line x1="-43" x2="-43" y1="-3" y2="3" className="board" />
      </g>
      <circle cx={RIM} cy="0" r="0.75" className={`nba-rim${done && live && event.made && rimX > 0 ? " hit" : ""}`} />
      <circle cx={-RIM} cy="0" r="0.75" className={`nba-rim${done && live && event.made && rimX < 0 ? " hit" : ""}`} />
      <text x="0" y="0.2" className="nba-center" style={{ fill: kits.home.text }}>
        {home.abbr}
      </text>
      <text x="37.5" y="-23" className="nba-end" style={{ fill: kits.home.fill }}>
        {home.abbr} ▶
      </text>
      <text x="-37.5" y="-23" className="nba-end" style={{ fill: kits.away.fill }}>
        ◀ {away.abbr}
      </text>

      {shots.map((e) =>
        e.made ? (
          <circle
            key={e.sequence}
            cx={e.x!}
            cy={e.y!}
            r="0.85"
            className="nba-shot made"
            style={{ fill: kits[e.team!].fill, stroke: kits[e.team!].trim }}
          />
        ) : (
          <g key={e.sequence} className="nba-shot miss" style={{ stroke: kits[e.team!].fill }} transform={`translate(${e.x} ${e.y})`}>
            <line x1="-0.6" x2="0.6" y1="-0.6" y2="0.6" />
            <line x1="-0.6" x2="0.6" y1="0.6" y2="-0.6" />
          </g>
        ),
      )}

      {live && (
        <g className="nba-live">
          {t > 0 && t < 1 && (
            <line className="nba-trail" x1={event.x!} y1={event.y!} x2={bx} y2={by} style={{ stroke: kits[event.team!].trim }} />
          )}
          {shooter && (
            <g transform={`translate(0 0)`}>
              <Avatar id={shooter.id} name={shooter.name} kit={kits[event.team!]} r={2.6} cx={event.x!} cy={event.y!} />
              <text x={event.x!} y={event.y! + (event.y! > 18 ? -3.6 : 4.4)} className="nba-tag">
                {label}
              </text>
            </g>
          )}
          {t < 1 && (
            <g transform={`translate(${bx + (rimX > 0 ? -off : off)} ${by + off * 0.6})`}>
              <circle r={1.6 + lift * 1.4} fill="url(#nba-glow)" opacity={0.5} />
              <circle r={0.75 + lift * 0.55} className="nba-ball" />
            </g>
          )}
          {done && event.made && scored > 0 && (
            <>
              <circle cx={rimX} cy="0" r="3.2" className="nba-pulse" style={{ stroke: kits[event.team!].fill }} />
              <text x={rimX > 0 ? rimX - 6 : rimX + 6} y="-5" className="nba-plus" style={{ fill: kits[event.team!].fill, stroke: kits[event.team!].trim }}>
                +{scored}
              </text>
            </>
          )}
          {done && !event.made && (
            <text x={rimX > 0 ? rimX - 6 : rimX + 6} y="-5" className="nba-plus miss">
              Miss
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

/** The play on screen when it has no spot on the floor (rebound, foul, turnover, timeout…). */
function PlayPill({ replay, kits, event }: { replay: NbaReplay; kits: { home: Kit; away: Kit }; event: NbaEvent }) {
  if (event.kind === "shot" || event.kind === "free_throw") return null;
  const p = event.players[0];
  const kit = event.team ? kits[event.team] : null;
  const label = {
    rebound: /offensive/i.test(event.label) ? "Offensive rebound" : "Rebound",
    turnover: "Turnover",
    foul: "Foul",
    violation: "Violation",
    timeout: "Timeout",
    jump_ball: "Jump ball",
    period_end: `End of ${periodText(event.period)}`,
    other: event.label,
    shot: "",
    free_throw: "",
  }[event.kind];
  return (
    <div className="nba-pill" style={kit ? ({ "--kit": kit.fill, "--trim": kit.trim, "--ink": kit.text } as React.CSSProperties) : undefined}>
      {p && kit ? (
        <span className="nba-pill-face">
          <em>{initials(p.name)}</em>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={headshot(p.id)} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />
        </span>
      ) : null}
      <span>
        <small>{label}</small>
        <b>{p ? p.name : event.team ? replay.game.teams[event.team].name : ""}</b>
      </span>
    </div>
  );
}

/** The lead through the game: above the line the home team leads, below the away team. */
function LeadChart({
  replay,
  kits,
  index,
  onPick,
}: {
  replay: NbaReplay;
  kits: { home: Kit; away: Kit };
  index: number;
  onPick: (i: number) => void;
}) {
  const W = 300,
    H = 70;
  const total = (p: number) => (p <= 4 ? (p - 1) * 720 : 2880 + (p - 5) * 300);
  const len = (p: number) => (p <= 4 ? 720 : 300);
  const last = replay.events[replay.events.length - 1];
  const end = total(last.period) + len(last.period);
  const pts = replay.events.map((e) => ({
    x: ((total(e.period) + len(e.period) - e.clock_after_s) / end) * W,
    m: e.score_after.home - e.score_after.away,
  }));
  const max = Math.max(5, ...pts.map((p) => Math.abs(p.m)));
  const y = (m: number) => H / 2 - (m / max) * (H / 2 - 4);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${y(p.m).toFixed(1)}`).join("");
  const area = `M0,${H / 2}${pts.map((p) => `L${p.x.toFixed(1)},${y(p.m).toFixed(1)}`).join("")}L${W},${H / 2}Z`;
  const cur = pts[index];
  const biggest = (s: "home" | "away") => Math.max(0, ...pts.map((p) => (s === "home" ? p.m : -p.m)));
  const { home, away } = replay.game.teams;
  return (
    <figure className="nba-lead">
      <figcaption>
        <span>Lead</span>
        <small>
          Biggest: {home.abbr} {biggest("home")} · {away.abbr} {biggest("away")}
        </small>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Lead chart. Biggest lead ${home.abbr} ${biggest("home")}, ${away.abbr} ${biggest("away")}`}
        onClick={(ev) => {
          const r = ev.currentTarget.getBoundingClientRect();
          const x = ((ev.clientX - r.left) / r.width) * W;
          let best = 0;
          pts.forEach((p, i) => {
            if (Math.abs(p.x - x) < Math.abs(pts[best].x - x)) best = i;
          });
          onPick(best);
        }}
      >
        <defs>
          <clipPath id="nba-above">
            <rect x="0" y="0" width={W} height={H / 2} />
          </clipPath>
          <clipPath id="nba-below">
            <rect x="0" y={H / 2} width={W} height={H / 2} />
          </clipPath>
        </defs>
        {[1, 2, 3].map((q) => (
          <line key={q} x1={(q * 720 * W) / end} x2={(q * 720 * W) / end} y1="0" y2={H} className="nba-lead-q" />
        ))}
        <path d={area} clipPath="url(#nba-above)" style={{ fill: kits.home.fill }} className="nba-lead-area" />
        <path d={area} clipPath="url(#nba-below)" style={{ fill: kits.away.fill }} className="nba-lead-area" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="nba-lead-zero" />
        <path d={line} className="nba-lead-line" />
        {cur && <circle cx={cur.x} cy={y(cur.m)} r="3.5" className="nba-lead-dot" />}
        <text x="4" y="10" className="nba-lead-label">
          {home.abbr}
        </text>
        <text x="4" y={H - 4} className="nba-lead-label">
          {away.abbr}
        </text>
      </svg>
    </figure>
  );
}

function BoxTable({ name, kit, lines }: { name: string; kit: Kit; lines: ReturnType<typeof nbaBox> }) {
  const rows = [...lines].sort((a, b) => b.pts - a.pts || b.reb + b.ast - (a.reb + a.ast));
  const sum = rows.reduce(
    (t, l) => ({ pts: t.pts + l.pts, reb: t.reb + l.reb, ast: t.ast + l.ast, fgm: t.fgm + l.fgm, fga: t.fga + l.fga, tpm: t.tpm + l.tpm, tpa: t.tpa + l.tpa }),
    { pts: 0, reb: 0, ast: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 },
  );
  return (
    <div className="nba-box">
      <h3 style={{ "--kit": kit.fill } as React.CSSProperties}>{name}</h3>
      <div className="sim-table-wrap">
        <table className="sim-table">
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">PTS</th>
              <th scope="col">REB</th>
              <th scope="col">AST</th>
              <th scope="col">FG</th>
              <th scope="col">3P</th>
              <th scope="col">STL</th>
              <th scope="col">BLK</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <th scope="row">{l.name}</th>
                <td>
                  <b>{l.pts}</b>
                </td>
                <td>{l.reb}</td>
                <td>{l.ast}</td>
                <td>
                  {l.fgm}-{l.fga}
                </td>
                <td>
                  {l.tpm}-{l.tpa}
                </td>
                <td>{l.stl}</td>
                <td>{l.blk}</td>
              </tr>
            ))}
            <tr className="nba-box-total">
              <th scope="row">Team</th>
              <td>
                <b>{sum.pts}</b>
              </td>
              <td>{sum.reb}</td>
              <td>{sum.ast}</td>
              <td>
                {sum.fgm}-{sum.fga}
              </td>
              <td>
                {sum.tpm}-{sum.tpa}
              </td>
              <td />
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="nba-box-note">Counts from the plays so far. Team rebounds and dead-ball plays aren&apos;t credited to a player.</p>
    </div>
  );
}
