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
  propStat,
  type SavedLay,
} from "@/lib/lay-slip";

const statLabel = (leg: SavedLay["legs"][number]) =>
  propStat(leg.sport ?? "nba", leg.market) ?? "prop";

/** The books a lay was priced at: older saves carry no book and were FanDuel. */
const bookNote = (l: SavedLay) => {
  const books = [...new Set(l.legs.map((g) => g.book || "FanDuel"))];
  return books.length === 1 ? `${books[0]} prices` : "saved book prices";
};

type State =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ready"; lays: SavedLay[] };

/** Saved prop lays: the slips this account saved from Build a Lay, newest first. */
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
    const text = [
      l.title,
      ...l.legs.map(
        (g) =>
          `${g.player} ${g.side} ${g.line} ${statLabel(g)} (${g.game}) ${fmtOdds(g.price)}${g.book && g.book !== "FanDuel" ? ` ${g.book}` : ""}`,
      ),
      price == null ? "" : `Combined at ${bookNote(l)} ${fmtOdds(price)}`,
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
        Saved prop lays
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
          No prop lays saved yet. Add legs above, open your slip and tap Save
          lay. Saved NFL leg lays are listed under NFL legs below.
        </p>
      ) : (
        <ul className="lay-mine-list">
          {state.lays.map((l) => {
            const price = savedPrice(l.legs);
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
                    timeZone: "America/New_York",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}{" "}
                  at {bookNote(l)}
                </p>
                <ul className="lay-mine-legs">
                  {l.legs.map((g) => (
                    <li key={`${g.game_id}|${g.market}|${g.player}`}>
                      <span>
                        {g.player}{" "}
                        <small>
                          {g.side === "over" ? "O" : "U"} {g.line}{" "}
                          {statLabel(g)} · {g.game}
                          {g.book && g.book !== "FanDuel" ? ` · ${g.book}` : ""}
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
