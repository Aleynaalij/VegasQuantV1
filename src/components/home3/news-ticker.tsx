"use client";
/**
 * Home news ticker (Mike, Dec 29 mockup): a slim NEWS strip under the header that scrolls the
 * owner-approved headlines from public.home_headlines(), the same reviewed feed the headline hero
 * used. Nothing unapproved ever reaches it, and it renders nothing when the feed is empty or
 * fails. Each story opens its in-app page.
 *
 * Motion: a steady scroll that pauses on hover, on keyboard focus and with the pause button
 * (moving content needs a way to stop it). With reduced motion it does not move; the strip
 * scrolls sideways by hand instead.
 */
import Link from "next/link";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { parseHeadlines, tickerTag, type Headline } from "@/lib/home-headlines";
import "./news-ticker.css";

const REFRESH_MS = 5 * 60_000;
/** Scroll speed: the same reading pace at every width. */
const PX_PER_SECOND = 42;

export default function NewsTicker() {
  const [items, setItems] = useState<Headline[]>([]);
  const [paused, setPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  /** Passes of the stories in each set: enough that one set is at least as wide as the strip,
   * so a short feed still loops without a gap. */
  const [passes, setPasses] = useState(1);
  const set = useRef<HTMLDivElement>(null);
  const win = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await supabase.rpc("home_headlines");
        if (!live) return;
        // A failed refresh hides the ticker too, so a story withdrawn meanwhile never lingers.
        setItems(r.error ? [] : parseHeadlines(r.data, 12));
      } catch {
        if (live) setItems([]);
      }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => setPasses(1), [items]);
  // One loop scrolls exactly one set's width, so the pace is the same however long the set is.
  useEffect(() => {
    const el = set.current,
      view = win.current;
    if (!el || !view) return;
    const measure = () => {
      const one = el.scrollWidth / passes;
      if (one > 0 && view.clientWidth > 0) {
        const need = Math.max(1, Math.ceil(view.clientWidth / one));
        if (need !== passes) return setPasses(need);
      }
      setDuration(el.scrollWidth / PX_PER_SECOND);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(view);
    return () => ro.disconnect();
  }, [items, passes]);
  if (!items.length) return null;
  // Only the first pass of the first set is read out and reachable by Tab; repeats are visual.
  const stories = (copy: boolean) =>
    Array.from({ length: passes }, (_, pass) => items.map((h) => ({ h, pass }))).flat().map(({ h, pass }) => {
      const hidden = copy || pass > 0;
      const body = (
        <>
          <b>{tickerTag(h)}</b>
          {h.headline}
        </>
      );
      return h.link ? (
        <Link
          key={`${h.id}:${pass}`}
          className="nt-item"
          href={h.link}
          prefetch={false}
          tabIndex={hidden ? -1 : undefined}
          aria-hidden={copy ? undefined : hidden || undefined}
        >
          {body}
        </Link>
      ) : (
        <span key={`${h.id}:${pass}`} className="nt-item" aria-hidden={copy ? undefined : hidden || undefined}>
          {body}
        </span>
      );
    });
  return (
    <section className="news-ticker" aria-label="News" data-paused={paused || undefined}>
      <span className="nt-label" aria-hidden="true">
        NEWS
      </span>
      <div className="nt-window" ref={win}>
        <div
          className="nt-run"
          style={duration ? { animationDuration: `${duration.toFixed(1)}s` } : undefined}
        >
          <div className="nt-set" ref={set}>
            {stories(false)}
          </div>
          {/* The second copy makes the loop seamless; screen readers and Tab skip it. */}
          <div className="nt-set" aria-hidden="true">
            {stories(true)}
          </div>
        </div>
      </div>
      <button
        type="button"
        className="nt-pause"
        aria-label={paused ? "Play news ticker" : "Pause news ticker"}
        aria-pressed={paused}
        onClick={() => setPaused((p) => !p)}
      >
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
      </button>
    </section>
  );
}
