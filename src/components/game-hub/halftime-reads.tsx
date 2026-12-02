"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { LiveSummary } from "@/lib/live-game";
import { halftimeReads, parlayPrice, type PregameLine, type Read } from "@/lib/halftime-reads";
import { loadPregameLines } from "@/lib/game-lines";
import { CARD_SIZE, MAX_CARD_LEGS, drawParlayCard } from "@/lib/parlay-card";
import type { HubGame } from "./game-hub";

type Leg = { line: string; odds: string };
const keyOf = (r: Read) => `${r.player}|${r.market}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * Halftime reads: for each FanDuel pregame line, what the player has, his projected finish at the
 * pregame pace, and the live line worth taking. Pick legs, type the live line and price your book
 * shows, and save the card.
 */
export default function HalftimeReads({
  sport,
  game,
  summary,
  members,
}: {
  sport: "nba" | "nfl";
  game: HubGame;
  summary: LiveSummary | null;
  members: boolean;
}) {
  const [lines, setLines] = useState<PregameLine[] | null>(null);
  const [picked, setPicked] = useState<Map<string, Leg>>(new Map());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Loaded when play starts (the last pregame quote is final by then), and retried every minute
  // while none have come back, so a page opened before the start never keeps an early or empty
  // read (Codex review, #336).
  const inPlay = summary?.state === "in";
  useEffect(() => {
    if (!members || !inPlay) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      loadPregameLines(sport, game.id, game.start).then((l) => {
        if (!live) return;
        setLines(l);
        if (!l.length) timer = setTimeout(load, 60000);
      });
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sport, game.id, game.start, members, inPlay]);

  const reads = useMemo(
    () => (summary && lines ? halftimeReads(summary.players, lines, summary.remaining) : []),
    [summary, lines],
  );

  if (!members)
    return (
      <p className="gh-note">
        <Link href="/membership">Sign in with research access</Link> for halftime reads: what each player
        needs, his projected finish and the live line worth taking.
      </p>
    );
  if (!summary || summary.state === "pre")
    return <p className="gh-note">Reads open once the game starts, sharpest at halftime.</p>;
  if (summary.state === "post") return <p className="gh-note">Final. Reads are for games in progress.</p>;
  if (lines === null) return <p className="gh-note" role="status">Loading pregame lines…</p>;
  if (!reads.length)
    return <p className="gh-note">No pregame player lines on file for this game, so there is nothing to read yet.</p>;

  const toggle = (r: Read) =>
    setPicked((m) => {
      const n = new Map(m);
      if (n.has(keyOf(r))) n.delete(keyOf(r));
      // The card shows at most eight legs; selection stops there so its price matches its legs.
      else if (n.size < MAX_CARD_LEGS) n.set(keyOf(r), { line: String(r.takeAtOrBelow), odds: "-115" });
      return n;
    });
  const edit = (k: string, field: keyof Leg, v: string) =>
    setPicked((m) => new Map(m).set(k, { ...m.get(k)!, [field]: v }));
  const chosen = reads.filter((r) => picked.has(keyOf(r)));
  const odds = chosen.map((r) => Number(picked.get(keyOf(r))!.odds));
  const price = chosen.length ? parlayPrice(odds) : null;

  async function makeCard() {
    if (!summary || !chosen.length) return;
    setBusy(true);
    setNote("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = CARD_SIZE.width;
      canvas.height = CARD_SIZE.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("no canvas");
      drawParlayCard(ctx, {
        title: `${summary.halftime ? "Halftime" : "Live"} ${chosen.length}-Leg Parlay`,
        subtitle: `${summary.away.abbreviation} @ ${summary.home.abbreviation} · Vegas Quant live reads`,
        away: { abbreviation: summary.away.abbreviation, score: summary.away.score },
        home: { abbreviation: summary.home.abbreviation, score: summary.home.score },
        status: summary.detail,
        legs: chosen.map((r) => {
          const leg = picked.get(keyOf(r))!;
          return { player: r.player, label: r.label, line: `O ${leg.line}`, odds: leg.odds };
        }),
        price: price == null ? null : signed(price),
      });
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
      if (!blob) throw Error("no image");
      const name = `vq-${summary.away.abbreviation}-${summary.home.abbreviation}-parlay.png`.toLowerCase();
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Vegas Quant parlay card" }).catch(() => undefined);
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      setNote("Card saved.");
    } catch {
      setNote("The card could not be made on this device.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gh-reads">
      <p className="gh-reads-how">
        Projected finish = what he has + his pregame line × the {Math.round((summary.remaining ?? 0) * 100)}% of the
        game left. Take the over only if your book&rsquo;s live line is at or below the number on the right.
      </p>
      <ul className="gh-reads-list">
        {reads.map((r) => {
          const k = keyOf(r);
          const leg = picked.get(k);
          return (
            <li key={k} className={leg ? "on" : undefined}>
              <label className="gh-read">
                <input
                  type="checkbox"
                  checked={!!leg}
                  disabled={!leg && picked.size >= MAX_CARD_LEGS}
                  onChange={() => toggle(r)}
                />
                <span className="gh-read-who">
                  <b>{r.player}</b>
                  <small>
                    {r.team} · {r.label} · pregame {r.pregame}
                    {r.cleared ? " · already over" : ""}
                  </small>
                </span>
                <span className="gh-read-now">
                  <b>{r.current}</b>
                  <small>now</small>
                </span>
                <span className="gh-read-proj">
                  <b>{r.projected}</b>
                  <small>projected</small>
                </span>
                <span className="gh-read-take">
                  <b>≤ {r.takeAtOrBelow}</b>
                  <small>take the over</small>
                </span>
              </label>
              {leg && (
                <div className="gh-leg-edit">
                  <label>
                    Live line
                    <input inputMode="decimal" value={leg.line} onChange={(e) => edit(k, "line", e.target.value)} />
                  </label>
                  <label>
                    Odds
                    <input inputMode="numeric" value={leg.odds} onChange={(e) => edit(k, "odds", e.target.value)} />
                  </label>
                  {Number(leg.line) > r.takeAtOrBelow && (
                    <em role="note">Above the cut-off: the book has priced this in.</em>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="gh-card-bar">
        <span>
          {chosen.length} leg{chosen.length === 1 ? "" : "s"}
          {chosen.length >= MAX_CARD_LEGS ? ` (max ${MAX_CARD_LEGS})` : ""}
          {price != null ? ` · ≈ ${signed(price)} if independent` : ""}
        </span>
        <button type="button" disabled={!chosen.length || busy} onClick={makeCard}>
          {busy ? "Making…" : "Make card"}
        </button>
      </div>
      {note && (
        <p className="gh-note" role="status">
          {note}
        </p>
      )}
      <p className="gh-source">
        Pace from FanDuel&rsquo;s pregame line, not a pick. Live lines move; a same-game parlay prices lower.
      </p>
    </div>
  );
}
