"use client";
import { useEffect, useState } from "react";
import { NbaLineupsProvider } from "./nba-lineups";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { NBA_GAME_COLUMNS, nbaHasScore, nbaPhase, type NbaGame } from "@/lib/nba-board";
import { nbaIsLive, nbaNickname } from "@/lib/nba-home";
import NbaTeamLogo from "./nba-team-logo";
import { NbaGameDetails } from "./nba-game-board";
import NbaGameSelections from "./nba-game-selections";
import GameZonePosts from "./game-zone-posts";
import LiveNow from "./sport/live-now";
import NbaPreview from "./research/nba-preview";
import GameHub from "./game-hub/game-hub";
import { Shell } from "./ui";
import "@/app/sport.css";
import "@/app/nba-game-detail.css";
function NbaGameDetailContent({ initial }: { initial: NbaGame }) {
  const slug = initial.slug;
  const [game, setGame] = useState<NbaGame | null>(initial),
    [allowed, setAllowed] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [epoch, setEpoch] = useState(0),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true,
      busy = false;
    setGame(epoch === 0 ? initial : null);
    setAllowed(false);
    setLoading(true);
    setError("");
    async function load(first = false) {
      if (busy) return;
      busy = true;
      try {
        const [g, a] = await Promise.all([
          first ? Promise.resolve({data: initial, error: null}) : supabase
            .from("nba_games")
            .select(
              NBA_GAME_COLUMNS,
            )
            .eq("slug", slug)
            .maybeSingle(),
          supabase.rpc("membership_status"),
        ]);
        if (!live) return;
        if (g.error) throw g.error;
        setGame(g.data);
        setAllowed(!a.error && a.data?.allowed === true);
        setNow(Date.now());
        setError(
          a.error
            ? "Member access could not be checked. Retry to load sportsbook details."
            : "",
        );
      } catch {
        if (live) {
          setAllowed(false);
          setError(
            "This matchup could not refresh. Any retained schedule may be older.",
          );
        }
      } finally {
        busy = false;
        if (live) setLoading(false);
      }
    }
    void load(epoch === 0);
    const stop = onUserChange(() => {
      live = false;
      setAllowed(false);
      setGame(null);
      setLoading(true);
      setEpoch((n) => n + 1);
    });
    const refresh = () => {
      if (document.visibilityState !== "hidden") void load();
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      clearInterval(timer);
      stop();
      window.removeEventListener("focus", refresh);
    };
  }, [initial, slug, epoch]);
  const score =
    game &&
    nbaHasScore(game) &&
    (/FINAL/.test(game.status || "") || nbaIsLive(game, now));
  return (
    <Shell active="game" sport="nba">
      <div className="nba-matchup-page">
        <Link href="/nba">← NBA games</Link>
        {loading && !game && <p role="status">Loading matchup…</p>}
        {error && (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => setEpoch((n) => n + 1)}>
              Retry
            </button>
          </p>
        )}
        {!loading && !error && !game && <h1>Matchup not found</h1>}
        {game && (
          <>
            <LiveNow
              key={`live-${game.id}-${epoch}`}
              sport="nba"
              gameId={game.provider_id}
              showPicks={allowed}
              renderGame={(liveGame, tracker, stale) => (
                <header className="nba-matchup-ticket">
                  <span className="eyebrow">
                    NBA · {nbaPhase(game.season_type)}
                  </span>
                  <h1>
                    {game.away_team} @ {game.home_team}
                  </h1>
                  <div className="nba-matchup-teams">
                    <div>
                      <NbaTeamLogo
                        team={game.away_team}
                        abbreviation={game.away_abbreviation}
                        size={80}
                      />
                      <b>{nbaNickname(game.away_team)}</b>
                      {liveGame ? <strong>{liveGame.away.score ?? "–"}</strong> : score && <strong>{game.away_score}</strong>}
                    </div>
                    <span>@</span>
                    <div>
                      <NbaTeamLogo
                        team={game.home_team}
                        abbreviation={game.home_abbreviation}
                        size={80}
                      />
                      <b>{nbaNickname(game.home_team)}</b>
                      {liveGame ? <strong>{liveGame.home.score ?? "–"}</strong> : score && <strong>{game.home_score}</strong>}
                    </div>
                  </div>
                  <p>
                    {new Date(game.tipoff).toLocaleString("en-US", {
                      timeZone: "America/New_York",
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      ...(game.tipoff_tbd
                        ? {}
                        : { hour: "numeric", minute: "2-digit" }),
                    })}
                    {game.tipoff_tbd ? " · Time TBD" : " ET"} ·{" "}
                    {game.venue || "Venue to be confirmed"}
                  </p>
                  <b>
                    {liveGame ? (liveGame.state === "post" ? liveGame.detail || "Final" : `${stale ? "Last known" : "Live"} · ${liveGame.detail}`) : /FINAL/.test(game.status || "")
                      ? "Final"
                      : nbaIsLive(game, now)
                        ? // Stored status alone is not a live score: "Live" needs this game in a current feed.
                          "Awaiting live score"
                        : /POSTPON|CANCEL|SUSPEND/.test(game.status || "")
                          ? game.status?.replace("STATUS_", "").replaceAll("_", " ")
                          : !game.tipoff_tbd && Date.parse(game.tipoff) <= now
                            ? "Awaiting game update"
                            : "Scheduled"}
                  </b>
                  {stale ? (
                      <p role="status">Live feed unavailable · showing last known status</p>
                    ) : !liveGame && score && nbaIsLive(game, now) ? (
                      <p role="status">Latest stored score · waiting for live feed</p>
                    ) : null}
                  {tracker}
                </header>
              )}
            />
            <NbaPreview key={game.id} game={game} />
            <GameHub
              sport="nba"
              members={allowed}
              game={{
                id: game.id,
                providerId: game.provider_id,
                away: game.away_team,
                home: game.home_team,
                start: game.tipoff,
              }}
              tabs={[
                {
                  id: "picks",
                  label: "Picks",
                  content: (
                    <NbaGameSelections
                      key={`selections-${game.id}-${epoch}`}
                      game={game}
                      allowed={allowed}
                      now={now}
                    />
                  ),
                },
                {
                  id: "props",
                  label: "Props & lines",
                  content: allowed ? (
                    <NbaGameDetails
                      key={`${game.id}-${epoch}`}
                      game={game}
                      now={now}
                      defaultOpen
                    />
                  ) : (
                    <p className="notice">
                      <Link href="/membership">Sign in with research access</Link> for
                      game lines, player props and recorded player form.
                    </p>
                  ),
                },
                {
                  id: "zone",
                  label: "Zone",
                  content: <GameZonePosts key={`zone-${game.id}`} sport="nba" gameId={game.id} />,
                },
              ]}
            />
          </>
        )}
      </div>
    </Shell>
  );
}

export default function NbaGameDetail(props: { initial: NbaGame }) {
  return (
    <NbaLineupsProvider>
      <NbaGameDetailContent {...props} />
    </NbaLineupsProvider>
  );
}
