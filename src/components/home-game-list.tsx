"use client";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Game } from "@/lib/domain";
import { supabase } from "@/lib/supabase";
import TeamLogo from "./team-logo";
import PlayerPortrait from "./player-portrait";
import LegActions from "./leg-actions";
import GamblyLink from "./gambly-link";
import { useLegForms } from "./leg-form";
import MoneylineFace, { tone } from "./sport/moneyline-face";
import {
  americanPrice,
  moneylineRead,
  propLine,
  type MoneylineRead,
} from "@/lib/home-props";
import {
  canBuildWith,
  parlayCopyLine,
  selectionError,
  type PublishedLeg,
} from "@/lib/parlay-builder";
import { homeGameFrom } from "@/lib/journey";
import { researchQuoteHold, type Board } from "@/lib/nfl-slate";
import { faceKey } from "@/lib/zone-faces";
import { onUserChange } from "@/lib/auth-user";
import { TodayChip, TodayDetails, todayAssessments } from "./nfl-today-chip";
type Leg = {
  leg_key: string;
  name: string;
  market: string;
  game_id: string;
  quote: string | null;
  kind: string;
  quote_observed_at: string | null;
  expires_at: string;
  result: string | null;
  copy_text: string | null;
  gambly_url: string | null;
  why: string;
  risk: string;
  // Exact identity for TODAY (release and 1-based leg index; American price).
  release_id: string | null;
  leg_index: number | null;
  odds: number | null;
};
// embedded: props only, inside another game card. No game header or intro,
// and the Game Room link sits below the props instead of above them.
export default function HomeGameList({ games, focused = false, embedded = false, scoutingInjuries = [] }: { games: Game[]; focused?: boolean; embedded?: boolean; scoutingInjuries?: Board["injuries"] }) {
  const [opened, setOpened] = useState(focused),
    [legs, setLegs] = useState<Leg[]>([]),
    [notice, setNotice] = useState(""),
    [retry, setRetry] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [draftNotice, setDraftNotice] = useState("");
  const [openKey, setOpenKey] = useState("");
  // Open game rows by slug. The latest one opened is kept in the URL (?game=<slug>), so browser
  // Back from a game's research page, and research's "Props & your lay", return to the same game.
  const [openGames, setOpenGames] = useState<string[]>(focused ? games.map((g) => g.slug) : []);
  const wrote = useRef<string | null>(null);
  const params = useSearchParams();
  const [copied, setCopied] = useState<Record<string, string>>({});
  // Same player + stat lines the Gambly copy uses, one per line, for the props on screen.
  async function copyAll(gameId: string, rows: Leg[]) {
    rows = rows.filter(r => !holdReason(r));
    if (!rows.length) return;
    const text = rows
      .map(
        (r) =>
          parlayCopyLine(r as unknown as PublishedLeg) ||
          r.copy_text ||
          `${r.name} ${r.market}`,
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied((c) => ({
        ...c,
        [gameId]: `Copied ${rows.length} leg${rows.length === 1 ? "" : "s"}.`,
      }));
    } catch {
      setCopied((c) => ({
        ...c,
        [gameId]: "Copy is unavailable in this browser.",
      }));
    }
  }
  const [statFilter, setStatFilter] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<Record<string, MoneylineRead>>({});
  const { forms } = useLegForms(legs.map((l) => l.leg_key));
  async function toggleLeg(key: string) {
    const leg = legs.find((r) => r.leg_key === key);
    const game = games.find((g) => g.id === leg?.game_id);
    if (
      !leg ||
      !game ||
      Date.parse(leg.expires_at) <= Date.now() ||
      Date.parse(game.kickoff) <= Date.now()
    ) {
      setDraftNotice("This prop has closed. Refresh the game list.");
      return;
    }
    const session = await supabase.auth.getSession();
    const uid = session.data.session?.user.id;
    if (!uid) {
      setDraftNotice("Sign in to build your lay.");
      return;
    }
    try {
      const storageKey = `vq-parlay-draft:${uid}`;
      const raw = sessionStorage.getItem(storageKey);
      const draft = raw ? JSON.parse(raw) : { title: "My parlay", keys: [] };
      const keys: string[] = Array.isArray(draft.keys)
        ? draft.keys.filter((k: unknown) => typeof k === "string")
        : [];
      if (!keys.includes(key)) {
        const hold = holdReason(leg);
        if (hold) { setDraftNotice(hold); return; }
        // Same rules the lay builder applies when it restores this draft.
        const current = keys.flatMap((k) => {
          const row = legs.find((r) => r.leg_key === k);
          return row ? [row as unknown as PublishedLeg] : [];
        });
        const error = selectionError(current, leg as unknown as PublishedLeg);
        if (error) {
          setDraftNotice(error);
          return;
        }
      }
      const next = keys.includes(key)
        ? keys.filter((k) => k !== key)
        : [...keys, key];
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          title: typeof draft.title === "string" ? draft.title : "My parlay",
          keys: next,
        }),
      );
      setChosen(next);
      setDraftNotice("");
      // Same-tab listeners (VQ Tonight's lay card) cannot see sessionStorage writes otherwise.
      window.dispatchEvent(new Event("vq-parlay-draft-changed"));
    } catch {
      setDraftNotice(
        "Draft storage is unavailable. Open Your lay to build it there.",
      );
    }
  }
  const slate = games
    .filter(
      (g) =>
        (!g.sport || g.sport === "nfl") &&
        (focused || (Date.parse(g.kickoff) > Date.now() &&
        Date.parse(g.kickoff) < Date.now() + 7 * 86400000)),
    )
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const ids = slate
    .map((g) => g.id)
    .sort()
    .join(",");
  const slugs = slate.map((g) => g.slug).join(",");
  // Arriving with ?game=<slug> (Back, research, or the hero) opens that game and brings it into view.
  useEffect(() => {
    if (focused) return;
    const want = homeGameFrom(`?${params.toString()}`, slugs.split(","));
    if (!want) return;
    setOpenGames((open) => (open.includes(want) ? open : [...open, want]));
    setOpened(true);
    if (wrote.current === want) return; // our own URL update while toggling: do not scroll
    wrote.current = want;
    requestAnimationFrame(() =>
      document.getElementById(`home-game-${want}`)?.scrollIntoView({ block: "start" }),
    );
  }, [params, slugs, focused]);
  // The lay in progress stays visible without opening a game first, and follows the account:
  // an account change clears the badge at once, then shows only the new account's own draft.
  const draftGeneration = useRef(0);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const n = ++draftGeneration.current;
      const session = await supabase.auth.getSession();
      if (!live || n !== draftGeneration.current) return; // a newer account change won
      const uid = session.data.session?.user.id;
      if (!uid) return setChosen([]);
      try {
        const draft = JSON.parse(sessionStorage.getItem(`vq-parlay-draft:${uid}`) || "null");
        setChosen(Array.isArray(draft?.keys) ? draft.keys.filter((k: unknown) => typeof k === "string") : []);
      } catch {
        setChosen([]);
      }
    };
    void load();
    const stop = onUserChange(() => {
      draftGeneration.current++;
      setChosen([]);
      void load();
    });
    return () => {
      live = false;
      draftGeneration.current++;
      stop();
    };
  }, []);
  /** Keep the game the member is in (or null) in the URL, so Back returns to exactly that game. */
  function rememberGame(slug: string | null) {
    if (focused) return;
    const url = new URL(window.location.href);
    if ((url.searchParams.get("game") || null) === slug) return;
    if (slug) url.searchParams.set("game", slug);
    else url.searchParams.delete("game");
    wrote.current = slug;
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }
  function toggleGame(slug: string, open: boolean) {
    const remaining = openGames.filter((s) => s !== slug);
    setOpenGames(open ? [...remaining, slug] : remaining);
    if (open) {
      setOpened(true);
      rememberGame(slug);
    } else if (new URL(window.location.href).searchParams.get("game") === slug) {
      // Closing the remembered game: fall back to the most recently opened game still open.
      rememberGame(remaining.at(-1) ?? null);
    }
  }
  useEffect(() => {
    if (!opened || !ids) return;
    let live = true, generation = 0;
    async function load() {
      const n = ++generation;
      setNotice("Loading props…");
      setChosen([]);
      try {
        const session = await supabase.auth.getSession();
        if (!live || n !== generation) return;
        if (!session.data.session) {
          if (live) {
            setLegs([]);
            setNotice("Sign in to see game props.");
          }
          return;
        }
        try {
          const raw = sessionStorage.getItem(
            `vq-parlay-draft:${session.data.session.user.id}`,
          );
          const draft = raw ? JSON.parse(raw) : null;
          if (live && Array.isArray(draft?.keys))
            setChosen(draft.keys.filter((k: unknown) => typeof k === "string"));
        } catch {}
        const r = await supabase
          .from("published_legs")
          .select(
            "leg_key,name,market,game_id,quote,kind,quote_observed_at,expires_at,result,copy_text,gambly_url,why,risk,release_id,leg_index,odds",
          )
          .in("game_id", ids.split(","))
          .gt("expires_at", new Date().toISOString())
          .is("result", null)
          .is("research_withdrawn_at", null)
          .order("published_at", { ascending: false })
          .limit(1000);
        if (r.error) throw r.error;
        if (live && n === generation) {
          // A row without a player name or market cannot be shown or copied; skip it rather
          // than let one malformed row take the props panel down.
          setLegs(
            (r.data || []).filter(
              (l) =>
                typeof l.name === "string" &&
                l.name.trim() !== "" &&
                typeof l.market === "string" &&
                typeof l.leg_key === "string",
            ),
          );
          setNotice("");
        }
      } catch {
        if (live && n === generation) {
          setLegs([]);
          setNotice("Props could not load. Please retry.");
        }
      }
    }
    void load();
    const refresh = () => {
      if (live && document.visibilityState !== "hidden") void load();
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    const sub = supabase.auth.onAuthStateChange(() => {
      ++generation;
      setLegs([]);
      // Leave the auth callback before asking Supabase for a session again.
      setTimeout(refresh, 0);
    });
    return () => {
      live = false;
      ++generation;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      sub.data.subscription.unsubscribe();
    };
  }, [opened, ids, retry]);
  // The matchup already has its source board; only desk card faces need this extra read.
  // Card faces carry the latest FanDuel moneyline and its no-vig split (members can read it).
  useEffect(() => {
    if (focused || !ids) return;
    let live = true,
      generation = 0;
    async function load() {
      const n = ++generation;
      const session = await supabase.auth.getSession();
      if (!live || n !== generation) return;
      if (!session.data.session) {
        setLines({});
        return;
      }
      const r = await supabase
        .from("source_observations")
        .select("game_id,payload")
        .in("game_id", ids.split(","))
        .eq("kind", "odds")
        .eq("payload->>book", "FanDuel")
        .eq("payload->>market", "h2h")
        .order("recorded_at", { ascending: false })
        .limit(200);
      if (!live || n !== generation || r.error) return;
      const next: Record<string, MoneylineRead> = {};
      for (const row of r.data || []) {
        if (next[row.game_id]) continue;
        const game = slate.find((g) => g.id === row.game_id);
        const read = game
          ? moneylineRead(
              row.payload?.outcomes || [],
              game.home_team,
              game.away_team,
            )
          : null;
        if (read) next[row.game_id] = read;
      }
      setLines(next);
    }
    void load();
    // Prices move: refresh on the same one-minute cadence as the game page's snapshots, and
    // reload (or clear) when the account signs in or out.
    const timer = setInterval(load, 60000);
    const auth = supabase.auth.onAuthStateChange(() => void load());
    return () => {
      live = false;
      clearInterval(timer);
      auth.data.subscription.unsubscribe();
    };
    // slate is derived from ids; the effect keys on the id list only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, focused]);
  const research = (g: Game) => (
    <Link
      className="vq-game-research"
      href={`/matchups/${g.slug}`}
      // Back from research must return to this game, whichever row was opened last.
      onClick={() => rememberGame(g.slug)}
    >
      Game research &amp; game room →
    </Link>
  );
  const reported = (name: string) => {
    const matches = scoutingInjuries.filter(i=>faceKey(i.player) === faceKey(name));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const held = (name: string) => /^(?:Q|O|D|IR|PUP)$|out|questionable|doubtful|injured reserve|inactive|suspend|physically unable/i.test(reported(name)?.status || "");
  const holdReason = (r: Leg) => {
    if (held(r.name)) return "Reported injury · availability needs confirmation";
    return embedded ? researchQuoteHold(r, Date.now()) : null;
  };
  const props = (g: Game) => (
  <div className="vq-game-props">
    {embedded ? null : research(g)}
    {notice ? (
      <p role="status">
        {notice}
        {notice.includes("retry") ? (
          <button onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        ) : null}
        {notice.startsWith("Sign in") ? (
          <>
            {" "}
            <Link href="/membership">Sign in →</Link>
          </>
        ) : null}
      </p>
    ) : null}
    {!notice && !legs.some((r) => r.game_id === g.id) ? (
      <p>No active published props for this game. <Link href={`/matchups/${g.slug}/picks`}>View publication history →</Link></p>
    ) : null}
    {(() => {
      const rows = legs.filter((r) => r.game_id === g.id);
      if (!rows.length) return null;
      const stats = [
        ...new Set(
          rows.flatMap((r) => propLine(r.market, r.name)?.stat || []),
        ),
      ];
      const active = statFilter[g.id] || "All";
      const shown = rows.filter(
        (r) =>
          active === "All" ||
          propLine(r.market, r.name)?.stat === active,
      );
      const copyable = shown.filter(r=>!holdReason(r));
      // TODAY is re-evaluated each render from the displayed rows only; no member read is live yet.
      const today = todayAssessments(shown, null, Date.now());
      return (
        <>
          {stats.length > 1 ? (
            <div
              className="vq-prop-filters"
              role="group"
              aria-label="Filter by stat"
            >
              {["All", ...stats].map((stat) => (
                <button
                  key={stat}
                  type="button"
                  aria-pressed={active === stat}
                  onClick={() => {
                    setStatFilter((f) => ({ ...f, [g.id]: stat }));
                    setCopied((c) => ({ ...c, [g.id]: "" }));
                  }}
                >
                  {stat}
                </button>
              ))}
            </div>
          ) : null}
          <div className="vq-prop-copy">
            <button
              type="button"
              className="secondary"
              disabled={!copyable.length}
              onClick={() => void copyAll(g.id, copyable)}
            >
              {copyable.length === shown.length ? "Copy all" : "Copy"} {copyable.length} leg
              {copyable.length === 1 ? "" : "s"}
            </button>
            {copyable.length < shown.length && <span>Held or unverified research excluded from copy.</span>}
            {copied[g.id] ? (
              <span role="status">{copied[g.id]}</span>
            ) : null}
          </div>
          <div className="vq-prop-table">
            <div className="vq-prop-head" aria-hidden="true">
              <span>Player</span>
              <span>Form</span>
              <span>Line</span>
              <span>Stat</span>
            </div>
            {shown.map((r) => {
              const line = propLine(r.market, r.name);
              const form = forms[r.leg_key];
              const open = openKey === r.leg_key;
              const hold = holdReason(r);
              const [first, ...rest] = r.name.trim().split(/\s+/);
              return (
                <article key={r.leg_key} className="vq-prop">
                  <button
                    type="button"
                    className="vq-prop-row"
                    aria-expanded={open}
                    aria-label={`${r.name}, ${line ? `${line.direction} ${line.line} ${line.stat}` : r.market}${form?.sample ? `, L5 cleared ${form.cleared} of last ${form.sample}` : ", no recent form"}, today ${(today.get(r.leg_key)?.status ?? "UNVERIFIED").toLowerCase()}. Show details`}
                    onClick={() => setOpenKey(open ? "" : r.leg_key)}
                  >
                    <PlayerPortrait name={r.name} />
                    <span className="vq-prop-name">
                      <b>{rest.length ? rest.join(" ") : first}</b>
                      <small>
                        {rest.length ? `${first[0]}. · ` : ""}
                        {form?.position || "NFL"} ·{" "}
                        {shortDate(g.kickoff)}
                      </small>
                      {embedded && hold && <small style={{color:"#f3bd77",fontWeight:700}}>RECHECK · {held(r.name) ? reported(r.name)?.status : hold}</small>}
                      <TodayChip today={today.get(r.leg_key)} />
                    </span>
                    <FormGauge
                      cleared={form?.cleared}
                      sample={form?.sample}
                    />
                    <span className="vq-prop-line">
                      {line ? (
                        <>
                          <small>{line.direction}</small> {line.line}
                        </>
                      ) : (
                        "Target"
                      )}
                    </span>
                    <span className="vq-prop-stat">
                      {line?.stat || r.market}
                    </span>
                  </button>
                  {open ? (
                    <div className="vq-prop-detail">
                      <p>
                        {r.name} · {r.market}
                        <br />
                        <small>
                          {r.quote ||
                            "Analyst target · price not verified"}
                          {form
                            ? ` · cleared ${form.cleared} of last ${form.sample}${form.median === null ? "" : `, median ${Math.round(form.median)}`}`
                            : ""}
                        </small>
                      </p>
                      {embedded && <p><small>{reported(r.name) ? `Reported status: ${reported(r.name)?.status}. Final availability requires confirmation.` : "No matched recent injury entry; availability is not confirmed."}</small></p>}
                      {embedded && r.kind === "RESEARCH" && <p><small>{r.quote_observed_at ? `Published price observed ${new Date(r.quote_observed_at).toLocaleString("en-US", { timeZone: "America/New_York" })} ET · not a live quote.` : "Published quote has no verified observation time."}</small></p>}
                      {embedded && hold && <p role="status">{hold}. Research only until rechecked.</p>}
                      <TodayDetails today={today.get(r.leg_key)} />
                      {(!hold && canBuildWith(r as unknown as PublishedLeg)) ||
                      chosen.includes(r.leg_key) ? (
                        <button
                          type="button"
                          className="secondary"
                          aria-pressed={chosen.includes(r.leg_key)}
                          onClick={() => void toggleLeg(r.leg_key)}
                        >
                          {chosen.includes(r.leg_key)
                            ? "✓ Added to your lay"
                            : "Add to your lay"}
                        </button>
                      ) : null}
                      {draftNotice ? (
                        <p role="status">{draftNotice}</p>
                      ) : chosen.includes(r.leg_key) ? (
                        <Link className="vq-prop-next" href="/parlays">
                          Build your lay · {chosen.length} selected →
                        </Link>
                      ) : null}
                      {embedded ? (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            // Same page: point the desk's research at this player.
                            const url = new URL(window.location.href);
                            url.searchParams.set("q", r.name);
                            url.searchParams.delete("player");
                            url.searchParams.delete("scope");
                            url.hash = "nfl-research";
                            window.history.pushState(null, "", url);
                            document
                              .getElementById("nfl-research")
                              ?.scrollIntoView({ block: "start" });
                          }}
                        >
                          Player research
                        </button>
                      ) : null}
                      <LegActions
                        legKey={r.leg_key}
                        holdNewTail={!!hold}
                        expired={
                          Date.parse(r.expires_at) <= Date.now() ||
                          Date.parse(g.kickoff) <= Date.now()
                        }
                      />
                      {!hold && r.gambly_url &&
                      Date.parse(r.expires_at) > Date.now() ? (
                        <GamblyLink
                          url={r.gambly_url}
                          selection={
                            r.copy_text || `${r.name} ${r.market}`
                          }
                          kalshiLegKeys={[r.leg_key]}
                        />
                      ) : null}
                      <details>
                        <summary>Why this prop · risks</summary>
                        <p>{r.why}</p>
                        <p>{r.risk}</p>
                      </details>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
          <p className="vq-prop-note">
            Form is how often the player cleared this line in recent
            appearances, not a model probability or overall scouting confidence. Tap a player for the case,
            price and actions.
          </p>
        </>
      );
    })()}
    {embedded ? research(g) : null}
  </div>
  );
  return (
    <section
      id="home-games"
      className="vq-game-list"
      aria-label={focused ? "Published player research for this game" : "This week's games"}
    >
      {focused && !embedded && <><h2>Player props &amp; recent form</h2><p>Published player research for this game. Recent form is historical, not a model probability. Refreshes every minute while this page is visible.</p></>}
      {draftNotice && !openKey ? <p role="status">{draftNotice}</p> : null}
      {chosen.length ? (
        <Link className="vq-btn" href="/parlays">
          Build your lay · {chosen.length} selected →
        </Link>
      ) : null}
      {!slate.length ? (
        <p>No upcoming games are available yet.</p>
      ) : (
        slate.map((g) =>
          embedded ? (
            <div key={g.id} id={`home-game-${g.slug}`} className="vq-game-row">
              {props(g)}
            </div>
          ) : (
          <details
            key={g.id}
            id={`home-game-${g.slug}`}
            className="vq-game-row"
            open={openGames.includes(g.slug)}
            onToggle={(e) => {
              const open = e.currentTarget.open;
              if (open !== openGames.includes(g.slug)) toggleGame(g.slug, open);
            }}
          >
            <summary>
              <span className="vq-game-head">
                <span className="vq-game-teams">
                  <TeamLogo team={g.away_team} size={26} />
                  <b>{g.away_team.split(" ").at(-1)}</b>
                  <small>@</small>
                  <TeamLogo team={g.home_team} size={26} />
                  <b>{g.home_team.split(" ").at(-1)}</b>
                </span>
                <span className="vq-game-when">
                  <span className="vq-game-time">
                    {kickoffText(g.kickoff)} ET
                  </span>
                  <ChevronDown
                    className="vq-expand-chevron"
                    size={20}
                    aria-hidden="true"
                  />
                </span>
              </span>
              {lines[g.id] ? (
                <MoneylineFace
                  read={lines[g.id]}
                  home={g.home_team}
                  away={g.away_team}
                />
              ) : null}
            </summary>
              {props(g)}
          </details>
          ),
        )
      )}
    </section>
  );
}

const kickoffText = (kickoff: string) =>
  new Date(kickoff).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const shortDate = (kickoff: string) =>
  new Date(kickoff).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "numeric",
    day: "numeric",
  });

/** Half-ring gauge of a player's recent clear rate for this exact line. */
function FormGauge({ cleared, sample }: { cleared?: number; sample?: number }) {
  if (!sample)
    return (
      <span className="vq-gauge is-empty" aria-label="No recent form">
        <svg viewBox="0 0 64 36" aria-hidden="true">
          <path d="M6 32a26 26 0 0 1 52 0" />
        </svg>
        <b>–</b>
      </span>
    );
  const pct = Math.round(((cleared || 0) / sample) * 100);
  const length = Math.PI * 26;
  return (
    <span
      className={`vq-gauge is-${tone(pct)}`}
      aria-label={`Cleared ${cleared} of last ${sample}`}
    >
      <svg viewBox="0 0 64 36" aria-hidden="true">
        <path d="M6 32a26 26 0 0 1 52 0" />
        <path
          className="vq-gauge-fill"
          d="M6 32a26 26 0 0 1 52 0"
          strokeDasharray={`${(pct / 100) * length} ${length}`}
        />
      </svg>
      <b>{pct}%</b>
      <small>L{sample}</small>
    </span>
  );
}
