"use client";
import { useState, useEffect, type ReactNode } from "react";
import {
  usePlayerLog,
  useCompetitionPlayerLog,
} from "../sport/epl-player-form";
import { playerForm, logIdentity } from "@/lib/epl-player-form";
import { roster } from "@/lib/soccer-player-cards";
import { faceKey } from "@/lib/zone-faces";
import { supabase } from "@/lib/supabase";
import type { Metric, Row, Sample } from "@/lib/research-desk";
import NhlGameReport from "../sport/nhl-game-report";

type Detail = {
  history?: Sample[];
  metrics?: Metric[];
  context?: ReactNode;
  note?: string;
};
type Props = {
  row: Row;
  league: string;
  size: number;
  children: (detail: Detail) => ReactNode;
};
export function Details(props: Props) {
  if (props.row.soccer) return <Soccer {...props} />;
  if (props.row.hockey) return <Hockey {...props} />;
  return props.children({ history: props.row.history });
}

function Soccer({ row, league, size, children }: Props) {
  const { game, field } = row.soccer!;
  const epl = usePlayerLog(game.id, league === "eng.1");
  const other = useCompetitionPlayerLog(league, game, league !== "eng.1");
  const log = league === "eng.1" ? epl : other;
  if (!log) return children({ note: "Loading appearances…" });
  const matches = roster()
    .get(faceKey(row.player))
    ?.filter((x) =>
      [game.home.provider_id, game.away.provider_id].includes(x.club),
    );
  const who =
    matches?.length === 1 ? matches[0] : logIdentity(log, game, row.player);
  if (!who)
    return children({ note: "No verified player history for this fixture." });
  const form = playerForm(
    log,
    who.club,
    who.id,
    field,
    row.line,
    Date.parse(row.time),
    false,
  );
  const sample = form?.games.slice(0, size) ?? [];
  const complete = sample.every((g) => g.value != null);
  const history = complete
    ? sample.map((g) => ({
        date: g.date,
        opponent: g.opponent,
        value: g.value!,
        minutes: g.estimated ? null : g.minutes,
      }))
    : [];
  const metrics: Metric[] = [];
  if (
    sample.length &&
    sample.every((g) => !g.estimated && g.minutes != null && g.minutes > 0)
  ) {
    const minutes = sample.reduce((a, g) => a + g.minutes!, 0);
    for (const [stat, label] of [
      ["shots", "SOT"],
      ["goals", "Goals"],
      ["assists", "Assists"],
    ] as const)
      if (sample.every((g) => g[stat] != null))
        metrics.push([
          label + " / 90",
          ((90 * sample.reduce((a, g) => a + g[stat]!, 0)) / minutes).toFixed(
            2,
          ),
        ]);
    metrics.push(["Minutes", minutes]);
  }
  const opp = game.home.provider_id === who.club ? game.away : game.home;
  const past = log
    .filter(
      (g) =>
        g.club === opp.provider_id && Date.parse(g.date) < Date.parse(row.time),
    )
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, size);
  const context = (
    <>
      <h3>{opp.name}</h3>
      <p>
        {game.away.name} at {game.home.name}
      </p>
      {past.length > 0 && <p>{past.length} recent fixtures on file</p>}
      <p>
        {sample.length} verified player appearances
        {form?.gap ? " · history stops at missing box score" : ""}
      </p>
    </>
  );
  return children({
    history,
    context,
    metrics,
    note: !complete ? "Incomplete player stats in this window." : undefined,
  });
}

async function finals(athlete: string, stat: string, before: string) {
  const q = await supabase
    .from("nhl_skater_games")
    .select("game_id,shots,goals,sports_games!inner(start_time)")
    .eq("athlete_id", athlete)
    .lt("sports_games.start_time", before)
    .order("sports_games(start_time)", { ascending: false })
    .limit(60);
  if (q.error || !q.data?.length) return [];
  const f = await supabase
    .from("sports_result_progress")
    .select("game_id")
    .eq("status", "FINAL")
    .in(
      "game_id",
      q.data.map((g) => g.game_id),
    );
  if (f.error) return [];
  const confirmed = new Set(f.data.map((x) => x.game_id));
  const games: Sample[] = [];
  for (const g of q.data) {
    if (!confirmed.delete(g.game_id)) continue;
    const date = (g.sports_games as unknown as { start_time: string })
      .start_time;
    const value = stat === "SOG" ? g.shots : g.goals;
    if (!Number.isFinite(value) || !(Date.parse(date) < Date.parse(before)))
      return [];
    games.push({ date, value });
  }
  return games.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
function Hockey({ row, children }: Props) {
  const { id, athlete, opponent } = row.hockey!;
  const { stat, time } = row;
  const [history, set] = useState<Sample[]>();
  useEffect(() => {
    let live = true;
    if (athlete && stat !== "PTS")
      void finals(athlete, stat, time).then(
        (g) => {
          if (live) set(g);
        },
        () => {
          if (live) set([]);
        },
      );
    else set([]);
    return () => {
      live = false;
    };
  }, [athlete, stat, time]);
  return children({
    history,
    note: !history ? "Loading recorded finals…" : undefined,
    context: (
      <NhlGameReport
        gameId={id}
        summary={(teams) => (
          <>
            {teams
              .filter((t) => !opponent || t.abbreviation === opponent)
              .map((t) => (
                <div key={t.abbreviation}>
                  <h3>{t.name}</h3>
                  {t.goalsAgainstPerGame != null && (
                    <p>
                      Goals against / game{" "}
                      <b>{t.goalsAgainstPerGame.toFixed(2)}</b>
                    </p>
                  )}
                  {t.goalie && (
                    <>
                      <p>
                        {t.goalie.name} · {t.goalie.status}
                      </p>
                      {t.goalie.gaa != null && (
                        <p>
                          GAA <b>{t.goalie.gaa.toFixed(2)}</b> ·{" "}
                          {t.goalie.sample} games
                        </p>
                      )}
                    </>
                  )}
                  {t.games.slice(0, 5).map((g) => (
                    <p key={g.id}>
                      {g.date} · {g.opponent}{" "}
                      <b>
                        {g.result} {g.goalsFor}–{g.goalsAgainst}
                      </b>
                    </p>
                  ))}
                </div>
              ))}
          </>
        )}
      />
    ),
  });
}
