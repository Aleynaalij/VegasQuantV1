"use client";
import { useCallback,useEffect,useId,useLayoutEffect,useRef,useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { notificationText,type NotificationRow } from "@/lib/notifications";
import { dismissalReceipt,drawerPage,legacyNotificationPage,drawerDestination,relativeActivityTime,removeExactVersion,type DrawerCounts,type DrawerPage,type NotificationReadMode } from "@/lib/notification-drawer";
import "@/app/notification-drawer.css";

type Props={uid:string|null;mode:NotificationReadMode;revision:number;counts:DrawerCounts;refresh:()=>void;titleId?:string;onClose?:()=>void;onCount?:(unread:number|null,pending:boolean)=>void};

export function NotificationActivity(props:Props){
 // Keyed isolation prevents old-account rows/optimistic state from appearing after a switch.
 if(props.uid&&props.mode!=="v1")return <LegacyActivity key={props.uid+":"+props.mode} {...props}/>;
 return <Activity key={props.uid??"guest"} {...props}/>;
}
function LegacyActivity({uid,mode,revision,counts,titleId,onClose,refresh}:Props){
 const localTitleId=useId();
 const [rows,setRows]=useState<NotificationRow[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(false),[retry,setRetry]=useState(0),[more,setMore]=useState(false);
 useEffect(()=>{
  if(!uid||mode!=="legacy")return;
  let alive=true;setLoading(true);setError(false);setRows([]);setMore(false);
  void (async()=>{try{
   const r=await supabase.rpc("notification_inbox",{p_type:null,p_search:"",p_unread:false,p_before:null,p_id:null}).abortSignal(AbortSignal.timeout(20000));
   if(!alive)return;const parsed=r.error?null:legacyNotificationPage(r.data,uid);
   if(!parsed){setError(true);return}
   setRows(parsed.items);setMore(parsed.items.length===40);
  }catch{if(alive)setError(true)}finally{if(alive)setLoading(false)}})();
  return()=>{alive=false};
 },[uid,mode,revision,retry]);
 return <>
  <header className="vq-notify-head"><div><h2 id={titleId??localTitleId}>Notifications</h2>{mode==="legacy"&&!error&&<p>{counts.unread} unread</p>}</div>
   <button type="button" className="vq-notify-clear" disabled>Clear all</button>
   {onClose&&<button className="vq-notify-x" type="button" aria-label="Close notifications" onClick={onClose}><X size={20}/></button>}
  </header>
  <div className="vq-notify-scroll" aria-busy={loading}>
   {mode==="unavailable"?<p role="status" className="vq-notify-empty">Notification access is being checked or unavailable. <button type="button" onClick={refresh}>Retry</button></p>:<>
    <p className="vq-notify-empty">Activity is read-only until the updated notification service is available.</p>
    {error&&<p role="alert">Couldn’t load notifications. <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
    {loading&&<p role="status">Loading activity…</p>}
    {!loading&&!error&&!rows.length&&<p>No recent activity.</p>}
    <ul className="vq-notify-list" aria-label="Activity">{rows.map(row=><li key={row.id+":"+row.updated_at+":"+row.event_count}>
      <Link className="vq-notify-main" href={drawerDestination(row.deep_link)} onClick={onClose}>
       <span className="vq-notify-copy"><span>{notificationText(row)}</span><time dateTime={row.updated_at}>{relativeActivityTime(row.updated_at)}</time></span>
      </Link></li>)}</ul>
    {more&&<p>Showing the latest 40 activities.</p>}
   </>}
  </div>
  {onClose&&<footer className="vq-notify-footer"><Link href="/notifications#notification-preferences" onClick={onClose}>Notification settings</Link></footer>}
 </>;
}
function Activity({uid,revision,refresh,onClose,onCount,titleId}:Props){
 const localTitleId=useId();
 const router=useRouter();
 const [rows,setRows]=useState<NotificationRow[]>([]),[page,setPage]=useState<DrawerPage|null>(null),
 [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[actionError,setActionError]=useState(""),[more,setMore]=useState(false);
 const alive=useRef(false),generation=useRef(0),locked=useRef(false);
 const current=useRef({rows,page});current.current={rows,page};
 const callbacks=useRef({refresh,onClose,onCount});callbacks.current={refresh,onClose,onCount};
 const load=useCallback(async(append=false)=>{
  if(!uid||locked.current)return;
  const request=++generation.current;const old=current.current;
  const last=append?old.rows.at(-1):null;
  if(append&&(!old.page||!last))return;
  setLoading(true);setNotice("");
  try{
   const response=await supabase.rpc("notification_drawer_page_v1",{
    p_token:append?old.page?.snapshot:null,p_before:last?.updated_at??null,p_id:last?.id??null
   }).abortSignal(AbortSignal.timeout(20000));
   if(!alive.current||request!==generation.current)return;
   const parsed=drawerPage(response.data,uid,append?old.page?.snapshot:undefined);
   if(response.error||!parsed){
      const detail=response.error?.message??"";
      if(/refresh limit reached/i.test(detail))throw Error("Activity changed too often to refresh. Wait up to 10 minutes, then retry.");
      if(/history exceeds snapshot capacity/i.test(detail))throw Error("Activity history is too large to refresh safely.");
      if(/snapshot expired/i.test(detail))throw Error("Activity snapshot unavailable. Retry for a fresh list.");
      throw Error("Notification activity unavailable.");
    }
   setPage(parsed);setRows(append?[...new Map([...old.rows,...parsed.items].map(n=>[n.id,n])).values()]:parsed.items);
   setMore(parsed.items.length===40);
   callbacks.current.onCount?.(parsed.counts.unread,false);
  }catch(error){
   if(alive.current&&request===generation.current)setNotice(error instanceof Error&&["Activity snapshot unavailable. Retry for a fresh list.","Activity changed too often to refresh. Wait up to 10 minutes, then retry.","Activity history is too large to refresh safely."].includes(error.message)?error.message:"Couldn't load notifications. Try again.");
  }finally{
   if(alive.current&&request===generation.current)setLoading(false);
  }
 },[uid]);
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++}},[]);
 useEffect(()=>{void load()},[load,revision]);
 async function dismiss(row?:NotificationRow,navigate=false){
  if(!uid||locked.current||!page||notice||loading)return;
  const prior=rows,oldCounts=page.counts;
  locked.current=true;generation.current++;setBusy(true);setLoading(false);setNotice("");setActionError("");
  const optimistic=row?removeExactVersion(prior,row.id,row.updated_at,row.event_count):[];
  setRows(optimistic);
  // A single action uses the exact version; all uses the complete server snapshot (not just loaded rows).
  const nextUnread=row?Math.max(0,oldCounts.unread-(row.read_at?0:1)):0;
  setPage({...page,counts:{...oldCounts,unread:nextUnread}});
  callbacks.current.onCount?.(nextUnread,true);
  try{
   const r=await supabase.rpc("notification_drawer_dismiss_v1",{
    p_id:row?.id??null,p_version:row?.updated_at??null,p_event_count:row?.event_count??null,p_snapshot:row?null:page.snapshot,
   }).abortSignal(AbortSignal.timeout(20000));
   if(!alive.current)return;
   const receipt=dismissalReceipt(r.data,!!row);
   if(r.error||!receipt){if(/snapshot expired/i.test(r.error?.message??""))throw Error("Activity snapshot expired. Your list was restored; retry for a fresh list.");throw Error("Dismissal unavailable");}
   const authoritative=receipt.counts;
   setPage({...page,counts:authoritative});
   callbacks.current.onCount?.(authoritative.unread,false);
   callbacks.current.refresh();
   locked.current=false;setBusy(false);
   if(navigate&&row&&receipt.dismissed===1){
    const target=drawerDestination(row.deep_link);
    callbacks.current.onClose?.();
    if(target!=="/notifications")router.push(target);
    else void load();
    return;
   }
   await load();
   if(alive.current&&receipt.dismissed===0)setActionError("Activity changed. The latest list has been requested.");
  }catch(error){
   if(!alive.current)return;
   setRows(prior);setPage(page);setActionError(error instanceof Error&&error.message.startsWith("Activity snapshot expired.")?error.message:"Couldn't dismiss activity. Your list was restored locally; checking the latest status.");
   callbacks.current.onCount?.(oldCounts.unread,false);callbacks.current.refresh();
   if(error instanceof Error&&error.message.startsWith("Activity snapshot expired.")){locked.current=false;setBusy(false);await load();}
  }finally{
   if(alive.current){locked.current=false;setBusy(false)}
  }
 }
 // Touch-only optional swipe; X and row remain accessible keyboard/pointer controls.
 const touch=useRef<{key:string;x:number;y:number}|null>(null),swiped=useRef<string|null>(null);
 return <>
  <header className="vq-notify-head">
   <div><h2 id={titleId??localTitleId}>Notifications</h2>{uid&&page&&!notice&&<p aria-live="polite"><span className="vq-notify-count">{page.counts.unread}</span> unread</p>}</div>
   <button type="button" className="vq-notify-clear" disabled={!uid||!page||busy||loading||!!notice||(!rows.length&&!more)} onClick={()=>void dismiss()}>Clear all</button>
   {onClose&&<button className="vq-notify-x" type="button" aria-label="Close notifications" autoFocus disabled={busy} onClick={onClose}><X size={20}/></button>}
  </header>
  <div className="vq-notify-scroll" aria-busy={loading||busy}>
   {!uid?<p className="vq-notify-empty"><Link href="/membership" onClick={onClose}>Sign in</Link> to see your notifications.</p>:<>
    {(actionError||notice)&&<div role="alert" className="vq-notify-error">{actionError||notice} <button type="button" disabled={busy||loading} onClick={()=>{setActionError("");void load()}}>Retry</button></div>}
    {loading&&!rows.length&&!notice&&<p role="status" className="vq-notify-empty">Loading activity…</p>}
    {!loading&&!busy&&page&&!rows.length&&!notice&&<p className="vq-notify-empty">You're all caught up.</p>}
    <ul className="vq-notify-list" aria-label="Activity">{rows.map(row=><li key={row.id+":"+row.updated_at+":"+row.event_count} onTouchStart={e=>{
     const t=e.touches[0];touch.current=t?{key:row.id+":"+row.updated_at+":"+row.event_count,x:t.clientX,y:t.clientY}:null;
    }} onTouchCancel={()=>{touch.current=null}} onTouchEnd={e=>{
     const start=touch.current,t=e.changedTouches[0];touch.current=null;
     const key=row.id+":"+row.updated_at+":"+row.event_count;
     if(start?.key===key&&t&&Math.abs(t.clientX-start.x)>70&&Math.abs(t.clientY-start.y)<35){
      swiped.current=key;void dismiss(row);setTimeout(()=>{if(swiped.current===key)swiped.current=null},500);
     }
    }}>
      <button type="button" className="vq-notify-main" disabled={busy||loading||!!notice} onClick={()=>{if(swiped.current!==row.id+":"+row.updated_at+":"+row.event_count)void dismiss(row,true)}} aria-label={notificationText(row)+(!row.read_at?", unread":"")}>
       <span className="vq-notify-avatar" aria-hidden="true">{row.actor_avatar?<img src={row.actor_avatar} alt="" width={40} height={40}/>:row.actor_id?row.actor_name.slice(0,2).toUpperCase():<Bell size={17}/>}</span>
       <span className="vq-notify-copy"><span>{notificationText(row)}</span><time dateTime={row.updated_at}>{relativeActivityTime(row.updated_at)}</time></span>
       {!row.read_at&&<span className="vq-notify-dot" aria-hidden="true"/>}
      </button>
      <button type="button" disabled={busy||loading||!!notice} aria-label={"Dismiss "+notificationText(row)} className="vq-notify-x" onClick={()=>void dismiss(row)}><X size={17}/></button>
    </li>)}</ul>
    {more&&<button type="button" className="vq-notify-older" disabled={busy||loading||!!notice} onClick={()=>void load(true)}>Load older activity</button>}
   </>}
  </div>
  {onClose&&<footer className="vq-notify-footer"><Link href="/notifications#notification-preferences" onClick={onClose}>Notification settings</Link></footer>}
 </>;
}

export function NotificationDrawer({onClose,...props}:Props&{onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const titleId=useId();
 useEffect(()=>{
  const el=dialog.current;if(!el)return;
  const focus=document.activeElement instanceof HTMLElement?document.activeElement:null;
  el.showModal();
  return ()=>{if(el.open)el.close();if(focus?.isConnected)focus.focus()};
 },[]);
 return <dialog ref={dialog} data-vq-notification-drawer className="vq-notify-dialog" aria-labelledby={titleId}
   onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===dialog.current)onClose()}}>
  <div className="vq-notify-panel"><NotificationActivity {...props} titleId={titleId} onClose={onClose}/></div>
 </dialog>;
}

