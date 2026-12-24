"use client";
/**
 * Home headlines (Mike, Dec 12): approved headlines only, as a swipeable hero that advances on its
 * own unless the viewer prefers reduced motion or is interacting. Renders nothing until an admin
 * has approved at least one headline, or if the read fails.
 *
 * Images: ESPN art is requested at the size it is drawn, the first card's art is fetched before the
 * hero appears (or after a short wait at most), and every image fades in once decoded, so nothing
 * pops in late. A team tile always shows its abbreviation, logo or not.
 */
import Link from "next/link";
import { preconnect } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { faceInitials } from "@/lib/zone-faces";
import {
  KIND_LABEL,
  parseHeadlines,
  sized,
  type Headline,
} from "@/lib/home-headlines";
import "./headline-hero.css";

const REFRESH_MS = 5 * 60_000;
const ADVANCE_MS = 7_000;
const FIRST_ART_WAIT_MS = 1_200;
const PHOTO = [420, 306] as const;
const LOGO = 160;

/** Characters past which desktop's uppercase headline steps down a size (Dec 24: four of seven
 * live headlines were cut off mid-word at three lines). */
const LONG_HEADLINE = 44;

/** The art a card draws, at the size it draws it. */
function artUrls(h: Headline) {
  if (h.photo) return [sized(h.photo, ...PHOTO)];
  return h.teams.flatMap((t) => (t.logo ? [sized(t.logo, LOGO, LOGO)] : []));
}

function preload(urls: string[]) {
  return Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((done) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = img.onerror = () => done();
          img.src = src;
        }),
    ),
  );
}

