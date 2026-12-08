"use client";

import Link from "next/link";
import { useState } from "react";
import { filterZone2Feed, zone2Publication } from "@/lib/zone2";
import { Zone2Publication, Zone2Tools } from "./zone2-presentation";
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

export default function ZoneDesignFixture() {
  const [query, setQuery] = useState("");
  const [researchOnly, setResearchOnly] = useState(true);
  const feed = filterZone2Feed(
    posts.map((post) => ({ kind: "post" as const, id: post.id, at: post.created_at, post })),
    { query, researchOnly },
  );

  return (
    <main className="community-feed zone-feed zone2-experience zone2-design-fixture">
      <p>Local design fixture · fictional publications · no data requests</p>
      <header className="zone-head">
        <h1>The Zone</h1>
        <p>Research first. Conversation in context.</p>
      </header>
      <Zone2Tools
        query={query}
        onQuery={setQuery}
        researchOnly={researchOnly}
        onResearchOnly={setResearchOnly}
        count={feed.length}
      />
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
    </main>
  );
}
