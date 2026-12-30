"use client";
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { competitionPlayerChoices, playerForm, COMPETITION_SHORT } from "@/lib/epl-player-form";
import type { SportGame } from "@/lib/sport-contract";
import type { Competition } from "@/lib/soccer-competitions";
import { useCompetitionPlayerLogStatus } from "./epl-player-form";

/** Historical player appearances for the selected fixture only. No quote, prediction or slip required. */
export default function CompetitionPlayerResearch({ game, league }: { game: SportGame; league: Competition }) {
  const [open,setOpen] = useState(false);
  return <details className="sd-form-details epl-report sd-player-history" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>
      <span>Explore recorded player form</span>
      <ChevronDown className="sd-player-chevron" size={20} aria-hidden="true" />
    </summary>
    {open ? <OpenPlayerResearch game={game} league={league} /> : null}
  </details>;
}

function OpenPlayerResearch({game,league}: {game:SportGame;league:Competition}) {
  const [picked,setPicked] = useState("");
  const history = useCompetitionPlayerLogStatus(league, game, true);
  const log = history.state === "ready" ? history.rows : null;
  const options = useMemo(() => log ? competitionPlayerChoices(log,game) : [], [log,game]);
  const selected = options.find(p => p.key === picked);
  // Use the existing conservative appearance reader's exact ID, chronology and missing-row guards.
  // Only the factual rows are displayed. Never display a hit rate, model projection or line here.
  const form = selected && log ? playerForm(log,selected.club,selected.id,"goals",null,Date.parse(game.start_time),false) : null;
  const count = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : "—";
  return     <div>
      <p>Recorded appearances for these clubs, independent of sportsbook coverage. This is not a current roster or a prediction.</p>
      {history.state==="loading" ? <p role="status">Loading recorded appearances…</p> :
       history.state==="error" ? <p role="status">Player history unavailable. Reopen to retry.</p> :
       history.state==="locked" ? <p role="status">Membership required to read player history.</p> :
       history.state==="ready" && !options.length ? <p role="status">No verified named player appearances are available for these clubs.</p> :
       options.length ? <>
         <label>Player
           <select aria-label="Player" value={picked} onChange={e=>setPicked(e.target.value)}>
             <option value="">Choose a player</option>{options.map(p=><option value={p.key} key={p.key}>{p.name} · {p.team}</option>)}
           </select>
         </label>
         {selected ? form?.games.length ? <>
          <p><b>{selected.name}</b> · Last {Math.min(5,form.games.length)} recorded appearances</p>
          <div className="sd-player-table-wrap"><table className="sd-player-table">
            <thead><tr>{["Match","Min","G","A","SOT"].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead>
            <tbody>{form.games.slice(0,5).map(r=><tr key={r.event}>
              <td>{r.opponent}<small>{r.date.slice(0,10)} · {r.competition ? (COMPETITION_SHORT[r.competition] ?? "Competition unreported")+" · " : ""}{r.start===true?"Start":r.start===false?"Sub":"Role unreported"}</small></td>
              <td>{r.estimated && r.minutes!==null?"~":""}{count(r.minutes)}</td>
              <td>{count(r.goals)}</td><td>{count(r.assists)}</td><td>{count(r.shots)}</td>
            </tr>)}</tbody>
          </table></div>
          <small>ESPN · G = goals, A = assists, SOT = shots on target. — = unreported, 0 = recorded zero, ~ = estimated minutes.</small>
          {form.gap ? <p role="status">History stops at an unavailable match report; older games are not substituted.</p> : null}
         </> : <p role="status">No verified appearances for this player and club before this fixture.</p> : <p>Choose a player to see recorded results.</p>}
       </> : null}
    </div>;
}
