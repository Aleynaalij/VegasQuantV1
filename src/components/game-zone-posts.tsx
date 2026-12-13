"use client";
import { viewerAuth } from "@/lib/viewer-auth";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart, MessageCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ago } from "@/lib/zone-feed";
import { isPublicationCard } from "@/lib/zone-publication-card";
import {
  gameZonePosts,
  zonePostHref,
  zonePostLead,
  type GameZonePost,
} from "@/lib/game-zone-posts";
import ZonePublicationCard from "./zone-publication-card";
import "@/app/game-zone-posts.css";

/**
 * "From The Zone" on a matchup page: every post the Dealer published about this game (cheat sheets,
 * matchup research, picks, slate cards), so research in The Zone is also where the game is.
 * With nothing to show, the tab says why and offers the way into the discussion (audit, Dec 12:
 * the college room's Zone tab was an empty area with no call to action).
 */
export default function GameZonePosts({
  sport,
  gameId,
}: {
  sport: string;
  gameId: string;
}) {
  const [posts, setPosts] = useState<GameZonePost[]>([]);
  const [state, setState] = useState<"loading" | "signed-out" | "ready">(
    "loading",
  );
  useEffect(() => {
    let live = true,
      generation = 0;
    async function load() {
      const n = ++generation;
      const { data } = await viewerAuth.getSession();
      if (!live || n !== generation) return;
      if (!data.session) {
        setPosts([]);
        return setState("signed-out");
      }
      const r = await supabase.rpc("game_zone_posts", {
        p_sport: sport,
        p_game: gameId,
      });
      if (!live || n !== generation) return;
      setPosts(r.error ? [] : gameZonePosts(r.data));
      setState("ready");
    }
    void load();
    const sub = viewerAuth.onAuthStateChange(() =>
      setTimeout(() => void load(), 0),
    );
    return () => {
      live = false;
      sub.data.subscription.unsubscribe();
    };
  }, [sport, gameId]);
  if (!posts.length)
    return state === "loading" ? null : (
      <section className="game-zone-posts game-zone-empty" data-state={state}>
        <h2>From The Zone</h2>
        {state === "signed-out" ? (
          <p>
            Zone posts and member discussion about this game are for signed-in
            members.
          </p>
        ) : (
          <p>No Zone posts about this game yet.</p>
        )}
        <Link
          prefetch={false}
          className="vq-btn ghost"
          href={
            state === "signed-out"
              ? "/membership"
              : `/community?sport=${encodeURIComponent(sport)}`
          }
        >
          {state === "signed-out"
            ? "Sign in"
            : `Join the ${sport.toUpperCase()} discussion in The Zone →`}
        </Link>
      </section>
    );
  return (
    <section className="game-zone-posts" aria-labelledby={`gzp-${gameId}`}>
      <header>
        <h2 id={`gzp-${gameId}`}>From The Zone</h2>
        <p>
          {posts.length === 1
            ? "1 post published about this game."
            : `${posts.length} posts published about this game.`}
        </p>
      </header>
      <ol>
        {posts.map((p, i) => (
          <li key={p.id}>
            <details open={i === 0}>
              <summary>
                <b>{p.title}</b>
                <small>
                  {p.author_name ? `${p.author_name} · ` : ""}
                  <time dateTime={p.created_at}>{ago(p.created_at)}</time>
                </small>
              </summary>
              {isPublicationCard(p) ? (
                <ZonePublicationCard post={p} />
              ) : (
                <p className="game-zone-lead">{zonePostLead(p.body)}</p>
              )}
              <div className="game-zone-foot">
                <span>
                  <Heart size={15} aria-hidden="true" /> {p.reactions}
                </span>
                <span>
                  <MessageCircle size={15} aria-hidden="true" /> {p.comments}
                </span>
                <Link href={zonePostHref(p)}>Open in The Zone →</Link>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
