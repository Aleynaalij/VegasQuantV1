"use client";
import { useEffect, useRef, useState } from "react";
import GamblyLink from "@/components/gambly-link";
import { MatchupBadges } from "./zone-daily";
import { type ResearchSpotlight } from "@/lib/zone-research-spotlight";
import { parseQualifiedLine,sameQualifiedLine,lineSelectionLabel,canTransferQualifiedLine,type QualifiedLine } from "@/lib/zone-line-of-day-contract";
import { supabase } from "@/lib/supabase";

const readPath="/api/zone/line-of-day";
const fmtRecorded=(v:string)=>new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(v))+" ET";
const fmtTime=(v:string)=>new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(v))+" ET";

type Scope={uid:string;generation:number;line:QualifiedLine|null;controller?:AbortController;active:boolean;pending:boolean};
export default function ResearchSpotlightCard({uid}:{spotlight:ResearchSpotlight|null;uid?:string|null}){
  const [line,setLine]=useState<{uid:string;line:QualifiedLine|null}|null>(null);
  const [settled,setSettled]=useState<string|null>(null);
  // Display-only: today's published pick from earlier in this session, shown until the first answer.
  const [cached,setCached]=useState<{uid:string;line:QualifiedLine}|null>(null);
  useEffect(()=>{
    if(!uid)return;
    try{const c=parseQualifiedLine(JSON.parse(sessionStorage.getItem("vq-lotd:"+uid)||"null"));if(c&&"kind" in c)setCached({uid,line:c})}catch{}
  },[uid]);
  const scope=useRef<Scope|null>(null);
  const read=useRef<(()=>Promise<QualifiedLine|null>)|null>(null);
  useEffect(()=>{
    if(!uid)return;
    const own:Scope={uid,generation:0,line:null,active:true,pending:false};
    scope.current=own;
    let nullExpiry:ReturnType<typeof setTimeout>|undefined,nullValidUntil=0;
    const live=(n:number)=>own.active&&scope.current===own&&own.generation===n;
    const cacheKey="vq-lotd:"+uid;
    const publish=(value:QualifiedLine|null,verifiedNull=false)=>{
      clearTimeout(nullExpiry);nullValidUntil=0;
      // Published picks are member-visible all day; keep the last one for an instant next render.
      try{if(value&&"kind" in value)sessionStorage.setItem(cacheKey,JSON.stringify(value));else if(verifiedNull)sessionStorage.removeItem(cacheKey)}catch{}
      own.line=value;setLine(value||verifiedNull?{uid,line:value}:null);
      if(verifiedNull){
        nullValidUntil=Date.now()+70000;
        nullExpiry=setTimeout(()=>{if(own.active&&scope.current===own){nullValidUntil=0;setLine(null)}},70000);
      }
    };
    const clear=()=>{own.generation++;own.controller?.abort();own.pending=false;publish(null)};
    const refresh=async()=>{
      const n=++own.generation;own.controller?.abort();own.pending=true;
      // Preserve an already verified no-line result through a routine same-session refresh.
      // Its deadline is anchored to the last success, never to a new pending request.
      if(nullValidUntil&&Date.now()>=nullValidUntil)publish(null);
      const controller=new AbortController();own.controller=controller;
      const timeout=setTimeout(()=>{if(live(n)){own.generation++;own.pending=false;controller.abort();publish(null);setSettled(uid)}},10000);
      let candidate:QualifiedLine|null=null,verifiedNull=false;
      try{
        const {data,error}=await supabase.auth.getSession();
        const token=data.session?.access_token;
        if(!live(n))return null;
        if(error||data.session?.user.id!==uid||!token){own.pending=false;publish(null);setSettled(uid);return null}
        const r=await fetch(readPath,{method:"GET",headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store",redirect:"error",signal:controller.signal});
        if(r.status===200){const body=await r.json();if(body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===1&&Object.hasOwn(body,"line")){candidate=parseQualifiedLine(body.line);verifiedNull=body.line===null}}
        if(!live(n))return null;
        const verified=await supabase.auth.getSession();
        if(!live(n))return null;
        if(verified.error||verified.data.session?.user.id!==uid||verified.data.session.access_token!==token){candidate=null;verifiedNull=false}
      }catch{candidate=null;verifiedNull=false}finally{clearTimeout(timeout)}
      if(!live(n))return null;
      own.pending=false;publish(candidate,verifiedNull);setSettled(uid);return candidate;
    };
    read.current=refresh;
    const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{clear();setTimeout(()=>{if(own.active)void refresh()},0)});
    const wake=()=>{if(document.visibilityState==="visible")void refresh();else clear()};
    void refresh();window.addEventListener("focus",wake);document.addEventListener("visibilitychange",wake);
    const timer=setInterval(wake,60000);
    return()=>{own.active=false;own.generation++;own.controller?.abort();clearTimeout(nullExpiry);own.line=null;subscription.unsubscribe();clearInterval(timer);window.removeEventListener("focus",wake);document.removeEventListener("visibilitychange",wake);if(scope.current===own){scope.current=null;read.current=null}};
  },[uid]);
  const candidate=line&&line.uid===uid?parseQualifiedLine(line.line):settled!==uid&&cached&&cached.uid===uid?parseQualifiedLine(cached.line):null;
  const canTransfer=!!candidate&&canTransferQualifiedLine(candidate);
  const published=candidate&&"kind" in candidate?candidate:null;
  const reviewed=candidate&&!("kind" in candidate)?candidate:null;
  const propQuoteExpiry=reviewed?.sport==="nba"?reviewed.quoteExpiresAt:null;
  const candidateKey=candidate?JSON.stringify(candidate):null;
  useEffect(()=>{
    if(!candidate)return;
    const expiry=setTimeout(()=>{
      const own=scope.current;
      if(own?.line&&sameQualifiedLine(own.line,candidate)){own.line=null;setLine(null)}
    },Math.max(1,Date.parse(candidate.expiresAt)-Date.now()+5));
    // Quote expiry disables transfer while the separately authorized editorial remains visible.
    let quoteTimer:ReturnType<typeof setTimeout>|undefined;
    if(propQuoteExpiry&&Date.parse(propQuoteExpiry)>Date.now())quoteTimer=setTimeout(()=>setLine(previous=>previous?{...previous}:previous),Math.max(1,Date.parse(propQuoteExpiry)-Date.now()+5));
    return()=>{clearTimeout(expiry);clearTimeout(quoteTimer)};
  },[candidateKey,uid]);
  const current=()=>{
    const own=scope.current;
    return !!candidate&&!!own?.active&&!own.pending&&own.uid===uid&&!!own.line&&canTransferQualifiedLine(own.line)&&sameQualifiedLine(candidate,own.line);
  };
  const recheck=async()=>{
    if(!current()||!read.current||!candidate)return false;
    const next=await read.current();
    return !!next&&sameQualifiedLine(candidate,next)&&current();
  };
  const GamblyDirect=<div className="ticket-destinations"><a className="btn zd-gambly-direct" href="https://gambly.com/" target="_blank" rel="noopener noreferrer" aria-label="Open Gambly (no prefill)" title="Opens Gambly without copying or prefilling this line">Open Gambly ↗</a></div>;
  const rendered=<section className="zd-card zd-bet zd-research-spotlight zd-line-of-day" aria-labelledby="zd-bet-title">
    <div className="zd-card-top"><h2 id="zd-bet-title">Line of the Day<span className="zq-tab-sub" aria-hidden="true"> // Quantum Pick</span></h2>{published&&<span className={published.gameState==="upcoming"?"zd-verified":"zd-chip"}>{published.gameState==="upcoming"?"Today’s pick":published.gameState==="live"?"Live":"Final"}</span>}{reviewed&&<span className={reviewed.sport==="nba"&&!canTransfer?"zd-chip":"zd-verified"}>{reviewed.sport==="nba"?(canTransfer?"Current quote":reviewed.quoteStatus==="review-required"?"Review required":"Recorded quote"):"Current line"}</span>}</div>
    {candidate?<>
      <div className="zq-lotd-match"><p className="zd-bet-matchup">{candidate.matchup}</p><MatchupBadges matchup={candidate.matchup} sport={candidate.sport}/></div>
      <p className="zd-bet-line"><b>{lineSelectionLabel(candidate)}</b><span className="zd-dot" aria-hidden="true">•</span><span className="zd-price">{candidate.americanPrice>0?"+":""}{candidate.americanPrice}</span><small>({candidate.book})</small></p>
      <div className="zd-bet-foot"><span className="zd-meta">{published?`Published ${fmtRecorded(published.quotedAt)}`:reviewed?.sport==="nba"?(canTransfer?`Seen ${fmtRecorded(candidate.quotedAt)}`:`Reviewed quote · as of ${fmtRecorded(candidate.quotedAt)}${reviewed.quoteStatus==="review-required"?" · Recheck quote":""}`):`Seen ${fmtTime(candidate.quotedAt)}`}</span>
        {canTransfer&&candidate.gamblyText?<GamblyLink key={JSON.stringify(candidate)} url="https://gambly.com/" selection={candidate.gamblyText} label="Open with Gambly ↗" showKalshi={false} portalDialog beforeOpen={recheck} allowTransfer={current}/>:published?(published.gameState==="upcoming"?GamblyDirect:null):reviewed?.sport==="nba"&&!reviewed.transferEligible&&reviewed.gamblyText===null?<div className="ticket-destinations"><a className="btn zd-gambly-direct" href="https://gambly.com/" target="_blank" rel="noopener noreferrer" aria-label="Open Gambly (no prefill)" title="Opens Gambly without copying or prefilling this line">Open Gambly ↗</a></div>:<div className="ticket-destinations"><button type="button" className="btn" disabled aria-label="Gambly unavailable for this line">Open with Gambly ↗</button></div>}
      </div>
      <p className="zd-bet-why">{candidate.reasoning}{reviewed?.sport==="nba"&&<small className="zd-meta"> · {reviewed.availabilityLabel}</small>}<small className="zq-tip"> · {fmtTime(candidate.startAt)} {candidate.sport==="nhl"?"puck drop":"tip-off"}</small></p>
    </>:!uid||settled===uid?<>
      <p className="zd-bet-matchup"><b>No line published yet today.</b></p>
      <p className="zd-bet-why">Check Daily Cards for today’s research.</p>
    </>:<>
      <p className="zd-bet-matchup zq-lotd-loading" aria-busy="true"><b>Loading today’s line…</b></p>
    </>}
  </section>;
  return rendered;
}
