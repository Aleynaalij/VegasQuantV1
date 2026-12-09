"use client";
import "./home-dealer-tiles.css";
import { viewerAuth } from "@/lib/viewer-auth";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";
import { watchDiscoveryAccess } from "@/lib/discovery/revalidate";
import {
  dealerTile,
  homeDealerHref,
  readHomeDealer,
  type HomeDealerResult,
} from "@/lib/home-dealer";
import { ArrowUpRight } from "lucide-react";
import TeamLogo from "@/components/team-logo";
import { nflTeamCode } from "@/lib/nfl-teams";
import { NFL_COLORS } from "@/lib/team-colors";
import { ago } from "@/lib/zone-feed";
import type { GameZonePost } from "@/lib/game-zone-posts";
import { createStageDealerReader } from "@/lib/stage-dealer-client";
import { zonePostLead } from "@/lib/game-zone-posts";
import { homeTimestamp } from "@/lib/home2";

export default function HomeDealer({
  sport,
  zoneHref,
  variant = "list",
}: {
  sport: string;
  zoneHref: string;
  /** "tiles": production Home's swipeable visual cards; "list": the original text cards. */
  variant?: "list" | "tiles";
}) {
  const [result, setResult] = useState<HomeDealerResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Tag responses with the requested sport so a filter change cannot flash old rows.
  const [loadedSport, setLoadedSport] = useState("");
  useEffect(() => {
    if (process.env.VQ_COMBINED_STAGE_BUILD === "1") {
      const reader = createStageDealerReader(
        (next) => {
          setResult(next);
          setLoadedSport(sport);
        },
        () => setResult(null),
      );
      void reader.read(sport);
      // HttpOnly cookie changes have no browser auth event; recheck on focus/visibility/poll.
      const stop = watchDiscoveryAccess(
        reader.invalidate,
        () => void reader.read(sport),
        () => () => {},
      );
      return () => {
        stop();
        reader.dispose();
      };
    }
    let active = true,
      generation = 0;
    const clear = () => {
      ++generation;
      setResult(null);
    };
    const read = async () => {
      const own = ++generation;
      const next = await readHomeDealer(
        {
          authenticated: async () => {
            const { data, error } = await viewerAuth.getUser();
            return !error && !!data.user;
          },
          feed: async (p_sport, p_limit) =>
            supabase.rpc("community_dealer_feed", { p_sport, p_limit }),
        },
        sport,
      );
      if (active && own === generation) {
        setResult(next);
        setLoadedSport(sport);
      }
    };
    clear();
    void read();
    const stop = watchDiscoveryAccess(
      clear,
      () => void read(),
      (changed) => {
        const { data } = viewerAuth.onAuthStateChange(changed);
        return () => data.subscription.unsubscribe();
      },
    );
    return () => {
      active = false;
      ++generation;
      stop();
    };
  }, [sport, attempt]);
  const current = loadedSport === sport ? result : null;
  if (variant === "tiles")
    return (
      <section className="h3-dl" aria-label="Latest from The Dealer">
        {process.env.VQ_COMBINED_STAGE_BUILD === "1" && (
          <p>ISOLATED STAGING · Synthetic publications, not live picks.</p>
        )}
        {!current && (
          <div className="h3-dl-rail g-rail" role="status" aria-label="Loading Dealer publications">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h3-dl-tile h3-dl-ghost" aria-hidden="true" />
            ))}
          </div>
        )}
        {current?.state === "signed-out" && (
          <p className="h3-dl-note">Sign in to view available Dealer publications.</p>
        )}
        {current?.state === "error" && (
          <p className="h3-dl-note" role="status">
            Dealer publications could not load.{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Retry Dealer publications
            </button>
          </p>
        )}
        {current?.state === "ready" && !current.posts.length && (
          <p className="h3-dl-note">No Dealer publications yet today.</p>
        )}
        {current?.state === "ready" && current.posts.length > 0 && (
          <div className="h3-dl-rail g-rail">
            {current.posts.map((post) => (
              <DealerTileCard
                key={post.id}
                post={post}
                href={homeDealerHref(zoneHref, post)}
              />
            ))}
          </div>
        )}
      </section>
    );
  return (
    <section aria-labelledby="home2-dealer-title">
      {process.env.VQ_COMBINED_STAGE_BUILD === "1" && (
        <p>ISOLATED STAGING · Synthetic publications, not live picks.</p>
      )}
      <h3 id="home2-dealer-title">Latest from The Dealer</h3>
      <p>
        Recent publications from the configured Dealer publisher, shown only
        where your account has access. Open a publication for full research and
        discussion.
      </p>
      {!current && <p role="status">Loading Dealer publications…</p>}
      {current?.state === "signed-out" && (
        <p>Sign in to view available Dealer publications.</p>
      )}
      {current?.state === "error" && (
        <p role="status">
          Dealer publications could not load.{" "}
          <button
            type="button"
            className="h2-button secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Retry Dealer publications
          </button>
        </p>
      )}
      {current?.state === "ready" && !current.posts.length && (
        <p>No Dealer publications returned for this sport and account.</p>
      )}
      <div className="h2-research">
        {current?.state === "ready" &&
          current.posts.map((post) => (
            <article key={post.id} className="h2-research-card">
              <span className="h2-eyebrow">
                The Dealer · {post.sport.toUpperCase()}
              </span>
              <h4>
                <Link href={homeDealerHref(zoneHref, post)}>
                  {post.title || "Dealer publication"}
                </Link>
              </h4>
              <p>
                {zonePostLead(post.body, 220) ||
                  "Open the original publication to inspect its research."}
              </p>
              <p>Published {homeTimestamp(post.created_at)}</p>
              <Link
                className="h2-button secondary"
                href={homeDealerHref(zoneHref, post)}
              >
                Open publication
              </Link>
            </article>
          ))}
      </div>
    </section>
  );
}