/** onShown reports whether approved headlines are on screen, so Home's own headliner can step aside. */
export default function HeadlineHero({
  onShown,
}: {
  onShown?: (shown: boolean) => void;
} = {}) {
  preconnect("https://a.espncdn.com", { crossOrigin: "anonymous" });
  const [items, setItems] = useState<Headline[]>([]);
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const report = useRef(onShown);
  useEffect(() => {
    report.current = onShown;
  }, [onShown]);
  useEffect(() => {
    let live = true;
    let first = true;
    const load = async () => {
      try {
        const r = await supabase.rpc("home_headlines");
        if (!live || r.error) return;
        const next = parseHeadlines(r.data);
        if (first && next.length) {
          first = false;
          // Hold the hero briefly for its first card's art; the rest load behind it.
          const wait = new Promise((done) => setTimeout(done, FIRST_ART_WAIT_MS));
          await Promise.race([preload(artUrls(next[0])), wait]);
          void preload(next.slice(1).flatMap(artUrls));
          if (!live) return;
        }
        setItems(next);
        report.current?.(next.length > 0);
      } catch {
        // Nothing shown on failure; Home's own hero stays.
      }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  // Track the card in view as the viewer swipes.
  useEffect(() => {
    const el = rail.current;
    if (!el || items.length < 2) return;
    const onScroll = () => setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [items.length]);
  useEffect(() => {
    const el = rail.current;
    if (!el || items.length < 2) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    setAuto(true);
    const timer = setInterval(() => {
      if (paused.current || document.visibilityState !== "visible") return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % items.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    }, ADVANCE_MS);
    return () => clearInterval(timer);
  }, [items.length]);
  if (!items.length) return null;
  const go = (i: number) =>
    rail.current?.scrollTo({ left: i * rail.current.clientWidth, behavior: "smooth" });
  const hold = (v: boolean) => () => {
    paused.current = v;
  };
  return (
    <section
      className="hh"
      aria-roledescription="carousel"
      aria-label="Headlines"
      data-auto={auto ? "true" : undefined}
      style={{ "--hh-advance": `${ADVANCE_MS}ms` } as React.CSSProperties}
      onPointerEnter={hold(true)}
      onPointerLeave={hold(false)}
      onTouchStart={hold(true)}
      onFocus={hold(true)}
      onBlur={hold(false)}
    >
      <div className="hh-rail" ref={rail}>
        {items.map((h, i) => (
          <article
            key={h.id}
            className="hh-card"
            data-sport={h.sport}
            data-kind={h.kind}
            data-active={i === at ? "true" : undefined}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${items.length}`}
          >
            <span className="hh-glow" aria-hidden="true" />
            {h.photo && h.teams[0]?.logo ? (
              <FadeImg
                className="hh-mark"
                src={sized(h.teams[0].logo, 320, 320)}
                width={320}
                height={320}
              />
            ) : null}
            <div className="hh-copy">
              <span className="hh-eyebrow">
                <i aria-hidden="true" />
                {KIND_LABEL[h.kind]} · {h.label}
              </span>
              {/* A long headline steps down a size on desktop so all of it fits in three lines. */}
              <h2 data-long={h.headline.length > LONG_HEADLINE ? "true" : undefined}>
                {h.link ? <Link href={h.link}>{h.headline}</Link> : h.headline}
              </h2>
              {h.dek ? <p>{h.dek}</p> : null}
              <div className="hh-foot">
                {h.link ? (
                  <Link className="hh-action" href={h.link}>
                    {/\/cheat-sheet\/?$/.test(h.link)
                      ? "Build cheat sheet"
                      : `Open ${h.label} desk`}
                    <span aria-hidden="true"> →</span>
                  </Link>
                ) : null}
                {h.sourceUrl ? (
                  <a href={h.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">
                    Source
                  </a>
                ) : null}
              </div>
            </div>
            <Art h={h} />
          </article>
        ))}
      </div>
      {items.length > 1 ? (
        <div className="hh-dots">
          {items.map((h, i) => (
            <button
              key={h.id}
              type="button"
              aria-label={`Show headline ${i + 1}`}
              aria-current={i === at ? "true" : undefined}
              onClick={() => go(i)}
            >
              <i aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** An image that fades in once decoded; on failure it tries the full-size original, then hides. */
function FadeImg({
  src,
  className,
  width,
  height,
  onGone,
}: {
  src: string;
  className?: string;
  width: number;
  height: number;
  onGone?: () => void;
}) {
  const [url, setUrl] = useState(src);
  const [loaded, setLoaded] = useState(false);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    // ESPN art: a plain img keeps the exact sized URL and needs no image proxy.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={url}
      alt=""
      width={width}
      height={height}
      decoding="async"
      data-loaded={loaded ? "true" : undefined}
      ref={(el) => {
        if (el?.complete && el.naturalWidth > 0 && !loaded) setLoaded(true);
      }}
      onLoad={() => setLoaded(true)}
      onError={() => {
        const full = url.match(/[?&]img=([^&]+)/)?.[1];
        if (full) setUrl(`https://a.espncdn.com${full}`);
        else {
          setGone(true);
          onGone?.();
        }
      }}
    />
  );
}

function Art({ h }: { h: Headline }) {
  const [noPhoto, setNoPhoto] = useState(false);
  if (h.photo && !noPhoto)
    return (
      <span className="hh-art hh-photo" aria-hidden="true">
        <FadeImg src={sized(h.photo, ...PHOTO)} width={PHOTO[0]} height={PHOTO[1]} onGone={() => setNoPhoto(true)} />
      </span>
    );
  if (h.teams.length)
    return (
      <span className="hh-art hh-logos" aria-hidden="true">
        {h.teams.map((t, i) => (
          <span key={t.abbr + i} className="hh-crest-wrap">
            {i > 0 ? <em>{h.kind === "matchup" ? "@" : "vs"}</em> : null}
            <span className="hh-crest" data-win={h.kind === "result" && i === 0 ? "true" : undefined}>
              {t.logo ? <FadeImg src={sized(t.logo, LOGO, LOGO)} width={LOGO} height={LOGO} /> : null}
              <b>{t.abbr}</b>
            </span>
          </span>
        ))}
      </span>
    );
  if (h.art === "cheat-sheet") return <SheetArt />;
  if (h.art === "fight") return <FightArt />;
  return h.player ? (
    <span className="hh-art hh-initials" aria-hidden="true">
      {faceInitials(h.player)}
    </span>
  ) : null;
}

/** Hit-rate grid per row: 1 is a hit, 0 a miss. Fixed so the art never shifts between renders. */
const SHEET_ROWS = [
  [1, 1, 0, 1, 1],
  [1, 0, 1, 1, 1],
  [0, 1, 1, 0, 1],
  [1, 1, 1, 1, 0],
];

/** A cheat sheet drawn in the card's sport tint: a title bar, then rows of names and hit squares. */
function SheetArt() {
  return (
    <span className="hh-art hh-sheet" aria-hidden="true">
      <svg viewBox="0 0 140 160" width="140" height="160">
        <g transform="rotate(-7 70 80)">
          <rect x="18" y="14" width="104" height="132" rx="10" className="hh-sheet-paper" />
          <rect x="28" y="26" width="56" height="9" rx="4.5" className="hh-sheet-ink" />
          <rect x="90" y="26" width="22" height="9" rx="4.5" className="hh-sheet-dim" />
          {SHEET_ROWS.map((row, r) => (
            <g key={r} transform={`translate(28 ${50 + r * 22})`}>
              <rect width="24" height="7" y="3.5" rx="3.5" className="hh-sheet-dim" />
              {row.map((hit, c) => (
                <rect
                  key={c}
                  x={32 + c * 11.5}
                  width="9"
                  height="14"
                  rx="2.5"
                  className={hit ? "hh-sheet-ink" : "hh-sheet-dim"}
                />
              ))}
            </g>
          ))}
        </g>
        <g className="hh-sheet-check" transform="translate(104 118)">
          <circle r="17" />
          <path d="M-7 0.5 -2 5.5 8 -5" />
        </g>
      </svg>
    </span>
  );
}

/** One glove, fist up, drawn around its own origin: laced cuff, mitt, thumb, knuckle crease, sheen. */
function Glove({ className, transform }: { className: string; transform: string }) {
  return (
    <g transform={transform} className={className}>
      <rect x="-15" y="22" width="32" height="26" rx="5" className="hh-glove-cuff" />
      <rect x="-15" y="31" width="32" height="5" className="hh-glove-lace" />
      <path d="M-25 12C-32-20-20-44 2-44C25-44 33-20 28 6C26 20 19 28 8 29L-13 29C-21 28-24 21-25 12Z" className="hh-glove-mitt" />
      <path d="M-20 14C-36 14-40-8-30-14C-22-19-12-12-12-2C-12 8-14 14-20 14Z" className="hh-glove-thumb" />
      <path d="M-12-16C0-11 14-12 25-17" className="hh-glove-seam" />
      <path d="M-10-32C0-38 12-36 18-26" className="hh-glove-sheen" />
    </g>
  );
}

/** Fight stories (boxing, UFC): two crossed gloves meeting at an impact star, in the card's tint. */
function FightArt() {
  return (
    <span className="hh-art hh-fight" aria-hidden="true">
      <svg viewBox="0 0 160 160" width="160" height="160">
        <Glove className="hh-glove-b" transform="translate(108 100) rotate(34) scale(-1 1)" />
        <Glove className="hh-glove-a" transform="translate(52 100) rotate(-34)" />
        <path
          d="M80 24 86 39 101 34 93 47 106 55 90 57 92 73 80 62 68 73 70 57 54 55 67 47 59 34 74 39Z"
          className="hh-fight-star"
        />
      </svg>
    </span>
  );
}
