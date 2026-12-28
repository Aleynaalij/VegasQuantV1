"use client";
import { useState, useEffect, type ReactNode, type CSSProperties } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  CircleCheck,
  CircleX,
  Star,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { ago } from "@/lib/zone-feed";
import { supabase } from "@/lib/supabase";
import { faceFor, faceInitials } from "@/lib/zone-faces";
import {
  dealerTime,
  planAddition,
  queued,
  type DealerPostCardProps,
  type Editorial,
  type DealerPost,
  type TicketItem,
} from "@/lib/dealer-post";
import type { LaySlipApi } from "./lay-slip";
import BrandMark from "./brand-mark";
import ZonePublicationCard from "./zone-publication-card";
import "./dealer-post-card.css";

export function useDealerPicks(rows: DealerPost[], publisher?: string) {
  const [data, setData] = useState<Editorial[]>([]);
  const windowStart = rows
    .filter(
      (p) =>
        publisher &&
        p.user_id === publisher &&
        p.sport === "nba" &&
        (p.title === "Live pick update" ||
          p.legs.length === 1 ||
          p.body.startsWith(p.title + " (")),
    )
    .reduce((min, p) => Math.min(min, Date.parse(p.created_at)), Infinity);
  useEffect(() => {
    setData([]);
    if (!Number.isFinite(windowStart)) return;
    const controller = new AbortController();
    // A single bounded, viewer-authorized read, including preceding publications for surname-only alerts.
    void supabase
      .from("nba_editorial_picks")
      .select(
        "id,game_id,player,market,direction,line,odds,book,published_at,quote_observed_at,expires_at,supersedes_id,history:evidence->season_games,game:nba_games(*)",
      )
      .gte("published_at", new Date(windowStart - 2 * 86400000).toISOString())
      .order("published_at", { ascending: false })
      .limit(120)
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted && !error)
          setData((data || []) as unknown as Editorial[]);
      });
    return () => controller.abort();
  }, [windowStart, publisher, rows[0]?.id]);
  return publisher ? data : [];
}

export function DealerBookmarks({ uid }: {uid:string}) {
  const [items, setItems] = useState<[string,string][]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const prefix = "vq-zone-bookmark:" + uid + ":";
    function read(){
      try {
        const entries: [string,string][] = [];
        for (const key of Object.keys(localStorage)) {
          if (!key.startsWith(prefix)) continue;
          const id = key.slice(prefix.length);
          if (!/^[0-9a-f-]{36}$/i.test(id)) continue;
          const label = localStorage.getItem(key);
          if (label) entries.push([id, label === "1" ? "Dealer post · " + id.slice(0,8) : label]);
        }
        setItems(entries);
        setFailed(false);
      } catch {setFailed(true)}
    }
    read();
    window.addEventListener("storage",read);
    window.addEventListener("vq:bookmarks",read);
    return () => {
      window.removeEventListener("storage",read);
      window.removeEventListener("vq:bookmarks",read);
    };
  },[uid]);
  if (!items.length && !failed) return null;
  return <details className="zone-notice">
    <summary>Dealer bookmarks on this device ({items.length})</summary>
    {failed && <p role="alert">Bookmarks unavailable on this device.</p>}
    {items.map(([id,title]) => <p key={id}><Link prefetch={false} href={`/community?post=${id}#post-${id}`}>{title} →</Link></p>)}
  </details>;
}

