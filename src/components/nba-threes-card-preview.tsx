"use client";

import { useEffect, useState } from "react";
import "./nba-threes-card-preview.css";

/** A failed PNG must never turn the complete research into broken-image alt text. */
export function NbaThreesCardPreview({
  day,
  body,
  image,
}: {
  day: string;
  body: string;
  /** Another card image (e.g. the Sunday NFL cards); defaults to the day's 3-point volume card. */
  image?: { src: string; alt: string; download: string };
}) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [retryToken, setRetryToken] = useState("");
  // Version the artwork separately from the stable daily post and card ID.
  const base = image?.src || `/api/nba/threes-card/${day}?v=2`;
  const src = retryToken
    ? `${base}${base.includes("?") ? "&" : "?"}retry=${retryToken}`
    : base;

  function retry() {
    setLoaded(false);
    setFailed(false);
    setAttempt((n) => n + 1);
    setRetryToken(`${Date.now()}-${attempt + 1}`);
  }

  useEffect(() => {
    if (!failed || attempt !== 0) return;
    const timer = window.setTimeout(() => {
      setFailed(false);
      setAttempt(1);
      setRetryToken(`${Date.now()}-1`);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [failed, attempt]);

  return (
    <>
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt={
            image?.alt ||
            `3-point volume for ${day}. Full research is available below.`
          }
          width={1080}
          height={1350}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setFailed(true);
          }}
        />
      )}
      {failed && (
        <div className="threes-card-unavailable" role="status">
          <strong>Card image unavailable</strong>
          <p>
            {attempt === 0
              ? "Retrying the image…"
              : "You can still read the original research below."}
          </p>
          {attempt > 0 && (
            <button
              type="button"
              onClick={retry}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              Retry image
            </button>
          )}
        </div>
      )}
      <figcaption className="threes-card-caption">
        <details open={failed}>
          <summary>Original research and sources</summary>
          <p>{body}</p>
        </details>
        {loaded && (
          <a
            href={src}
            download={
              image?.download || `vegas-quant-3-point-volume-${day}.png`
            }
          >
            Download card
          </a>
        )}
      </figcaption>
    </>
  );
}
