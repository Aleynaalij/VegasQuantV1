"use client";
// The competition matchday's forecast, form and head-to-head (Mike, Dec 19): the report for the
// match on screen, from the same members-only route as the fixture list's research panel.
import { useCallback, useEffect, useState } from "react";
import { onUserChange } from "./auth-user";
import { supabase } from "./supabase";
import type { CompetitionReport } from "./competition-research";
import { easternDay, type Competition } from "./soccer-competitions";
import type { SportGame } from "./sport-contract";
import type { SoccerMatchPage } from "./soccer-match";

import { competitionReportKey, exactCompetitionReport, exactCompetitionMatch, createCompetitionReportReadGate, refreshingCompetitionReportStatus } from "./competition-report-identity";

export type CompetitionDeskReport = CompetitionReport & { match?: SoccerMatchPage | null };
export type CompetitionReportState = "idle" | "loading" | "ready" | "locked" | "error";

export function useCompetitionReport(league: Competition) {
  const [shown, setShown] = useState<SportGame | null>(null);
  const [reports, setReports] = useState<CompetitionDeskReport[]>([]);
  const [status, setStatus] = useState<{ key: string; state: CompetitionReportState }>({ key: "", state: "idle" });
  const [match, setMatch] = useState<SoccerMatchPage | null>(null);
  // Same match, same kickoff: keep the state as is, so a re-render never starts a reload loop.
  const show = useCallback(
    (g: SportGame) =>
      setShown((p) =>
        p && competitionReportKey(league, p) === competitionReportKey(league, g) ? p : g,
      ),
    [league],
  );
  useEffect(() => {
    setReports([]);
    setMatch(null);
  }, [league]);
  const id = shown?.id,
    event = shown?.provider_id,
    start = shown?.start_time;
  useEffect(() => {
    if (!id || !event || !start || !/^\d+$/.test(event)) return;
    // A priced match carries its price binding's id; the report is keyed by league and event.
    const canonical = league + ":" + event;
    const gate = createCompetitionReportReadGate();
    let alive = true;
    const key = competitionReportKey(league, shown!);
    const setState = (state: CompetitionReportState) => setStatus({ key, state });
    async function load() {
      const { request: c, current } = gate.begin();
      setStatus((previous) => refreshingCompetitionReportStatus(previous, key));
      try {
        const token = (await supabase.auth.getSession()).data.session
          ?.access_token;
        if (!current()) return;
        if (!token) { setReports([]); setMatch(null); setState("locked"); return; }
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
        if (!current()) return;
        if (res.status === 401 || res.status === 403) { setReports([]); setMatch(null); setState("locked"); return; }
        if (!res.ok) throw Error("Report unavailable");
        const response = await res.json();
        const r: CompetitionReport | undefined = response?.report;
        if (!current()) return;
        if (!exactCompetitionReport(r, canonical, start!)) throw Error("Report identity mismatch");
        const m: SoccerMatchPage | null = response?.match ?? null;
        const exactMatch = exactCompetitionMatch(m, league, shown!) ? m : null;
        const report = { ...r, id: id!, match: exactMatch };
        setReports((all) => [...all.filter((x) => x.id !== id), report]);
        setMatch(exactMatch);
        setState("ready");
      } catch {
        if (current()) { setReports((all) => all.filter((x) => x.id !== id)); setMatch(null); setState("error"); }
      }
    }
    const stop = onUserChange(() => {
      gate.invalidate();
      setReports([]);
      setMatch(null);
      setState("loading");
      // Release the SDK auth notification lock before asking for the new session.
      setTimeout(() => { if (alive) void load(); }, 0);
    });
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      alive = false;
      stop();
      gate.stop();
      clearInterval(timer);
    };
  }, [league, id, event, start, shown?.home.provider_id, shown?.away.provider_id]);
  const activeKey = shown ? competitionReportKey(league, shown) : "";
  const state: CompetitionReportState = !activeKey ? "idle" : status.key === activeKey ? status.state : "loading";
  const visible = state === "ready" ? reports.filter((r) => r.id === id && Date.parse(r.start) === Date.parse(start!)) : [];
  return { reports: visible, show, state, access: state === "ready", match: state === "ready" ? match : null };
}
