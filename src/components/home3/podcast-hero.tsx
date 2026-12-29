"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";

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
  /** Captions already visible in the media: do not overlay the same cue again. */
  burnedInCaptions?: boolean;
  creatorName?: string;
  episodeLinkLabel?: string;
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

export default function PodcastHero({ clip, clips }: { clip?: PodcastClip | null; clips?: readonly PodcastClip[] }) {
  const list = clips ?? (clip ? [clip] : []);
  if (!list.length || list.length > 2 || list.some(c => !Number.isFinite(c.durationSec) || c.durationSec <= 0 || c.durationSec > 600) ||
      new Set(list.map(c => c.src)).size !== list.length) return null;
  // A newly approved set resets the playlist. Only one video is mounted at any time.
  return <PodcastPlaylist key={JSON.stringify(list.map(c => c.src))} clips={list} />;
}
function PodcastPlaylist({ clips }: { clips: readonly PodcastClip[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const focusRequested = useRef(false);
  useEffect(() => {
    if (focusRequested.current) {
      focusRequested.current = false;
      button.current?.focus({ preventScroll: true });
    }
  }, [index]);
  const switchClip = () => {
    focusRequested.current = true;
    setIndex(i => i === 0 ? 1 : 0);
  };
  const current = clips[index];
  return <PodcastPlayer key={current.src} clip={current}
    allowAutoplay={!paused} onPlaybackIntent={setPaused}
    switcher={clips.length === 2 ? { index, onSwitch:switchClip, button } : undefined} />;
}
type Switcher = { index: number; onSwitch: () => void; button: RefObject<HTMLButtonElement | null> };
function PodcastPlayer({ clip, allowAutoplay, onPlaybackIntent, switcher }: {
  clip: PodcastClip; allowAutoplay: boolean; onPlaybackIntent: (paused: boolean) => void; switcher?: Switcher;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // An explicit pause wins: nothing restarts the clip behind the member's back.
  const initialAutoplay = useRef(allowAutoplay).current;
  const userPaused = useRef(!initialAutoplay);
  const eligible = useRef(false);
  const active = useRef(false);
  const pending = useRef(false);
  const [starting, setStarting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // Only separately provided captions overlay the video; all controls sit in their own strip.
  const [cue, setCue] = useState("");
  const length =
    clip && Number.isFinite(clip.durationSec) && clip.durationSec > 0 && clip.durationSec <= 600
      ? clip.durationSec
      : 0;
  useEffect(() => {
    setFailed(false);
    setBlocked(false);
    setPlaying(false);
    pending.current = false;
    setStarting(false);
    setMuted(true);
    setTime(0);
    userPaused.current = !initialAutoplay;
    eligible.current = false;
    active.current = true;
    let live = true;
    setCue("");
    const v = video.current;
    const track = v?.textTracks[0];
    const onCue = () => {
      const active = track?.activeCues;
      setCue(!clip?.burnedInCaptions && active ? Array.from(active, (c) => (c as VTTCue).text).join("\n") : "");
    };
    if (track) {
      track.mode = "hidden";
      track.addEventListener("cuechange", onCue);
    }
    const onHidden = () => { if (document.visibilityState !== "visible") { userPaused.current = true; onPlaybackIntent(true); v?.pause(); setStarting(false); } };
    document.addEventListener("visibilitychange", onHidden);
    const check = () => {
      if (!v || eligible.current || !live) return;
      const ratio = v.videoWidth / v.videoHeight;
      if (!Number.isFinite(ratio) || Math.abs(ratio - 16 / 9) > .055 ||
        !Number.isFinite(v.duration) || Math.abs(v.duration - length) > .5) {
        v.pause(); setFailed(true); return;
      }
      eligible.current = true;
      if (!userPaused.current && mayAutoplay() && document.visibilityState === "visible") {
        v.muted = true;
        pending.current = true; setStarting(true);
        void v.play().then(() => { if (!live || userPaused.current || document.visibilityState !== "visible") v.pause(); })
          .catch(() => { if (live && !userPaused.current) setBlocked(true); })
          .finally(() => { if (live) { pending.current = false; setStarting(false); } });
      }
    };
    v?.addEventListener("loadedmetadata", check);
    if (v && v.readyState >= 1) check();
    return () => { live = false; active.current = false; v?.pause(); v?.removeEventListener("loadedmetadata", check);
      track?.removeEventListener("cuechange", onCue); document.removeEventListener("visibilitychange", onHidden); };
  }, [clip?.src, clip?.burnedInCaptions, length, initialAutoplay, onPlaybackIntent]);
  // No clip or no real length: no hero, never a placeholder.
  if (!clip || !length) return null;
  const toggle = async () => {
    const v = video.current;
    if (!v || !eligible.current) return;
    if (pending.current || !v.paused) {
      userPaused.current = true;
      onPlaybackIntent(true);
      v.pause();
      setStarting(false);
      return;
    }
    try {
      setBlocked(false);
      userPaused.current = false;
      onPlaybackIntent(false);
      pending.current = true; setStarting(true);
      await v.play();
      if (!active.current || video.current !== v || userPaused.current || document.visibilityState !== "visible") v.pause();
    } catch {
      // The browser refused playback (data saver, policy): say so and keep the page usable.
      if (active.current && video.current === v && !userPaused.current) setBlocked(true);
    } finally { if (active.current && video.current === v) { pending.current = false; setStarting(false); } }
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
  // The released co-branded clip already contains its identity; no app badge overlays the frame.
  const credit = [clip.title.toLowerCase().includes(clip.show.toLowerCase()) ? null : clip.show,
    clip.creatorName && clip.creatorName !== clip.show && !clip.title.toLowerCase().includes(clip.creatorName.toLowerCase()) ? clip.creatorName : null,
    clip.episodeLabel].filter(Boolean).join(" · ");
  return (
    <section className="hp-hero" aria-labelledby="hp-hero-title" data-failed={failed || undefined}>
      <div className="hp-frame">
        {failed ? (
          // An approved clip that will not load keeps its card, so the board never jumps.
          <div className="hp-fallback" role="status">
            <p>This clip can&rsquo;t play right now.</p>
          </div>
        ) : (
          <>
            <video
              key={clip.src}
              ref={video}
              src={clip.src}
              crossOrigin={clip.captionsSrc && /^https:\/\//.test(clip.captionsSrc) ? "anonymous" : undefined}
              poster={clip.poster}
              muted
              playsInline
              preload="metadata"
              onPlay={(e) => { if (userPaused.current || document.visibilityState !== "visible") e.currentTarget.pause(); else setPlaying(true); }}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onError={() => { video.current?.pause(); setFailed(true); }}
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
            {cue && (
              <p className="hp-cue" aria-hidden="true">
                {cue}
              </p>
            )}
          </>
        )}
      </div>
      <div className="hp-controls" role="group" aria-label="Clip playback controls">
          <button
            type="button"
            className="hp-ctl"
            aria-label={playing || starting ? "Pause clip" : muted ? "Play clip, muted" : "Play clip"}
            disabled={failed}
            onClick={toggle}
          >
            {playing || starting ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="hp-ctl"
            aria-label={muted ? "Unmute clip" : "Mute clip"}
            aria-pressed={!muted}
            disabled={failed}
            onClick={toggleMute}
          >
            {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
          </button>
          <div className="hp-scrub">
            <input
              type="range"
              disabled={failed}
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
          <span className="hp-time">{clock(time)} / {clock(length)}</span>
      </div>
      {blocked && (
        <p className="hp-note" role="status">
          This browser blocked playback. Tap play again, or use the link below.
        </p>
      )}
      <div className="hp-meta">
        <h2 id="hp-hero-title">{clip.title}</h2>
        <div className="hp-meta-row">
          {credit && <small>{credit}</small>}
          {switcher && <button type="button" className="hp-next" ref={switcher.button}
            aria-label={(switcher.index === 0 ? "Next clip" : "Previous clip") + `, ${switcher.index + 1} of 2`}
            onClick={switcher.onSwitch}>
            <span>{switcher.index === 0 ? "Next clip" : "Previous clip"}</span><small>{switcher.index + 1} of 2</small>
          </button>}
          <a className="hp-full" href={clip.episodeHref}>
            {clip.episodeLinkLabel ?? "Watch Full Episode"} <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
