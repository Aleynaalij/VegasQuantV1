"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { zoneBroadcastLinks } from "@/lib/zone-live-broadcast";
import { createLeaseRequester, type LeaseSource } from "./requests";
import { etWhen, isoUtc, leaseRemaining, type HeldLease, type LiveDisplay, type LiveDirectoryItem } from "./view-model";

const mono = () => performance.now();
const RENEW_BEFORE_MS = 5_000;
type Closed = null | "refused" | "stopped" | "expired";

/**
 * The official YouTube player, in a 16:9 box reserved in every state so nothing jumps. Viewing is
 * free with no account, but the iframe mounts only (1) after an explicit 21+ acknowledgment and a
 * tap, and (2) while a server-issued playback lease (VQL-001 v2, at most 15 s, renewed while open)
 * is held. A refused renewal closes it ("stopped"); a lapsed lease closes it at the exact moment
 * ("expired"); hiding the page closes it. A watch link is never permission to embed: with no lease
 * source the player is not offered at all. YouTube's own Play starts playback; no autoplay.
 */
export default function LivePlayer({ item, display, leaseSource }: { item: LiveDirectoryItem; display: LiveDisplay; leaseSource?: LeaseSource }) {
  const [adult, setAdult] = useState(false);
  const [held, setHeld] = useState<HeldLease | null>(null);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState<Closed>(null);
  const ageId = useId();
  const requester = useRef<ReturnType<typeof createLeaseRequester> | null>(null);
  if (leaseSource && !requester.current) requester.current = createLeaseRequester(leaseSource, mono);

  // Playable only where the contract lets a lease exist: a broadcast window or verified live.
  const playable = !!leaseSource && !!item.videoId && (item.status === "live" || item.status === "broadcast-window") && display !== "unavailable";
  const close = (why: Closed) => { requester.current?.cancel(); setHeld(null); setBusy(false); setClosed(why); };

  // A different occurrence, or the item no longer playable: close and ask again.
  useEffect(() => { requester.current?.cancel(); setHeld(null); setBusy(false); setClosed(null); setAdult(false); }, [item.occurrenceId, item.sourceRevision]);
  useEffect(() => { if (!playable && held) close(null); }, [playable]); // eslint-disable-line react-hooks/exhaustive-deps

  // While open: close at the lease's exact end, renew shortly before it.
  useEffect(() => {
    if (!held) return;
    const left = leaseRemaining(held, mono());
    if (left <= 0) { close("expired"); return; }
    const expire = setTimeout(() => close("expired"), left);
    const renew = setTimeout(async () => {
      const next = await requester.current!.request(item);
      if (next === "late") return;
      if (next) setHeld(next); else close("stopped");
    }, Math.max(0, left - RENEW_BEFORE_MS));
    return () => { clearTimeout(expire); clearTimeout(renew); };
  }, [held]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hidden page: drop the player and its lease; a new tap is needed on return.
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === "hidden") close(null); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    if (!adult || busy || !requester.current) return;
    setBusy(true); setClosed(null);
    const got = await requester.current.request(item);
    if (got === "late") return;
    setBusy(false);
    if (got) setHeld(got); else setClosed("refused");
  }

  const links = held ? zoneBroadcastLinks(held.lease.videoId) : null;
  const out = item.watchUrl ?? item.creatorChannelUrl;
  let message: React.ReactNode;
  if (closed === "stopped") message = <><b>This stream was stopped</b><span>{out ? "Check YouTube for the latest." : "Check back for the next show."}</span></>;
  else if (closed === "expired") message = <><b>The player closed</b><span>We couldn&apos;t confirm the stream is still on. {out ? "YouTube has the latest." : ""}</span></>;
  else if (closed === "refused") message = <><b>The player can&apos;t start right now</b><span>{out ? "Watch it on YouTube instead." : "Try again later."}</span></>;
  else if (display === "scheduled") message = <><b>Scheduled</b><span><time dateTime={isoUtc(item.startsAtMs)}>{etWhen(item.startsAtMs)}</time></span></>;
  else if (display === "unavailable") message = <><b>The stream can&apos;t be shown here</b><span>{out ? "Check YouTube for the latest." : "Try again later."}</span></>;
  else if (!leaseSource) message = <><b>{display === "live" ? "Live on YouTube" : "Status unknown"}</b><span>{out ? "Watch on the creator's YouTube channel." : "Check back soon."}</span></>;
  else message = <><b>Status unknown</b><span>We can&apos;t confirm this stream right now. {out ? "YouTube has the latest." : ""}</span></>;

  return (
    <div className="vql-player">
      <div className="vql-frame">
        {links ? (
          <iframe
            title={`${item.showTitle} on YouTube`}
            src={links.embed}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : playable && !closed ? (
          <div className="vql-age" role="group" aria-labelledby={`${ageId}-t`}>
            <b id={`${ageId}-t`}>Vegas Quant Live is for adults 21+</b>
            <label>
              <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
              I confirm I am 21 or older.
            </label>
            <button type="button" className="vql-load" disabled={!adult || busy} onClick={() => void load()}>
              <Play size={20} aria-hidden="true" />
              {busy ? "Starting…" : "Load YouTube player"}
            </button>
          </div>
        ) : (
          <div className="vql-frame-msg" role="status">
            {message}
            {closed && playable ? (
              <button type="button" className="vql-retry" onClick={() => setClosed(null)}>Try the player again</button>
            ) : null}
          </div>
        )}
      </div>
      {links ? <p className="vql-note">Press Play in the YouTube player. YouTube controls playback and ads.</p> : null}
      {out ? (
        <a className="vql-out" href={out} target="_blank" rel="noopener noreferrer">
          {item.watchUrl ? "Watch on YouTube" : `${item.creatorName} on YouTube`}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}
