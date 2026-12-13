import { scoreboardGames } from "../../supabase/functions/sports-sync/normalize";
import { read } from "../../supabase/functions/sports-sync/source";
import {
  competitions,
  easternDay,
  type Competition,
  type Board,
} from "./soccer-competitions";
import type { SportGame } from "./sport-contract";

export async function readDay(
  league: Competition,
  date: string,
  request = fetch,
) {
  return readRange(league, date, date, request);
}

export async function readRange(
  league: Competition,
  date: string,
  end: string,
  request = fetch,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
    !(
      Date.parse(end) >= Date.parse(date) &&
      Date.parse(end) - Date.parse(date) <= 123 * 86400000
    ) ||
    league === "eng.1" ||
    !competitions.some(([id]) => id === league) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  )
    throw Error("Invalid competition or day");
  const url =
    "https://site.api.espn.com/apis/site/v2/sports/soccer/" +
    league +
    "/scoreboard?dates=" +
    date.replaceAll("-", "") +
    (end === date ? "" : "-" + end.replaceAll("-", "")) +
    "&limit=1000";
  const { data, source } = await read(url, request);
  if (
    data?.leagues?.length !== 1 ||
    data.leagues[0]?.slug !== league ||
    !Array.isArray(data.events)
  )
    throw Error("Unconfirmed scoreboard");
  const rows = scoreboardGames(data, "soccer", source);
  if (rows.length !== data.events.length) throw Error("Incomplete schedule");
  return rows.map((g, i) => {
    if (
      ![g.home, g.away].every((t) =>
        [t.name, t.abbreviation, t.short_name].every(
          (v) => typeof v === "string",
        ),
      ) ||
      typeof g.status !== "string" ||
      (g.venue !== null && typeof g.venue !== "string")
    )
      throw Error("Invalid fixture");
    const type = data.events[i]?.competitions?.[0]?.status?.type;
    const detail = type?.shortDetail || type?.detail;
    return {
      ...g,
      id: league + ":" + g.provider_id,
      detail: typeof detail === "string" ? detail.slice(0, 48) : "",
    };
  });
}

export async function loadBoard(
  league: Competition,
  days: string[],
  getDay: (league: Competition, date: string) => Promise<SportGame[]>,
): Promise<Board> {
  const missing: string[] = [];
  const games = new Map<string, SportGame>();
  const rows = await Promise.allSettled(days.map((day) => getDay(league, day)));
  rows.forEach((row, i) => {
    if (row.status === "rejected") {
      missing.push(days[i]);
      return;
    }
    for (const game of row.value) {
      if (!days.includes(easternDay.format(Date.parse(game.start_time))))
        continue;
      const old = games.get(game.id);
      if (!old || old.updated_at < game.updated_at) games.set(game.id, game);
    }
  });
  return {
    league,
    days,
    missing,
    games: [...games.values()].sort((a, b) =>
      a.start_time.localeCompare(b.start_time),
    ),
  };
}
