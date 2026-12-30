"use client";

import Link from "next/link";
import { useState } from "react";
import { zone2Publication } from "@/lib/zone2";
import { Zone2Publication } from "./zone2-presentation";
import {
  BetOfDayCard,
  ThisOrThatCard,
  TriviaCard,
  ZoneDailyHeader,
  type BetOfDay,
  type ThisOrThat,
  type Trivia,
} from "./zone-daily";
import type { ResearchPin } from "@/lib/zone-sheet-pins";
import "@/app/zone-feed.css";

const posts = [
  {
    id: "demo-memphis",
    title: "How Memphis gets to the rim",
    body: "In this fictional matchup brief, watch the first pass after the pick-and-roll.",
    sport: "nba",
    created_at: "2026-12-08T19:15:00Z",
    card: "vq-publication:v1",
  },
  {
    id: "demo-hockey",
    title: "What to watch near the crease",
    body: "A fictional hockey discussion about making space around the net.",
    sport: "nhl",
    created_at: "2026-12-08T18:40:00Z",
  },
];

// Fictional daily-layer fixtures. Names, prices and votes are invented for layout only.
const AT = new Date(Date.UTC(2026, 11, 8, 18, 5)).toISOString();
const LATER = new Date(Date.now() + 5 * 3600000).toISOString();
const PINS: ResearchPin[] = [
  { label: "3PT Volume", detail: "NBA · TheDealer", href: "/community?sport=nba&post=demo-volume" },
  { label: "AAA @ BBB", detail: "NBA · 7:30 PM ET", href: "/nba/matchup-sheet/demo-sheet" },
  { label: "NHL Cheat Sheet", detail: "Build your own", href: "/nhl?tab=cheat-sheet" },
  { label: "CCC @ DDD", detail: "Dealer chart", href: "/community?sport=nhl&post=demo-chart" },
];
const PICK: BetOfDay = {
  matchup: "Sample Away @ Sample Home · 7:30 PM ET",
  market: "points",
  side: "Fixture Guard over",
  line: "24.5",
  price: -112,
  book: "Sample Book",
  observedAt: AT,
  reasoning: "Fictional reasoning: usage rises with the second unit resting, and the line sits below his recent median.",
  researchHref: "/design-preview/zone#research",
  verified: false,
  caveat: null,
};
const TRIVIA: Trivia = {
  id: "demo-trivia",
  prompt: "Fictional question: which sample team has the longest home win streak this season?",
  choices: ["Sample Hawks", "Sample Wolves with a much longer name", "Sample Bears", "Sample Owls"],
  closesAt: LATER,
};
const POLL = (over: Partial<ThisOrThat> = {}): ThisOrThat => ({
  id: "demo-poll",
  prompt: "Fictional: who has the better night?",
  options: [
    { id: "a", name: "Fixture Guard", detail: "Sample Away" },
    { id: "b", name: "Fixture Forward Longname-Example", detail: "Sample Home" },
  ],
  closesAt: LATER,
  status: "open",
  ...over,
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function DailyFixture() {
  const [data, setData] = useState<"empty" | "full">("full");
  const [fail, setFail] = useState(false);
  const [poll, setPoll] = useState<"open" | "closed" | "canceled" | "unavailable" | "tie" | "zero">("open");
  const full = data === "full";
  const polls: Record<typeof poll, ThisOrThat> = {
    open: POLL(),
    closed: POLL({ status: "closed", counts: { a: 1240, b: 860 }, result: "Fixture Guard" }),
    canceled: POLL({ status: "canceled" }),
    unavailable: POLL({ options: [{ id: "a", name: "Fixture Guard", detail: "Sample Away" }, { id: "b", name: "Fixture Forward Longname-Example", detail: "Sample Home", unavailable: true, note: "Reported out" }] }),
    tie: POLL({ mine: "a", counts: { a: 50, b: 50 } }),
    zero: POLL({ status: "closed", counts: { a: 0, b: 0 } }),
  };
  return (
    <>
      <div className="zone2-fixture-controls" role="group" aria-label="Daily fixture">
        {(["full", "empty"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={data === v} onClick={() => setData(v)}>
            {v} data
          </button>
        ))}
        <button type="button" aria-pressed={fail} onClick={() => setFail(!fail)}>
          failing saves
        </button>
        {(Object.keys(polls) as (typeof poll)[]).map((v) => (
          <button key={v} type="button" aria-pressed={poll === v} onClick={() => setPoll(v)}>
            poll {v}
          </button>
        ))}
      </div>
      <ZoneDailyHeader canNavigate cards={{ status: "ready", pins: full ? PINS : [] }} />
      <div className="zd-daily">
        <BetOfDayCard pick={full ? PICK : null} />
        <ThisOrThatCard
          key={`p-${data}-${poll}-${fail}`}
          poll={full ? polls[poll] : null}
          onVote={async (_id, option) => {
            await wait(150);
            if (fail) throw new Error("fixture failure");
            return { ...polls.open, mine: option, counts: { a: 7, b: 5 } };
          }}
        />
        <TriviaCard
          key={`t-${data}-${fail}`}
          trivia={full ? TRIVIA : null}
          onAnswer={async (_id, choice) => {
            await wait(150);
            if (fail) throw new Error("fixture failure");
            return {
              ...TRIVIA,
              answered: {
                choice,
                correct: 2,
                explanation: "Fictional explanation shown only after answering.",
                source: { label: "Sample source", href: "https://example.com/fixture" },
              },
            };
          }}
        />
      </div>
    </>
  );
}

export default function ZoneDesignFixture() {
  // The live Zone's quick filters, applied to the fictional posts (no data requests).
  const [view, setView] = useState<"all" | "dealer" | "members">("all");
  const feed = posts
    .filter((post) =>
      view === "all" ? true : (view === "dealer") === zone2Publication(post),
    )
    .map((post) => ({ kind: "post" as const, id: post.id, at: post.created_at, post }));

  return (
    <main className="community-feed zone-feed zone2-experience zone2-design-fixture">
      <p>Local design fixture · fictional publications · no data requests</p>
      <DailyFixture />
      <div className="zd-main">
      <div className="zone-tabs" role="group" aria-label="Feed">
        {(
          [
            ["All", "all"],
            ["Dealer", "dealer"],
            ["Members", "members"],
          ] as const
        ).map(([label, key]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            className={view === key ? "is-active" : ""}
            onClick={() => setView(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {feed.length === 0 ? <p className="zone-status">No matching items in this demo.</p> : null}
      {feed.map((item) => {
        if (item.kind !== "post") return null;
        const { post } = item;
        const published = zone2Publication(post);
        return (
          <article className="zone-post" id={`post-${post.id}`} key={post.id}>
            <header className="zone-post-head">
              <span className="zone-author"><b>{published ? "The Dealer · Sample" : "Community · Sample"}</b></span>
            </header>
            <h2 className="zone-post-title">{post.title}</h2>
            <Zone2Publication enabled={published} post={post} basePath="/design-preview/zone">
              <p className="zone-post-body">{post.body}</p>
            </Zone2Publication>
          </article>
        );
      })}
      <p><Link href="/design-preview/game-room">Preview the Game Room scoreboard</Link></p>
      </div>
    </main>
  );
}
