"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { playPodcast, readPodcastAudioPreference, rememberPodcastAudioPreference, type PodcastAudioPreference } from "@/lib/home-podcast-audio";
import { Pause, Play, Star, Volume2, VolumeX } from "lucide-react";

/**
 * Approved featured clips in a 16:9 player. Prefer sound unless the user explicitly muted;
 * browser policy may require muted fallback or an explicit tap. Never synthesize gestures.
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
  /** The title burned into the released clip's own frame (e.g. "Appreciate This Era"). */
  headline?: string;
  /** The league the clip is about, for the broadcast eyebrow (e.g. "NBA"). */
  league?: string;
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
function audioStorage(){try{return window.localStorage}catch{return null}}
function PodcastPlaylist({ clips }: { clips: readonly PodcastClip[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [retryEpoch,setRetryEpoch]=useState(0);
  const preference=useRef<PodcastAudioPreference|null>(null);
  const getPreference=useCallback(()=>preference.current ?? (preference.current=readPodcastAudioPreference(audioStorage())),[]);
  const setPreference=useCallback((value:PodcastAudioPreference)=>{preference.current=value;rememberPodcastAudioPreference(audioStorage(),value)},[]);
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
  return <PodcastPlayer key={current.src+":"+retryEpoch} clip={current}
    allowAutoplay={!paused} onPlaybackIntent={setPaused} getPreference={getPreference} setPreference={setPreference} onRetry={()=>setRetryEpoch(n=>n+1)}
    switcher={clips.length === 2 ? { index, onSwitch:switchClip, button, clips } : undefined} />;
}
type Switcher = { index: number; onSwitch: () => void; button: RefObject<HTMLButtonElement | null>; clips: readonly PodcastClip[] };
function PodcastPlayer({ clip, allowAutoplay, onPlaybackIntent, switcher, getPreference, setPreference, onRetry }: {
  clip: PodcastClip; allowAutoplay: boolean; onPlaybackIntent: (paused: boolean) => void; switcher?: Switcher;
  getPreference:()=>PodcastAudioPreference; setPreference:(value:PodcastAudioPreference)=>void; onRetry:()=>void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // An explicit pause wins: nothing restarts the clip behind the member's back.
  const initialAutoplay = useRef(allowAutoplay).current;
  const userPaused = useRef(!initialAutoplay);
  const eligible = useRef(false);
  const active = useRef(false);
  const pending = useRef(false);
  const playEpoch=useRef(0);
  const [starting, setStarting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [soundBlocked,setSoundBlocked]=useState(false);
  const [ready,setReady]=useState(false);
  // Only separately provided captions overlay the video; all controls sit in their own strip.
  const [cue, setCue] = useState("");
  const length =
    clip && Number.isFinite(clip.durationSec) && clip.durationSec > 0 && clip.durationSec <= 600
      ? clip.durationSec
      : 0;
  const startPlayback=useCallback(async(v:HTMLVideoElement,automatic:boolean)=>{
    const epoch=++playEpoch.current;
    const allowed=()=>active.current&&video.current===v&&playEpoch.current===epoch&&!userPaused.current&&document.visibilityState==="visible"&&(!automatic||mayAutoplay());
    pending.current=true;setStarting(true);setBlocked(false);setSoundBlocked(false);
    try {
      const result=await playPodcast(v,getPreference(),allowed);
      if(!allowed()) { if(!active.current||userPaused.current||document.visibilityState!=="visible"||(automatic&&!mayAutoplay()))v.pause();return; }
      setMuted(v.muted);setBlocked(result==="blocked");setSoundBlocked(result==="muted-fallback"&&getPreference()==="sound");
    }finally { if(active.current&&video.current===v&&playEpoch.current===epoch){pending.current=false;setStarting(false)} }
  },[getPreference]);
  useEffect(() => {
    setFailed(false);setReady(false);setSoundBlocked(false);
    setBlocked(false);
    setPlaying(false);
    pending.current = false;
    setStarting(false);
    setMuted(getPreference()==="muted");
    setTime(0);
    userPaused.current = !initialAutoplay;
    eligible.current = false;
    active.current = true;
    let live = true;
    setCue("");
    const v = video.current;
    if(v)v.muted=getPreference()==="muted";
    const timeout=window.setTimeout(()=>{if(live&&!eligible.current){live=false;playEpoch.current++;pending.current=false;v?.pause();setFailed(true)}},15000);
    const track = v?.textTracks[0];
    const onCue = () => {
      const active = track?.activeCues;
      setCue(!clip?.burnedInCaptions && active ? Array.from(active, (c) => (c as VTTCue).text).join("\n") : "");
    };
    if (track) {
      track.mode = "hidden";
      track.addEventListener("cuechange", onCue);
    }
    const onHidden = () => { if (document.visibilityState !== "visible") { userPaused.current = true; onPlaybackIntent(true); playEpoch.current++;pending.current=false;v?.pause();setStarting(false); } };
    document.addEventListener("visibilitychange", onHidden);
    const check = () => {
      if (!v || video.current!==v || v.error || eligible.current || !live) return;
      const ratio = v.videoWidth / v.videoHeight;
      if (!Number.isFinite(ratio) || Math.abs(ratio - 16 / 9) > .055 ||
        !Number.isFinite(v.duration) || Math.abs(v.duration - length) > .5) {
        live=false;clearTimeout(timeout);v.pause(); setFailed(true); return;
      }
      eligible.current = true;clearTimeout(timeout);setReady(true);
      if (!userPaused.current && mayAutoplay() && document.visibilityState === "visible") void startPlayback(v,true);
    };
    v?.addEventListener("loadedmetadata", check);
    if (v && v.readyState >= 1) check();
    return () => { live = false; active.current = false;playEpoch.current++;clearTimeout(timeout);v?.pause(); v?.removeEventListener("loadedmetadata", check);
      track?.removeEventListener("cuechange", onCue); document.removeEventListener("visibilitychange", onHidden); };
  }, [clip?.src, clip?.burnedInCaptions, length, initialAutoplay, onPlaybackIntent,getPreference,startPlayback]);
  // No clip or no real length: no hero, never a placeholder.
  if (!clip || !length) return null;
  const toggle = () => {
    if(failed){onRetry();return}
    const v=video.current;
    if(!v||!eligible.current)return;
    if(pending.current||!v.paused){
      userPaused.current=true;onPlaybackIntent(true);playEpoch.current++;pending.current=false;
      v.pause();setStarting(false);return;
    }
    userPaused.current=false;onPlaybackIntent(false);void startPlayback(v,false);
  };
  const toggleMute=()=>{
    const v=video.current;if(!v)return;
    const next=!v.muted;
    setPreference(next?"muted":"sound");v.muted=next;setMuted(next);setSoundBlocked(false);
    // A genuine tap for sound can retry a policy-blocked player; an explicit pause still wins.
    if(!next&&blocked&&eligible.current&&!userPaused.current&&!pending.current)void startPlayback(v,false);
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
      {/* Quantum Terminal frame (Mike, Dec 30): corner brackets, drawn only. */}
      <i className="hp-trim hp-trim-a" aria-hidden="true" />
      <i className="hp-trim hp-trim-b" aria-hidden="true" />
      <header className="hp-broadcast">
        <p className="hp-eyebrow">
          VQ // {(clip.creatorName ?? clip.show).toUpperCase()}
          {clip.league ? <span> · {clip.league} / PODCAST CLIP</span> : null}
        </p>
        <span className="hp-featured">
          <Star size={12} aria-hidden="true" fill="currentColor" /> Featured broadcast
        </span>
        {clip.headline ? <p className="hp-headline">{clip.headline}</p> : null}
      </header>
      {/* Co-branded renders print their title and footer in the frame: crop to the speakers and captions.
          The crop stays on a media failure so the card never changes height under the reader. */}
      <div className="hp-frame" data-crop={clip.burnedInCaptions ? true : undefined}>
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
              onError={() => { playEpoch.current++;pending.current=false;video.current?.pause();setStarting(false);setFailed(true); }}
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
            aria-label={failed ? "Retry clip" : playing || starting ? "Pause clip" : muted ? "Play clip, muted" : "Play clip"}
            disabled={!ready&&!failed}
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
              disabled={failed||!ready}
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
          {/* Info states stay quiet on phones; anything the member must act on always shows. */}
          <p className="hp-note" role="status" data-act={failed||blocked||(soundBlocked&&muted)||!ready?true:undefined}>{failed?"Clip unavailable · retry":!ready?"Loading clip…":blocked?"Browser blocked playback · tap play":soundBlocked&&muted?"Tap speaker for sound":playing?muted?"Playing muted":"Playing with sound":starting?"Starting clip…":"Paused · tap play"}</p>
      </div>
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
      {switcher && (
        // Desktop playlist (Mike, Dec 30): the approved clips only, never placeholders.
        <ol className="hp-playlist" aria-label="Clips">
          {switcher.clips.map((c, i) => (
            <li key={c.src}>
              <button type="button" aria-current={i === switcher.index ? "true" : undefined}
                onClick={() => { if (i !== switcher.index) switcher.onSwitch(); }}>
                <span className="hp-thumb" aria-hidden="true">
                  {c.poster ? <img src={c.poster} alt="" width={96} height={54} loading="lazy" decoding="async" /> : <b>{c.league ?? "VQ"}</b>}
                </span>
                <span>{i + 1}. {c.headline ?? c.title}{i === switcher.index ? " (Playing)" : ""}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
