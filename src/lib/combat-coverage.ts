import { parseDocument, DomUtils as dom } from "htmlparser2";
import { parseCard } from "./ufc-card";
import { dubaiReplacement, DUBAI_PROMOTER_URL } from "./boxing-bout-identity";

export const scheduleUrl =
  "https://www.espn.com/boxing/story/_/id/12508267/boxing-schedule";
export const profileUrl =
  "https://www.espn.com/boxing/story/_/id/38448024/boxing-notable-boxers-profiles-records-results";
export type Item = { title: string; date: string; detail: string; url: string };
export type Coverage = {
  news: Item[];
  calendar: Item[];
  results: Item[];
  profiles: { title: string; url: string }[];
};
const day = 86400000;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export function headlines(
  xml: string,
  source: string,
  host: string,
  now: number,
): Item[] {
  const doc = parseDocument(xml, { xmlMode: true });
  return dom
    .getElementsByTagName("item", doc.children, true, 80)
    .flatMap((item) => {
      const get = (key: string) =>
        clean(
          dom.textContent(
            dom.getElementsByTagName(key, item.children, true, 1),
          ),
        ).replaceAll("&amp;", "&");
      const title = get("title"),
        t = Date.parse(get("pubDate"));
      if (!title || title.length > 240 || !(t <= now && t >= now - 21 * day))
        return [];
      try {
        const u = new URL(get("link"));
        if (
          u.origin !== "https://" + host ||
          u.username ||
          u.password ||
          u.pathname === "/"
        )
          return [];
        return [
          {
            title,
            date: new Date(t).toISOString(),
            detail:
              source + (get("category") === "Results" ? " · Results" : ""),
            url: u.href,
          },
        ];
      } catch {
        return [];
      }
    });
}
export function directory(html: string) {
  const links = dom.getElementsByTagName("a", parseDocument(html).children);
  const out = new Map<string, string>();
  for (const a of links) {
    const path = a.attribs.href?.replace(
      /^https:\/\/(?:www|preview)\.espn\.com/,
      "",
    );
    if (
      !/^\/boxing\/story\/_\/id\/\d+\/[a-z0-9-]*biography-boxing-record-fights-more$/.test(
        path,
      )
    )
      continue;
    const title = clean(dom.textContent(a));
    if (title && title.length < 65)
      out.set(title, "https://www.espn.com" + path);
  }
  return [...out]
    .map(([title, url]) => ({ title, url }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
// ESPN lists local event dates without times. Anchor the year to the article revision
// and month sequence, never to the time the visitor happens to open the page.
export function boxingSchedule(html: string, now: number): Item[] {
  const updated = Date.parse(
    html.match(/"dateModified"\s*:\s*"([^"]+)"/)?.[1] ?? "",
  );
  if (!(updated <= now + day && updated >= now - 31 * day)) return [];
  const anchor = new Date(updated);
  const start = html.search(/<h2>Full schedule:?<\/h2>/i);
  if (start < 0) return [];
  const rows: Item[] = [];
  let date = "",
    detail = "";
  for (const el of dom.getElementsByTagName(
    (n) => n === "h3" || n === "li",
    parseDocument(html.slice(start)).children,
  )) {
    const line = clean(dom.textContent(el));
    if (el.name === "h3") {
      date = "";
      const m = line.match(
        /^([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?: (.{1,145})$/,
      );
      if (!m) continue;
      const mo = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec"
        .split(" ")
        .indexOf(m[1]);
      if (mo < 0) continue;
      const year = m[3]
        ? Number(m[3])
        : anchor.getUTCFullYear() +
          Number(mo < anchor.getUTCMonth() - 6) -
          Number(mo > anchor.getUTCMonth() + 6);
      const t = Date.UTC(year, mo, +m[2]);
      if (
        new Date(t).getUTCMonth() !== mo ||
        t < Math.floor(now / day) * day ||
        t > now + 155 * day
      )
        continue;
      date = new Date(t).toISOString().slice(0, 10);
      detail = m[4];
    } else if (date) {
      const title = line.replace(/^Title fight:\s*/i, "").split(",")[0];
      if (!/^.{2,55} vs\. .{2,55}$/.test(title) || /\b(TBA|TBD)\b/i.test(title))
        continue;
      const [first, second] = title.split(" vs. ");
      const replacement = /\bdubai\b/i.test(detail) && dubaiReplacement(first, second, date);
      if (replacement) {
        const correctedTitle = "Nelvie Tiafack vs. Sergio Sarabia";
        if (!rows.some((r) => r.date === date && r.title === correctedTitle)) {
          rows.push({ title: correctedTitle, date, detail: detail + " · Promoter-confirmed pairing", url: DUBAI_PROMOTER_URL });
        }
      } else {
        rows.push({ title, date, detail, url: scheduleUrl });
      }
    }
  }
  return rows.slice(0, 120);
}
export function ufcCalendar(body: unknown, now: number): Item[] {
  const data = body as {
    leagues?: { calendar?: { label: string; startDate: string }[] }[];
  };
  const list = data?.leagues?.[0]?.calendar;
  if (!Array.isArray(list)) return [];
  return list
    .flatMap((c) => {
      const t = Date.parse(c?.startDate);
      if (!(t > now && t < now + 180 * day) || typeof c.label !== "string")
        return [];
      return [
        {
          date: new Date(t).toISOString(),
          title: c.label,
          detail: "ESPN · UFC",
          url: "https://www.ufc.com/events",
        },
      ];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
export function ufcResults(body: unknown, now: number): Item[] {
  const events = (body as { events?: unknown[] })?.events;
  if (!Array.isArray(events)) return [];
  return events
    .flatMap((e) => {
      const card = parseCard({ events: [e] });
      if (
        !card ||
        !(
          Date.parse(card.date) <= now && Date.parse(card.date) > now - 45 * day
        )
      )
        return [];
      return card.bouts.flatMap((b) => {
        const winner = b.fighters.find((f) => f.id === b.winner);
        if (b.fighters[0].id === b.fighters[1].id) return [];
        const neutral = b.result === "No contest" || b.result === "Draw";
        if (b.state !== "post" || !(Date.parse(b.start) <= now) || (!winner && !neutral)) return [];
        return [
          {
            title: winner
              ? winner.name + " def. " + b.fighters.find((f) => f !== winner)!.name
              : b.fighters.map((f) => f.name).join(" vs. "),
            date: card.date,
            detail: [card.name, b.result, b.resultSource ? "Official UFC scorecard" : null].filter(Boolean).join(" · "),
            url: b.resultSource ?? ("https://www.espn.com/mma/fightcenter/_/id/" + card.id),
          },
        ];
      });
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

