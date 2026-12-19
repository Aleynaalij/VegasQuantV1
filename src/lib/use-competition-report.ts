"use client";
// The competition matchday's forecast, form and head-to-head (Mike, Dec 19): the report for the
// match on screen, from the same members-only route as the fixture list's research panel.
import { useCallback, useEffect, useState } from "react";
import { onUserChange } from "./auth-user";
import { supabase } from "./supabase";
import type { CompetitionReport } from "./competition-research";
import { easternDay, type Competition } from "./soccer-competitions";
import type { SportGame } from "./sport-contract";

export function useCompetitionReport(league: Competition) {
  const [shown, setShown] = useState<SportGame | null>(null);
  const [reports, setReports] = useState<CompetitionReport[]>([]);
  // Same match, same kickoff: keep the state as is, so a re-render never starts a reload loop.
  const show = useCallback(
    (g: SportGame) =>
      setShown((p) =>
        p?.id === g.id && p.start_time === g.start_time ? p : g,
      ),
    [],
  );
  useEffect(() => onUserChange(() => setReports([])), []);
  useEffect(() => {
    setReports([]);
  }, [league]);
  const id = shown?.id,
    event = shown?.provider_id,
    start = shown?.start_time;
  useEffect(() => {
    if (!id || !event || !start || !/^\d+$/.test(event)) return;
    // A priced match carries its price binding's id; the report is keyed by league and event.
    const canonical = league + ":" + event;
    let control: AbortController | undefined;
    async function load() {
      control?.abort();
      const c = (control = new AbortController());
      try {
        const token = (await supabase.auth.getSession()).data.session
          ?.access_token;
        if (c.signal.aborted || !token) return;
        const q = new URLSearchParams({
          league,
          event: event!,
          date: easternDay.format(Date.parse(start!)),
        });
        const res = await fetch("/api/soccer/competition?" + q, {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(18000)]),
          headers: { Authorization: "Bearer " + token },
        });
        if (!res.ok || c.signal.aborted) return;
        const r: CompetitionReport | undefined = (await res.json())?.report;
        if (c.signal.aborted || !r || r.id !== canonical || r.start !== start)
          return;
        const report = { ...r, id: id! };
        setReports((all) => [...all.filter((x) => x.id !== id), report]);
      } catch {
        // Keep the last report; the matchday falls back to the books' consensus without one.
      }
    }
    const stop = onUserChange(() => control?.abort());
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      stop();
      control?.abort();
      clearInterval(timer);
    };
  }, [league, id, event, start]);
  return { reports, show };
}
