"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Star } from "lucide-react";

/**
 * One approved daily podcast clip. Codex binds the real, cleared clip to this shape; until one
 * exists Home passes null and the hero is simply absent (Tonight's Board moves up).
 */
export type PodcastClip = {
  src: string;
  poster?: string;
  /** WebVTT captions. */
  captionsSrc?: string;
  /** The clip's real length, from its approved metadata. */
  durationSec: number;
  title: string;
  /** The verified full-episode page. */
  episodeHref: string;
  /** Short episode label from approved metadata (e.g. its date), shown only when present. */
  episodeLabel?: string;
};

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

export default function PodcastHero({ clip }: { clip: PodcastClip | null }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const length =
    clip && Number.isFinite(clip.durationSec) && clip.durationSec > 0
      ? clip.durationSec
      : 0;
  useEffect(() => {
    setFailed(false);
    setBlocked(false);
    setPlaying(false);
    setTime(0);
  }, [clip?.src]);
  // No clip, a clip without a real length, or media that cannot load: no hero, never a placeholder.
  if (!clip || !length || failed) return null;
  const toggle = async () => {
    const v = video.current;
    if (!v) return;
    if (!v.paused) {
      v.pause();
      return;
    }
    try {
      setBlocked(false);
      await v.play();
    } catch {
      // The browser refused playback (data saver, policy): say so and keep the page usable.
      setBlocked(true);
    }
  };
  const seek = (value: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = value;
    setTime(value);
  };
  return (
    <section className="hp-hero" aria-labelledby="hp-hero-title">
      <div className="hp-frame">
        <video
          ref={video}
          src={clip.src}
          poster={clip.poster}
          muted
          playsInline
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onError={() => setFailed(true)}
          onClick={toggle}
        >
          {clip.captionsSrc && (
            <track
              kind="captions"
              src={clip.captionsSrc}
              srcLang="en"
              label="English"
              default
            />
          )}
        </video>
        <span className="hp-tag">
          <Star size={11} aria-hidden="true" /> VQ Podcast · Clip
        </span>
        <button
          type="button"
          className="hp-play"
          data-playing={playing || undefined}
          aria-label={playing ? "Pause clip" : "Play clip, muted"}
          onClick={toggle}
        >
          {playing ? (
            <Pause size={24} aria-hidden="true" />
          ) : (
            <Play size={24} aria-hidden="true" />
          )}
        </button>
        <div className="hp-scrub">
          <input
            type="range"
            min={0}
            max={length}
            step={0.1}
            value={Math.min(time, length)}
            aria-label="Clip position"
            aria-valuetext={`${clock(time)} of ${clock(length)}`}
            style={{ ["--hp-pos" as string]: `${(Math.min(time, length) / length) * 100}%` }}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="hp-time">
            {clock(time)} / {clock(length)}
          </span>
        </div>
      </div>
      {blocked && (
        <p className="hp-note" role="status">
          This browser blocked playback. Tap play again, or watch the full
          episode.
        </p>
      )}
      <div className="hp-meta">
        <div className="hp-meta-text">
          <h2 id="hp-hero-title">{clip.title}</h2>
          <small>
            {clip.episodeLabel ? `${clip.episodeLabel} · ` : ""}
            {clock(length)} clip · Muted, tap to play
          </small>
        </div>
        <a className="hp-full" href={clip.episodeHref}>
          Watch Full Episode <span aria-hidden="true">→</span>
        </a>
      </div>
    </section>
  );
}
