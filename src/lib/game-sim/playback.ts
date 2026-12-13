import type { SimRun } from "./contract";

/**
 * Pure playback state for the simulator renderer and the historical replay. The component drives
 * it from requestAnimationFrame, and the tests drive it directly, so playback, scrubbing and the
 * final score can be checked without a browser.
 */
export const PLAY_MS = 1400;
/** The ball travels for the first part of each play, then holds briefly on the spot. */
export const HOLD = 1.35;
export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

export type Playback = {
  /** The play on screen. */
  index: number;
  /** 0 → 1 while the ball travels; past 1 it holds on the spot until HOLD. */
  progress: number;
  playing: boolean;
};

export const START: Playback = { index: 0, progress: 0, playing: false };

/**
 * The most time one animation frame may advance playback. A backgrounded tab or a stalled browser
 * hands the next frame seconds or minutes at once; spent in full, that ran the replay straight to
 * the final score (audit, Dec 12: Spurs–Celtics stepped to play 2, then showed Boston 94–84).
 */
export const MAX_FRAME_MS = 100;
export const frameMs = (dt: number) => Math.min(Math.max(dt, 0), MAX_FRAME_MS);

/** Advances playback by dt milliseconds. It stops on the last play with that play finished. */
export function step(
  s: Playback,
  dt: number,
  speed: Speed,
  count: number,
): Playback {
  if (!s.playing || count === 0) return s;
  let { index, progress } = s;
  progress += dt / (PLAY_MS / speed);
  while (progress >= HOLD) {
    if (index >= count - 1) return { index, progress: 1, playing: false };
    index += 1;
    progress -= HOLD;
  }
  return { index, progress, playing: true };
}

/** Jumps to a play (scrubber, previous/next, quarter, play list), shown finished and paused. */
export function seek(i: number, count: number): Playback {
  return {
    index: Math.max(0, Math.min(count - 1, Math.round(i) || 0)),
    progress: 1,
    playing: false,
  };
}

/** Play/pause. From a finished play it starts the next one; from the end it restarts the game. */
export function toggle(s: Playback, count: number): Playback {
  if (s.playing)
    return { ...s, progress: Math.min(1, s.progress), playing: false };
  if (s.progress >= 1) {
    if (s.index >= count - 1) return { index: 0, progress: 0, playing: true };
    return { index: s.index + 1, progress: 0, playing: true };
  }
  return { ...s, playing: true };
}

/** What the scoreboard shows for a playback position. */
export function board(run: SimRun, s: Playback) {
  const event = run.events[s.index];
  const done = s.progress >= 1;
  const final =
    done && s.index === run.events.length - 1 && run.status === "complete";
  return {
    event,
    done,
    final,
    score: done ? event.score_after : event.score_before,
    clock: done ? event.clock_after_s : event.clock_before_s,
    period: event.period,
    possession: event.possession,
  };
}

/** The game's final score: the last play's score after it. */
export function finalScore(run: SimRun) {
  const last = run.events[run.events.length - 1];
  return last ? last.score_after : null;
}
