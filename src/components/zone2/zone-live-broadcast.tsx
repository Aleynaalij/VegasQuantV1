"use client";
import { useEffect, useRef, useState } from "react";
import { Play, ExternalLink } from "lucide-react";
import { zoneBroadcastLinks, zoneBroadcastPhase, type ZoneLiveBroadcast } from "@/lib/zone-live-broadcast";
import "./zone-live-broadcast.css";

const time = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month:"short", day:"numeric", hour:"numeric", minute:"2-digit", timeZoneName:"short" }).format(ms);

export default function ZoneLiveBroadcastCard({ broadcast }: { broadcast: ZoneLiveBroadcast }) {
  const [now, setNow] = useState(broadcast.checkedAt);
  const [loaded, setLoaded] = useState(false);
  const [fits, setFits] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const phase = zoneBroadcastPhase(broadcast, now);
  const links = zoneBroadcastLinks(broadcast.videoId);
  useEffect(() => {
    const baseline = performance.now();
    const sync = () => setNow(broadcast.serverClock ? broadcast.checkedAt + (performance.now()-baseline) : Date.now());
    sync();
    const timer = window.setInterval(sync, 1000);
    document.addEventListener("visibilitychange", sync);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", sync); };
  }, [broadcast.checkedAt,broadcast.serverClock]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => {
      const ok = el.clientWidth >= 200;
      setFits(ok);
      if (!ok) setLoaded(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [phase]);
  if (phase === "hidden" || !links) return null;
  const scheduled = phase === "scheduled";
  return (
    <section className="zlive" aria-labelledby="zlive-title">
      <div className="zlive-top">
        <span className="zlive-status">{scheduled ? "Scheduled" : "Watch live"}</span>
        <small>On YouTube</small>
      </div>
      <h2 id="zlive-title">Hazie Thoughts × High Codes</h2>
      <p>{scheduled ? `Starts ${time(broadcast.startsAt)}` : "Broadcast window · stream status on YouTube"}</p>
      <div ref={frame} className="zlive-frame">
        {!scheduled && loaded && fits ? (
          <iframe title="Hazie Thoughts × High Codes on YouTube" src={links.embed}
            referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen />
        ) : !scheduled && fits ? (
          <button type="button" className="zlive-play" onClick={() => setLoaded(true)}>
            <Play size={18} aria-hidden="true" /> Load YouTube player
          </button>
        ) : null}
      </div>
      {!scheduled && loaded && fits ? <p>Press Play in the YouTube player. YouTube controls playback and ads.</p> : null}
      <a className="zlive-watch" href={links.watch} target="_blank" rel="noopener noreferrer">
        Watch on YouTube <ExternalLink size={14} aria-hidden="true" />
      </a>
    </section>
  );
}
