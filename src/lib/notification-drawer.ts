import { notificationLink, type NotificationRow } from "./notifications";
export type DrawerCounts={unread:number;unviewed:number;messages:number};
export type DrawerPage={items:NotificationRow[];snapshot:string;snapshot_at:string;counts:DrawerCounts};
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isDate=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function drawerCounts(value:unknown):DrawerCounts|null{
 const v=value as DrawerCounts|null;
 return v&&count(v.unread)&&count(v.unviewed)&&count(v.messages)&&v.messages<=v.unread
 ? {unread:v.unread,unviewed:v.unviewed,messages:v.messages}:null;
}
export function drawerPage(value:unknown,uid:string,expectedSnapshot?:string):DrawerPage|null {
 const v=value as DrawerPage|null;
 if(!v||!uuid.test(v.snapshot)||!isDate(v.snapshot_at)||!Array.isArray(v.items)||v.items.length>40||
  (expectedSnapshot&&v.snapshot!==expectedSnapshot))return null;
 const counts=drawerCounts(v.counts);
 if(!counts||new Set(v.items.map(n=>n?.id)).size!==v.items.length||v.items.some(n=>
  !n||!uuid.test(n.id)||n.recipient_id!==uid||!isDate(n.updated_at)||!isDate(n.created_at)||
  (n.read_at!==null&&!isDate(n.read_at))||typeof n.actor_name!=="string"||typeof n.message!=="string"||
  typeof n.type!=="string"||typeof n.deep_link!=="string"||!Array.isArray(n.actor_names)||
  !n.actor_names.every(a=>typeof a==="string")||!count(n.event_count)))return null;
 return {...v,counts};
}
/** Never route an activity item to another member's retired public profile. */
export function drawerDestination(value:string):string {
 const safe=notificationLink(value);
 const u=new URL(safe,"https://vegasquant.app");
 if(u.pathname.startsWith("/community/"))return "/community";
 if(u.pathname==="/community"&&u.searchParams.get("view")==="following"){
  u.searchParams.delete("view");return u.pathname+u.search+u.hash;
 }
 return safe;
}
export function relativeActivityTime(iso:string,now=Date.now()):string{
 const at=Date.parse(iso);if(!Number.isFinite(at))return "";
 const minutes=Math.floor(Math.max(0,now-at)/60000);
 return minutes<1?"now":minutes<60?`${minutes}m`:minutes<1440?`${Math.floor(minutes/60)}h`:`${Math.floor(minutes/1440)}d`;
}
/** Preserve a newly received version of a grouped notification ID. */
export function removeExactVersion(rows:NotificationRow[],id:string,version:string){
 return rows.filter(n=>n.id!==id||n.updated_at!==version);
}
