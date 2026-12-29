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
type CountResult={data:unknown;error?:{code?:string;message?:string}|null};
export type NotificationReadMode="unavailable"|"legacy"|"v1";
export type NotificationRead={mode:NotificationReadMode;counts:DrawerCounts|null};
/** Only a missing function permits a legacy read. Permission, malformed data and outages fail closed. */
export function unavailableDrawerRpc(error:CountResult["error"]){
 return error?.code==="PGRST202" || (error?.code==="42883" && /^function (?:public\.)?notification_drawer_counts_v1\(\) does not exist$/i.test(error.message?.trim()??""));
}
export async function readNotificationCounts(
 rpc:(name:"notification_drawer_counts_v1"|"notification_counts")=>PromiseLike<CountResult>,
 allowV1:boolean,
):Promise<NotificationRead>{
 try{
  if(allowV1){
   const v=await rpc("notification_drawer_counts_v1");
   if(!v.error){const counts=drawerCounts(v.data);return counts?{mode:"v1",counts}:{mode:"unavailable",counts:null}}
   if(!unavailableDrawerRpc(v.error))return {mode:"unavailable",counts:null};
  }
  const r=await rpc("notification_counts");
  const counts=r.error?null:drawerCounts(r.data);
  return counts?{mode:"legacy",counts}:{mode:"unavailable",counts:null};
 }catch{return {mode:"unavailable",counts:null}}
}
function validatedRows(items:unknown,uid:string):items is NotificationRow[]{
 return Array.isArray(items)&&items.length<=40&&new Set(items.map(n=>n?.id)).size===items.length&&items.every(n=>
  n&&typeof n.id==="string"&&uuid.test(n.id)&&n.recipient_id===uid&&isDate(n.updated_at)&&isDate(n.created_at)&&
  (n.read_at===null||isDate(n.read_at))&&typeof n.actor_name==="string"&&typeof n.message==="string"&&
  typeof n.type==="string"&&typeof n.deep_link==="string"&&Array.isArray(n.actor_names)&&
  n.actor_names.every((a:unknown)=>typeof a==="string")&&count(n.event_count)&&n.event_count>0);
}
/** A legacy page is a read only; it is NOT a versioned clear-all snapshot. */
export function legacyNotificationPage(value:unknown,uid:string){
 const v=value as {items:unknown;snapshot_at:unknown}|null;
 if(!v||!isDate(v.snapshot_at)||!validatedRows(v.items,uid))return null;
 return {items:v.items,snapshot_at:v.snapshot_at};
}
export function drawerPage(value:unknown,uid:string,expectedSnapshot?:string):DrawerPage|null {
 const v=value as DrawerPage|null;
 if(!v||typeof v.snapshot!=="string"||!uuid.test(v.snapshot)||!isDate(v.snapshot_at)||
  (expectedSnapshot&&v.snapshot!==expectedSnapshot)||!validatedRows(v.items,uid))return null;
 const counts=drawerCounts(v.counts);
 if(!counts)return null;
 return {...v,counts};
}
/** Never route an activity item to another member's retired public profile. */
export function drawerDestination(value:string):string { return notificationLink(value); }
export function dismissalReceipt(value:unknown, single:boolean):{dismissed:number;counts:DrawerCounts}|null {
 const v=value as {dismissed:unknown;counts:unknown}|null;
 if(!v||!count(v.dismissed)||(single&&v.dismissed>1))return null;
 const counts=drawerCounts(v.counts);
 return counts?{dismissed:v.dismissed,counts}:null;
}
export function relativeActivityTime(iso:string,now=Date.now()):string{
 const at=Date.parse(iso);if(!Number.isFinite(at))return "";
 const minutes=Math.floor(Math.max(0,now-at)/60000);
 return minutes<1?"now":minutes<60?`${minutes}m`:minutes<1440?`${Math.floor(minutes/60)}h`:`${Math.floor(minutes/1440)}d`;
}
/** Preserve a newly received version of a grouped notification ID. */
export function removeExactVersion(rows:NotificationRow[],id:string,version:string,eventCount:number){
 return rows.filter(n=>n.id!==id||n.updated_at!==version||n.event_count!==eventCount);
}

