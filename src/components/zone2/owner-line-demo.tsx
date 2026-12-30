"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Star, X } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Demo={matchup:string;line:string;price:string;book:string;reasoning:string;research:string};
function readDemo(body:unknown):Demo|null {
  if(!body || typeof body!=="object" || !("enabled" in body) || body.enabled!==true || !("demo" in body)) return null;
  const d=body.demo;
  if(!d||typeof d!=="object")return null;
  const fields=["matchup","line","price","book","reasoning","research"] as const;
  if(!fields.every(k=>k in d&&typeof (d as Record<string,unknown>)[k]==="string"&&String((d as Record<string,unknown>)[k]).length>0&&String((d as Record<string,unknown>)[k]).length<=250))return null;
  return d as Demo;
}

/** Mounted only after an explicit verified no-line response on a signed-in Zone. The payload is only on the
 * owner-gated server; neither query parameters nor browser identity/metadata authorize it. */
export default function OwnerLineDemo({uid,children}:{uid:string;children:ReactNode}) {
  const [result,setResult]=useState<{uid:string;demo:Demo}|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    let active=true, generation=0, controller:AbortController|undefined;
    let expiry:ReturnType<typeof setTimeout>|undefined,validUntil=0;
    const live=(n:number)=>active&&n===generation;
    const clear=()=>{generation++;controller?.abort();clearTimeout(expiry);validUntil=0;if(active)setResult(null)};
    const publish=(demo:Demo|null)=>{
      clearTimeout(expiry);validUntil=0;
      if(!demo){setResult(null);return}
      // An identical authorized receipt must not unmount or close the local simulation dialog.
      setResult(previous=>previous?.uid===uid&&JSON.stringify(previous.demo)===JSON.stringify(demo)?previous:{uid,demo});
      validUntil=Date.now()+72000;expiry=setTimeout(()=>{if(active){validUntil=0;setResult(null)}},72000);
    };
    const check=async()=>{
      if(validUntil&&Date.now()>=validUntil)clear();
      controller?.abort();const own=++generation;controller=new AbortController();
      const current=controller;
      const signal=current.signal;
      const deadline=setTimeout(()=>{if(live(own)){current.abort();clear()}},12000);
      try{
        const {data,error}=await supabase.auth.getSession();
        if(!live(own))return;
        if(error||data.session?.user.id!==uid||!data.session.access_token){publish(null);return}
        const token=data.session.access_token;
        const r=await fetch("/api/consumer/owner-line-demo",{
          method:"POST",headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store",redirect:"error",
          signal
        });
        const demo=r.status===200?readDemo(await r.json()):null;
        if(!live(own))return;
        const verified=await supabase.auth.getSession();
        if(!live(own))return;
        publish(verified.error||verified.data.session?.user.id!==uid||verified.data.session.access_token!==token?null:demo);
      }catch{if(live(own))publish(null)}finally{clearTimeout(deadline)}
    };
    // Invalidate any outstanding token response on auth events, even a same-user token refresh.
    const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{clear();setTimeout(()=>{if(active)void check()},0)});
    const refresh=()=>{if(document.visibilityState==="visible")void check();else clear()};
    void check();window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);
    const timer=setInterval(refresh,60000);
    return()=>{active=false;clear();subscription.unsubscribe();clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh)};
  },[uid]);
  const demo=result?.uid===uid?result.demo:null;
  if(!demo)return children;
  const close=()=>dialog.current?.close();
  return <section className="zd-card zd-bet zd-owner-line-demo" aria-labelledby="zd-bet-title">
    <div className="zd-card-top"><h2 id="zd-bet-title">Line of the Day</h2><span className="zd-verified zd-demo-badge"><Star size={11} aria-hidden="true"/>Demo Pick</span></div>
    <p className="zd-bet-matchup">{demo.matchup}</p>
    <p className="zd-bet-line"><b>{demo.line}</b><span className="zd-dot" aria-hidden="true">•</span><span className="zd-price">{demo.price}</span><small>({demo.book})</small></p>
    <div className="zd-bet-foot"><span className="zd-chip">Owner preview · fictional</span>
      <button ref={trigger} type="button" className="zd-gold-link" aria-haspopup="dialog" aria-label="Open with Gambly — simulated demo" onClick={()=>dialog.current?.showModal()}>Open with Gambly <ArrowRight size={14} aria-hidden="true"/></button>
    </div>
    <p className="zd-bet-why">{demo.reasoning}</p>
    <dialog ref={dialog} className="zd-sheet" aria-labelledby="zd-demo-handoff-title" onClose={()=>trigger.current?.focus()} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="zd-sheet-head"><h2 id="zd-demo-handoff-title">Simulated Gambly handoff</h2><button type="button" className="zd-close" aria-label="Close simulated handoff" onClick={close}><X size={18} aria-hidden="true"/></button></div>
      <div className="zd-sheet-body"><p><b>Simulation only.</b> Nothing is copied, transferred, sent or opened on Gambly.</p><p>{demo.research}</p><p><b>{demo.matchup}</b><br/>{demo.line} · {demo.price} ({demo.book})</p></div>
    </dialog>
  </section>;
}
