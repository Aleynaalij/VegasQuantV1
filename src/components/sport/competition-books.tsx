"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { boundPrices, type Binding } from "@/lib/competition-prices";
import type { Board } from "@/lib/soccer-competitions";
import type { BookQuote } from "@/lib/best-price";
import { PropFinder } from "./soccer-matchday";
import { useLaySlip, LaySlipDock } from "../lay-slip";
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const price = (q: BookQuote) =>
  (q.price > 0 ? "+" : "") + q.price + " · " + q.book;
export default function CompetitionBooks({ board }: { board: Board }) {
  const { league } = board;
  const [data, set] = useState<Binding[] | null>(null);
  const [error, fail] = useState(false);
  const slip = useLaySlip();
  useEffect(() => {
    let seq = 0,
      alive = true;
    async function load() {
      const token = ++seq;
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!alive || seq !== token || !session) return;
        const r = await supabase.rpc("competition_board", { l: league });
        if (r.error) throw Error();
        if (alive && seq === token) {
          set(Array.isArray(r.data) ? r.data : null);
          fail(false);
        }
      } catch {
        if (alive && seq === token) {
          set(null);
          fail(true);
        }
      }
    }
    const stop = onUserChange(() => {
      seq++;
      set(null);
      fail(false);
      void load();
    });
    const timer = setInterval(load, 60000);
    void load();
    return () => {
      alive = false;
      stop();
      clearInterval(timer);
    };
  }, [league]);
  if (error)
    return (
      <p role="status">Sportsbook prices unavailable. Retrying in a minute.</p>
    );
  if (!data) return null;
  const now = Date.now();
  const bound = board.games.flatMap(
    (g) => boundPrices(league, g, data, now) ?? [],
  );
  const priced = bound.filter((x) => x.match.result || x.match.total);
  const players = bound.filter((x) => x.hasProps);
  return (
    <>
      <p className="desk-fine">
        This week · Match prices for {priced.length} games · Player props for{" "}
        {players.length} games
      </p>
      {players.length > 0 && (
        <PropFinder
          matches={players.map((x) => x.match)}
          quotes={players.flatMap((x) => x.rows)}
          access
          propState="ready"
          now={now}
          slip={slip}
        />
      )}
      {priced.length > 0 && (
        <section className="sd-panel">
          <h2 className="sd-panel-title">90-minute prices · Best by outcome</h2>
          {priced.map(({ match: { game: g, result: r, total: t } }) => (
            <details key={g.id} className="epl-report">
              <summary>
                {g.home.abbreviation} v {g.away.abbreviation} · {r ? "1X2" : ""}{" "}
                {t ? "O/U " + t.line : ""}
              </summary>
              {r && (
                <>
                  <p>
                    {g.home.name} {price(r.home)}
                  </p>
                  <p>Draw {price(r.draw)}</p>
                  <p>
                    {g.away.name} {price(r.away)}
                  </p>
                  <small>
                    Oldest quote · {clock.format(Date.parse(r.observedAt))} ET
                  </small>
                </>
              )}
              {t && (
                <>
                  <p>
                    Over {t.line} {price(t.over)}
                  </p>
                  <p>
                    Under {t.line} {price(t.under)}
                  </p>
                  <small>
                    Oldest quote · {clock.format(Date.parse(t.observedAt))} ET
                  </small>
                </>
              )}
            </details>
          ))}
        </section>
      )}
      <LaySlipDock slip={slip} />
    </>
  );
}
