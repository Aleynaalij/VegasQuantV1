"use client";

import { useEffect, useState } from "react";
import { onUserChange } from "@/lib/auth-user";
import { viewerAuth } from "@/lib/viewer-auth";
import { supabase } from "@/lib/supabase";
import { fmtOdds, SAVED_LAYS_EVENT, type SlipSide } from "@/lib/lay-slip";

type Quote = {
  quote_id: string; game: string; market: string; player: string | null;
  line: number; over_price: number; under_price: number; observed_at: string; book: string;
};

export default function SoccerLayBoard() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [legs, setLegs] = useState<Record<string, SlipSide>>({});
  const [title, setTitle] = useState("Soccer lay");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let revision = 0;
    async function load() {
      const current = ++revision;
      setQuotes([]);
      setLegs({});
      setNote("");
      const { data } = await viewerAuth.getSession();
      if (current !== revision || !data.session) return;
      const result = await supabase.rpc("current_soccer_lay_quotes");
      if (current !== revision) return;
      if (result.error) setNote("Soccer quotes could not be loaded.");
      else setQuotes(result.data ?? []);
    }
    void load();
    const unsubscribe = onUserChange(() => void load());
    return () => { revision++; unsubscribe(); };
  }, []);

  const selected = Object.entries(legs);
  async function save() {
    if (busy || selected.length < 2 || selected.length > 12) return;
    setBusy(true);
    try {
      const result = await supabase.rpc("create_member_soccer_lay", {
        p_title: title,
        p_legs: selected.map(([quote_id, side]) => ({ quote_id, side })),
      });
      setNote(result.error?.message ?? "Saved to My saved lays.");
      if (!result.error) {
        setLegs({});
        window.dispatchEvent(new Event(SAVED_LAYS_EVENT));
      }
    } catch {
      setNote("Could not save the soccer lay.");
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label="Build a soccer lay">
    <h2>Build a soccer lay</h2>
    {quotes.length === 0 && <p>No current member soccer lines are available.</p>}
    {quotes.map(quote => <fieldset key={quote.quote_id}>
      <legend>{quote.game} · {quote.player || "Match"} · {quote.market.replaceAll("_", " ")} {quote.line}</legend>
      <small>{quote.book} · <time dateTime={quote.observed_at}>{quote.observed_at}</time></small>
      {(["over", "under"] as const).map(side => <button type="button" key={side}
        aria-pressed={legs[quote.quote_id] === side}
        disabled={busy || (!legs[quote.quote_id] && selected.length >= 12)}
        onClick={() => setLegs(current => {
          const next = { ...current };
          if (next[quote.quote_id] === side) delete next[quote.quote_id];
          else next[quote.quote_id] = side;
          return next;
        })}>
        {side === "over" ? "Over" : "Under"} {fmtOdds(side === "over" ? quote.over_price : quote.under_price)}
      </button>)}
    </fieldset>)}
    {quotes.length > 0 && <>
      <label>Lay name <input value={title} maxLength={80} onChange={event => setTitle(event.target.value)} /></label>
      <button type="button" disabled={busy || selected.length < 2 || !title.trim()} onClick={() => void save()}>
        {busy ? "Saving…" : `Save soccer lay (${selected.length})`}
      </button>
    </>}
    {note && <p role="status">{note}</p>}
  </section>;
}
