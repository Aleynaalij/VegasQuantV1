"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect,useState } from "react";
import { useTonightSchedules } from "@/lib/use-tonight-schedules";
import { spotlightMatchup, type ResearchSpotlight } from "@/lib/zone-research-spotlight";
import type { Game } from "@/lib/domain";
import { supabase } from "@/lib/supabase";

const published = (iso: string) => new Intl.DateTimeFormat("en-US", {
  month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",
}).format(new Date(iso)) + " ET";
const EMPTY:Game[]=[];

/** A useful editorial entry point, not a pick generator. A current authorized publication
 * wins; otherwise the existing schedule readers provide a real matchup, never a made-up line. */
export default function ResearchSpotlightCard({ spotlight }: { spotlight: ResearchSpotlight | null }) {
  const entry = spotlight?.publication;
  const fallback=!!spotlight&&!entry?.today;
  const [nfl,setNfl]=useState<Game[]>(EMPTY);
  const [nflSeen,setNflSeen]=useState(0);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!fallback)return;
    let active=true,generation=0;
    const read=async()=>{ const n=++generation;try{
      const r=await supabase.rpc("desk_data");
      if(active&&n===generation){const games=r.error?null:(r.data as {games?:Game[]}|null)?.games;setNfl(Array.isArray(games)?games.filter(g=>g&&typeof g.id==="string"&&typeof g.slug==="string"&&typeof g.kickoff==="string"&&typeof g.away_team==="string"&&typeof g.home_team==="string"):EMPTY);setNflSeen(Array.isArray(games)?Date.now():0)}
    }catch{if(active&&n===generation){setNfl(EMPTY);setNflSeen(0)}}};
    void read();
    const tick=()=>{setNow(Date.now());if(document.visibilityState==="visible")void read()};
    const timer=setInterval(tick,5*60000);
    const clock=setInterval(()=>setNow(Date.now()),60000);
    document.addEventListener("visibilitychange",tick);
    return()=>{active=false;clearInterval(timer);clearInterval(clock);document.removeEventListener("visibilitychange",tick)};
  },[fallback]);
  const {rows,loads}=useTonightSchedules(nfl,false,fallback,false);
  const game=fallback?spotlightMatchup(rows.filter(g=>{
    if(g.sport==="nfl")return nflSeen>0&&now-nflSeen<=6*60000;
    const read=loads[g.sport];
    return read.state==="ok"&&!read.stale&&now-read.checkedAt<=6*60000;
  }),now):null;
  return (
    <section className="zd-card zd-bet zd-research-spotlight" aria-labelledby="zd-bet-title">
      <div className="zd-card-top">
        <h2 id="zd-bet-title">Research Spotlight</h2>
        <span className="zd-chip">{entry?.today?"Today’s research":game?"Today’s matchup":"Explore"}</span>
      </div>
      {entry?.today ? (
        <>
          <p className="zd-bet-matchup"><b>{entry.label}</b></p>
          <div className="zd-bet-foot">
            <p className="zd-meta">{published(entry.publishedAt)}</p>
            <Link className="zd-gold-link" href={entry.href} prefetch={false}>Open original research <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </>
      ) : game ? (
        <>
          <p className="zd-bet-matchup"><b>{game.away} vs {game.home}</b></p>
          <div className="zd-bet-foot">
            <p className="zd-meta">{game.label}</p>
            <Link className="zd-gold-link" href={game.href} prefetch={false}>Open matchup <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </>
      ) : (
        <>
          <p className="zd-bet-matchup"><b>Find today’s game research</b></p>
          <div className="zd-bet-foot">
            <Link className="zd-gold-link" href="/nba">NBA</Link>
            <Link className="zd-gold-link" href="/nfl">NFL</Link>
            <Link className="zd-gold-link" href="/nhl">NHL</Link>
          </div>
        </>
      )}
      {!entry?.today&&entry&&<Link className="zd-spotlight-archive" href={entry.href} prefetch={false}>Recent research: {entry.label} · {published(entry.publishedAt)}</Link>}
    </section>
  );
}
