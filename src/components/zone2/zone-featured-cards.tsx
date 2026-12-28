"use client";
import { useEffect, useState } from "react";
import { viewerAuth } from "@/lib/viewer-auth";
import { supabase } from "@/lib/supabase";
import { featuredView, type FeaturedKind, type FeaturedView } from "@/lib/zone-feature-contract";
import { BetOfDayCard, TriviaCard, ThisOrThatCard, type Trivia, type ThisOrThat } from "./zone-daily";

// Review-only wiring. The proposed RPCs and source/eligibility review must be
// separately authorized before enabling. No feature RPC is sent by default.
const enabledByReview = process.env.NEXT_PUBLIC_VQ_ZONE_FEATURES_ENABLED === "1";
type Active = Extract<FeaturedView, {id:string}>;
const active = (v:FeaturedView):v is Active => "id" in v;
function trivia(v:FeaturedView):Trivia|null {
  if (!active(v) || v.kind !== "trivia") return null;
  return {id:v.id,prompt:v.question,choices:v.options,closesAt:v.closesAt,
    answered:v.mine !== null && v.answer !== null && v.explanation && v.source
      ? {choice:v.mine,correct:v.answer,explanation:v.explanation,source:{label:v.source}} : null};
}
function poll(v:FeaturedView):ThisOrThat|null {
  if (!active(v) || v.kind !== "this-or-that") return null;
  return {id:v.id,prompt:v.question,closesAt:v.closesAt,status:v.state==="closed"?"closed":"open",
    options:[{id:"0",name:v.options[0]},{id:"1",name:v.options[1]}],
    mine:v.mine===null?null:String(v.mine),
    counts:v.mine!==null && v.counts ? {"0":v.counts[0],"1":v.counts[1]} : null};
}
export function ZoneFeaturedCards({uid,enabled}:{uid:string|null;enabled:boolean}) {
  const [records,setRecords]=useState<{uid:string;data:Record<FeaturedKind,unknown>}|null>(null);
  const [now,setNow]=useState(Date.now);
  const allow=enabledByReview && enabled && !!uid;
  useEffect(()=>{
    if(!allow || !uid) return;
    let live=true;
    const load=async()=>{
      const kinds=["trivia","this-or-that"] as const;
      const result=await Promise.all(kinds.map(p_kind=>supabase.rpc("read_zone_feature_v1",{p_kind})));
      if(live) setRecords({uid,data:{"trivia":result[0].error?null:result[0].data,"this-or-that":result[1].error?null:result[1].data}});
    };
    void load();
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>{live=false;window.clearInterval(timer);};
  },[allow,uid]);
  const record=allow && records?.uid===uid ? records.data : null;
  const t=trivia(featuredView(record?.trivia,now));
  const p=poll(featuredView(record?.["this-or-that"],now));
  const vote=async(kind:FeaturedKind,id:string,choice:number)=>{
    if(!allow || !uid || (await viewerAuth.getSession()).data.session?.user.id!==uid) throw Error("Session changed");
    const v=featuredView(record?.[kind],Date.now());
    if(!active(v)||v.id!==id||v.state!=="open"||!Number.isInteger(choice)||choice<0||choice>=v.options.length) throw Error("Vote unavailable");
    const r=await supabase.rpc("vote_zone_feature_v1",{p_id:id,p_option:choice});
    const next=featuredView(r.data,Date.now());
    if(r.error||!active(next)||next.id!==id||next.kind!==kind||next.mine!==choice||(await viewerAuth.getSession()).data.session?.user.id!==uid) throw Error("Vote not confirmed");
    setRecords(prev=>prev?.uid===uid ? {uid,data:{...prev.data,[kind]:r.data}} : prev);
    return next;
  };
  return <>
    <BetOfDayCard pick={null}/>
    <TriviaCard key={t?.id??"none"} trivia={t} onAnswer={allow?async(id,c)=>{const result=trivia(await vote("trivia",id,c));if(!result)throw Error("Answer unavailable");return result;}:undefined}/>
    <ThisOrThatCard key={p?.id??"none"} poll={p} now={now} onVote={allow?async(id,c)=>{if(c!=="0"&&c!=="1")throw Error("Invalid choice");const result=poll(await vote("this-or-that",id,Number(c)));if(!result)throw Error("Vote unavailable");return result;}:undefined}/>
  </>;
}
