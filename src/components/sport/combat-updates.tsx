"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { Coverage, Item } from "@/lib/combat-coverage";
import {
  boxingGroups,
  relatedCoverage,
  researchQuery,
} from "@/lib/fight-research";
import { foldName } from "@/lib/boxing-fighters";
import { reviewedBoxingRecords, JAN9_CARD_SOURCE } from "@/lib/boxing-reviewed-facts";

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
  title,
}: {
  sport: "boxing" | "ufc";
  children?: (query: string) => ReactNode;
  /** A visible heading for the coverage panel, e.g. "Boxing Night Wire". */
  title?: string;
}) {
  const [data, set] = useState<Coverage>();
  const [tab, select] = useState<(typeof tabs)[number]>("News");
  const [q, search] = useState("");
  const [limit, more] = useState(3);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function load() {
      const mine = ++sequence;
      try {
        const r = await fetch("/api/combat?sport=" + sport);
        if (!r.ok) throw Error();
        const d = await r.json();
        if (active && mine === sequence) set(d);
      } catch {
        if (active && mine === sequence)
          set({ calendar: [], news: [], profiles: [], results: [] });
      }
    }
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(refresh, 300000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [sport]);
  const boxing = sport === "boxing";
  const rows =
    (tab === "Calendar"
      ? data?.calendar
      : tab === "Results"
        ? data?.results
        : data?.news) ?? [];
  const query = researchQuery(q, boxing);
  const related =
    tab === "Fighters" && data ? relatedCoverage(data, query) : [];
  const groups =
    boxing && tab === "Calendar" ? boxingGroups(rows, query) : null;
  const visible = groups
    ? groups.map((group) => group[0])
    : rows.filter((r) =>
        foldName(
          r.title +
            " " +
            r.detail +
            " " +
            (tab === "News" ? (r.url.split("/").at(-1) ?? "") : ""),
        ).includes(foldName(query)),
      );
  const records = boxing && tab === "Fighters" ? reviewedBoxingRecords(query) : [];
  const profiles =
    data?.profiles.filter((p) => foldName(p.title).includes(foldName(query))) ??
    [];
  function inspect(name: string) {
    select("Fighters");
    search(name);
    more(3);
  }
  const fallback = boxing
    ? "https://www.boxingscene.com/"
    : "https://www.ufc.com/";
  return (
    <section className="combat-updates" aria-label={title ?? "Fight coverage"}>
      {title ? <h2 className="combat-title">{title}</h2> : null}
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
          {records.length > 0 && (
            <section className="fight-related tabular-nums" aria-label="Dated promoter records">
              <b>Dated promoter records · not a live tally</b>
              {records.map((r) => (
                <a key={`${foldName(r.name)}|${r.discipline}`} href={r.url} target="_blank" rel="noopener noreferrer">
                  <small>{r.discipline} · {r.date} · {r.source}</small>
                  {r.name} · {r.record} ↗
                </a>
              ))}
            </section>
          )}
          {boxing && <p role="note">Archive profile and fight history below are older or unverified snapshots (Wikipedia where available), not a current career tally. Their as-of date may be unknown.{records.length > 0 && " Where totals conflict, use the dated promoter record above only for the same full fighter name and discipline."}</p>}
          {children?.(query)}
          {related.length > 0 && (
            <section className="fight-related" aria-label="Matching coverage">
              <b>Matching coverage</b>
              {related.map((r) => (
                <a
                  key={r.url + r.title}
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <small>
                    {label(r, r.detail === "ESPN · UFC")} · {r.detail}
                  </small>
                  {r.title} ↗
                </a>
              ))}
            </section>
          )}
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
              ESPN / dated promoter listings · {groups?.length} groups · Local
              event dates. Select a boxer to research them.
            </small>
          ) : null}
          {tab === "Results" && boxing ? (
            <small>Verified promoter results · Event-local dates · Reviewed cards only. News reports are in News.</small>
          ) : null}
          {rows.length > 3 || q ? (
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
          {visible.slice(0, limit).map((row, i) =>
            groups ? (
              <article
                className="combat-story fight-group"
                key={row.date + row.detail}
              >
                <small>{label(row, true)}</small>
                <strong>{row.detail}</strong>
                <details open={!!q} key={q}>
                  <summary>
                    {groups[i].length}{" "}
                    {groups[i].length === 1 ? "fight" : "fights"} · {row.title}
                  </summary>
                  {groups[i].map((fight) => (
                    <div key={fight.title} className="fight-pair">
                      {fight.title.split(" vs. ").map((name, index) => (
                        <button
                          type="button"
                          key={index}
                          onClick={() => inspect(name)}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ))}
                  <a href={row.url} target="_blank" rel="noopener noreferrer">
                    {row.url === JAN9_CARD_SOURCE ? "MVP announced card" : row.url.includes("espn.com") ? "ESPN schedule" : "Promoter source"} ↗
                  </a>
                </details>
              </article>
            ) : (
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
            ),
          )}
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
