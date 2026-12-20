import { createClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { publishableKey, supabaseUrl } from "./supabase";
import { canonicalGameSlug, eventId, normalizedSlug } from "./game-hub-path";
import type { NewSport } from "./sport-contract";

// Resolve the public event identity once per route, outside card loops and refresh intervals.
// Only the authenticated browser RPC should read the entitlement-dependent matchup.
export async function matchupSlug(sport: NewSport, input: string) {
  const slug = normalizedSlug(input);
  if (!slug) notFound();
  const id = eventId(slug);
  const db = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false },
  });
  const query = db
    .from("sports_games")
    .select("slug,provider_id,payload_slug:payload->>slug")
    .eq("sport", sport);
  const { data, error } = await (
    id ? query.eq("provider_id", id) : query.eq("slug", slug)
  ).maybeSingle();
  if (error) throw new Error("Matchup lookup unavailable");
  const canonical = data && canonicalGameSlug(slug, data);
  if (!canonical) notFound();
  return canonical;
}
