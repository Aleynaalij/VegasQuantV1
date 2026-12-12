"use client";
/**
 * Home headlines (Mike, Dec 12): approved headlines only, as a swipeable hero that advances on its
 * own unless the viewer prefers reduced motion or is interacting. Renders nothing until an admin
 * has approved at least one headline, or if the read fails.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { faceInitials } from "@/lib/zone-faces";
import {
  KIND_LABEL,
  parseHeadlines,
  SPORT_LABEL,
  type Headline,
} from "@/lib/home-headlines";
import "./headline-hero.css";

const REFRESH_MS = 5 * 60_000;
const ADVANCE_MS = 7_000;

export default function HeadlineHero() {
  const [items, setItems] = useState<Headline[]>([]);
  const [at, setAt] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await supabase.rpc("home_headlines");
        if (live && !r.error) setItems(parseHeadlines(r.data));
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
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${items.length}`}
          >
            <div className="hh-copy">
              <span className="hh-eyebrow">
                {KIND_LABEL[h.kind]} · {SPORT_LABEL[h.sport]}
              </span>
              <h2>
                {h.link ? <Link href={h.link}>{h.headline}</Link> : h.headline}
              </h2>
              {h.dek ? <p>{h.dek}</p> : null}
              <div className="hh-foot">
                {h.link ? (
                  <Link className="hh-action" href={h.link}>
                    Open {SPORT_LABEL[h.sport]} desk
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
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Art({ h }: { h: Headline }) {
  const [failed, setFailed] = useState<string[]>([]);
  const ok = (s: string) => !failed.includes(s);
  const drop = (s: string) => () => setFailed((f) => [...f, s]);
  if (h.photo && ok(h.photo))
    return (
      <span className="hh-art hh-photo" aria-hidden="true">
        <img src={h.photo} alt="" width={260} height={190} decoding="async" onError={drop(h.photo)} />
      </span>
    );
  const logos = h.logos.filter(ok);
  if (logos.length)
    return (
      <span className="hh-art hh-logos" aria-hidden="true">
        {logos.map((src) => (
          <img key={src} src={src} alt="" width={84} height={84} decoding="async" onError={drop(src)} />
        ))}
      </span>
    );
  return h.player ? (
    <span className="hh-art hh-initials" aria-hidden="true">
      {faceInitials(h.player)}
    </span>
  ) : null;
}
