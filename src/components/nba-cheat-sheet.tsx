"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import NbaTeamLogo from "./nba-team-logo";
import {
  buildNbaSheetRows,
  rescoreRow,
  NBA_MARKETS,
} from "@/lib/nba-cheat-sheet-build";
import {
  lineLabel,
  marketLabels,
  MIN_SAMPLE,
  VS_MIN_SAMPLE,
  reconcileSheetFilters,
  retainSheetFilters,
  sheetFilterLabel,
  sheetQuery,
  sheetRows,
  sheetSteps,
  type CheatSheetFilters,
  type CheatSheetPayload,
  type CheatSheetRow,
} from "@/lib/nba-cheat-sheet-contract";
import {
  sheetLoosen,
  sheetPages,
  sheetTemplate,
} from "@/lib/cheat-sheet-template";
import "./nba-cheat-sheet.css";

const initial: CheatSheetFilters = {
  period: "full",
  side: "",
  games: [],
  markets: [],
  books: [],
  min: 100,
  basis: "recent",
  lines: "main",
};
type Preset = { id: string; label: string; hint: string; set?: Partial<CheatSheetFilters>; nbaOnly?: boolean };
/** Ready-made sheets on the first screen; "Generate your own" walks every question. */
const PRESETS: Preset[] = [
  { id: "custom", label: "Generate your cheat sheet", hint: "Answer a few quick questions" },
  { id: "recent", label: "100% Recent Form", hint: "Cleared every one of the last 10 games", set: {} },
  { id: "vs", label: "100% Versus Opponent", hint: "Cleared every game against tonight’s opponent", set: { basis: "vs" }, nbaOnly: true },
  { id: "alt", label: "100% Alternate Lines", hint: "The toughest alt line cleared every recent game", set: { lines: "alt" }, nbaOnly: true },
  { id: "q1", label: "100% 1st Quarter", hint: "First-quarter props, last 10 games", set: { period: "q1" }, nbaOnly: true },
  { id: "unders", label: "100% Unders Only", hint: "Unders that stayed under every recent game", set: { side: "under" } },
];
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
class SheetChangedError extends Error {}
/**
 * Why tonight's data did not load. Sign-in and denial keep their sign-in/access link; a transient
 * failure (503, network, timeout, a membership lookup that could not run) offers Try again and never
 * a buy-again prompt; a preview build says it is off.
 */
