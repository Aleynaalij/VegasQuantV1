"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { Coverage, Item } from "@/lib/combat-coverage";
import { foldName } from "@/lib/boxing-fighters";

export function fightTime(s: string) {
  const t = Date.parse(s);
  return Number.isFinite(t)
    ? new Date(t).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
      }) + " ET"
    : "Time TBD";
}
function label(row: Item, calendar: boolean) {
  if (row.date.length === 10)
    return new Date(row.date + "T12:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  if (calendar) return fightTime(row.date);
  return new Date(row.date).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
const tabs = ["News", "Calendar", "Results", "Fighters"] as const;
export function CombatUpdates({
  sport,
  children,
}: {
  sport: "boxing" | "ufc";
  children?: (query: string) => ReactNode;
}) {
  const [data, set] = useState<Coverage>();
  const [tab, select] = useState<(typeof tabs)[number]>("News");
  const [q, search] = useState("");
  const [limit, more] = useState(3);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const r = await fetch("/api/combat?sport=" + sport);
        if (!r.ok) throw Error();
        const d = await r.json();
        if (active) set(d);
      } catch {
        if (active) set({ calendar: [], news: [], profiles: [], results: [] });
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 300000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [sport]);
  const boxing = sport === "boxing";
  const rows =
    (tab === "Calendar"
      ? data?.calendar
      : tab === "Results"
        ? data?.results
        : data?.news) ?? [];
  const visible = rows.filter((r) =>
    foldName(
      r.title +
        " " +
        r.detail +
        " " +
        (tab === "News" ? (r.url.split("/").at(-1) ?? "") : ""),
    ).includes(foldName(q)),
  );
  const profiles =
    data?.profiles.filter((p) =>
      foldName(
        p.title + (p.title === "Gervonta Davis" ? " Tank" : ""),
      ).includes(foldName(q)),
    ) ?? [];
  const fallback = boxing
    ? "https://www.boxingscene.com/"
    : "https://www.ufc.com/";
  return (
    <section className="combat-updates" aria-label="Fight coverage">
      <div className="combat-switch">
        {tabs
          .filter((t) => t !== "Fighters" || children)
          .map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                select(t);
                more(3);
                search("");
              }}
            >
              {t}
            </button>
          ))}
      </div>
      {tab === "Fighters" ? (
        <>
          <input
            type="search"
            aria-label="Find a fighter"
            placeholder="Find a fighter"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          {children?.(q)}
          {profiles.length ? (
            <details key={q} open={!!q}>
              <summary>ESPN profiles ({profiles.length})</summary>
              <div className="combat-directory">
                {profiles.map((p) => (
                  <a
                    key={p.url}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {p.title} ↗
                  </a>
                ))}
              </div>
            </details>
          ) : null}
        </>
      ) : (
        <>
          {tab === "Calendar" && boxing ? (
            <small>
              ESPN schedule · Local event dates. See the odds board below for
              listed times.
            </small>
          ) : null}
          {tab === "Results" && boxing ? (
            <small>BoxingScene result reports · Publication dates</small>
          ) : null}
          {rows.length > 3 ? (
            <input
              type="search"
              aria-label={"Search " + tab}
              placeholder="Search by fighter or event"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                more(3);
              }}
            />
          ) : null}
          {visible.slice(0, limit).map((row) => (
            <a
              className="combat-story"
              key={row.url + row.date + row.title}
              href={row.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              <small>
                {label(row, tab === "Calendar")} · {row.detail}
              </small>
              <strong>{row.title} ↗</strong>
            </a>
          ))}
          {!visible.length ? (
            <p role="status">
              {!data ? (
                "Checking coverage…"
              ) : q ? (
                "No matches in this feed."
              ) : (
                <>
                  No recent entries available.{" "}
                  <a
                    href={
                      tab === "Calendar"
                        ? boxing
                          ? "https://www.espn.com/boxing/story/_/id/12508267/boxing-schedule"
                          : fallback + "events"
                        : tab === "Results"
                          ? fallback + "results"
                          : fallback
                    }
                  >
                    Check {boxing ? "boxing" : "UFC"} coverage ↗
                  </a>
                </>
              )}
            </p>
          ) : null}
          {visible.length > limit ? (
            <button type="button" onClick={() => more(limit + 8)}>
              Show more ({visible.length - limit})
            </button>
          ) : limit > 3 ? (
            <button type="button" onClick={() => more(3)}>
              Show fewer
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
