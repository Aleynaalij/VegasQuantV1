"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { latestRequest } from "@/lib/latest-request";
import { viewerAuth } from "@/lib/viewer-auth";
import {
  SAVED_LAYS_EVENT,
  fmtOdds,
  savedPrice,
  savedLegBook,
  savedLayBook,
  propStat,
  type SavedLay,
} from "@/lib/lay-slip";

const SOCCER_STATS: Record<string, string> = {
  match_goals: "goals",
  match_corners: "corners",
  match_cards: "cards",
  player_shots_on_target: "shots on target",
};
const statLabel = (leg: SavedLay["legs"][number]) =>
  leg.sport === "soccer"
    ? SOCCER_STATS[leg.market] ?? "prop"
    : propStat(leg.sport ?? "nba", leg.market) ?? "prop";

type State =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ready"; lays: SavedLay[] };

/** My saved lays: the slips this account saved from Build a Lay, newest first. */
export default function SavedPropLays() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (current: () => boolean) => {
    const session = await viewerAuth.getSession();
    if (!current()) return;
    if (!session.data.session) {
      setState({ kind: "signed-out" });
      return;
    }
    const r = await supabase
      .from("member_prop_lays")
      .select("id,title,legs,first_tipoff,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (!current()) return;
    setNow(Date.now());
    setState(
      r.error
        ? { kind: "error" }
        : { kind: "ready", lays: (r.data || []) as SavedLay[] },
    );
  }, []);

  useEffect(() => {
    const gate = latestRequest();
    const run = () =>
      void load(gate.start()).catch(() => setState({ kind: "error" }));
    run();
    window.addEventListener(SAVED_LAYS_EVENT, run);
    const stop = onUserChange(() => {
      setState({ kind: "loading" });
      run();
    });
    return () => {
      gate.cancel();
      stop();
      window.removeEventListener(SAVED_LAYS_EVENT, run);
    };
  }, [load]);

  async function remove(id: string) {
    setNote("");
    const r = await supabase.from("member_prop_lays").delete().eq("id", id);
    if (r.error) {
      setNote("Could not delete. Try again.");
      return;
    }
    setState((s) =>
      s.kind === "ready"
        ? { kind: "ready", lays: s.lays.filter((l) => l.id !== id) }
        : s,
    );
  }

  async function share(l: SavedLay) {
    const price = savedPrice(l.legs);
    const book = savedLayBook(l.legs);
    const text = [
      l.title,
      ...l.legs.map(
        (g) =>
          `${g.player} ${g.side} ${g.line} ${statLabel(g)} (${g.game}) ${fmtOdds(g.price)} · ${savedLegBook(g) ?? "Book unverified"}`,
      ),
      price == null || !book ? "" : `Combined estimate from saved ${book} prices ${fmtOdds(price)}`,
      "Research, not a wager confirmation. 21+.",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNote("Copied to your clipboard.");
      }
    } catch {
      /* share sheet dismissed */
    }
  }

  return (
    <section className="lay-mine" aria-labelledby="lay-mine-title">
      <h2 id="lay-mine-title" className="lay-mine-title">
        My saved lays
      </h2>
      {state.kind === "loading" ? (
        <p className="lay-mine-empty" role="status">
          Loading your saved lays…
        </p>
      ) : state.kind === "signed-out" ? (
        <p className="lay-mine-empty">Sign in to save lays to your account.</p>
      ) : state.kind === "error" ? (
        <p className="lay-mine-empty" role="alert">
          Your saved lays didn&rsquo;t load.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => window.dispatchEvent(new Event(SAVED_LAYS_EVENT))}
          >
            Retry
          </button>
        </p>
      ) : !state.lays.length ? (
        <p className="lay-mine-empty">
          Nothing saved yet. Add legs above, open your slip and tap Save lay.
        </p>
      ) : (
        <ul className="lay-mine-list">
          {state.lays.map((l) => {
            const price = savedPrice(l.legs);
    const book = savedLayBook(l.legs);
            const past = Date.parse(l.first_tipoff) <= now;
            return (
              <li
                key={l.id}
                className={`lay-mine-card${past ? " is-past" : ""}`}
              >
                <div className="lay-mine-head">
                  <b>{l.title}</b>
                  <span>{fmtOdds(price)}</span>
                </div>
                <p className="lay-mine-meta">
                  {past ? "Tipped off · " : ""}Saved{" "}
                  {new Date(l.created_at).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}{" "}
                  {savedLayBook(l.legs) ? `at ${savedLayBook(l.legs)} prices` : "· See book per leg"}
                </p>
                <ul className="lay-mine-legs">
                  {l.legs.map((g) => (
                    <li key={`${g.game_id}|${g.market}|${g.player}`}>
                      <span>
                        {g.player}{" "}
                        <small>
                          {g.side === "over" ? "O" : "U"} {g.line}{" "}
                          {statLabel(g)} · {g.game} · {savedLegBook(g) ?? "Book unverified"}
                        </small>
                      </span>
                      <span>{fmtOdds(g.price)}</span>
                    </li>
                  ))}
                </ul>
                <div className="lay-mine-actions">
                  <button type="button" onClick={() => share(l)}>
                    Share
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(l.id)}
                    aria-label={`Delete ${l.title}`}
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {note ? (
        <p className="lay-mine-empty" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