const nflColors = (team: string) => {
  const code = nflTeamCode(team);
  const key = code === "wsh" ? "WAS" : code === "lar" ? "LA" : code?.toUpperCase();
  return key ? NFL_COLORS[key] : undefined;
};

function Crest({ sport, team }: { sport: string; team: string }) {
  if (sport === "nfl" && nflTeamCode(team)) return <TeamLogo team={team} size={52} />;
  return (
    <span className="h3-dl-mono" aria-hidden="true">
      {(team.split(" ").at(-1) || team).slice(0, 3).toUpperCase()}
    </span>
  );
}

/** One Dealer publication as a visual card: matchup crests, what it is, when the game is. */
function DealerTileCard({ post, href }: { post: GameZonePost; href: string }) {
  const tile = dealerTile(post.title);
  const sport = post.sport.toLowerCase();
  const [a, b] = [
    tile.away && sport === "nfl" ? nflColors(tile.away)?.[0] : undefined,
    tile.home && sport === "nfl" ? nflColors(tile.home)?.[0] : undefined,
  ];
  const style = {
    ...(a ? { "--dl-a": a } : {}),
    ...(b ? { "--dl-b": b } : {}),
  } as CSSProperties;
  return (
    <Link href={href} className={`h3-dl-tile h3-dl-${sport}`} style={style}>
      <span className="h3-dl-top">
        <span className="h3-dl-kind">{tile.kind}</span>
        <span className="h3-dl-sport">{post.sport.toUpperCase()}</span>
      </span>
      {tile.away && tile.home ? (
        <span className="h3-dl-match">
          <Crest sport={sport} team={tile.away} />
          <span className="h3-dl-at" aria-hidden="true">@</span>
          <Crest sport={sport} team={tile.home} />
        </span>
      ) : (
        <span className="h3-dl-match h3-dl-solo" aria-hidden="true">
          <span className="h3-dl-mono">VQ</span>
        </span>
      )}
      <b className="h3-dl-title">
        {tile.away && tile.home ? `${tile.away} @ ${tile.home}` : post.title}
      </b>
      <span className="h3-dl-foot">
        <span>{tile.when ?? "The Dealer"}</span>
        <span>
          <time dateTime={post.created_at}>{ago(post.created_at)}</time>
          <ArrowUpRight size={15} aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
