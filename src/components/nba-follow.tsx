"use client";
// Saved players: follow from the player page; alerts (ruled out, line moves) come through
// notifications while the follower is a member. Rows are the member's own (RLS).
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type Followed = { athlete_id: string; player: string };

/** His saved players: null while loading, [] when none (or signed out). */
export function useFollowed() {
  const [rows, setRows] = useState<Followed[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      supabase
        .from("nba_followed_players")
        .select("athlete_id,player")
        .order("player")
        .then((r) => live && setRows(r.error ? [] : (r.data as Followed[])));
    void load();
    window.addEventListener("vq-follow-change", load);
    return () => {
      live = false;
      window.removeEventListener("vq-follow-change", load);
    };
  }, []);
  return rows;
}

export function FollowButton({
  athlete,
  player,
}: {
  athlete: string;
  player: string;
}) {
  const rows = useFollowed();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const on = rows?.some((r) => r.athlete_id === athlete) ?? false;
  const toggle = async () => {
    setBusy(true);
    setError("");
    const r = on
      ? await supabase
          .from("nba_followed_players")
          .delete()
          .eq("athlete_id", athlete)
      : await supabase
          .from("nba_followed_players")
          .insert({ athlete_id: athlete, player });
    setBusy(false);
    if (r.error)
      setError(
        /limit/i.test(r.error.message)
          ? "You can save up to 50 players."
          : "Could not save. Try again.",
      );
    else window.dispatchEvent(new Event("vq-follow-change"));
  };
  return (
    <div className="pp-follow">
      <button
        type="button"
        aria-pressed={on}
        disabled={rows === null || busy}
        onClick={toggle}
      >
        {on ? "Saved ✓" : "Save player"}
      </button>
      <small>
        {error ||
          (on
            ? "Alerts when he's ruled out or his line moves a point."
            : "Get alerts when he's ruled out or his line moves.")}
      </small>
    </div>
  );
}
