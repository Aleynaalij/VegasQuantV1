"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useIsAdmin } from "@/lib/use-admin";
import { supabase } from "@/lib/supabase";
import { scheduledZoneWindow, zoneBroadcastLinks } from "@/lib/zone-live-broadcast";
import { Panel } from "../ui";

type Row = { revision:number; action:"schedule"|"stop"; actor_id:string; recorded_at:string; video_id:string|null; starts_at:string|null; ends_at:string|null; approved:boolean };
type Snapshot = { revision:number; current:Row|null; history:Row[] };
type Preview = { revision:number; videoId:string; start:string; end:string };
const et=(v:string|null)=>v ? new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date(v)) : "—";
function validRow(value:unknown):value is Row {
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const r=value as Partial<Row>;
  return Number.isSafeInteger(r.revision) && typeof r.revision==="number" && r.revision>0 &&
    typeof r.actor_id==="string" && typeof r.recorded_at==="string" && Number.isFinite(Date.parse(r.recorded_at)) &&
    ((r.action==="stop" && r.video_id===null && r.starts_at===null && r.ends_at===null && r.approved===false) ||
     (r.action==="schedule" && typeof r.video_id==="string" && !!zoneBroadcastLinks(r.video_id) && typeof r.starts_at==="string" && typeof r.ends_at==="string" &&
      Number.isFinite(Date.parse(r.starts_at)) && Number.isFinite(Date.parse(r.ends_at)) && r.approved===true));
}
function snapshot(value:unknown):Snapshot|null {
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const s=value as Partial<Snapshot>;
  if(typeof s.revision!=="number" || !Number.isSafeInteger(s.revision) || s.revision<0 ||
      !Array.isArray(s.history)||s.history.length>10||!s.history.every(validRow) ||
      (!(s.current===null && s.revision===0) && !(validRow(s.current)&&s.current.revision===s.revision)))return null;
  return s as Snapshot;
}
export default function ZoneLiveAdmin() {
  const admin=useIsAdmin();
  return <section className="admin-live-broadcast">
    <span className="eyebrow">ADMIN · PARTNER BROADCAST</span>
    <h1>Live broadcast control</h1>
    {admin===null?<p role="status">Checking admin access…</p>:!admin?<p>A verified MFA admin account is required. <a href="/admin">Return to admin</a></p>:<ZoneLiveControls />}
  </section>;
}
function ZoneLiveControls() {
  const [state,setState]=useState<Snapshot|null>(null),[error,setError]=useState(""),[status,setStatus]=useState("");
  const [busy,setBusy]=useState(false),[preview,setPreview]=useState<Preview|null>(null),[confirmed,setConfirmed]=useState(false);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;void refresh();return ()=>{alive.current=false;};},[]);
  async function refresh(keepNotice=false) {
    setBusy(true);setPreview(null);setConfirmed(false);if(!keepNotice)setError("");
    try{
      const r=await supabase.rpc("zone_live_broadcast_admin_read");
      const next=!r.error?snapshot(r.data):null;
      if(!alive.current)return;
      setState(next);
      if(!next)setError("Broadcast controls unavailable or access changed. Refresh after verifying admin access.");
    }catch{if(alive.current){setState(null);setError("Broadcast controls unavailable.");}}
    finally{if(alive.current)setBusy(false);}
  }
  function prepare(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();setError("");setStatus("");setConfirmed(false);setPreview(null);
    if(!state||busy)return;
    const f=new FormData(e.currentTarget), videoId=String(f.get("video_id")??""),start=String(f.get("starts_at")??""),end=String(f.get("ends_at")??"");
    if(!scheduledZoneWindow(videoId,start,end)){setError("Use the exact 11-character YouTube ID and valid UTC start/end (up to 24 hours ahead, no more than 12 hours long).");return;}
    setPreview({revision:state.revision,videoId,start,end});
  }
  async function change(action:"schedule"|"stop"){
    if(!state||busy)return;
    if(action==="schedule"&&(!preview||!confirmed))return;
    const proof=preview;
    setBusy(true);setError("");setStatus("");setPreview(null);setConfirmed(false);
    try{
      const r=action==="schedule"&&proof
        ? await supabase.rpc("zone_live_broadcast_schedule",{p_expected_revision:proof.revision,p_video_id:proof.videoId,p_starts_at:proof.start,p_ends_at:proof.end,p_approved:true})
        : await supabase.rpc("zone_live_broadcast_stop",{p_expected_revision:state.revision});
      if(r.error||!validRow(r.data))throw Error("Save failed");
      if(alive.current)setStatus(action==="stop"?"Stopped on the server. Open viewers close the player on their next visible refresh.":"Broadcast window published. YouTube determines stream and playback availability.");
    }catch{if(alive.current)setError("Not confirmed. The broadcast may have changed or access may have expired. Refresh and review the latest revision before taking another action.");}
    finally{if(alive.current){setBusy(false);void refresh(true);}}
  }
  const current=state?.current, occupied=current?.action==="schedule" && !!current.ends_at && Date.parse(current.ends_at)>Date.now();
  return <>
    <p>Only the verified Hazie Thoughts × High Codes broadcast. A schedule is not evidence the stream is live. Native YouTube Play preserves creator controls.</p>
    <button type="button" className="secondary" disabled={busy} onClick={()=>void refresh()}>Refresh broadcast</button>
    {busy?<p role="status">Checking broadcast…</p>:null}
    {error?<p role="alert">{error}</p>:null}{status?<p role="status">{status}</p>:null}
    {state?<Panel title="Current broadcast">
      <p>Revision {state.revision} · {occupied?"Approved window":current?.action==="stop"?"Stopped":"Disabled / expired"}</p>
      {current?.action==="schedule"?<p>{current.video_id} · {et(current.starts_at)} – {et(current.ends_at)}</p>:null}
      {occupied?<button type="button" className="secondary" disabled={busy} onClick={()=>void change("stop")}>Stop broadcast now</button>:null}
    </Panel>:null}
    {state&&!occupied?<Panel title="Review a broadcast">
      <form onSubmit={prepare} onChange={()=>{setPreview(null);setConfirmed(false);}}>
        <label className="field"><span>Exact YouTube video ID</span><input name="video_id" required minLength={11} maxLength={11} pattern={"[A-Za-z0-9_\\-]{11}"} /></label>
        <label className="field"><span>Starts at (UTC, YYYY-MM-DDTHH:mm:ssZ)</span><input name="starts_at" required placeholder="2027-01-01T01:15:00Z" /></label>
        <label className="field"><span>Ends at (UTC, YYYY-MM-DDTHH:mm:ssZ)</span><input name="ends_at" required placeholder="2027-01-01T03:15:00Z" /></label>
        <button type="submit" className="secondary" disabled={busy}>Review schedule</button>
      </form>
      {preview?<section aria-label="Broadcast approval">
        <p>Video <b>{preview.videoId}</b></p><p>{et(preview.start)} – {et(preview.end)}</p><p>{preview.start} – {preview.end} UTC</p>
        <a href={zoneBroadcastLinks(preview.videoId)!.watch} target="_blank" rel="noopener noreferrer">Verify exact video on YouTube ↗</a>
        <label className="field"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> I verified the Hazie Thoughts creator, exact video ID, embedding permission and start/end window, and approve publication.</label>
        <button type="button" className="primary" disabled={!confirmed||busy} onClick={()=>void change("schedule")}>Publish approved broadcast</button>
      </section>:null}
    </Panel>:null}
    {state?<Panel title="Recent audit history">
      {state.history.length?<ul>{state.history.map(row=><li key={row.revision}>#{row.revision} · {row.action} · {row.video_id??"Stopped"} · {et(row.recorded_at)} · Admin {row.actor_id}</li>)}</ul>:<p>No broadcast activity yet.</p>}
    </Panel>:null}
  </>;
}
