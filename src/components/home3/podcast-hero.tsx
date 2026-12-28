"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Star, Volume2, VolumeX } from "lucide-react";

/** One independently approved clip; only the dedicated design fixture may supply synthetic data. */
export type PodcastClip = {
  src: string;
  poster?: string;
  captionsSrc?: string;
  durationSec: number;
  title: string;
  creatorName: string;
  show: string;
  episodeHref: string;
  episodeLabel?: string;
  autoplay?: boolean;
  muted?: true;
  playsInline?: true;
};
const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
export default function PodcastHero({ clip }: { clip: PodcastClip | null }) {
  if (!clip || !Number.isFinite(clip.durationSec) || clip.durationSec <= 0 || clip.durationSec > 600 || !clip.show?.trim() || typeof clip.creatorName!=="string" || !clip.creatorName.trim()) return null;
  return <ClipPlayer key={clip.src} clip={clip}/>;
}
function ClipPlayer({clip}:{clip:PodcastClip}) {
  const video=useRef<HTMLVideoElement>(null);
  const attempted=useRef(false), active=useRef(true);
  const [playing,setPlaying]=useState(false),[time,setTime]=useState(0),
    [ready,setReady]=useState(false),[failed,setFailed]=useState(false),
    [blocked,setBlocked]=useState(false),[muted,setMuted]=useState(true),[cue,setCue]=useState("");
  const length=clip.durationSec;
  useEffect(()=>{
    active.current=true;
    const v=video.current;
    const track=v?.textTracks[0];
    const onCue=()=>setCue(track?.activeCues?Array.from(track.activeCues,c=>(c as VTTCue).text).join("\n"):"");
    if(track){track.mode="hidden";track.addEventListener("cuechange",onCue)}
    const onHidden=()=>{if(document.visibilityState!=="visible")v?.pause()};
    document.addEventListener("visibilitychange",onHidden);
    return ()=>{active.current=false;track?.removeEventListener("cuechange",onCue);document.removeEventListener("visibilitychange",onHidden);v?.pause()};
  },[]);
  async function play(v:HTMLVideoElement) {
    try {setBlocked(false);await v.play();if(!active.current || document.visibilityState!=="visible")v.pause()}
    catch {if(active.current)setBlocked(true)}
  }
  function loaded(v:HTMLVideoElement) {
    // Do not autoplay portrait or materially off-ratio assets even if metadata was approved.
    const ratio=v.videoWidth/v.videoHeight;
    if(!Number.isFinite(ratio)||Math.abs(ratio-16/9)>.055){v.pause();setFailed(true);return}
    setReady(true);
    if(v.textTracks[0])v.textTracks[0].mode="hidden";
    const saveData=(navigator as Navigator&{connection?:{saveData?:boolean}}).connection?.saveData===true;
    if(attempted.current)return;
    attempted.current=true;
    // A single muted inline startup attempt; manual play remains available and never resets a user's pause.
    if(clip.autoplay===false||saveData||matchMedia("(prefers-reduced-motion: reduce)").matches||document.visibilityState!=="visible")return;
    v.muted=true;void play(v);
  }
  async function toggle(){
    const v=video.current;if(!v||!ready||failed)return;
    if(!v.paused){v.pause();return}
    await play(v);
  }
  function toggleSound(){
    const v=video.current;if(!v||!ready||failed)return;
    v.muted=!v.muted;setMuted(v.muted);
  }
  function seek(value:number){
    const v=video.current;if(!v||!ready||failed)return;
    v.currentTime=value;setTime(value);
  }
  return (
    <section className="hp-hero" aria-labelledby="hp-hero-title" data-failed={failed || undefined}>
      <div className="hp-frame">
        {!failed&&<video ref={video} src={clip.src} poster={clip.poster} muted={muted} playsInline preload="metadata"
          onLoadedMetadata={e=>loaded(e.currentTarget)} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
          onEnded={()=>setPlaying(false)} onVolumeChange={e=>setMuted(e.currentTarget.muted)} onTimeUpdate={e=>setTime(e.currentTarget.currentTime)}
          onError={()=>{video.current?.pause();setCue("");setFailed(true)}} onClick={toggle}>
          {clip.captionsSrc&&<track kind="captions" src={clip.captionsSrc} srcLang="en" label="English" default/>}
        </video>}
        <span className="hp-tag"><Star size={11} aria-hidden="true"/> {clip.show} · Featured by VQ</span>
        {(!ready||failed)&&<div className="hp-media-status" role="status">{failed?"Clip unavailable":"Loading clip…"}</div>}
        {cue&&ready&&!failed&&<p className="hp-cue">{cue}</p>}
        {ready&&!failed&&<>
          { !playing && <button type="button" className="hp-play" aria-label="Start clip" onClick={toggle}>
            <Play size={24} aria-hidden="true"/>
          </button> }
          <div className="hp-ctls">
            <button type="button" className="hp-ctl" aria-label={playing?"Pause clip":"Play clip"} onClick={toggle}>
              {playing?<Pause size={16} aria-hidden="true"/>:<Play size={16} aria-hidden="true"/>}
            </button>
            <button type="button" className="hp-ctl" aria-label={muted?"Unmute clip":"Mute clip"} aria-pressed={!muted} onClick={toggleSound}>
              {muted?<VolumeX size={16} aria-hidden="true"/>:<Volume2 size={16} aria-hidden="true"/>}
            </button>
          </div>
          <div className="hp-scrub">
            <div className="hp-scrub-row"><span className="hp-time">{clock(time)} / {clock(length)}</span></div>
            <input type="range" min={0} max={length} step={0.1} value={Math.min(time,length)}
              aria-label="Clip position" aria-valuetext={`${clock(time)} of ${clock(length)}`}
              style={{["--hp-pos" as string]:`${Math.min(time,length)/length*100}%`}} onChange={e=>seek(Number(e.target.value))}/>
          </div>
        </>}
        {blocked&&!failed&&<p className="hp-note" role="status">Browser blocked playback. Tap play.</p>}
      </div>
      <div className="hp-meta">
        <h2 id="hp-hero-title">{clip.title}</h2>
        <div className="hp-meta-row">
          <small>{clip.creatorName} · {clip.episodeLabel?`${clip.episodeLabel} · `:""}{clock(length)} clip</small>
          <a className="hp-full" href={clip.episodeHref}>Watch Full Episode <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </section>
  );
}

