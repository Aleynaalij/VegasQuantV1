"use client";
import { viewerAuth, combinedViewer, useViewerIdentity } from "@/lib/viewer-auth";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import RubyHub from "./ruby-cards";
import { Zone2Faces, Zone2Publication } from "./zone2/zone2-presentation";
import { zone2Publication } from "@/lib/zone2";
import NhlChartPreview from "./nhl-chart-preview";
import { nhlChartRef } from "@/lib/nhl-chart-package";
import { Shell } from "./ui";
import { supabase } from "@/lib/supabase";
import KalshiSourceLink from "./kalshi-source-link";
import { actionableKalshiSource } from "@/lib/kalshi-availability";
import { rubyBrands, type RubySlip } from "@/lib/ruby";
import CommunityPhoto from "./community-photo";
import CommunityParlayCard from "./community-parlay-card";
import { COMMUNITY_PHOTO_BUCKET } from "@/lib/community-photo";
import {
  MAX_SELECTED_PHOTO_BYTES,
  uploadCommunityPhoto,
} from "@/lib/community-photo-client";
import { time } from "@/lib/domain";
import {
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Check,
  Copy,
  Gem,
  ImagePlus,
  Heart,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  Share2,
} from "lucide-react";
import { ago, initials, richParts, zoneFeed } from "@/lib/zone-feed";
import { isSport, SPORTS } from "@/lib/sports";
import { isZoneSport, zoneSportKeys, zoneSportLabel, type ZoneSport } from "@/lib/zone-sports";
import "./zone-sport-filter.css";
import { NbaThreesCardPreview } from "./nba-threes-card-preview";
import { threesCardDay } from "@/lib/nba-threes-card";
import { positionCardPostId } from "@/lib/nfl-position-card";
import { weeklyCardRef } from "@/lib/nfl-weekly-cards";
import { isPublicationCard } from "@/lib/zone-publication-card";
import { nbaMatchupSheetReference } from "@/lib/nba-matchup-sheet";
import NbaMatchupSheetPreview from "./nba-matchup-sheet-preview";
import { useResearchPinsState } from "./zone-sheet-pins";
import { BetOfDayCard, ThisOrThatCard, TriviaCard, ZoneDailyHeader, type BetOfDay, type ThisOrThat, type Trivia } from "./zone2/zone-daily";
import { useZoneDailyCards } from "./zone2/use-zone-daily-cards";
import ZoneLiveBroadcastCard from "./zone2/zone-live-broadcast";
import { useZoneLiveRuntime } from "./zone2/use-zone-live-runtime";
import type { ZoneLiveBroadcast } from "@/lib/zone-live-broadcast";
import "./nba-matchup-sheet.css";
import { DealerPostCard, DealerBookmark, DealerBookmarks, useDealerPicks } from "./dealer-post-card";
import { dealerCard, type DealerPost } from "@/lib/dealer-post";
import { researchSpotlight, SPOTLIGHT_LIMIT, type SpotlightRead } from "@/lib/zone-research-spotlight";
import ResearchSpotlightCard from "./zone2/research-spotlight-card";
import { useLaySlip } from "./lay-slip";
import ZonePublicationCard from "./zone-publication-card";
import ReactionPicker, {
  useTypedReactions,
  type TypedReactions,
} from "./reaction-picker";
import { nextReaction } from "@/lib/community-reaction-contracts";
import "@/app/reaction-picker.css";
import "@/app/zone-entry.css";
import "./zone2/zone-x.css";
import "./home3/home-terminal.css";
import "./zone2/zone-quantum.css";
import "./zone2/zone-phone-scale.css";
import "./zone2/zone-feed-glow.css";
import { HeaderSearch, LiveFeedPill } from "./home3/quantum-desks";
import { PollComposer, ZonePoll, useZonePolls } from "./zone-poll";
import {
  emptyPoll,
  pollDraftProblem,
  pollOptions,
  type PollDraft,
} from "@/lib/zone-poll";
import { VoteControl, useZoneVotes } from "./zone-votes";
type Post = {
  id: string;
  user_id: string;
  author_name: string;
  title: string;
  body: string;
  sport: string;
  kind: string;
  legs: string[];
  stake: number | null;
  created_at: string;
  reactions: number;
  reacted: boolean;
  comments: number;
  following: boolean;
  photo_path: string | null;
  card?: string | null;
};
type Comment = {
  parent_id: string | null;
  reactions: number;
  reacted: boolean;
  id: string;
  user_id: string;
  author_name: string;
  body: string;
  created_at: string;
};
const kinds: Record<string, string> = {
  slip: "My slip",
  talk: "Game talk",
  result: "Result",
};
function Comments({
  targetComment,
  postId,
  uid,
  admin,
  onChange,
  onBlock,
}: {
  targetComment?: string | null;
  postId: string;
  uid: string;
  admin: boolean;
  onChange: () => void;
  onBlock: (id: string, label: string) => Promise<void>;
}) {
  const [rows, setRows] = useState<Comment[]>([]),
    [body, setBody] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [faces, setFaces] = useState<Record<string, Person>>({});
  const load = useCallback(async () => {
    const r = await supabase.rpc("community_comments", {
      p_post: postId,
      p_target: targetComment || null,
    });
    if (r.error) {
      setNotice("Comments could not load. Try again.");
      return;
    }
    const list: Comment[] = r.data || [];
    setRows(list);
    const ids = [...new Set(list.map((c) => c.user_id))].slice(0, 100);
    if (!ids.length) return;
    const f = await supabase.rpc("community_avatars", { p_users: ids });
    if (!f.error)
      setFaces(
        Object.fromEntries(
          ((f.data || []) as (Person & { user_id: string })[]).map((x) => [
            x.user_id,
            { avatar: x.avatar, staff: x.staff },
          ]),
        ),
      );
  }, [postId, targetComment]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (targetComment && rows.some((c) => c.id === targetComment))
      document
        .getElementById(`comment-${targetComment}`)
        ?.scrollIntoView({ block: "center" });
  }, [rows, targetComment]);
  async function react(c: Comment) {
    if (busy) return;
    setBusy(true);
    const r = c.reacted
      ? await supabase
          .from("community_comment_reactions")
          .delete()
          .eq("comment_id", c.id)
          .eq("user_id", uid)
      : await supabase
          .from("community_comment_reactions")
          .insert({ comment_id: c.id, user_id: uid });
    setBusy(false);
    if (r.error) setNotice("Reaction could not save. Please retry.");
    else await load();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await supabase.from("community_post_comments").insert({
      post_id: postId,
      user_id: uid,
      body: body.trim(),
      parent_id: replyTo?.id || null,
    });
    setBusy(false);
    if (r.error) {
      setNotice(
        "Could not comment. Complete a visible community profile and allow ten seconds between comments.",
      );
      return;
    }
    setBody("");
    setReplyTo(null);
    setNotice("Comment posted.");
    await load();
    onChange();
  }
  async function remove(id: string) {
    const r = await supabase
      .from("community_post_comments")
      .delete()
      .eq("id", id);
    if (r.error) setNotice("Could not remove comment.");
    else {
      await load();
      onChange();
    }
  }
  return (
    <div className="social-comments zone-comments">
      {rows.map((c) => (
        <article
          key={c.id}
          id={`comment-${c.id}`}
          className={`zone-comment ${c.parent_id ? "is-reply" : ""} ${c.id === targetComment ? "linked-comment" : ""}`}
        >
          <Avatar
            name={c.author_name}
            avatar={faces[c.user_id]?.avatar}
            size={32}
          />
          <div className="zone-comment-main">
            <p>
              <b>
                {c.author_name}
                {faces[c.user_id]?.staff ? (
                  <BadgeCheck
                    className="zone-verified"
                    size={14}
                    aria-label="Vegas Quant"
                  />
                ) : null}
              </b>{" "}
              <RichText text={c.body} />
            </p>
            <div className="zone-comment-meta">
              <time dateTime={c.created_at} title={time(c.created_at)}>
                {ago(c.created_at)}
              </time>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(c);
                  document.getElementById(`reply-${postId}`)?.focus();
                }}
              >
                Reply
              </button>
              {uid !== c.user_id ? (
                <button
                  type="button"
                  onClick={() => void onBlock(c.user_id, c.author_name)}
                >
                  Block
                </button>
              ) : null}
              {uid === c.user_id || admin ? (
                <button type="button" onClick={() => void remove(c.id)}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className={`zone-comment-like ${c.reacted ? "is-liked" : ""}`}
            aria-pressed={c.reacted}
            aria-label={c.reacted ? "Unlike comment" : "Like comment"}
            disabled={busy}
            onClick={() => void react(c)}
          >
            <Heart
              size={14}
              fill={c.reacted ? "currentColor" : "none"}
              aria-hidden="true"
            />
            {c.reactions ? <span>{c.reactions}</span> : null}
          </button>
        </article>
      ))}
      {rows.length === 50 ? (
        <small>Showing the latest 50 comments.</small>
      ) : null}
      <form onSubmit={submit} className="zone-comment-form">
        {replyTo && (
          <p className="zone-replying">
            Replying to @{replyTo.author_name}{" "}
            <button type="button" onClick={() => setReplyTo(null)}>
              Cancel
            </button>
          </p>
        )}
        <label className="sr-only" htmlFor={`reply-${postId}`}>
          Add a comment
        </label>
        <div className="zone-comment-box">
          <textarea
            id={`reply-${postId}`}
            required
            maxLength={1000}
            rows={1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment…"
          />
          <button disabled={busy || !body.trim()}>{busy ? "…" : "Post"}</button>
        </div>
      </form>
      {notice ? (
        <p role="status" className="zone-notice">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
type LayComment = {
  id: string;
  user_id: string;
  parent_id: string | null;
  author_name: string;
  body: string;
  created_at: string;
};
/** Why a lay comment did not save, in the member's terms (the server's rule, never a raw error). */
function layCommentError(message: string) {
  if (/ten seconds/i.test(message))
    return "Wait ten seconds between comments, then retry.";
  if (/community profile/i.test(message))
    return "Complete and enable your community profile to comment.";
  if (/harmful content/i.test(message))
    return "Remove harmful content, executable links or guaranteed-return claims.";
  if (/1 to 1000/i.test(message)) return "Write 1 to 1000 characters.";
  if (/Card unavailable|Comment unavailable/i.test(message))
    return "This lay or comment is no longer available.";
  return "Could not comment. Your draft is kept; please retry.";
}
/** Comments on a VIP lay: the same look and rules as post comments, through the lay comment API. */
function LayComments({
  cardId,
  uid,
  admin,
  onChange,
  onBlock,
}: {
  cardId: string;
  uid: string;
  admin: boolean;
  onChange: () => void;
  onBlock: (id: string, label: string) => Promise<void>;
}) {
  const [rows, setRows] = useState<LayComment[]>([]),
    [body, setBody] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<LayComment | null>(null);
  const [faces, setFaces] = useState<Record<string, Person>>({});
  const load = useCallback(async () => {
    const r = await supabase.rpc("ruby_card_comments", { p_card: cardId });
    if (r.error || !Array.isArray(r.data)) {
      setNotice("Comments could not load. Try again.");
      return;
    }
    const list = r.data as LayComment[];
    setRows(list);
    const ids = [...new Set(list.map((c) => c.user_id))].slice(0, 100);
    if (!ids.length) return;
    const f = await supabase.rpc("community_avatars", { p_users: ids });
    if (!f.error)
      setFaces(
        Object.fromEntries(
          ((f.data || []) as (Person & { user_id: string })[]).map((x) => [
            x.user_id,
            { avatar: x.avatar, staff: x.staff },
          ]),
        ),
      );
  }, [cardId]);
  useEffect(() => {
    void load();
  }, [load]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const r = await supabase.rpc("add_ruby_card_comment", {
      p_card: cardId,
      p_body: body.trim(),
      p_parent: replyTo?.id || null,
    });
    setBusy(false);
    if (r.error) return setNotice(layCommentError(r.error.message || ""));
    setBody("");
    setReplyTo(null);
    setNotice("Comment posted.");
    await load();
    onChange();
  }
  async function remove(id: string) {
    const r = await supabase.rpc("delete_ruby_card_comment", { p_comment: id });
    if (r.error) setNotice("Could not remove comment.");
    else {
      await load();
      onChange();
    }
  }
  const field = `lay-reply-${cardId}`;
  return (
    <div className="social-comments zone-comments">
      {rows.map((c) => (
        <article
          key={c.id}
          id={`lay-comment-${c.id}`}
          className={`zone-comment ${c.parent_id ? "is-reply" : ""}`}
        >
          <Avatar
            name={c.author_name}
            avatar={faces[c.user_id]?.avatar}
            size={32}
          />
          <div className="zone-comment-main">
            <p>
              <b>
                {c.author_name}
                {faces[c.user_id]?.staff ? (
                  <BadgeCheck
                    className="zone-verified"
                    size={14}
                    aria-label="Vegas Quant"
                  />
                ) : null}
              </b>{" "}
              <RichText text={c.body} />
            </p>
            <div className="zone-comment-meta">
              <time dateTime={c.created_at} title={time(c.created_at)}>
                {ago(c.created_at)}
              </time>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(c);
                  document.getElementById(field)?.focus();
                }}
              >
                Reply
              </button>
              {uid !== c.user_id ? (
                <button
                  type="button"
                  onClick={() => void onBlock(c.user_id, c.author_name)}
                >
                  Block
                </button>
              ) : null}
              {uid === c.user_id || admin ? (
                <button type="button" onClick={() => void remove(c.id)}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        </article>
      ))}
      {rows.length === 50 ? (
        <small>Showing the latest 50 comments.</small>
      ) : null}
      <form onSubmit={submit} className="zone-comment-form">
        {replyTo && (
          <p className="zone-replying">
            Replying to @{replyTo.author_name}{" "}
            <button type="button" onClick={() => setReplyTo(null)}>
              Cancel
            </button>
          </p>
        )}
        <label className="sr-only" htmlFor={field}>
          Add a comment
        </label>
        <div className="zone-comment-box">
          <textarea
            id={field}
            required
            maxLength={1000}
            rows={1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment…"
          />
          <button disabled={busy || !body.trim()}>{busy ? "…" : "Post"}</button>
        </div>
      </form>
      {notice ? (
        <p role="status" className="zone-notice">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
type Person = { avatar: string | null; staff: boolean };
/** Loads the next page as the reader nears the end, so the feed scrolls without a button stop. */
function AutoMore({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  useEffect(() => {
    more.current = onMore;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          more.current();
        }
      },
      { rootMargin: "900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className="zx-sentinel" aria-hidden="true" />;
}
function Avatar({
  name,
  avatar,
  size = 44,
}: {
  name: string;
  avatar?: string | null;
  size?: number;
}) {
  return avatar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="zone-avatar"
      src={avatar}
      alt=""
      width={size}
      height={size}
    />
  ) : (
    <span
      className="zone-avatar zone-avatar-initials"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
/** Post and comment text with @mentions linked to profiles and #tags in gold. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {richParts(text).map((part, i) =>
        part.kind === "mention" ? (
          <Link
            key={i}
            className="zone-mention"
            href={`/community/${encodeURIComponent(part.value)}`}
          >
            @{part.value}
          </Link>
        ) : part.kind === "tag" ? (
          <span key={i} className="zone-tag">
            #{part.value}
          </span>
        ) : (
          part.value
        ),
      )}
    </>
  );
}
/** A contributor lay as a feed post: who, the legs and the price at a glance; the full card is one tap away. */
function ZoneLay({
  lay,
  reactions,
  signedIn,
  comments,
  commentsOpen,
  me,
  onComments,
  onShare,
  children,
}: {
  lay: RubySlip;
  reactions: TypedReactions;
  signedIn: boolean;
  /** Readable comment count; undefined while lay comments are unavailable (nothing shown). */
  comments: number | undefined;
  commentsOpen: boolean;
  me: { username: string; avatar: string | null };
  onComments: (open: boolean, focus?: boolean) => void;
  onShare: () => void;
  /** The comments panel, rendered by the feed while open. */
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [liking, setLiking] = useState(false);
  const [failed, setFailed] = useState(false);
  const state =
    lay.id in reactions.states ? reactions.states[lay.id] : undefined;
  const liked = state?.mine === "heart";
  /** Like on a lay: the same one-reaction-per-person state as the emoji picker. */
  async function like(onlyAdd = false) {
    if (!signedIn || liking || reactions.pending[lay.id]) return;
    setLiking(true);
    setFailed(false);
    try {
      const current = state ?? (await reactions.load(lay.id));
      if (!current || current === "unavailable") return setFailed(true);
      if (onlyAdd && current.mine === "heart") return;
      const saved = await reactions.set(
        lay.id,
        onlyAdd ? "heart" : nextReaction(current.mine, "heart"),
      );
      if (saved === null) setFailed(true);
    } finally {
      setLiking(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        [
          lay.brand + " · " + lay.title,
          ...lay.legs,
          actionableKalshiSource(lay.source_link),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }
  const brand =
    rubyBrands.find((b) => b.theme === lay.theme) ||
    rubyBrands.find((b) => b.brand === lay.brand);
  const odds = lay.reported_odds;
  const href = `/community?ruby=${lay.id}#ruby-${lay.id}`;
  return (
    <article
      className="zone-post zone-lay"
      data-brand={lay.theme}
      id={`lay-${lay.id}`}
    >
      <header className="zone-post-head">
        <AuthorTag className="zone-author" href={null}>
          <span
            className="zone-avatar zone-avatar-initials zone-lay-mark"
            aria-hidden="true"
          >
            {brand?.monogram || initials(lay.brand)}
          </span>
          <span>
            <b>{lay.brand}</b>
            <small>
              Contributor lay · {lay.sport.toUpperCase()} ·{" "}
              <time dateTime={lay.created_at}>{ago(lay.created_at)}</time>
            </small>
          </span>
        </AuthorTag>
      </header>
      <h2 className="zone-post-title">
        {lay.title}
        {lay.legs.length ? (
          <span className="zone-leg-count">
            {lay.legs.length === 1 ? "Single" : `${lay.legs.length}-leg`}
          </span>
        ) : null}
      </h2>
      <KalshiSourceLink key={lay.source_link} source={lay.source_link} />
      {/* Screenshot-only lays have no typed legs: show the slip itself. */}
      {!lay.legs.length && lay.photo_path ? (
        <div className="zone-media">
          <CommunityPhoto
            path={lay.photo_path}
            title={`${lay.brand} original slip`}
          />
        </div>
      ) : null}
      {lay.legs.length ? (
        <ol className="zone-legs">
          {lay.legs.slice(0, 5).map((leg, i) => (
            <li key={i}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              {leg}
            </li>
          ))}
          {lay.legs.length > 5 ? (
            <li className="zone-legs-more">+{lay.legs.length - 5} more legs</li>
          ) : null}
        </ol>
      ) : null}
      {lay.note ? (
        <p className="zone-post-body zone-lay-note">{lay.note}</p>
      ) : null}
      <div className="zone-lay-foot">
        {odds !== null ? (
          <span className="zone-odds">
            <b>{odds > 0 ? `+${odds}` : odds}</b>
            <small>
              {lay.sportsbook ? `${lay.sportsbook} · ` : ""}reported, unverified
            </small>
          </span>
        ) : (
          <span className="zone-odds">
            <small>Contributor opinion · no guaranteed return</small>
          </span>
        )}
        <span className="zone-lay-actions">
          {lay.legs.length || actionableKalshiSource(lay.source_link) ? (
            <button
              type="button"
              className="zone-copy"
              aria-label={
                copied
                  ? "Copied"
                  : actionableKalshiSource(lay.source_link)
                    ? "Copy shared source"
                    : "Copy legs"
              }
              onClick={() => void copy()}
            >
              {copied ? (
                <Check size={17} aria-hidden="true" />
              ) : (
                <Copy size={17} aria-hidden="true" />
              )}
            </button>
          ) : null}
          <Link className="zone-open" href={href}>
            Full card <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </span>
      </div>
      {/* Every Zone item: Like, emoji, comments and share. Like/emoji and comments each appear only
          once their API answers, so there are never dead buttons. */}
      {signedIn ? (
        <div className="zone-actions zone-lay-reactions">
          {reactions.api === "ok" && state ? (
            <>
              <button
                className={liked ? "is-liked" : ""}
                disabled={liking || !!reactions.pending[lay.id]}
                aria-pressed={liked}
                aria-label={liked ? "Unlike lay" : "Like lay"}
                onClick={() => void like()}
              >
                <Heart
                  size={21}
                  fill={liked ? "currentColor" : "none"}
                  aria-hidden="true"
                />
                <span>{state.total || ""}</span>
              </button>
              <ReactionPicker postId={lay.id} typed={reactions} />
            </>
          ) : null}
          {comments !== undefined ? (
            <button
              type="button"
              aria-expanded={commentsOpen}
              aria-label="Comments on lay"
              onClick={() => onComments(!commentsOpen)}
            >
              <MessageCircle size={21} aria-hidden="true" />
              <span>{comments || ""}</span>
            </button>
          ) : null}
          <button type="button" aria-label="Share lay" onClick={onShare}>
            <Share2 size={20} aria-hidden="true" />
          </button>
          {failed ? (
            <p role="alert" className="zone-lay-reaction-error">
              Your like didn’t save; nothing changed. Please retry.
            </p>
          ) : null}
        </div>
      ) : null}
      {signedIn && comments !== undefined && !commentsOpen ? (
        <div className="zone-comment-peek">
          {comments > 0 ? (
            <button type="button" onClick={() => onComments(true)}>
              View {comments === 1 ? "1 comment" : `all ${comments} comments`}
            </button>
          ) : null}
          <button
            type="button"
            className="zone-comment-start"
            onClick={() => onComments(true, true)}
          >
            <Avatar name={me.username || "You"} avatar={me.avatar} size={28} />
            <span>Add a comment…</span>
          </button>
        </div>
      ) : null}
      {commentsOpen ? children : null}
    </article>
  );
}
/**
 * A post's byline. Member profiles are retired (Mike, Dec 28): no byline in The Zone opens a
 * profile, your own included (edit your name and photo in Account). Kept as a component so a
 * future in-Zone destination has one place to change.
 */
function AuthorTag({
  href,
  className,
  children,
}: {
  href: string | null;
  className: string;
  children: ReactNode;
}) {
  return href ? (
    <Link className={className} href={href}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

export default function CommunityFeed({
  experience = "legacy",
  basePath = "/community",
  fixtureDaily,
  broadcast: pilotBroadcast,
  runtimeBroadcast = false,
}: {
  experience?: "legacy" | "zone2";
  basePath?: string;
  broadcast?: ZoneLiveBroadcast | null;
  runtimeBroadcast?: boolean;
  /** Local design review only (/design-preview/zone-live): fictional daily cards. */
  fixtureDaily?: { pick: BetOfDay; trivia: Trivia; poll: ThisOrThat };
} = {}) {
  const viewer = useViewerIdentity();
  const socialReady = !combinedViewer || viewer.capabilities.social;
  const zone2 = experience === "zone2";
  const runtimeReceipt = useZoneLiveRuntime(runtimeBroadcast && zone2 && !combinedViewer);
  // Exclusive mode: even a disabled/error runtime receipt must never resurrect the old env pilot.
  const broadcast = runtimeBroadcast ? runtimeReceipt : pilotBroadcast;
  const broadcastKey = broadcast ? [broadcast.videoId,broadcast.startsAt,broadcast.endsAt,broadcast.revision??"env"].join(":") : "";
  const [contributorError, setContributorError] = useState(false);
  const searchParams = useSearchParams();
  const router = useRouter();
  const routeSport = searchParams.get("sport");
  const zoneSports = zoneSportKeys(combinedViewer);
  const routePost = searchParams.get("post");
  const routeView = searchParams.get("view");
  const rubyId = searchParams.get("ruby");
  const targetLay = rubyId && /^[0-9a-f-]{36}$/i.test(rubyId) ? rubyId : null;
  const hasTargetPost = Boolean(
    routePost && /^[0-9a-f-]{36}$/i.test(routePost),
  );
  // Historical post/comment and contributor-card links retain their exact destination.
  const routeDealer =
    !zone2 &&
    !hasTargetPost &&
    !targetLay &&
    (routeView === "dealer" || routeView === "vip");
  // Follow left The Zone (Mike, Dec 28): an old ?view=following link opens the full feed.
  const routeFollowing = false;
  // Zone2 only: everyone's posts except the Dealer's publications.
  // Zone2 (Mike, Dec 28): the feed is ONLY community discussion; TheDealer's cards live in the
  // Daily Cards sheet. Exact post links still open that post.
  const routeMembers = zone2 && !hasTargetPost && !targetLay;
  const targetComment = /^[0-9a-f-]{36}$/i.test(
    searchParams.get("comment") || "",
  )
    ? searchParams.get("comment")
    : null;
  const [uid, setUid] = useState<string | null>(null),
    [authReady, setAuthReady] = useState(false),
    // One Zone: "all" is the default; a sport chip filters the same feed.
    [sport, setSport] = useState<"all" | ZoneSport>("all"),
    [postSport, setPostSport] = useState<ZoneSport>("nfl"),
    [followingOnly, setFollowingOnly] = useState(routeFollowing),
    [dealerOnly, setDealerOnly] = useState(routeDealer),
    [membersOnly, setMembersOnly] = useState(routeMembers),
    [lays, setLays] = useState<RubySlip[]>([]),
    [avatars, setAvatars] = useState<Record<string, Person>>({}),
    [me, setMe] = useState<{ username: string; avatar: string | null }>({
      username: "",
      avatar: null,
    }),
    [burst, setBurst] = useState<string | null>(null),
    [limit, setLimit] = useState(20),
    [rows, setRows] = useState<Post[]>([]),
    // Rows the server returned before the Members view hid Dealer posts: paging keys on this.
    [fetched, setFetched] = useState(0),
    [blocked, setBlocked] = useState<
      { target_user_id: string; label: string }[]
    >([]),
    [body, setBody] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [feedError, setFeedError] = useState(""),
    [openComments, setOpenComments] = useState<string | null>(null),
    [admin, setAdmin] = useState(false),
    [reports, setReports] = useState<
      { id: string; post_id: string; reason: string }[]
    >([]);
  const [targetPost, setTargetPost] = useState<string | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  // Optional poll attached to the next post (null = no poll).
  const [poll, setPoll] = useState<PollDraft | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const scrolledPost = useRef<string | null>(null);
  const mutationEpoch = useRef(0);
  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    const picked =
      isZoneSport(routeSport, combinedViewer) ? routeSport : "all";
    if (picked !== sport) {
      epoch.current++;
      setRows([]);
      setLays([]);
      setFeedError("");
    }
    setSport(picked);
    if (picked !== "all") setPostSport(picked);
    setTargetPost(
      routePost && /^[0-9a-f-]{36}$/i.test(routePost) ? routePost : null,
    );
  }, [routeSport, routePost, routeView]);
  useEffect(() => {
    const nextDealer = routeDealer;
    const nextFollowing = routeFollowing;
    const nextMembers = routeMembers;
    if (
      nextDealer === dealerOnly &&
      nextFollowing === followingOnly &&
      nextMembers === membersOnly
    )
      return;
    epoch.current++;
    setRows([]);
    setLays([]);
    setNotice("");
    setFeedError("");
    setTargetMissing(false);
    setLimit(20);
    setDealerOnly(nextDealer);
    setFollowingOnly(nextFollowing);
    setMembersOnly(nextMembers);
  }, [
    routeDealer,
    routeFollowing,
    routeMembers,
    dealerOnly,
    followingOnly,
    membersOnly,
  ]);
  useEffect(() => {
    if (uid && routePost && targetComment) setOpenComments(routePost);
  }, [uid, routePost, targetComment]);
  const [publisher, setPublisher] = useState<string>();
  const dealerPicks = useDealerPicks(rows, publisher);
  const [spotlightRead, setSpotlightRead] = useState<SpotlightRead | null>(null);
  // When the feed was last read successfully: the header's LIVE FEED clock counts up from it.
  const [feedReadAt, setFeedReadAt] = useState<number | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [feedQuery, setFeedQuery] = useState("");
  // Auth and ET day scope is part of every read, write and mounted card identity.
  const [dailyAuthEpoch, advanceDailyAuthEpoch] = useState(0);
  const daily = useZoneDailyCards(zone2 && authReady && socialReady && !fixtureDaily ? uid : null, dailyAuthEpoch);
  const slip = useLaySlip();
  const epoch = useRef(0);
  const sessionUid = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const update = (id: string | null) => {
      if (!live || sessionUid.current === id) return;
      sessionUid.current = id;
      advanceDailyAuthEpoch(value => value + 1);
      epoch.current++;
      mutationEpoch.current++;
      if (photoInput.current) photoInput.current.value = "";
      setPhoto(null);
      setBody("");
      setBusy(false);
      setUid(id);
      setPublisher(undefined);
      setSpotlightRead(null);
      setRows([]);
      // Nothing from the previous account survives a switch: its lays (an admin also sees hidden
      // ones), author photos and profile.
      setLays([]);
      setAvatars({});
      setMe({ username: "", avatar: null });
      setOpenComments(null);
      setAdmin(false);
      setReports([]);
      setBlocked([]);
      setLoading(false);
      setFeedError("");
      setAuthReady(true);
    };
    void viewerAuth.getSession().then((s) => {
      if (sessionUid.current === undefined)
        update(s.data.session?.user.id || null);
    });
    const a = viewerAuth.onAuthStateChange((_e, s) =>
      update(s?.user.id || null),
    );
    return () => {
      live = false;
      mutationEpoch.current++;
      epoch.current++;
      a.data.subscription.unsubscribe();
    };
  }, []);
  const refresh = useCallback(async () => {
    if (!uid) return;
    const n = ++epoch.current;
    setLoading(true);
    const [r, a, target, identity, researchFeed] = await Promise.all([
      dealerOnly
        ? supabase.rpc("community_dealer_feed", {
            p_sport: sport,
            p_limit: limit,
          })
        : supabase.rpc("community_feed", {
            p_sport: sport,
            p_limit: limit,
            p_following: followingOnly,
          }),
      supabase.rpc("is_admin"),
      targetPost && !dealerOnly
        ? supabase.rpc("community_post", { p_id: targetPost })
        : Promise.resolve({ data: null, error: null }),
      // The server-configured Dealer identity (registry), independent of any posts or cards.
      !dealerOnly
        ? supabase.rpc("zone_dealer_identity")
        : Promise.resolve({ data: null, error: null }),
      // All-sport authorized published research; no market/availability qualification is inferred.
      zone2
        ? supabase.rpc("community_dealer_feed", { p_sport: "all", p_limit: SPOTLIGHT_LIMIT })
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (n !== epoch.current) return;
    setLoading(false);
    setAdmin(a.data === true);
    if (r.error) {
      if (zone2) setSpotlightRead({ uid, publisher: "", checkedAt: Date.now(), posts: null });
      setFeedError(
        dealerOnly
          ? "Dealer posts could not refresh. Please retry."
          : !socialReady ? "Zone stories, comments, reactions, following and saved content are unavailable: their isolated backend contracts are not verified. No changes were made." : "Community could not refresh. Your existing posts are preserved.",
      );
      return;
    }
    const dealerIdentity =
      !identity.error && typeof identity.data === "string" && identity.data ? (identity.data as string) : undefined;
    if (zone2) setSpotlightRead({ uid, publisher: dealerIdentity ?? "", checkedAt: Date.now(),
      posts: researchFeed.error || !Array.isArray(researchFeed.data) ? null : researchFeed.data as DealerPost[] });
    // Members view fails closed when the Dealer cannot be identified: it never shows unfiltered rows.
    if (membersOnly && !dealerIdentity) {
      setFeedError("Member posts could not refresh. Please retry.");
      return;
    }
    setFeedError("");
    setFeedReadAt(Date.now());
    setFetched(((r.data || []) as Post[]).length);
    setPublisher(dealerOnly ? (r.data as { user_id?: string }[] | null)?.[0]?.user_id : dealerIdentity);
    const posts: Post[] = ((r.data || []) as Post[]).filter(
      (p) => !membersOnly || p.user_id !== dealerIdentity,
    );
    if (targetPost && target.error) {
      setNotice("That post could not load. Please refresh to try again.");
      setTargetMissing(false);
    } else {
      setTargetMissing(Boolean(targetPost && !target.data));
    }
    if (target.data && !posts.some((p) => p.id === target.data.id))
      posts.unshift(target.data);
    setRows(posts);
    // Historical contributor cards still appear in the main feed.
    const [cards, faces, mine] = await Promise.all([
      zone2 || followingOnly || dealerOnly || (sport !== "all" && !isSport(sport))
        ? Promise.resolve({ data: [] as RubySlip[], error: null })
        : (sport === "all"
            ? supabase.from("ruby_cards").select("*")
            : supabase
                .from("ruby_cards")
                .select("*")
                .eq("sport", zoneSportLabel(sport))
          )
            .order("created_at", { ascending: false })
            .limit(limit),
      supabase.rpc("community_avatars", {
        p_users: [...new Set(posts.map((p) => p.user_id))].slice(0, 100),
      }),
      supabase
        .from("community_profiles")
        .select("username,avatar")
        .eq("user_id", uid)
        .maybeSingle(),
    ]);
    if (n !== epoch.current) return;
    setContributorError(!!cards.error);
    setLays(cards.data || []);
    if (!faces.error)
      setAvatars((known) => ({
        ...known,
        ...Object.fromEntries(
          ((faces.data || []) as (Person & { user_id: string })[]).map((f) => [
            f.user_id,
            { avatar: f.avatar, staff: f.staff },
          ]),
        ),
      }));
    if (mine.data) setMe(mine.data);
    const blocks = await supabase
      .from("member_blocks")
      .select("target_user_id,label")
      .eq("user_id", uid);
    if (n === epoch.current) setBlocked(blocks.data || []);
    if (a.data === true) {
      const flags = await supabase
        .from("community_reports")
        .select("id,post_id,reason")
        .order("created_at", { ascending: false })
        .limit(50);
      if (n === epoch.current) setReports(flags.data || []);
    }
  }, [uid, sport, limit, followingOnly, dealerOnly, membersOnly, targetPost]);
  useEffect(() => {
    if (
      !targetPost ||
      scrolledPost.current === targetPost ||
      !rows.some((p) => p.id === targetPost)
    )
      return;
    scrolledPost.current = targetPost;
    const frame = requestAnimationFrame(() =>
      document
        .getElementById(`post-${targetPost}`)
        ?.scrollIntoView({ block: "start", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [targetPost, rows.length]);
  useEffect(() => {
    void refresh();
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    const timer = setInterval(focus, 60000);
    return () => {
      epoch.current++;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  async function post(e: FormEvent) {
    e.preventDefault();
    if (!uid) return;
    if (!socialReady) { setNotice("Posting is unavailable: the isolated social mutation contract is not verified."); return; }
    if (!body.trim() && !photo && !poll) return;
    if (busy) return;
    const pollProblem = poll ? pollDraftProblem(poll) : null;
    if (pollProblem) {
      setNotice(pollProblem);
      return;
    }
    const generation = mutationEpoch.current;
    const postId = crypto.randomUUID();
    let uploaded: string | null = null;
    setBusy(true);
    setNotice("");
    try {
      if (combinedViewer && photo) throw Error("Photo uploads are unavailable until isolated storage is separately reviewed.");
      if (photo) {
        const session = await supabase.auth.getSession();
        if (generation !== mutationEpoch.current) return;
        if (session.data.session?.user.id !== uid)
          throw Error("Sign in again before posting.");
        uploaded = await uploadCommunityPhoto(
          photo,
          postId,
          session.data.session.access_token,
        );
      }
      if (generation !== mutationEpoch.current) return;
      // A post with a poll is created together with its poll in one database call.
      const r = poll
        ? await supabase.rpc("create_community_poll_post", {
            p_id: postId,
            p_sport: postSport,
            p_body: body.trim(),
            p_photo_path: uploaded,
            p_question: poll.question.trim(),
            p_options: pollOptions(poll),
          })
        : await supabase.from("community_posts").insert({
            id: postId,
            user_id: uid,
            sport: postSport,
            kind: "talk",
            title: "Community post",
            body: body.trim() || "Shared a photo",
            legs: [],
            stake: null,
            photo_path: uploaded,
          });
      if (r.error) {
        if (uploaded)
          await supabase.storage
            .from(COMMUNITY_PHOTO_BUCKET)
            .remove([uploaded]);
        throw Error(
          "Could not publish. Complete your visible profile and allow thirty seconds between posts. Your draft is kept; retry.",
        );
      }
      if (generation !== mutationEpoch.current) return;
      setBody("");
      setPhoto(null);
      setPoll(null);
      if (photoInput.current) photoInput.current.value = "";
      setNotice("Posted to Community. This does not record a wager.");
      window.dispatchEvent(new Event("vq-community-changed"));
      await refresh();
    } catch (error) {
      if (generation === mutationEpoch.current)
        setNotice(
          error instanceof Error
            ? error.message
            : "Could not publish. Your draft is kept; retry.",
        );
    } finally {
      if (generation === mutationEpoch.current) setBusy(false);
    }
  }
  // Typed reactions (#206): one authoritative state per post shared by Like and the emoji picker.
  const typed = useTypedReactions((id, st) =>
    setRows((all) =>
      all.map((x) =>
        x.id === id
          ? { ...x, reactions: st.total, reacted: st.mine !== null }
          : x,
      ),
    ),
  );
  // Poll states for the posts on screen, one batch per feed load.
  const polls = useZonePolls(
    rows.map((x) => x.id),
    uid,
    rows,
  );
  // Reddit-style up/down votes for the posts on screen, reloaded on every feed load.
  const votes = useZoneVotes(
    rows.map((x) => x.id),
    uid,
    rows,
  );
  // VIP lays (ruby cards) keep their own reaction states; counts come from those states.
  const layReactions = useTypedReactions(() => {}, "card");
  // Runs on every feed load or refresh (each sets a new lays array), so a failed read is retried
  // with the next refresh instead of leaving the lays without reactions until a remount.
  useEffect(() => {
    if (!uid || !lays.length || layReactions.api === "unavailable") return;
    const missing = lays
      .map((x) => x.id)
      .filter((id) => !(id in layReactions.states));
    if (missing.length) void layReactions.loadMany(missing);
    // layReactions.states is read for filtering only; re-running on every state change would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lays, uid, layReactions.api]);
  // Lay comment counts ({lay id: count}); "unavailable" until the lay comment API is deployed.
  const [layComments, setLayComments] = useState<Record<string, number>>({});
  const [layCommentsApi, setLayCommentsApi] = useState<
    "unknown" | "ok" | "unavailable"
  >("unknown");
  const layCommentsAccount = useRef(0);
  const loadLayCommentCounts = useCallback(async (ids: string[]) => {
    const a = layCommentsAccount.current;
    for (let i = 0; i < ids.length; i += 50) {
      const r = await supabase.rpc("ruby_card_comment_counts", {
        p_cards: ids.slice(i, i + 50),
      });
      if (a !== layCommentsAccount.current) return;
      if (r.error) {
        if (
          /PGRST202|not find the function|does not exist/i.test(
            `${r.error.code} ${r.error.message}`,
          )
        )
          return setLayCommentsApi("unavailable");
        return;
      }
      if (!r.data || typeof r.data !== "object" || Array.isArray(r.data))
        return;
      const got = Object.fromEntries(
        Object.entries(r.data as Record<string, unknown>).filter(([, n]) =>
          Number.isInteger(n),
        ),
      ) as Record<string, number>;
      setLayComments((m) => ({ ...m, ...got }));
      setLayCommentsApi("ok");
    }
  }, []);
  useEffect(() => {
    layCommentsAccount.current++;
    setLayComments({});
    setLayCommentsApi("unknown");
  }, [uid]);
  // Every feed load or refresh re-reads the counts, so they stay current and a failed read recovers.
  useEffect(() => {
    if (!uid || !lays.length || layCommentsApi === "unavailable") return;
    void loadLayCommentCounts(lays.map((x) => x.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lays, uid]);
  async function shareLay(lay: RubySlip) {
    try {
      const url = `${location.origin}/community?ruby=${lay.id}#ruby-${lay.id}`;
      if (navigator.share)
        await navigator.share({
          title: `${lay.brand} lay on Vegas Quant`,
          url,
        });
      else await navigator.clipboard.writeText(url);
      setNotice("Lay link shared.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setNotice("Could not share this lay. Please retry.");
    }
  }
  const [liking, setLiking] = useState<string | null>(null);
  /** The heart: Like through the typed API when it exists (Like replaces another emoji, never
   *  deletes it); the old insert/delete Like only when the typed API is not deployed. */
  async function like(p: Post, onlyAdd = false) {
    if (!uid || liking || typed.pending[p.id]) return;
    if (typed.api === "unavailable") return react(p, onlyAdd);
    setLiking(p.id);
    try {
      const current =
        p.id in typed.states ? typed.states[p.id] : await typed.load(p.id);
      if (current === "unavailable") return void (await react(p, onlyAdd));
      if (!current)
        return setNotice(
          "Your like didn’t save; nothing changed. Please retry.",
        );
      // Double-tap only ever adds a Like (never removes or replaces into nothing).
      if (onlyAdd && current.mine === "heart") return;
      const saved = await typed.set(
        p.id,
        onlyAdd ? "heart" : nextReaction(current.mine, "heart"),
      );
      if (saved === null)
        setNotice("Your like didn’t save; nothing changed. Please retry.");
    } finally {
      setLiking(null);
    }
  }
  // Load the typed state for posts that already show a reaction, so the heart lights only for Like.
  useEffect(() => {
    if (!uid || typed.api === "unavailable") return;
    const pending = rows
      .filter((x) => x.reacted && !typed.states[x.id])
      .slice(0, 30);
    let live = true;
    void (async () => {
      for (const x of pending) {
        if (!live) return;
        if ((await typed.load(x.id)) === "unavailable") return;
      }
    })();
    return () => {
      live = false;
    };
    // typed.states is read for filtering only; re-running on every state change would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.map((x) => `${x.id}:${x.reacted}`).join(","), uid, typed.api]);
  async function react(p: Post, onlyLike = false) {
    if (!uid || busy || (onlyLike && p.reacted)) return;
    setBusy(true);
    const generation = mutationEpoch.current;
    // Instant like, Instagram-style; the server read below settles the count.
    setRows((all) =>
      all.map((x) =>
        x.id === p.id
          ? {
              ...x,
              reacted: !p.reacted,
              reactions: x.reactions + (p.reacted ? -1 : 1),
            }
          : x,
      ),
    );
    const r = p.reacted
      ? await supabase
          .from("community_reactions")
          .delete()
          .eq("post_id", p.id)
          .eq("user_id", uid)
      : await supabase
          .from("community_reactions")
          .insert({ post_id: p.id, user_id: uid });
    if (generation !== mutationEpoch.current) return;
    setBusy(false);
    if (r.error) {
      // Undo the instant like so the heart and count match what was saved. A refresh that landed
      // meanwhile already shows the server's state, so only a still-optimistic row is restored.
      setRows((all) =>
        all.map((x) =>
          x.id === p.id &&
          x.reacted === !p.reacted &&
          x.reactions === p.reactions + (p.reacted ? -1 : 1)
            ? { ...x, reacted: p.reacted, reactions: p.reactions }
            : x,
        ),
      );
      setNotice("Reaction could not save.");
    } else await refresh();
  }
  async function sharePost(p: Post) {
    if (busy || !uid) return;
    setBusy(true);
    try {
      const url = `${location.origin}/community?sport=${p.sport}&post=${p.id}#post-${p.id}`;
      if (navigator.share)
        await navigator.share({ title: "Vegas Quant community post", url });
      else await navigator.clipboard.writeText(url);
      const r = await supabase
        .from("community_shares")
        .upsert(
          { post_id: p.id, user_id: uid },
          { onConflict: "post_id,user_id", ignoreDuplicates: true },
        );
      setNotice(
        r.error
          ? "Link shared. The activity receipt could not save."
          : "Post link shared.",
      );
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setNotice("Could not share this post. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  async function block(id: string, label: string) {
    if (!uid || busy) return;
    setBusy(true);
    const r = await supabase
      .from("member_blocks")
      .insert({ user_id: uid, target_user_id: id, label });
    setBusy(false);
    setNotice(
      r.error
        ? "Could not block this member."
        : "Member blocked. Their posts and comments are hidden from your community feed.",
    );
    if (!r.error) {
      setOpenComments(null);
      await refresh();
    }
  }
  async function unblock(id: string) {
    if (!uid || busy) return;
    setBusy(true);
    const r = await supabase
      .from("member_blocks")
      .delete()
      .eq("user_id", uid)
      .eq("target_user_id", id);
    setBusy(false);
    setNotice(r.error ? "Could not unblock member." : "Member unblocked.");
    if (!r.error) await refresh();
  }
  async function restrict(id: string, restricted: boolean) {
    if (!admin || busy) return;
    setBusy(true);
    const r = await supabase.rpc("restrict_community_member", {
      p_user: id,
      p_reason: "Moderator action following community review",
      p_restricted: restricted,
    });
    setBusy(false);
    setNotice(
      r.error
        ? "Could not change posting access."
        : restricted
          ? "Member posting restricted."
          : "Member posting restored.",
    );
  }
  async function remove(id: string) {
    if (!socialReady) { setNotice("Post deletion is unavailable in isolated staging."); return; }
    if (busy) return;
    setBusy(true);
    const generation = mutationEpoch.current;
    try {
      const session = await supabase.auth.getSession();
      if (!session.data.session || session.data.session.user.id !== uid)
        throw Error("Sign in again.");
      const r = await fetch(`/api/community/posts/${id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${session.data.session.access_token}`,
        },
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not remove post.");
      if (generation !== mutationEpoch.current) return;
      setNotice("Post and attached photo removed.");
      window.dispatchEvent(new Event("vq-community-changed"));
      await refresh();
    } catch (error) {
      if (generation === mutationEpoch.current)
        setNotice(
          error instanceof Error ? error.message : "Could not remove post.",
        );
    } finally {
      if (generation === mutationEpoch.current) setBusy(false);
    }
  }
  async function report(e: FormEvent<HTMLFormElement>, postId: string) {
    e.preventDefault();
    if (!uid) return;
    const form = e.currentTarget;
    const reason = String(new FormData(form).get("reason") || "").trim();
    const r = await supabase
      .from("community_reports")
      .insert({ post_id: postId, user_id: uid, reason });
    setNotice(
      r.error
        ? "Report could not save, or you already reported this post."
        : "Report submitted for admin review.",
    );
    if (!r.error) form.reset();
  }
  const feed = zoneFeed(
    rows,
    dealerOnly ? [] : lays.filter((lay) => lay.id !== targetLay),
  );
  const feedNeedle = zone2 ? feedQuery.trim().toLowerCase() : "";
  // Filters over the posts already loaded: no new queries (verified = staff authors).
  const visibleFeed = feed.filter((item) => {
    if (!zone2 || (!verifiedOnly && !feedNeedle)) return true;
    if (item.kind === "lay") return false;
    const p = item.post;
    if (verifiedOnly && !avatars[p.user_id]?.staff) return false;
    return !feedNeedle || `${p.author_name} ${p.title} ${p.body} ${p.sport}`.toLowerCase().includes(feedNeedle);
  });
  // Zone2 uses native toggle filters, not a tab widget: refresh is an independent action and
  // every filter remains keyboard reachable. Zone2 leads with them (Mike, Dec 9: no search box).
  const feedTabs = (
    <div className="zone-tabs" role={zone2 ? "group" : "tablist"} aria-label="Feed">
      {/* Legacy Zone only: Zone2 has one community feed with no categories (Mike, Dec 28). */}
      {(
        [
          ["For you", !followingOnly && !dealerOnly, "all"],
          ["Dealer only", dealerOnly, "dealer"],
        ] as const
      ).map(([label, on, view]) => (
        <button
          key={label}
          role={zone2 ? undefined : "tab"}
          aria-selected={zone2 ? undefined : on}
          aria-pressed={zone2 ? on : undefined}
          className={on ? "is-active" : ""}
          onClick={() => {
            if (on) {
              void refresh();
              return;
            }
            epoch.current++;
            setRows([]);
            setLays([]);
            setNotice("");
            setFeedError("");
            setTargetMissing(false);
            setLimit(20);
            const q = new URLSearchParams(searchParams.toString());
            if (view === "all") q.delete("view");
            else q.set("view", view);
            q.delete("post");
            q.delete("comment");
            q.delete("ruby");
            router.push(`${basePath}${q.size ? `?${q}` : ""}`, {
              scroll: false,
            });
          }}
        >
          {label}
        </button>
      ))}
      <button
        className="zone-refresh"
        aria-label="Refresh"
        disabled={loading}
        onClick={() => void refresh()}
      >
        <RefreshCw
          size={17}
          className={loading ? "is-spinning" : ""}
          aria-hidden="true"
        />
      </button>
    </div>
  );
  const sportChips = (
zoneSports.length > 1 ? (
              <div className="zone-sports" role="group" aria-label="Sport">
                {(["all", ...zoneSports] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sport === key}
                    className={sport === key ? "is-active" : ""}
                    onClick={() => {
                      if (key !== sport) {
                        epoch.current++;
                        setRows([]);
                        setLays([]);
                        setFeedError("");
                      }
                      setSport(key);
                      if (key !== "all") setPostSport(key);
                      setLimit(20);
                      const q = new URLSearchParams(searchParams.toString());
                      if (key === "all") q.delete("sport");
                      else q.set("sport", key);
                      q.delete("post");
                      router.replace(`${basePath}${q.size ? `?${q}` : ""}`, {
                        scroll: false,
                      });
                    }}
                  >
                    {key === "all" ? "All" : zoneSportLabel(key)}
                  </button>
                ))}
              </div>
            ) : null
  );
  const face = (name: string, avatar: string | null | undefined) => (
    <Avatar name={name} avatar={avatar} />
  );
  // The Zone's Daily Cards sheet lists every research card published today, whatever the filter.
  const dailyUid = zone2 && authReady && socialReady ? uid : null;
  const dailyCards = useResearchPinsState(dailyUid, "all");
  const spotlight = researchSpotlight(dailyUid, publisher, spotlightRead);
  return (
    <Shell active="community" sport={isSport(sport) ? sport : undefined}>
      <div className={`community-feed zone-feed${zone2 ? " zone2-experience" : ""}`}>
        {zone2 && uid ? (
          <>
            <LiveFeedPill readAt={feedReadAt} />
            <HeaderSearch query={feedQuery} onQuery={setFeedQuery} label="Search the feed" placeholder="Search posts…" />
          </>
        ) : null}
        {combinedViewer && !socialReady && <p className="zone-status" role="status">ISOLATED STAGING · Social interactions and full publication downloads need verified backend contracts. They are unavailable here; no production content or permissions are substituted.</p>}
        {contributorError && <p role="status">Contributor cards could not load. Existing contributor records are preserved; retry to check their availability.</p>}
        {zone2 ? (
          // Daily Cards appear for signed-in members only: the research feed is member-gated.
          <ZoneDailyHeader key={dailyUid ?? "guest"} canNavigate={!!dailyUid} cards={dailyCards} />
        ) : (
          <header className="zone-head">
            <h1>The Zone</h1>
            <p>Takes, lays and research from the Vegas Quant floor.</p>
          </header>
        )}
        {blocked.length ? (
          <details>
            <summary>Blocked members · {blocked.length}</summary>
            {blocked.map((b) => (
              <p key={b.target_user_id}>
                @{b.label}{" "}
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => void unblock(b.target_user_id)}
                >
                  Unblock
                </button>
              </p>
            ))}
          </details>
        ) : null}
        {zone2 && authReady && !uid && broadcast ? <ZoneLiveBroadcastCard key={broadcastKey} broadcast={broadcast} /> : null}
        {!authReady ? (
          <p className="zone-status">Checking your session…</p>
        ) : !uid ? (
          <section
            className="zone-join zone-entry"
            aria-labelledby="zone-entry-title"
          >
            <Gem size={22} aria-hidden="true" />
            <h2 id="zone-entry-title">Join the conversation</h2>
            <p>
              The Zone is where members share slips and talk through games. It’s
              member opinion, kept separate from Vegas Quant’s published
              research.
            </p>
            <ul className="zone-entry-list">
              <li>
                <b>Member slips and game talk</b> · read and comment once you’re
                signed in
              </li>
              <li>
                <b>Recent posts</b> · tap through each member’s latest posts,
                then the next member’s
              </li>
            </ul>
            {/* Member posts are never sent to visitors, so the preview is honestly empty. */}
            <div className="zone-entry-preview" role="note">
              Member posts are only visible to signed-in members, so there’s
              nothing to preview here.
            </div>
            <Link className="primary" href="/membership">
              Sign in or create an account
            </Link>
            <p className="zone-entry-more">
              A free account lets you read posts. Complete your visible profile
              to publish and comment. Posting is always optional.
            </p>
            <Link
              className="zone-entry-research"
              href={sport === "all" ? "/nfl" : isSport(sport) ? SPORTS[sport].home : `/${sport}`}
            >
              Browse game research, open to everyone →
            </Link>
          </section>
        ) : (
          <>
            {/* Zone order (Mike's final mockup, Dec 28): Bet of the Day, This or That, Trivia (poll first, Mike Dec 30), the
                composer, then the community discussion (no categories or filters). Daily Cards moved into the header sheet, so
                the inline pinned-research strip is not repeated here. Each daily card renders
                server state only. The live Line of the Day uses only an independently reviewed,
                exact current server publication; the compact fallback has no side or transfer. */}
            {zone2 && (
              <div className="zd-daily">
                {fixtureDaily ? <BetOfDayCard pick={fixtureDaily.pick} /> : <ResearchSpotlightCard spotlight={spotlight} uid={combinedViewer ? null : dailyUid} />}
                <ThisOrThatCard
                  key={`poll:${daily.scope ?? "fixture-or-guest"}`}
                  poll={fixtureDaily ? fixtureDaily.poll : daily.value.poll}
                  now={daily.now}
                  onVote={fixtureDaily || !daily.scope ? undefined : daily.vote}
                />
                <TriviaCard
                  key={`trivia:${daily.scope ?? "fixture-or-guest"}`}
                  trivia={fixtureDaily ? fixtureDaily.trivia : daily.value.trivia}
                  now={daily.now}
                  onAnswer={fixtureDaily || !daily.scope ? undefined : daily.answer}
                />
              </div>
            )}
            {/* The feed column. display: contents on phones; beside the daily cards from 900px (open foldables, tablets, desktop). */}
            <div className="zd-main">
            {zone2 && broadcast ? <ZoneLiveBroadcastCard key={broadcastKey} broadcast={broadcast} /> : null}
            <form className="zone-composer" onSubmit={post} aria-labelledby={zone2 ? "zq-composer-title" : undefined}>
              {zone2 ? (
                <p className="zq-card-head" id="zq-composer-title">
                  The Feed <span>// What&rsquo;s your take?</span>
                </p>
              ) : null}
              <fieldset disabled={busy}>
                <div className="zone-composer-row">
                  {face(me.username || "You", me.avatar)}
                  <label className="sr-only" htmlFor="community-message">
                    Your post
                  </label>
                  <textarea
                    id="community-message"
                    maxLength={2000}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={zone2 ? "What’s your take? Share your picks, questions, or reactions…" : "Share a take, a lay or a photo…"}
                    rows={body ? 3 : 1}
                  />
                </div>
                {preview ? (
                  <div className="zone-composer-preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview} alt="Photo preview before publishing" />
                    <button
                      className="zone-chip"
                      type="button"
                      onClick={() => {
                        setPhoto(null);
                        if (photoInput.current) photoInput.current.value = "";
                      }}
                    >
                      Remove photo
                    </button>
                  </div>
                ) : null}
                {poll ? (
                  <PollComposer
                    draft={poll}
                    onChange={setPoll}
                    onRemove={() => setPoll(null)}
                  />
                ) : null}
                <div className="zone-composer-bar">
                  <label className="zone-icon-button" title="Attach a photo">
                    <ImagePlus size={20} aria-hidden="true" />
                    <span>Photo</span>
                    <input
                      ref={photoInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) {
                          setPhoto(null);
                          return;
                        }
                        if (
                          file.size > MAX_SELECTED_PHOTO_BYTES ||
                          !["image/jpeg", "image/png", "image/webp"].includes(
                            file.type,
                          )
                        ) {
                          setNotice("Choose a JPG, PNG or WebP under 25 MB.");
                          e.target.value = "";
                          setPhoto(null);
                          return;
                        }
                        setPhoto(file);
                        setNotice("");
                      }}
                    />
                  </label>
                  {poll ? null : (
                    <button
                      type="button"
                      className="zone-icon-button"
                      title="Add a poll"
                      onClick={() => setPoll(emptyPoll())}
                    >
                      <BarChart3 size={20} aria-hidden="true" />
                      <span>Poll</span>
                    </button>
                  )}
                  {/* The Zone is one feed with no categories (owner's mockup), so no sport picker. */}
                  {!zone2 && zoneSports.length > 1 ? (
                    <label className="zone-sport-pick">
                      <span className="sr-only">Post sport</span>
                      <select
                        value={postSport}
                        onChange={(e) =>
                          isZoneSport(e.target.value, combinedViewer) &&
                          setPostSport(e.target.value)
                        }
                      >
                        {zoneSports.map((key) => (
                          <option key={key} value={key}>
                            {zoneSportLabel(key)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {!zone2 && (
                    <Link className="zone-profile-link" href="/membership">
                      Profile
                    </Link>
                  )}
                  {zone2 ? (
                    <small className="zq-count" aria-live="off">
                      {body.length.toLocaleString("en-US")} / 2,000
                    </small>
                  ) : null}
                  <button
                    className="zone-post-button"
                    disabled={busy || (!body.trim() && !photo && !poll)}
                  >
                    {busy ? "Posting…" : "Post"}
                  </button>
                </div>
                {notice && (
                  <p role="status" className="zone-notice">
                    {notice}
                  </p>
                )}
              </fieldset>
            </form>
            {uid && !zone2 && <DealerBookmarks key={uid} uid={uid} />}
            {/* The member's saved lays and lay in progress live on /parlays. */}
            {zone2 ? null : (
              <p style={{ margin: "4px 0 8px" }}>
                <Link className="zone-profile-link" href="/parlays">
                  My lays · saved and in progress →
                </Link>
              </p>
            )}
            {zone2 ? (
              <>
                <h2 className="zd-feed-label">
                  <MessageSquare size={15} aria-hidden="true" /> The Feed · Community discussion
                </h2>
                {/* Quantum Zone filters (Mike, Dec 30): staff-verified authors among the posts
                    already loaded. No new queries. No following tab: Follow left The Zone. */}
                <div className="zq-tabs" role="group" aria-label="Feed filter">
                  {(
                    [
                      ["All Activity", !verifiedOnly, "all"],
                      ["Verified Only", verifiedOnly, "verified"],
                    ] as const
                  ).map(([label, on, view]) => (
                    <button
                      key={view}
                      type="button"
                      aria-pressed={on}
                      className={on ? "is-active" : ""}
                      onClick={() => setVerifiedOnly(view === "verified")}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {feedTabs}
                {sportChips}
              </>
            )}
            {dealerOnly ? (
              <p className="zone-status">
                TheDealer’s cheat sheets, matchup charts and published plays.
                Use the sport filters to narrow the feed.
              </p>
            ) : null}
            {feedError ? (
              <p role="alert" className="zone-status">
                {feedError}{" "}
                <button
                  type="button"
                  className="secondary"
                  disabled={loading}
                  onClick={() => void refresh()}
                >
                  Retry feed
                </button>
              </p>
            ) : null}
            {targetMissing ? (
              <p role="status" className="zone-status">
                This post is no longer available.
              </p>
            ) : null}
            {targetLay ? (
              <RubyHub key={targetLay} selectedId={targetLay} />
            ) : null}
            {!targetLay && !loading && !feedError && feed.length === 0 ? (
              <section className="zone-join">
                <h2>
                  {dealerOnly
                    ? "No Dealer posts for this sport yet."
                    : followingOnly
                      ? "Follow someone to build your feed."
                      : sport === "all"
                        ? "Be the first to start the conversation."
                        : `No ${zoneSportLabel(sport)} posts yet.`}
                </h2>
                <p>
                  {dealerOnly
                    ? "Choose All to see TheDealer’s published research and plays across sports."
                    : "Which player benefits most from the latest injury news? Bring a source and your perspective."}
                </p>
              </section>
            ) : null}
            {zone2 && !loading && !feedError && feed.length > 0 && visibleFeed.length === 0 ? <p role="status" className="zone-status">No matching posts in the loaded feed. Clear your search, switch to All Activity, or load more posts below.</p> : null}
            {visibleFeed.map((item) =>
              item.kind === "lay" ? (
                <ZoneLay
                  key={`lay-${item.id}`}
                  lay={item.lay}
                  reactions={layReactions}
                  signedIn={!!uid}
                  comments={
                    layCommentsApi === "ok"
                      ? layComments[item.lay.id]
                      : undefined
                  }
                  commentsOpen={openComments === `lay:${item.lay.id}`}
                  me={me}
                  onComments={(open, focus) => {
                    setOpenComments(open ? `lay:${item.lay.id}` : null);
                    if (open && focus)
                      requestAnimationFrame(() =>
                        document
                          .getElementById(`lay-reply-${item.lay.id}`)
                          ?.focus(),
                      );
                  }}
                  onShare={() => void shareLay(item.lay)}
                >
                  <LayComments
                    key={`${uid}:${item.lay.id}`}
                    cardId={item.lay.id}
                    uid={uid}
                    admin={admin}
                    onBlock={block}
                    onChange={() => void loadLayCommentCounts([item.lay.id])}
                  />
                </ZoneLay>
              ) : (
                (() => {
                  const p = item.post;
                  const card = dealerCard(p, publisher, dealerPicks);
                  return (
                    <article
                      className={`zone-post ${card ? "dealer-shell " + (card.variant === "pick_update" ? card.status : "") : ""} ${p.id === targetPost ? "linked-post" : ""}`}
                      id={`post-${p.id}`}
                      key={p.id}
                    >
                      {card ? (
                        <DealerPostCard
                          post={p}
                          card={card}
                          slip={slip}
                          uid={uid}
                          profileHref={undefined}
                          follow={null}
                        />
                      ) : <>
                      <header className="zone-post-head">
                        <AuthorTag
                          className="zone-author"
                          href={null}
                        >
                          {face(p.author_name, avatars[p.user_id]?.avatar)}
                          <span>
                            <b>
                              {p.author_name}
                              {avatars[p.user_id]?.staff ? (
                                <BadgeCheck
                                  className="zone-verified"
                                  size={17}
                                  aria-label="Vegas Quant"
                                />
                              ) : null}
                            </b>
                            {/* zone2: the time sits at the card's top right, as in the owner's mockup. */}
                            {/* Quantum Zone (Dec 30 mockup): the handle and time under the name. */}
                            <small>
                              {`@${p.author_name} · `}
                              <time
                                dateTime={p.created_at}
                                title={time(p.created_at)}
                              >
                                {ago(p.created_at)}
                              </time>
                            </small>
                          </span>
                        </AuthorTag>
                      </header>
                      {p.kind !== "talk" || p.sport !== "nfl" || (zone2 && avatars[p.user_id]?.staff) ? (
                        <div className="zone-post-tags">
                          {zone2 && avatars[p.user_id]?.staff ? <span className="zq-staff-tag">Vegas Quant</span> : null}
                          {p.kind !== "talk" ? (
                            <span>{kinds[p.kind]}</span>
                          ) : null}
                          {p.sport !== "nfl" && isZoneSport(p.sport, combinedViewer) ? (
                            <span>{zoneSportLabel(p.sport)}</span>
                          ) : null}
                          {p.kind === "result" ? (
                            <span className="is-warn">Unverified result</span>
                          ) : null}
                        </div>
                      ) : null}
                      {p.title !== "Community post" ? (
                        <h2 className="zone-post-title">{p.title}</h2>
                      ) : null}
                      {zone2 ? <Zone2Faces title={p.title} legs={p.legs || []} body={p.body} sport={p.sport} /> : null}
                      <Zone2Publication enabled={zone2 && zone2Publication(p)} post={p} basePath={basePath}>
                      {nhlChartRef(p.card) ? (<NhlChartPreview id={nhlChartRef(p.card)!} body={p.body} />) : weeklyCardRef(p.card) || positionCardPostId(p) ? (
                        <figure
                          className="zone-card zone-media"
                          onDoubleClick={() => {
                            setBurst(p.id);
                            void like(p, true);
                          }}
                        >
                          <NbaThreesCardPreview
                            key={p.card}
                            day={weeklyCardRef(p.card)?.day || p.created_at.slice(0, 10)}
                            body={p.body}
                            image={{
                              src: `/api/nfl/weekly-card/${encodeURIComponent(positionCardPostId(p) ? `post-${p.id}` : p.card!)}`,
                              alt: `${p.title}. The full card text is available below.`,
                              download: `vegas-quant-${(positionCardPostId(p) ? `dvp-${p.id}` : p.card!).replaceAll(":", "-")}.png`,
                            }}
                          />
                          {burst === p.id ? (
                            <Heart
                              className="zone-burst"
                              size={96}
                              fill="currentColor"
                              aria-hidden="true"
                              onAnimationEnd={() => setBurst(null)}
                            />
                          ) : null}
                        </figure>
                      ) : threesCardDay(p.card) ? (
                        <figure
                          className="zone-card zone-media"
                          onDoubleClick={() => {
                            setBurst(p.id);
                            void like(p, true);
                          }}
                        >
                          <NbaThreesCardPreview
                            key={p.card}
                            day={threesCardDay(p.card)!}
                            body={p.body}
                          />
                          {burst === p.id ? (
                            <Heart
                              className="zone-burst"
                              size={96}
                              fill="currentColor"
                              aria-hidden="true"
                              onAnimationEnd={() => setBurst(null)}
                            />
                          ) : null}
                        </figure>
                      ) : nbaMatchupSheetReference(p) ? (
                        <div>
                          <NbaMatchupSheetPreview
                            key={`${uid}:${p.id}`}
                            id={p.id}
                            userId={uid}
                          />
                          <details className="zone-matchup-sheet-original">
                            <summary>Original research and sources</summary>
                            <p className="zone-post-body">
                              <RichText text={p.body} />
                            </p>
                          </details>
                        </div>
                      ) : isPublicationCard(p) ? (
                        <ZonePublicationCard post={p} />
                      ) : (
                        <p className="zone-post-body">
                          <RichText text={p.body} />
                        </p>
                      )}
                      </Zone2Publication>
                      </>}
                      {p.photo_path ? (
                        <div
                          className="zone-media"
                          onDoubleClick={() => {
                            setBurst(p.id);
                            void like(p, true);
                          }}
                        >
                          <CommunityPhoto
                            key={`${uid}:${p.id}`}
                            path={p.photo_path}
                            title={p.title}
                          />
                          {burst === p.id ? (
                            <Heart
                              className="zone-burst"
                              size={96}
                              fill="currentColor"
                              aria-hidden="true"
                              onAnimationEnd={() => setBurst(null)}
                            />
                          ) : null}
                        </div>
                      ) : null}
                      {polls.states[p.id] ? (
                        <ZonePoll
                          state={polls.states[p.id]}
                          busy={polls.busy === p.id}
                          onVote={(option) =>
                            void polls.vote(p.id, option).then((ok) => {
                              if (ok === false)
                                setNotice(
                                  "Your vote didn't save. Check you're signed in with a visible profile, then retry.",
                                );
                            })
                          }
                        />
                      ) : null}
                      {isPublicationCard(p) ? null : p.kind === "slip" &&
                        p.legs.length ? (
                        <CommunityParlayCard
                          title={p.title}
                          legs={p.legs}
                          author={p.author_name}
                          publishedAt={p.created_at}
                        />
                      ) : p.legs.length ? (
                        <ol>
                          {p.legs.map((leg, i) => (
                            <li key={i}>{leg}</li>
                          ))}
                        </ol>
                      ) : null}
                      {p.stake !== null ? (
                        <small className="zone-stake">
                          Member-shared stake: ${Number(p.stake).toFixed(2)}
                        </small>
                      ) : null}
                      <div className="zone-actions">
                        {votes.states[p.id] ? (
                          <VoteControl
                            state={votes.states[p.id]}
                            busy={votes.pending === p.id}
                            onVote={(v) =>
                              void votes.vote(p.id, v).then((ok) => {
                                if (ok === false)
                                  setNotice(
                                    "Your vote didn't save. Check you're signed in with a visible profile, then retry.",
                                  );
                              })
                            }
                          />
                        ) : null}
                        {(() => {
                          // Lit only for a confirmed Like: with typed reactions, another emoji is
                          // not a Like; without them (API not deployed), the old any-reaction flag.
                          const liked =
                            typed.api === "unavailable"
                              ? p.reacted
                              : p.id in typed.states &&
                                typed.states[p.id].mine === "heart";
                          return (
                            <button
                              className={liked ? "is-liked" : ""}
                              disabled={
                                busy || liking === p.id || !!typed.pending[p.id]
                              }
                              aria-pressed={liked}
                              aria-label={liked ? "Unlike" : "Like"}
                              onClick={() => void like(p)}
                            >
                              <Heart
                                size={21}
                                fill={liked ? "currentColor" : "none"}
                                aria-hidden="true"
                              />
                              <span>{p.reactions || ""}</span>
                            </button>
                          );
                        })()}
                        <ReactionPicker postId={p.id} typed={typed} />
                        <button
                          aria-expanded={openComments === p.id}
                          aria-label="Comments"
                          onClick={() =>
                            setOpenComments(openComments === p.id ? null : p.id)
                          }
                        >
                          <MessageCircle size={21} aria-hidden="true" />
                          <span>{p.comments || ""}</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Share"
                          disabled={busy}
                          onClick={() => void sharePost(p)}
                        >
                          <Share2 size={20} aria-hidden="true" />
                          {zone2 ? <span aria-hidden="true">Share</span> : null}
                        </button>
                        {card && uid && <DealerBookmark title={p.title} key={uid} uid={uid} postId={p.id} />}
                        <details className="post-options zone-more">
                          <summary aria-label="Post options">
                            <MoreHorizontal size={20} aria-hidden="true" />
                          </summary>
                          {uid !== p.user_id ? (
                            <button
                              className="secondary"
                              disabled={busy}
                              onClick={() =>
                                void block(p.user_id, p.author_name)
                              }
                            >
                              Block member
                            </button>
                          ) : null}
                          {admin && uid !== p.user_id ? (
                            <>
                              <button
                                className="secondary"
                                disabled={busy}
                                onClick={() => void restrict(p.user_id, true)}
                              >
                                Restrict posting
                              </button>
                              <button
                                className="secondary"
                                disabled={busy}
                                onClick={() => void restrict(p.user_id, false)}
                              >
                                Restore posting
                              </button>
                            </>
                          ) : null}
                          {uid === p.user_id || admin ? (
                            <button
                              className="text-link"
                              onClick={() => void remove(p.id)}
                            >
                              {admin && uid !== p.user_id
                                ? "Moderate · Remove post"
                                : "Remove my post"}
                            </button>
                          ) : null}
                          <form onSubmit={(e) => void report(e, p.id)}>
                            <label>
                              Reason
                              <textarea
                                name="reason"
                                required
                                maxLength={500}
                              />
                            </label>
                            <button className="secondary">Submit report</button>
                          </form>
                        </details>
                      </div>
                      {openComments !== p.id ? (
                        <div className="zone-comment-peek">
                          {p.comments > 0 ? (
                            <button
                              type="button"
                              onClick={() => setOpenComments(p.id)}
                            >
                              View{" "}
                              {p.comments === 1
                                ? "1 comment"
                                : `all ${p.comments} comments`}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="zone-comment-start"
                            onClick={() => {
                              setOpenComments(p.id);
                              requestAnimationFrame(() =>
                                document
                                  .getElementById(`reply-${p.id}`)
                                  ?.focus(),
                              );
                            }}
                          >
                            <Avatar
                              name={me.username || "You"}
                              avatar={me.avatar}
                              size={28}
                            />
                            <span>Add a comment…</span>
                          </button>
                        </div>
                      ) : null}
                      {openComments === p.id ? (
                        <Comments
                          targetComment={targetComment}
                          key={`${uid}:${p.id}`}
                          onBlock={block}
                          postId={p.id}
                          uid={uid}
                          admin={admin}
                          onChange={() => void refresh()}
                        />
                      ) : null}
                    </article>
                  );
                })()
              ),
            )}
            {(rows.length >= limit || fetched >= limit || lays.length >= limit) &&
            limit < 100 ? (
              <>
                {zone2 && !loading && !feedError ? (
                  <AutoMore onMore={() => setLimit((n) => n + 20)} />
                ) : null}
                <button
                  className="secondary zone-more-posts"
                  disabled={loading}
                  onClick={() => setLimit((n) => n + 20)}
                >
                  {loading ? "Loading…" : "Load more posts"}
                </button>
              </>
            ) : zone2 && feed.length > 0 && !loading ? (
              <p className="zx-end">You’re all caught up</p>
            ) : null}
            {admin && reports.length ? (
              <details className="community-composer">
                <summary>Moderation · Latest reports</summary>
                {reports.map((r) => (
                  <div key={r.id}>
                    <p>{r.reason}</p>
                    <button
                      className="secondary"
                      onClick={() => void remove(r.post_id)}
                    >
                      Remove reported post
                    </button>
                  </div>
                ))}
              </details>
            ) : null}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}
