"use client";
import { useEffect, useRef, useState } from "react";
import { createDirectoryRequester, type DirectoryLoad, type DirectoryState } from "./requests";

const mono = () => performance.now();

/** Monotonic now, ticking every `everyMs` (performance.now: unaffected by the device clock). */
export function useMonoNow(everyMs = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(mono());
    const t = setInterval(() => setNow(mono()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** The directory, re-read every `refreshMs` while visible; discarded when the page is hidden. */
export function useLiveDirectory(load: DirectoryLoad, refreshMs = 10_000): DirectoryState {
  const [state, setState] = useState<DirectoryState>({ kind: "loading" });
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let alive = true;
    const requester = createDirectoryRequester(() => loadRef.current(), mono, (s) => alive && setState(s));
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      void requester.refresh();
      clearInterval(timer);
      timer = setInterval(() => void requester.refresh(), refreshMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { clearInterval(timer); requester.discard(); }
      else start();
    };
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { alive = false; clearInterval(timer); requester.discard(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [refreshMs]);
  return state;
}
