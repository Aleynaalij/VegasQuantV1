"use client";
import { useEffect, useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { zoneBroadcastLinks } from "@/lib/zone-live-broadcast";
import { channelLink, etWhen, isoUtc, watchLink, type LiveDisplay, type LiveOccurrence, type LiveShow } from "./view-model";

/**
 * The official YouTube player in a box that keeps its 16:9 shape in every state, so nothing on
 * the page jumps when it loads. The player loads only on a deliberate tap and YouTube's own Play
 * starts it: no autoplay, overlays or branding over it. Every state that cannot play links out to
 * the creator's video or channel.
 */
export default function LivePlayer({ show, occurrence, display }: { show: LiveShow; occurrence: LiveOccurrence; display: LiveDisplay }) {
  const [loaded, setLoaded] = useState(false);
  // A new occurrence or a state change unloads the player; it never remounts on its own.
  useEffect(() => setLoaded(false), [occurrence.id, display]);
  const links = display === "live" && occurrence.videoId ? zoneBroadcastLinks(occurrence.videoId) : null;
  const watch = watchLink(occurrence.videoId);
  const channel = channelLink(show.creator.channelUrl);
  const out = watch ?? channel;

  let message: React.ReactNode = null;
  if (display === "scheduled" || display === "starting") {
    message = (
      <>
        <b>{display === "starting" ? "Starting soon" : "Scheduled"}</b>
        <span>
          <time dateTime={isoUtc(occurrence.startsAt)}>{etWhen(occurrence.startsAt)}</time>
        </span>
      </>
    );
  } else if (display === "ended") {
    message = <><b>This show has ended</b><span>{out ? "Catch the replay on YouTube if the creator posted one." : "Check back for the next one."}</span></>;
  } else if (display === "canceled") {
    message = <><b>This show was canceled</b><span>The guide shows the next one when it is scheduled.</span></>;
  } else if (display === "unavailable") {
    message = <><b>The stream can&apos;t be shown here</b><span>{out ? "Watch it on YouTube instead." : "Try again later."}</span></>;
  } else if (display === "unknown") {
    message = <><b>Status unknown</b><span>We can&apos;t confirm this stream right now. {out ? "YouTube has the latest." : ""}</span></>;
  }

  return (
    <div className="vql-player">
      <div className="vql-frame">
        {links && loaded ? (
          <iframe
            title={`${show.title} on YouTube`}
            src={links.embed}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : links ? (
          <button type="button" className="vql-load" onClick={() => setLoaded(true)}>
            <Play size={20} aria-hidden="true" />
            Load YouTube player
          </button>
        ) : (
          <div className="vql-frame-msg" role="status">{message}</div>
        )}
      </div>
      {links && loaded ? <p className="vql-note">Press Play in the YouTube player. YouTube controls playback and ads.</p> : null}
      {out ? (
        <a className="vql-out" href={out} target="_blank" rel="noopener noreferrer">
          {watch ? "Watch on YouTube" : `${show.creator.name} on YouTube`}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}
