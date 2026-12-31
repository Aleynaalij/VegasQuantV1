"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { runtimeZoneLiveBroadcast, type ZoneLiveBroadcast } from "@/lib/zone-live-broadcast";

/** Poll only this public, bounded receipt. No media requests and no member data.
 * Stop is atomic on the writer; existing viewers lose the receipt at the next
 * visible read (10s cadence, 4s network deadline and 15s maximum local lease).
 * Empty, error, hidden/offline and expired responses never restore old data. */
export function useZoneLiveRuntime(enabled: boolean): ZoneLiveBroadcast | null {
  const [broadcast,setBroadcast]=useState<ZoneLiveBroadcast|null>(null);
  useEffect(()=>{
    let alive=true, seq=0, control:AbortController|undefined;
    let next:number|undefined, lease:number|undefined, deadline:number|undefined;
    const clear=()=>{window.clearTimeout(next);window.clearTimeout(lease);window.clearTimeout(deadline);control?.abort();};
    const hide=()=>{seq++;clear();setBroadcast(null);};
    async function read(){
      if(!alive || document.hidden) return;
      const key=++seq, c=(control=new AbortController());
      let current:ZoneLiveBroadcast|null=null;
      deadline=window.setTimeout(()=>{
        if(alive&&seq===key){c.abort();seq++;setBroadcast(null);window.clearTimeout(lease);next=window.setTimeout(read,30000);}
      },4000);
      try {
        const {data,error}=await supabase.rpc("zone_live_broadcast_read").abortSignal(c.signal);
        if(!alive||seq!==key||c.signal.aborted)return;
        if(!error)current=runtimeZoneLiveBroadcast(data);
      } catch { /* fail closed */ }
      finally {
        if(alive&&seq===key){
          window.clearTimeout(deadline);window.clearTimeout(lease);
          setBroadcast(current);
          if(current)lease=window.setTimeout(()=>{if(alive)setBroadcast(null);},15000);
          next=window.setTimeout(read,current?10000:30000);
        }
      }
    }
    const visibility=()=>{hide();if(!document.hidden)void read();};
    const offline=()=>hide();
    setBroadcast(null);
    if(enabled){
      void read();
      document.addEventListener("visibilitychange",visibility);
      window.addEventListener("offline",offline);window.addEventListener("online",visibility);
    }
    return ()=>{
      alive=false;seq++;clear();
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("offline",offline);window.removeEventListener("online",visibility);
    };
  },[enabled]);
  return enabled?broadcast:null;
}
