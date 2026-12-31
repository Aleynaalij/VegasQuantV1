/**
 * Synthetic Vegas Quant Live data for the local design preview and smoke test only. Fictional
 * shows, hosts and IDs; never imported by a production route.
 */
import type { LiveDirectory, LiveShow } from "./view-model";

export const FIXTURE_NOW = Date.parse("2026-12-31T01:10:00Z");
const m = 60_000;
const h = 60 * m;
const at = (offset: number) => FIXTURE_NOW + offset;

const lateLine: LiveShow = {
  slug: "sample-late-line",
  title: "Sample Late Line Show",
  creator: { name: "Sample Host One", channelUrl: "https://www.youtube.com/@vq-sample-host-one" },
  sport: "nba",
  description: "Fictional preview show. A host walks through tonight's late slate and takes questions from chat.",
  occurrences: [
    { id: "ll-1", startsAt: at(-40 * m), endsAt: at(80 * m), state: "live", videoId: "VQTEST00001", evidenceAt: at(-1 * m) },
    { id: "ll-2", startsAt: at(24 * h), endsAt: at(26 * h), state: "scheduled" },
  ],
};
const fightTalk: LiveShow = {
  slug: "sample-fight-talk",
  title: "Sample Fight Talk",
  creator: { name: "Sample Host Two", channelUrl: "https://www.youtube.com/@vq-sample-host-two" },
  sport: "ufc",
  description: "Fictional preview show about this weekend's card.",
  occurrences: [
    { id: "ft-1", startsAt: at(2 * h), endsAt: at(3 * h), state: "scheduled" },
    { id: "ft-2", startsAt: at(48 * h), endsAt: at(50 * h), state: "canceled" },
  ],
};
const longName: LiveShow = {
  slug: "sample-long-name",
  title: "The Extremely Long Sample Show Name That Keeps Going Past The Edge Of A Phone",
  creator: { name: "A Sample Host With A Very Long Display Name Indeed" },
  sport: "soccer",
  occurrences: [{ id: "ln-1", startsAt: at(5 * h), endsAt: at(6 * h), state: "scheduled" }],
};
const ended: LiveShow = {
  slug: "sample-morning-recap",
  title: "Sample Morning Recap",
  creator: { name: "Sample Host Three", channelUrl: "https://www.youtube.com/@vq-sample-host-three" },
  sport: "nfl",
  occurrences: [{ id: "mr-1", startsAt: at(-10 * h), endsAt: at(-9 * h), state: "ended", videoId: "VQTEST00002" }],
};

/** Each scenario covers states the viewer must handle. */
export function fixtureDirectory(scenario: string): LiveDirectory {
  const checkedAt = FIXTURE_NOW;
  switch (scenario) {
    case "empty":
      return { checkedAt, shows: [] };
    case "stale":
      // A `live` claim whose evidence is 20 minutes old: must read "Status unknown", never Live.
      return { checkedAt, shows: [{ ...lateLine, occurrences: [{ ...lateLine.occurrences[0], evidenceAt: at(-20 * m) }] }, fightTalk] };
    case "unavailable":
      return { checkedAt, shows: [{ ...lateLine, occurrences: [{ ...lateLine.occurrences[0], state: "unavailable" }] }] };
    case "upnext":
      return { checkedAt, shows: [fightTalk, longName, ended] };
    default:
      return { checkedAt, shows: [lateLine, fightTalk, longName, ended] };
  }
}
