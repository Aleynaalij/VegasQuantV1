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
  const set = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await supabase.rpc("home_headlines");
        if (!live || r.error) return;
        setItems(parseHeadlines(r.data, 12));
      } catch {
        // Nothing shown on failure.
      }
    };
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  // One loop scrolls exactly one set's width, so the pace is the same however long the set is.
  useEffect(() => {
    const el = set.current;
    if (!el) return;
    const measure = () => setDuration(el.scrollWidth / PX_PER_SECOND);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items]);
  if (!items.length) return null;
  const stories = (copy: boolean) =>
    items.map((h) => {
      const body = (
        <>
          <b>{tickerTag(h)}</b>
          {h.headline}
        </>
      );
      return h.link ? (
        <Link
          key={h.id}
          className="nt-item"
          href={h.link}
          prefetch={false}
          tabIndex={copy ? -1 : undefined}
        >
          {body}
        </Link>
      ) : (
        <span key={h.id} className="nt-item">
          {body}
        </span>
      );
    });
  return (
    <section className="news-ticker" aria-label="News" data-paused={paused || undefined}>
      <span className="nt-label" aria-hidden="true">
        NEWS
      </span>
      <div className="nt-window">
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
