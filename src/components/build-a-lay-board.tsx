"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { soccerLeague } from "@/lib/soccer-match";
import { onUserChange } from "@/lib/auth-user";
import {
  fmtOdds,
  hasLeg,
  slipFull,
  legClosed,
  PROP_MARKETS,
  type PropSport,
  type SlipLeg,
} from "@/lib/lay-slip";
import {
  nflBuilderMarkets,
  nhlBuilderMarkets,
  type NflBuilderObservation,
} from "@/lib/builder-markets";
import { supabase } from "@/lib/supabase";
import type { SlotGame } from "@/lib/slot-markets";
import type { SportPage } from "@/lib/sport-contract";
import { LaySlipDock, useLaySlip, type LaySlipApi } from "./lay-slip";
import { NbaPropsBoardView } from "./nba-props-board";
import "@/app/builder-markets.css";

type BookSport = Exclude<PropSport, "nba">;
type State =
  | { kind: "loading" | "locked" | "error" }
  | { kind: "ready"; legs: SlipLeg[]; observations?: NflBuilderObservation[]; gameSlugs?: Map<string,string> };

export async function loadBookMarkets(sport: BookSport): Promise<State> {
  const access = await supabase.rpc("membership_status");
  if (access.error) throw access.error;
  if (access.data?.allowed !== true) return { kind: "locked" };
  if (sport === "nhl") {
    const r = await supabase.rpc("sports_home", { p_sport: "nhl", p_days: 7 });
    if (r.error || r.data?.version !== 1 || r.data.sport !== "nhl")
      throw new Error("NHL lines unavailable");
    if (r.data.access !== true) return { kind: "locked" };
    return {
      kind: "ready",
      legs: nhlBuilderMarkets(r.data as SportPage, Date.now()),
    };
  }
  const now = Date.now();
  const s = await supabase
    .from("games")
    .select("id,slug,away_team,home_team,kickoff")
    .eq("sport", "nfl")
    .eq("kickoff_tbd", false)
    .gt("kickoff", new Date(now).toISOString())
    .lte("kickoff", new Date(now + 7 * 86400_000).toISOString())
    .order("kickoff")
    .limit(32);
  if (s.error) throw s.error;
  const games = (s.data ?? []) as SlotGame[];
  if (!games.length) return { kind: "ready", legs: [] };
  const q = await supabase
    .from("source_observations")
    .select("id,game_id,provider,source,observed_at,recorded_at,payload")
    .in(
      "game_id",
      games.map((g) => g.id),
    )
    .eq("kind", "odds")
    .eq("provider", "The Odds API props")
    .eq("payload->>book", "FanDuel")
    .in("payload->>market", Object.keys(PROP_MARKETS.nfl))
    .gte("recorded_at", new Date(now - 4 * 3600_000).toISOString())
    .order("recorded_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(600);
  if (q.error) throw q.error;
  return {
    kind: "ready",
    gameSlugs: new Map((s.data ?? []).map(g => [g.id, g.slug])),
    observations: (q.data ?? []) as NflBuilderObservation[],
    legs: nflBuilderMarkets(
      games,
      (q.data ?? []) as NflBuilderObservation[],
      Date.now(),
    ),
  };
}

function BookLines({ sport, slip }: { sport: BookSport; slip: LaySlipApi }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [now, setNow] = useState(Date.now);
  const [search, setSearch] = useState("");
  const params = useSearchParams();
  const market = Object.values(PROP_MARKETS[sport]).find(
    (label) => label === params.get("stat")?.toUpperCase(),
  ) ?? "all";
  function setMarket(value: string) {
    const url = new URL(window.location.href);
    if (value === "all") url.searchParams.delete("stat");
    else url.searchParams.set("stat", value.toLowerCase());
    window.history.pushState(null, "", url);
  }
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true,
      request = 0;
    const load = () => {
      const id = ++request;
      setNow(Date.now());
      void loadBookMarkets(sport).then(
        (data) => {
          if (active && id === request) {
            setNow(Date.now());
            setState(data);
          }
        },
        () => {
          if (active && id === request) setState({ kind: "error" });
        },
      );
    };
    load();
    const stop = onUserChange(() => {
      setState({ kind: "loading" });
      load();
    });
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60_000);
    const resume = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      stop();
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [sport, retry]);

  const current =
    state.kind === "ready" ? state.legs.filter((l) => !legClosed(l, now)) : [];
  const shown = current.filter(
    (l) =>
      (market === "all" || l.stat === market) &&
      `${l.player} ${l.game}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <section
      className="builder-book"
      aria-label={`${sport.toUpperCase()} player lines`}
    >
      <h2>{sport.toUpperCase()} player lines</h2>
      <p>FanDuel lines. No Vegas Quant projection for these markets.</p>
      {state.kind === "loading" && <p className="desk-loading" role="status">Checking current lines…</p>}
      {state.kind === "locked" && (
        <p>
          <Link href="/membership">Sign in with active membership</Link> to see
          these lines.
        </p>
      )}
      {state.kind === "error" && (
        <p role="alert">
          Couldn&rsquo;t load lines.{" "}
          <button
            type="button"
            onClick={() => {
              setState({ kind: "loading" });
              setRetry((r) => r + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {state.kind === "ready" && !current.length && (
        <p role="status">
          No current {sport.toUpperCase()} player lines are available. Check
          back closer to game time.
        </p>
      )}
      {current.length > 0 && (
        <>
          <div className="builder-book-filters">
            <label>
              Find a player or game
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              Market
              <select
                value={market}
                onChange={(e) => setMarket(e.target.value)}
              >
                <option value="all">All markets</option>
                {Object.values(PROP_MARKETS[sport]).map((s) => (
                  <option key={s} value={s}>
                    {s === "SOG" ? "Shots on goal" : s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {shown.length === 0 ? (
            <p role="status">No lines match these filters.</p>
          ) : (
            <ul className="builder-book-rows">
              {shown.map((l) => {
                const selected = slip.legs.find((leg) => leg.key === l.key);
                return (
                  <li key={l.key}>
                    <span>
                      <b>{l.player}</b>
                      <small>
                        {l.game} · {l.line} {l.stat}
                      </small>
                    </span>
                    <div className="builder-book-sides">
                      {(["over", "under"] as const).map((side) => (
                        <button
                          type="button"
                          key={side}
                          disabled={
                            !hasLeg(slip.legs, l.key) && slipFull(slip.legs.filter(l => !legClosed(l, Date.now())))
                          }
                          aria-pressed={selected?.side === side}
                          aria-label={`${l.player} ${side} ${l.line} ${l.stat}, ${fmtOdds(l[side])}`}
                          onClick={() => {
                            if (legClosed(l, Date.now())) {
                              setNow(Date.now());
                              return;
                            }
                            const currentLeg = slip.legs.find(
                              (leg) => leg.key === l.key,
                            );
                            if (currentLeg && currentLeg.side !== side)
                              slip.flip(l.key);
                            else
                              slip.toggle({
                                ...l,
                                side,
                                addedAt: new Date().toISOString(),
                              });
                          }}
                        >
                          {side === "over" ? "Over" : "Under"}{" "}
                          <b>{fmtOdds(l[side])}</b>
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function sportParam(value: string | null): PropSport | null {
  if (value === null || value === "nba") return "nba";
  return value === "nfl" || value === "nhl" || value === "soccer" ? value : null;
}

export default function BuildALayBoard() {
  const params = useSearchParams();
  const league = params.get("league");
  const sport = sportParam(params.get("sport") ?? (league ? "soccer" : null));
  const soccer = league && soccerLeague(league);
  const choose = (next: PropSport) => {
    if (sport === next && !league) return;
    const url = new URL(window.location.href);
    for (const key of ["stat","league","game","sort","q"]) url.searchParams.delete(key);
    url.searchParams.set("sport", next);
    window.history.pushState(null, "", url);
  };
  const slip = useLaySlip();
  return (
    <>
      <div className="builder-sports" role="group" aria-label="Choose a sport">
        {(["nba", "nhl", "nfl", "soccer"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={sport === s && (!league || !!soccer)}
            onClick={() => choose(s)}
          >
            {s === "soccer" ? "Soccer" : s.toUpperCase()}
          </button>
        ))}
      </div>
      {sport === "soccer" ? (
        <p role="status">
          Soccer props are on the Soccer desk.{" "}
          {league && !soccer && "That competition isn't available. "}
          <Link href={soccer ? `/soccer?league=${soccer}` : "/soccer"}>Open Soccer →</Link>
        </p>
      ) : !sport || league ? (
        <p role="status">Unsupported sport or league. Choose a sport above.</p>
      ) : sport === "nba" ? (
        <NbaPropsBoardView builder slip={slip} />
      ) : (
        <BookLines key={sport} sport={sport} slip={slip} />
      )}
      <LaySlipDock slip={slip} />
    </>
  );
}
