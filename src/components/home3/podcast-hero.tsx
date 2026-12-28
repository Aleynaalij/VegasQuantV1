"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Star, Volume2, VolumeX } from "lucide-react";

/**
 * One approved daily featured clip (Elo/Mike, Dec 28): a 16:9 landscape clip that starts muted
 * and inline when Home loads, captions on, with visible pause and unmute; no surprise audio.
 * Codex binds the real, cleared clip and its metadata; until one exists Home passes null and the
 * hero is absent (Tonight's Board moves up).
 */
export type PodcastClip = {
  src: string;
  poster?: string;
  /** WebVTT captions. */
  captionsSrc?: string;
  /** The clip's measured length in seconds, from approved metadata; fractional is fine. */
  durationSec: number;
  title: string;
  /** The show the clip comes from, from approved metadata (e.g. the partner podcast's name). */
  show: string;
  /** The verified full-episode page. */
  episodeHref: string;
  /** Short episode label from approved metadata (e.g. its date), shown only when present. */
  episodeLabel?: string;
};

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/** Autoplay only where the member has not asked for less motion or less data. */
function mayAutoplay() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !conn?.saveData;
}

export default function PodcastHero({ clip }: { clip: PodcastClip | null }) {
  const video = useRef<HTMLVideoElement>(null);
  // An explicit pause wins: nothing restarts the clip behind the member's back.
  const userPaused = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // Captions are drawn above the control bar from the clip's own caption track, so the browser's
  // bottom-pinned cues never sit under the controls.
  const [cue, setCue] = useState("");
  const length =
    clip && Number.isFinite(clip.durationSec) && clip.durationSec > 0 && clip.durationSec <= 600
      ? clip.durationSec
      : 0;
  useEffect(() => {
    setFailed(false);
    setBlocked(false);
    setPlaying(false);
    setMuted(true);
    setTime(0);
    userPaused.current = false;
    setCue("");
    const v = video.current;
    const track = v?.textTracks[0];
    const onCue = () => {
      const active = track?.activeCues;
      setCue(active ? Array.from(active, (c) => (c as VTTCue).text).join("\n") : "");
    };
    if (track) {
      track.mode = "hidden";
      track.addEventListener("cuechange", onCue);
    }
    const cleanup = () => track?.removeEventListener("cuechange", onCue);
    if (v && mayAutoplay()) {
      v.muted = true;
      // Muted inline autoplay; a refusal just leaves the play button showing.
      v.play().catch(() => {});
    }
    return cleanup;
  }, [clip?.src]);
  // No clip or no real length: no hero, never a placeholder.
  if (!clip || !length) return null;
  const toggle = async () => {
    const v = video.current;
    if (!v) return;
    if (!v.paused) {
      userPaused.current = true;
      v.pause();
      return;
    }
    try {
      setBlocked(false);
      userPaused.current = false;
      await v.play();
    } catch {
      // The browser refused playback (data saver, policy): say so and keep the page usable.
      setBlocked(true);
    }
  };
  const toggleMute = () => {
    const v = video.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };
  const seek = (value: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = value;
    setTime(value);
  };
  const tag = (
    <span className="hp-tag">
      <Star size={11} aria-hidden="true" /> {clip.show} · Featured by VQ
    </span>
  );
  return (
    <section className="hp-hero" aria-labelledby="hp-hero-title" data-failed={failed || undefined}>
      <div className="hp-frame">
        {failed ? (
          // An approved clip that will not load keeps its card, so the board never jumps.
          <div className="hp-fallback" role="status">
            {tag}
            <p>This clip can&rsquo;t play right now.</p>
          </div>
        ) : (
          <>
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
              onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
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
            {tag}
            {cue && (
              <p className="hp-cue" aria-hidden="true">
                {cue}
              </p>
            )}
            {!playing && (
              <button
                type="button"
                className="hp-play"
                aria-label={muted ? "Play clip, muted" : "Play clip"}
                onClick={toggle}
              >
                <Play size={24} aria-hidden="true" />
              </button>
            )}
            {/* Pause and sound stay visible, top right, clear of the captions. */}
            <div className="hp-ctls">
              <button
                type="button"
                className="hp-ctl"
                aria-label={playing ? "Pause clip" : "Play clip"}
                onClick={toggle}
              >
                {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="hp-ctl"
                aria-label={muted ? "Unmute clip" : "Mute clip"}
                aria-pressed={!muted}
                onClick={toggleMute}
              >
                {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              </button>
            </div>
            {/* As in the owner's mockup: the time at the right above a thin full-width bar. */}
            <div className="hp-scrub">
              <div className="hp-scrub-row">
                <span className="hp-time">
                  {clock(time)} / {clock(length)}
                </span>
              </div>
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
            </div>
          </>
        )}
      </div>
      {blocked && (
        <p className="hp-note" role="status">
          This browser blocked playback. Tap play again, or watch the full
          episode.
        </p>
      )}
      <div className="hp-meta">
        <h2 id="hp-hero-title">{clip.title}</h2>
        <div className="hp-meta-row">
          <small>
            {clip.episodeLabel ? `${clip.episodeLabel} · ` : ""}
            {clock(length)} clip
          </small>
          <a className="hp-full" href={clip.episodeHref}>
            Watch Full Episode <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