export type SheetLoadKind = "signin" | "denied" | "preview" | "transient";
export class SheetLoadError extends Error {
  constructor(
    message: string,
    readonly kind: SheetLoadKind,
  ) {
    super(message);
  }
}
/** Map a failed cheat-sheet response to what the visitor can do about it. */
export function sheetLoadKind(status: number): SheetLoadKind {
  if (status === 401) return "signin";
  if (status === 403) return "denied";
  if (status === 404) return "preview";
  return "transient";
}
const TRANSIENT = "Tonight’s data didn’t load. This is a temporary problem, not your membership.";
async function readSheet(
  sport: "nba" | "nhl",
  q: URLSearchParams,
  signal?: AbortSignal,
) {
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1")
    throw new SheetLoadError("Cheat sheets aren’t enabled in this preview.", "preview");
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new SheetLoadError("Sign in to build your cheat sheet.", "signin");
  let r: Response;
  try {
    r = await fetch(`/api/${sport}/cheat-sheet?` + q, {
      cache: "no-store",
      redirect: "error",
      signal,
      headers: { Authorization: "Bearer " + session.access_token },
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new SheetLoadError(TRANSIENT, "transient");
  }
  if (r.status === 409) throw new SheetChangedError();
  if (!r.ok) {
    const kind = sheetLoadKind(r.status);
    const body = await r.json().catch(() => ({}));
    throw new SheetLoadError(
      kind === "transient" ? TRANSIENT : body.error || "The cheat sheet could not load.",
      kind,
    );
  }
  return r;
}

type Step = "side" | "period" | "lines" | "basis" | "strict" | "games" | "markets" | "books";
type Option = { id: string; label: string; hint?: string; icon?: ReactNode };

/** One question per screen; tap an answer, Continue to the next. The last step generates. */
function Choices({
  options,
  selected,
  multi,
  onPick,
}: {
  options: Option[];
  selected: string[];
  multi: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div className={multi ? "cs-grid" : "cs-list"}>
      {options.map((o) => {
        const on = selected.includes(o.id);
        return (
          <button
            key={o.id}
            type="button"
            className="cs-choice"
            aria-pressed={on}
            onClick={() => onPick(o.id)}
          >
            {o.icon ? <span className="cs-icon">{o.icon}</span> : null}
            <span>{o.label}</span>
            {o.hint ? <small>{o.hint}</small> : null}
          </button>
        );
      })}
    </div>
  );
}

const rate = (r: CheatSheetRow) =>
  r.sample ? Math.round((100 * r.hits) / r.sample) : 0;

export default function NbaCheatSheet({
  sport = "nba",
}: {
  /** NBA has quarter research; NHL is full game only. */
  sport?: "nba" | "nhl";
}) {
  const label = sport === "nhl" ? "NHL" : "NBA";
  const [data, setData] = useState<CheatSheetPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(0);
  const steps: Step[] =
    sport === "nba"
      ? ["side", "period", "lines", "basis", "strict", "games", "markets", "books"]
      : ["side", "strict", "games", "markets", "books"];
  const [step, setStep] = useState(0);
  /** "ask": the questions; "looking": the short generating screen; "sheet": the results. */
  const [phase, setPhase] = useState<"menu" | "ask" | "looking" | "sheet">("menu");
  /** Lines moved with the stepper on the results: row id → line. */
  const [moved, setMoved] = useState<Record<string, number>>({});
  const [looked, setLooked] = useState(0);
  /** The generated sheet image for the answers, page and lines it was made from. */
  const [sheet, setSheet] = useState<{ key: string; url: string } | null>(null);
  /** Bumped whenever the slate data is replaced, so the sheet is generated again. */
  const [version, setVersion] = useState(0);
  /** The line stepper over the sheet's rows; the sheet regenerates when it closes. */
  const [adjusting, setAdjusting] = useState(false);
  /** Tap the sheet to see it at full size (scrolls sideways on a phone). */
  const [zoom, setZoom] = useState(false);
  /** A render that failed for another reason (network, 503) waits for "Try again". */
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** Set when tonight's data failed to load; cleared by a successful load or Try again. */
  const [loadFailed, setLoadFailed] = useState<SheetLoadKind | null>(null);
  const [reloading, setReloading] = useState(false);
  /** One quiet data refresh is tried when lines change mid-generation; a second change asks. */
  const autoRefreshed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const ac = new AbortController();
    function load() {
      const index = ++generation.current;
      setBusy(false);
      setNeedsRefresh(false);
      setNotice("");
      setData(null);
      setError("");
      setFilters(initial);
      setPage(0);
      setStep(0);
      setPhase("menu");
      setMoved({});
      setAdjusting(false);
      setSheet(null);
      setLoadFailed(null);
      setReloading(false);
      autoRefreshed.current = false;
      void readSheet(sport, new URLSearchParams(), ac.signal)
        .then((r) => r.json())
        .then((payload: CheatSheetPayload) => {
          if (!ac.signal.aborted && generation.current === index) {
            setData(payload);
            setVersion((v) => v + 1);
          }
        })
        .catch((e: Error) => {
          if (!ac.signal.aborted && generation.current === index) {
            setError(e.message);
            setLoadFailed(e instanceof SheetLoadError ? e.kind : "transient");
          }
        });
    }
    load();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === "SIGNED_OUT" ||
        event === "SIGNED_IN" ||
        event === "USER_UPDATED"
      ) {
        ++generation.current;
        setTimeout(() => {
          if (!ac.signal.aborted) load();
        }, 0);
      }
    });
    return () => {
      ++generation.current;
      ac.abort();
      subscription.unsubscribe();
    };
  }, [sport]);
  // Move focus to each new question or the results, so screen readers follow the steps.
  useEffect(() => {
    heading.current?.focus();
  }, [step, phase]);

  /** Try tonight's data again once, keeping the visitor's answers and where they are. */
  async function retryLoad() {
    if (reloading) return;
    const index = generation.current;
    setReloading(true);
    setError("");
    try {
      const r = await readSheet(sport, new URLSearchParams());
      const payload: CheatSheetPayload = await r.json();
      if (generation.current !== index) return;
      setData(payload);
      setVersion((v) => v + 1);
      setLoadFailed(null);
    } catch (e) {
      if (generation.current !== index) return;
      setError(e instanceof Error ? e.message : TRANSIENT);
      setLoadFailed(e instanceof SheetLoadError ? e.kind : "transient");
    } finally {
      if (generation.current === index) setReloading(false);
    }
  }

  // NBA rows are built here from the slate data, for the chosen basis and line type.
  const built = useMemo(() => new Map<string, CheatSheetRow[]>(), [data]);
  const rowsFor = (f: CheatSheetFilters, d = data): CheatSheetRow[] => {
    if (!d?.nba) return d?.rows ?? [];
    const key = `${f.basis}|${f.lines}`;
    const cache = d === data ? built : new Map<string, CheatSheetRow[]>();
    let r = cache.get(key);
    if (!r) {
      r = buildNbaSheetRows(d.nba, { basis: f.basis, lines: f.lines });
      cache.set(key, r);
    }
    return r;
  };
  const rows = rowsFor(filters);
  const games = new Map((data?.nba?.games ?? []).map((g) => [g.id, g]));
  const shown = (r: CheatSheetRow) =>
    moved[r.id] !== undefined && data?.nba
      ? (rescoreRow(data.nba, r, moved[r.id]) ?? r)
      : r;
  // Answers so far (hit rate included) narrow what later steps offer, so no choice leads to an
  // empty sheet.
  const { live, inGames, inMarkets } = sheetSteps(rows, filters);
  const filtered = sheetRows(rows, filters);
  // The answers pick the sheet's layout; its pages are exactly what the sheet image shows.
  const template = sheetTemplate(filters, filtered, sport);
  const pages = sheetPages(template, filtered);
  const sheetPage = Math.min(page, pages.length - 1);
  const visible = pages[sheetPage];
  const sheetKeyParts = [
    version,
    filters,
    sheetPage,
    visible.map((r) => [r.id, moved[r.id] ?? null]),
  ];
  const sheetKey = JSON.stringify(sheetKeyParts);
  const ready = sheet?.key === sheetKey;
  const loosen =
    data && !filtered.length
      ? sheetLoosen(filters, (f) => sheetRows(rowsFor(f), f).length)
      : [];
  const count = (list: CheatSheetRow[], key: (r: CheatSheetRow) => string) => {
    const m = new Map<string, number>();
    for (const r of list) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
    return m;
  };
  const lines = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;

  const current = steps[step];
  const question: Record<
    Step,
    { title: string; sub: string; multi: boolean; options: Option[]; selected: string[] }
  > = {
    side: {
      title: "What are you looking for?",
      sub: "Choose overs, unders or both.",
      multi: false,
      options: [
        { id: "over", label: "Overs" },
        { id: "under", label: "Unders" },
        { id: "", label: "Both" },
      ],
      selected: [filters.side],
    },
    period: {
      title: "Which part of the game?",
      sub: "Full game lines or first-quarter research.",
      multi: false,
      options: [
        { id: "full", label: "Full game" },
        { id: "q1", label: "1st quarter", hint: "Research references, not sportsbook quotes" },
      ],
      selected: [filters.period],
    },
    lines: {
      title: "Which lines do you want?",
      sub: "Sportsbook main lines, or every alternate line on the ladder.",
      multi: false,
      options: [
        { id: "main", label: "Main lines", hint: "Sportsbook lines, plus research lines for props books don’t list" },
        { id: "alt", label: "Alternate lines", hint: "5+, 10+, 15+… every rung a player has reached" },
      ],
      selected: [filters.lines],
    },
    basis: {
      title: "What should we base it on?",
      sub: "Which of each player’s games count toward the hit rate.",
      multi: false,
      options: [
        { id: "recent", label: "Recent form", hint: "Last 10 games" },
        { id: "vs", label: "Versus opponent", hint: "Games against tonight’s opponent this season" },
        { id: "split", label: "Home/Away splits", hint: "Last 10 home or road games, matching tonight" },
      ],
      selected: [filters.basis],
    },
    strict: {
      title: "How strict should it be?",
      sub:
        filters.basis === "vs"
          ? `Based on games against tonight’s opponent (at least ${VS_MIN_SAMPLE} recorded).`
          : `Based on each player’s last 10${filters.basis === "split" ? " home or road" : ""} games (at least ${MIN_SAMPLE} recorded).`,
      multi: false,
      options: [
        { id: "100", label: "100% hit rate", hint: "Cleared every recent game" },
        { id: "80", label: "80% or better" },
        { id: "0", label: "Show everything", hint: "Best hit rates first" },
      ],
      selected: [String(filters.min)],
    },
    games: {
      title: "Which games to include?",
      sub: "Include every game or pick the ones you want.",
      multi: true,
      options: [
        { id: "*", label: "All", hint: lines(live.length) },
        ...[...count(live, (r) => r.gameId)].map(([id, n]) => {
          const g = games.get(id);
          return {
            id,
            label: live.find((r) => r.gameId === id)!.matchup,
            hint: lines(n),
            icon: g ? (
              <>
                <NbaTeamLogo team={g.away} abbreviation={g.awayAbbr} size={28} />
                <NbaTeamLogo team={g.home} abbreviation={g.homeAbbr} size={28} />
              </>
            ) : undefined,
          };
        }),
      ],
      selected: filters.games.length ? filters.games : ["*"],
    },
    markets: {
      title: "Which props do you want?",
      sub: "Choose the bet types to include.",
      multi: true,
      options: [
        { id: "*", label: "All", hint: lines(inGames.length) },
        ...[...count(inGames, (r) => r.market)]
          .sort(
            ([a], [b]) =>
              NBA_MARKETS.full.indexOf(a as never) - NBA_MARKETS.full.indexOf(b as never),
          )
          .map(([id, n]) => ({
          id,
          label: marketLabels[id as keyof typeof marketLabels] ?? id,
          hint: lines(n),
        })),
      ],
      selected: filters.markets.length ? filters.markets : ["*"],
    },
    books: {
      title: "Where should we look?",
      sub: "Choose the sportsbooks to include.",
      multi: true,
      options: [
        { id: "*", label: "All", hint: lines(inMarkets.length) },
        ...[
          ...count(
            inMarkets.filter((r) => r.book),
            (r) => r.book!,
          ),
        ].map(([id, n]) => ({
          id,
          label: id,
          hint: lines(n),
          icon: <span className="cs-book" aria-hidden="true">{id.slice(0, 2).toUpperCase()}</span>,
        })),
      ],
      selected: filters.books.length ? filters.books : ["*"],
    },
  };
  const q = question[current];
  const needsData = current === "games" || current === "markets" || current === "books";

  function pick(id: string) {
    setNotice("");
    if (!needsRefresh && !loadFailed) setError("");
    setPage(0);
    setAdjusting(false);
    setFilters((f) => {
      const changed = ((): CheatSheetFilters => {
        if (current === "side") return { ...f, side: id as CheatSheetFilters["side"] };
        if (current === "period")
          // A different period has different games, props and books: start those over.
          return { ...f, period: id === "q1" ? "q1" : "full", games: [], markets: [], books: [] };
        if (current === "strict") return { ...f, min: Number(id) as CheatSheetFilters["min"] };
        if (current === "lines") return { ...f, lines: id === "alt" ? "alt" : "main" };
        if (current === "basis") return { ...f, basis: id as CheatSheetFilters["basis"] };
        const key = current as "games" | "markets" | "books";
        if (id === "*") return { ...f, [key]: [] };
        const list = f[key].includes(id) ? f[key].filter((v) => v !== id) : [...f[key], id];
        return { ...f, [key]: list };
      })();
      // Going back and changing an answer drops later picks it took away.
      return reconcileSheetFilters(rowsFor(changed), changed);
    });
    setMoved({});
  }
  function preset(p: Preset) {
    if (!loadFailed) setError("");
    setNotice("");
    setPage(0);
    setMoved({});
    setAdjusting(false);
    if (!p.set) {
      setFilters(initial);
      setStep(0);
      setPhase("ask");
      return;
    }
    setFilters({ ...initial, ...p.set });
    setLooked(0);
    setPhase("looking");
  }
  function next() {
    if (step < steps.length - 1) return setStep(step + 1);
    // Generate: a short screen naming what the sheet is built from, then the sheet.
    setLooked(0);
    setPhase("looking");
  }
  const lookingAt = [
    filters.side === "over" ? "Overs" : filters.side === "under" ? "Unders" : "Overs and unders",
    filters.lines === "alt" ? "Alternate lines" : "Main lines",
    filters.basis === "vs" ? "Versus opponent" : filters.basis === "split" ? "Home/Away splits" : "Recent form",
    filters.min ? `${filters.min}% hit rate${filters.min < 100 ? " or better" : ""}` : "Every hit rate",
    filters.games.length ? `${filters.games.length} selected game(s)` : "Every game",
    filters.markets.length ? `${filters.markets.length} prop type(s)` : "Every prop",
  ];
  useEffect(() => {
    if (phase !== "looking") return;
    if (looked >= lookingAt.length && data) {
      setPhase("sheet");
      return;
    }
    if (looked >= lookingAt.length) return;
    const t = setTimeout(() => setLooked((n) => n + 1), 350);
    return () => clearTimeout(t);
  }, [phase, looked, lookingAt.length, data]);

  async function refreshSheet(auto = false) {
    if (busy) return;
    const index = generation.current;
    setBusy(true);
    setError("");
    try {
      const r = await readSheet(sport, new URLSearchParams());
      const next: CheatSheetPayload = await r.json();
      if (generation.current !== index) return;
      const nextRows = rowsFor(filters, next);
      const retained = reconcileSheetFilters(
        nextRows,
        retainSheetFilters(nextRows, filters),
      );
      const nextFiltered = sheetRows(nextRows, retained);
      const lastPage =
        sheetPages(sheetTemplate(retained, nextFiltered, sport), nextFiltered).length - 1;
      setMoved({});
      setFilters(retained);
      setPage(Math.min(page, lastPage));
      setData(next);
      setVersion((v) => v + 1);
      setNeedsRefresh(false);
      setNotice(
        auto
          ? "Tonight’s lines moved while your sheet was generating, so it was rebuilt with the latest."
          : "Sheet rebuilt with tonight’s latest lines.",
      );
    } catch (e) {
      if (generation.current === index)
        setError(e instanceof Error ? e.message : "Couldn’t refresh the sheet.");
    } finally {
      if (generation.current === index) setBusy(false);
    }
  }
  // Generating lands on the sheet itself: the branded image for these answers, rendered by the
  // server from the same rows (it refuses rows that changed, so a stale sheet is never shown).
  useEffect(() => {
    if (phase !== "sheet" || !data || adjusting || needsRefresh || busy || failed) return;
    if (sheet?.key === sheetKey) return;
    const ac = new AbortController();
    const index = generation.current;
    const q = sheetQuery(filters);
    q.set("format", "png");
    q.set("page", String(sheetPage));
    for (const r of visible) {
      q.append("row", r.id);
      if (moved[r.id] !== undefined) q.append("adj", `${r.id}~${moved[r.id]}`);
    }
    setError("");
    void readSheet(sport, q, ac.signal)
      .then((r) => r.blob())
      .then((blob) => {
        if (ac.signal.aborted || generation.current !== index) return;
        autoRefreshed.current = false;
        setSheet({ key: sheetKey, url: URL.createObjectURL(blob) });
      })
      .catch((e: Error) => {
        if (ac.signal.aborted || generation.current !== index) return;
        if (e instanceof SheetChangedError && !autoRefreshed.current) {
          autoRefreshed.current = true;
          void refreshSheet(true);
        } else if (e instanceof SheetChangedError) {
          setNeedsRefresh(true);
          setError("Tonight’s lines are still moving. Refresh to rebuild your sheet.");
        } else {
          setFailed(true);
          setError(e.message || "Couldn’t generate the sheet.");
        }
      });
    return () => ac.abort();
    // sheetKey covers the answers, page, lines and data the request is built from.
  }, [phase, sheetKey, adjusting, needsRefresh, busy, failed, attempt, data]);
  // New answers, page or lines get a fresh attempt.
  useEffect(() => setFailed(false), [sheetKey]);
  // Release each sheet image once it is replaced or the builder closes.
  useEffect(() => {
    if (!sheet) return;
    return () => URL.revokeObjectURL(sheet.url);
  }, [sheet]);

  const progress = phase === "ask" ? step / steps.length : 1;
  return (
    <section className="cs-wizard" aria-labelledby="cs-title" data-phase={phase}>
      <div className="cs-top">
        {phase === "ask" ? (
          <button
            type="button"
            className="cs-back"
            onClick={() => (step > 0 ? setStep(step - 1) : setPhase("menu"))}
          >
            <span aria-hidden="true">←</span> Back
          </button>
        ) : phase === "sheet" ? (
          <button
            type="button"
            className="cs-back"
            onClick={() => {
              setPhase("ask");
              setStep(0);
            }}
          >
            <span aria-hidden="true">←</span> Edit answers
          </button>
        ) : phase === "looking" ? (
          <button type="button" className="cs-back" onClick={() => setPhase("menu")}>
            <span aria-hidden="true">←</span> Back
          </button>
        ) : (
          <span />
        )}
        <span className="cs-brand">Build My {label === "NHL" ? "NHL " : ""}Cheat Sheet</span>
      </div>
      <div
        className="cs-progress"
        role="progressbar"
        aria-label="Cheat sheet steps"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={phase === "ask" ? step + 1 : phase === "menu" ? 0 : steps.length}
      >
        {steps.map((s, i) => (
          <i
            key={s}
            data-done={(phase === "ask" ? i < step : phase !== "menu") || undefined}
            data-on={(phase === "ask" && i === step) || undefined}
          />
        ))}
        <span hidden>{Math.round(progress * 100)}%</span>
      </div>

      {error && <p role="alert" className="cs-alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && (loadFailed === "signin" || loadFailed === "denied") && (
        <p>
          <Link href="/membership">
            {loadFailed === "signin" ? "Sign in to build your cheat sheet" : "Check research access"}
          </Link>
        </p>
      )}

      {phase === "menu" && (
        <>
          <h1 id="cs-title" ref={heading} tabIndex={-1}>
            {label} Cheat Sheets
          </h1>
          <p className="cs-sub">Build your own or open a ready-made sheet for tonight.</p>
          <div className="cs-list">
            {PRESETS.filter((p) => sport === "nba" || !p.nbaOnly).map((p) => (
              <button
                key={p.id}
                type="button"
                className="cs-choice cs-preset"
                data-custom={!p.set || undefined}
                onClick={() => preset(p)}
              >
                <span>{p.label}</span>
                <small>{p.hint}</small>
              </button>
            ))}
          </div>
        </>
      )}

      {phase === "ask" && (
        <>
          <h1 id="cs-title" ref={heading} tabIndex={-1}>
            {q.title}
          </h1>
          <p className="cs-sub">{q.sub}</p>
          {needsData && !data ? (
            !error && <p role="status">Loading tonight’s {label} slate…</p>
          ) : (
            <Choices options={q.options} selected={q.selected} multi={q.multi} onPick={pick} />
          )}
          <div className="cs-foot">
            <button
              type="button"
              className="vq-btn cs-continue"
              disabled={step === steps.length - 1 && !data}
              onClick={next}
            >
              {step === steps.length - 1 ? "Generate" : "Continue"}
            </button>
          </div>
        </>
      )}

      {phase === "looking" && (
        <div className="cs-looking">
          <h1 id="cs-title" ref={heading} tabIndex={-1}>
            Building your cheat sheet
          </h1>
          {loadFailed && !data ? (
            <p className="cs-sub">Your answers are kept. Nothing was built from missing data.</p>
          ) : (
            <ul role="status">
              {lookingAt.slice(0, Math.max(1, looked)).map((t) => (
                <li key={t}>Looking at {t}…</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!data && loadFailed === "transient" && (
        <div className="cs-foot">
          <button
            type="button"
            className="vq-btn cs-continue"
            disabled={reloading}
            onClick={() => void retryLoad()}
          >
            {reloading ? "Trying again…" : "Try again"}
          </button>
        </div>
      )}
      {phase === "sheet" && !data && !error && (
        <p role="status">Loading tonight’s {label} slate…</p>
      )}

      {phase === "sheet" && data && (
        <>
          <h1 id="cs-title" ref={heading} tabIndex={-1}>
            Your Cheat Sheet
          </h1>
          <p className="cs-sub">
            {data.slate} · {sheetFilterLabel(filters, rows)}
          </p>
          {rows.length === 0 && (
            <p className="cs-note" role="status">
              No {label} lines are posted for tonight’s slate yet. This isn’t your answers: there is
              nothing to filter.
            </p>
          )}
          {filters.period === "q1" && (
            <p className="cs-note">
              {data.quarterUnavailable
                ? "Recorded first-quarter coverage could not be checked."
                : "First-quarter research references are not sportsbook quotes."}
            </p>
          )}
          {data.teamUnverified ? (
            <p className="cs-note">
              {sport === "nhl"
                ? `${data.teamUnverified} listed ${data.teamUnverified === 1 ? "skater is" : "skaters are"} left out: the name didn’t match exactly one player with a verified current team.`
                : data.teamUnverified === 1
                  ? "1 player on tonight’s teams is left out: no sportsbook listing for tonight verifies his current team."
                  : `${data.teamUnverified} players on tonight’s teams are left out: no sportsbook listing for tonight verifies their current team.`}
            </p>
          ) : null}
          {adjusting ? (
            <>
              <p className="cs-note">
                Move any line with − and +, then update the sheet. Historical results are not a
                forecast.
              </p>
              <ul className="cs-rows">
                {visible.map((base) => {
                  const r = shown(base);
                  const game = games.get(r.gameId);
                  const own = game && r.team ? (r.team === (game.homeAbbr ?? game.home) ? "home" : "away") : null;
                  return (
                  <li key={r.id}>
                    {own && game ? (
                      <NbaTeamLogo
                        team={own === "home" ? game.home : game.away}
                        abbreviation={own === "home" ? game.homeAbbr : game.awayAbbr}
                        size={34}
                      />
                    ) : null}
                    <div className="cs-row-main">
                      <strong>
                        {r.href?.startsWith(`/${sport}/`) ? (
                          <Link href={r.href} aria-label={`${r.player}: view player research`}>
                            {r.player}
                          </Link>
                        ) : (
                          r.player
                        )}
                      </strong>
                      <span>
                        {lineLabel(r)}
                        {r.period === "q1" ? " · 1Q" : ""} · {r.matchup}
                      </span>
                      {data.nba && r.basis ? (
                        <span className="cs-step" role="group" aria-label={`Change the line for ${r.player}`}>
                          <button
                            type="button"
                            aria-label="Lower line by 1"
                            disabled={r.line < 1}
                            onClick={() => setMoved((m) => ({ ...m, [base.id]: r.line - 1 }))}
                          >
                            −
                          </button>
                          <output>{r.line}</output>
                          <button
                            type="button"
                            aria-label="Raise line by 1"
                            disabled={r.line > 150}
                            onClick={() => setMoved((m) => ({ ...m, [base.id]: r.line + 1 }))}
                          >
                            +
                          </button>
                          {moved[base.id] !== undefined && (
                            <button
                              type="button"
                              className="cs-reset"
                              onClick={() =>
                                setMoved((m) => {
                                  const { [base.id]: _drop, ...rest } = m;
                                  return rest;
                                })
                              }
                            >
                              Reset
                            </button>
                          )}
                        </span>
                      ) : null}
                      <small>
                        {r.status === "reference"
                          ? r.alt
                            ? "Alternate line · no sportsbook price stored"
                            : "Research line · no sportsbook price"
                          : `${r.status === "stale" ? "Last recorded · " : ""}${r.book ?? "Book unavailable"}${r.price !== null ? " · " + (r.price > 0 ? "+" : "") + r.price : ""}${r.observedAt ? " · " + eastern.format(new Date(r.observedAt)) : ""}`}
                      </small>
                    </div>
                    <div
                      className="cs-rate"
                      aria-label={
                        r.sample
                          ? `Cleared in ${r.hits} of ${r.sample} recorded appearances, ${r.misses} missed${r.pushes ? `, ${r.pushes} ${r.pushes === 1 ? "push" : "pushes"}` : ""}`
                          : "No recorded appearances for this sample"
                      }
                    >
                      <b>{r.sample ? `${rate(r)}%` : "—"}</b>
                      <small>
                        {r.sample ? `${r.hits}/${r.sample}` : "no games"}
                        {r.pushes ? ` · ${r.pushes}P` : ""}
                      </small>
                    </div>
                  </li>
                  );
                })}
              </ul>
              <div className="cs-foot">
                <button
                  className="vq-btn cs-continue"
                  type="button"
                  onClick={() => setAdjusting(false)}
                >
                  Update sheet
                </button>
              </div>
            </>
          ) : (
            <>
              <figure
                className="cs-sheet"
                aria-busy={ready ? undefined : true}
                data-zoom={zoom || undefined}
              >
                {sheet ? (
                  <img
                    src={sheet.url}
                    width={1200}
                    alt={`${label} cheat sheet${pages.length > 1 ? `, sheet ${sheetPage + 1} of ${pages.length}` : ""}: ${template.title.toLowerCase()}. ${visible.length ? `${lines(visible.length)}; the players are listed below the sheet.` : "No lines clear these answers tonight."}`}
                    data-stale={!ready || undefined}
                  />
                ) : null}
                {!ready && !needsRefresh && !failed && !error && (
                  <p role="status" className="cs-making">
                    Generating your sheet…
                  </p>
                )}
              </figure>
              {pages.length > 1 && (
                <nav aria-label="Cheat sheet pages" className="cs-pages">
                  <button type="button" disabled={!sheetPage} onClick={() => setPage(sheetPage - 1)}>
                    Previous sheet
                  </button>
                  <span>
                    Sheet {sheetPage + 1} of {pages.length}
                  </span>
                  <button
                    type="button"
                    disabled={sheetPage >= pages.length - 1}
                    onClick={() => setPage(sheetPage + 1)}
                  >
                    Next sheet
                  </button>
                </nav>
              )}
              {failed && (
                <div className="cs-foot">
                  <button
                    className="vq-btn cs-continue"
                    type="button"
                    onClick={() => {
                      setError("");
                      setFailed(false);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    Try again
                  </button>
                </div>
              )}
              {needsRefresh && (
                <div className="cs-foot">
                  <button
                    className="vq-btn cs-continue"
                    type="button"
                    disabled={busy}
                    onClick={() => void refreshSheet()}
                  >
                    {busy ? "Refreshing sheet…" : "Refresh sheet"}
                  </button>
                </div>
              )}
              {rows.length > 0 && loosen.length > 0 && (
                <div className="cs-list" role="group" aria-label="Widen your sheet">
                  {loosen.slice(0, 3).map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      className="cs-choice"
                      onClick={() => {
                        setNotice("");
                        setMoved({});
                        setPage(0);
                        setFilters(reconcileSheetFilters(rowsFor(o.filters), o.filters));
                      }}
                    >
                      <span>{o.label}</span>
                      <small>{lines(o.count)} tonight</small>
                    </button>
                  ))}
                </div>
              )}
              {visible.length > 0 && (
                <>
                  <p className="cs-note">
                    Press and hold (or right-click) the sheet to save or share it.
                  </p>
                  <details className="cs-text">
                    <summary>Players on this sheet</summary>
                    <ul>
                      {visible.map((base) => {
                        const r = shown(base);
                        return (
                          <li key={r.id}>
                            {r.href?.startsWith(`/${sport}/`) ? (
                              <Link href={r.href}>{r.player}</Link>
                            ) : (
                              r.player
                            )}{" "}
                            · {lineLabel(r)}
                            {r.period === "q1" ? " · 1Q" : ""} ·{" "}
                            {r.sample
                              ? `${r.hits}/${r.sample} cleared${r.pushes ? `, ${r.pushes} ${r.pushes === 1 ? "push" : "pushes"}` : ""}`
                              : "no recorded games"}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                  <div className="cs-actions">
                    <button
                      type="button"
                      className="cs-back"
                      aria-pressed={zoom}
                      onClick={() => setZoom((z) => !z)}
                    >
                      {zoom ? "Fit sheet to screen" : "View sheet full size"}
                    </button>
                    {data.nba && (
                      <button type="button" className="cs-back" onClick={() => setAdjusting(true)}>
                        Adjust lines on this sheet
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