export function DealerBookmark({
  title,
  uid,
  postId,
}: {
  title: string;
  uid: string;
  postId: string;
}) {
  const key = "vq-zone-bookmark:" + uid + ":" + postId;
  const [saved, set] = useState(false),
    [error, fail] = useState(false);
  useEffect(() => {
    try {
      set(!!localStorage.getItem(key));
    } catch {
      fail(true);
    }
  }, [key]);
  return (
    <>
      <button
        type="button"
        aria-label={
          saved ? "Remove bookmark from this device" : "Bookmark on this device"
        }
        aria-pressed={saved}
        onClick={() => {
          try {
            if (saved) localStorage.removeItem(key);
            else localStorage.setItem(key, title.slice(0,120) || "1");
            window.dispatchEvent(new Event("vq:bookmarks"));
            set(!saved);
            fail(false);
          } catch {
            fail(true);
          }
        }}
      >
        <Bookmark size={19} fill={saved ? "currentColor" : "none"} />
      </button>
      {error && (
        <small role="alert">Bookmarks unavailable on this device.</small>
      )}
    </>
  );
}
function Portrait({ name, sport }: { name: string; sport: string }) {
  const face =
    sport === "nba" || sport === "nhl" || sport === "nfl"
      ? faceFor(sport, name)
      : null;
  const [failed, set] = useState(false);
  return face && !failed ? (
    <img
      className="dc-face"
      loading="lazy"
      alt=""
      src={face}
      onError={() => set(true)}
    />
  ) : (
    <span className="dc-face" aria-hidden>
      {faceInitials(name)}
    </span>
  );
}
function Analysis({ body }: { body: string }) {
  return (
    <details className="dc-analysis">
      <summary>Full Analysis &amp; Sources</summary>
      <div>
        {body.split(/(https?:\/\/[^\s]+)/gi).map((s, i) => {
          if (i % 2 === 0) return s;
          try {
            const u = new URL(s);
            return (
              <a
                href={u.href}
                target="_blank"
                rel="noopener noreferrer"
                key={i}
              >
                {u.hostname.replace(/^www\./, "")} ↗
              </a>
            );
          } catch {
            return null;
          }
        })}
      </div>
    </details>
  );
}
type Actions = { slip: LaySlipApi; uid: string | null };
function Add({
  items,
  bulk = false,
  slip,
  uid,
}: { items: TicketItem[]; bulk?: boolean } & Actions) {
  const [note, setNote] = useState<{
      legs: LaySlipApi["legs"];
      text: string;
    }>(),
    [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const ready = uid && uid === slip.owner;
  const all = items.every((x) => queued(slip.legs, x.slipLeg));
  const plan = planAddition(slip.legs, items, now);
  const explain = (p: typeof plan) =>
    [
      p.duplicate && p.duplicate + " already queued",
      p.unavailable && p.unavailable + " unavailable",
      p.conflict && p.conflict + " conflicting",
      p.full && p.full + " over slip limit",
    ]
      .filter(Boolean)
      .join(" · ");
  function add() {
    if (!ready) return;
    if (all && !bulk) {
      slip.remove(items[0].slipLeg!.key);
      setNote(undefined);
      return;
    }
    const next = planAddition(slip.legs, items, Date.now());
    if (next.added) slip.setLegs(next.legs);
    setNote({
      legs: next.legs,
      text: [next.added && next.added + " added", explain(next)]
        .filter(Boolean)
        .join(" · "),
    });
    setNow(Date.now());
  }
  return (
    <>
      <button
        className="dc-add"
        disabled={!ready || (bulk && all) || (!all && !plan.added)}
        aria-pressed={all}
        onClick={add}
      >
        {all ? <CircleCheck size={18} /> : <Zap size={18} />}
        {all
          ? bulk
            ? "All legs in slip"
            : "In slip · Remove"
          : !plan.added
            ? "Unavailable to add"
            : bulk
              ? plan.added === items.length
                ? "Add all " + items.length + " legs to slip"
                : "Add " + plan.added + " available to slip"
              : "Add leg to slip"}
        <ArrowRight size={17} />
      </button>
      <small role="status">
        {slip.storageError ||
          (bulk && note && slip.legs === note.legs
            ? note.text
            : !all && bulk
              ? explain(plan)
              : "")}
      </small>
    </>
  );
}
type Variant<V extends DealerPostCardProps["variant"]> = Extract<
  DealerPostCardProps,
  { variant: V }
>;
export function DealerPickUpdateCard({
  card,
  post,
}: {
  card: Variant<"pick_update">;
  post: DealerPost;
}) {
  const p = card.progress,
    max = p ? Math.max(p.line, p.actual, 1) * 1.12 : 1;
  return (
    <>
      <div className="dc-player">
        {p && <Portrait name={card.playerName} sport={post.sport} />}
        <div>
          <strong>{card.playerName}</strong>
          <small>{card.teamPosition}</small>
        </div>
        {p && (
          <div className="dc-target">
            <b>{card.market}</b>
            <small>
              Line: {p.line} · Target:{" "}
              {p.under
                ? "≤ " + (Math.ceil(p.line) - 1)
                : Math.floor(p.line) + 1 + "+"}
            </small>
          </div>
        )}
      </div>
      <div className="dc-score">
        <span>
          {card.final ? "Final" : "Live"} · {card.score}
        </span>
        {p && (
          <b>
            {p.actual} / {p.line} {p.unit}
          </b>
        )}
      </div>
      {p && (
        <div
          className="dc-track"
          role="img"
          aria-label={p.actual + " " + p.unit + " against " + p.line}
        >
          <div style={{ width: (100 * p.actual) / max + "%" }} />
          <i style={{ left: (100 * p.line) / max + "%" }} />
        </div>
      )}
      <small className="dc-note">
        {card.final ? "Final" : "At update"}:{" "}
        {p ? p.actual + " " + p.unit : card.note}. Official result after
        grading.
      </small>
    </>
  );
}
export function DealerSinglePlayCard({
  card,
  post,
  ...actions
}: { card: Variant<"single_play">; post: DealerPost } & Actions) {
  const metrics = [
    ["VQ projection", card.projection],
    ["Win probability", card.winProbability],
    ["Model edge", card.modelEdge],
  ].filter(([, v]) => v);
  return (
    <>
      <div className="dc-player">
        <Portrait name={card.playerName} sport={post.sport} />
        <div>
          <strong>{card.playerName}</strong>
          <small>{card.teamPosition}</small>
          {card.matchup && <span>{card.matchup}</span>}
          <small>{card.competition}</small>
        </div>
      </div>
      <div className="dc-market">{card.market}</div>
      {card.price && <div className="dc-price">{card.price}</div>}
      {card.observed && (
        <small className="dc-observed">Line observed {card.observed}</small>
      )}
      {(metrics.length > 0 || card.form) && (
        <div className="dc-panel">
          {!!metrics.length && (
            <div className="dc-metrics">
              {metrics.map(([label, v]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          )}
          {card.form && (
            <div className="dc-form">
              <b>{card.form.filter((x) => x > 0).length}/10 last 10 games</b>
              <span>
                {card.form.map((x, i) => (
                  <i
                    key={i}
                    title={x > 0 ? "Hit" : x < 0 ? "Miss" : "Push"}
                    className={x > 0 ? "dc-hit" : x < 0 ? "dc-miss" : "dc-push"}
                  />
                ))}
              </span>
              <small>{card.formNote}</small>
            </div>
          )}
        </div>
      )}
      <Add items={[card]} {...actions} />
      <Analysis body={post.body} />
      <small>Editorial research · Prices can change · 21+</small>
    </>
  );
}
export function DealerTicketCard({
  card,
  post,
  open,
  ...actions
}: { card: Variant<"ticket">; post: DealerPost; open?: boolean } & Actions) {
  const n = card.items.length;
  if (!n)
    return (
      <>
        <p>Ticket details require the original release.</p>
        <a href={"/feed?release=" + card.releaseId}>View original ticket ↗</a>
      </>
    );
  return (
    <>
      <div className="dc-kpis">
        <b>{n} legs</b>
        {card.estimatedOdds && !card.releaseId && (
          <span>Est. odds {card.estimatedOdds}</span>
        )}
        {card.recommendedUnit && !card.releaseId && (
          <span>Recommended unit {card.recommendedUnit}</span>
        )}
        {card.releaseId && (
          <span>
            Status{" "}
            <strong className={open ? "" : "dc-closed"}>
              {open ? "Active" : "Closed"}
            </strong>
          </span>
        )}
      </div>
      <div
        role="list"
        className={"dc-grid" + (n >= 4 ? " dc-columns" : "")}
        style={{ "--rows": Math.ceil(n / 2) } as CSSProperties}
      >
        {card.items.map((l, i) => (
          <div key={i} role="listitem">
            <span>{String(i + 1).padStart(2, "0")}</span>
            <div>
              <small>{post.sport}</small>
              <strong>
                {l.playerName}
                {l.team ? " (" + l.team + ")" : ""}
              </strong>
              {l.market && <div>{l.market}</div>}
            </div>
          </div>
        ))}
      </div>
      {(!card.releaseId || open) && (
        <Add bulk items={card.items} {...actions} />
      )}
      <small>
        {card.convergenceNote ||
          (card.releaseId
            ? "Entertainment only · One miss ends the ticket. Participation and market availability unconfirmed."
            : "Check current availability before use.")}
      </small>
      <Analysis body={post.body} />
    </>
  );
}
/** TheDealer's byline: a link only when it is the viewer's own profile. */
function DealerByline({ href, children }: { href?: string; children: ReactNode }) {
  return href ? <a href={href}>{children}</a> : <span className="dc-byline">{children}</span>;
}

export function DealerPostCard({
  card,
  post,
  profileHref,
  follow,
  ...actions
}: {
  card: DealerPostCardProps;
  post: DealerPost;
  /** Omitted for anyone but the viewer: The Zone links no other member's profile. */
  profileHref?: string;
  follow: ReactNode;
} & Actions) {
  const update = card.variant === "pick_update",
    ticket = card.variant === "ticket";
  const progress = update && card.progress;
  const badge = update
    ? card.status === "HIT_CLEARED"
      ? "Hit / Cleared"
      : card.status
    : ticket
      ? card.releaseId
        ? "Entertainment ticket"
        : "Multi-leg ticket"
      : "Single play";
  return (
    <div className={"dc " + card.variant}>
      <div className="dc-head">
        <DealerByline href={profileHref}>
          <span>
            <BrandMark />
          </span>
          <div>
            <strong>
              TheDealer{" "}
              {update && (
                <time
                  dateTime={post.created_at}
                  title={dealerTime(post.created_at)}
                >
                  · {ago(post.created_at)}
                </time>
              )}
              <BadgeCheck size={16} aria-label="Verified" />
            </strong>
            <small>
              {update ? (
                <>
                  <span className="dc-sport">{post.sport.toUpperCase()}</span>{" "}
                  LIVE PICK UPDATE
                </>
              ) : (
                "Verified VQ Analyst"
              )}
            </small>
          </div>
        </DealerByline>
        <div>
          <b>
            {update ? (
              card.status === "MISSED" ? (
                <CircleX size={16} />
              ) : card.status === "HIT_CLEARED" ? (
                <CircleCheck size={16} />
              ) : null
            ) : (
              <Star size={14} fill="currentColor" />
            )}
            {badge}
          </b>
          {progress && (
            <small className="dc-delta">
              {progress.delta === 0
                ? "Push"
                : progress.delta > 0
                  ? "Cleared"
                  : "Missed"}{" "}
              ({progress.delta > 0 ? "+" : ""}
              {progress.delta} {progress.unit})
            </small>
          )}
          {!update && (
            <small>
              {post.sport.toUpperCase()} ·{" "}
              {ticket
                ? post.title.split(" · ")[1] || "Ticket"
                : card.market.match(/^(Over|Under) /i)
                  ? "Player prop"
                  : "Game market"}
            </small>
          )}
        </div>
      </div>
      {ticket && <h2>{post.title.split(" · Week ")[0]}</h2>}
      {(!update || follow) && (
        <div className="dc-stamp">
          {!update && (
            <time dateTime={post.created_at}>
              Published {dealerTime(post.created_at)}
            </time>
          )}
          {follow}
        </div>
      )}
      {update ? (
        <DealerPickUpdateCard post={post} card={card} />
      ) : (
        <ZonePublicationCard
          post={post}
          canTransfer={ticket || post.sport !== "nba" || !!card.slipLeg}
          renderCard={(items, open) =>
            ticket ? (
              <DealerTicketCard
                card={items ? { ...card, items } : card}
                post={post}
                open={open}
                {...actions}
              />
            ) : (
              <DealerSinglePlayCard card={card} post={post} {...actions} />
            )
          }
        />
      )}
    </div>
  );
}
