/**
 * Reviewer warnings for the boxing fighter queue (audit, Dec 13). A Wikipedia match can be the right
 * person with a wrong or stale record: Winston Hill came in with 0 wins and 2 KOs, Samuel Takyi with
 * no fight table, Moussa Gholam with nothing newer than 2023. These checks only flag; an admin still
 * decides, and nothing shows on /boxing until they approve.
 */
export type FighterProfile = {
  record?: {
    wins: number;
    losses: number;
    draws: number;
    ko: number | null;
    nc?: number;
  } | null;
  fights?:
    | { no?: number | null; date: string | null; record?: string | null }[]
    | null;
};

const STALE_MONTHS = 18;
const month = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export function fighterChecks(
  p: FighterProfile | null | undefined,
  now: number = Date.now(),
): string[] {
  if (!p) return [];
  const out: string[] = [];
  const rec = p.record ?? null;
  const fights = (p.fights ?? []).filter(Boolean);
  if (rec && rec.ko !== null && rec.ko > rec.wins) {
    out.push(
      `KO count (${rec.ko}) is higher than wins (${rec.wins}): the record is wrong`,
    );
  }
  if (rec && !fights.length) {
    out.push(
      "The article has no fight-by-fight table, so the record can't be checked",
    );
  }
  const dated = fights
    .map((f) => f.date)
    .filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}/.test(d))
    .sort();
  const latest = dated.at(-1);
  if (latest) {
    const ageMonths =
      (now - Date.parse(`${latest.slice(0, 10)}T12:00:00Z`)) /
      (30.44 * 86400000);
    if (ageMonths > STALE_MONTHS) {
      out.push(
        `Latest fight in the article is from ${month(latest)}: the record may be out of date`,
      );
    }
  }
  const top = fights.find((f) => f.date === latest) ?? fights[0];
  const m = top?.record?.match(/^(\d+)\s*[–-]\s*(\d+)(?:\s*[–-]\s*(\d+))?/);
  if (rec && m) {
    const [w, l, d] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
    if (w !== rec.wins || l !== rec.losses || d !== rec.draws) {
      out.push(
        `Record ${rec.wins}-${rec.losses}-${rec.draws} doesn't match the latest fight row (${w}-${l}-${d})`,
      );
    }
  }
  if (rec && top?.no) {
    const total = rec.wins + rec.losses + rec.draws + (rec.nc ?? 0);
    if (top.no !== total) {
      out.push(
        `The fight table lists ${top.no} fights but the record adds up to ${total}`,
      );
    }
  }
  return out;
}
