"use client";
import { combinedViewer, useViewerIdentity } from "@/lib/viewer-auth";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NotificationDrawer } from "./notification-drawer";
import { dismissalReceipt, drawerDestination, readNotificationCounts, type NotificationReadMode } from "@/lib/notification-drawer";
import { Bell } from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  notificationText,
  type NotificationRow,
  type NotificationPreferences,
} from "@/lib/notifications";
type Counts = { unread: number; unviewed: number; messages: number };
const empty: Counts = { unread: 0, unviewed: 0, messages: 0 };
const Context = createContext({
  uid: null as string | null,
  counts: empty,
  revision: 0,
  mode: "unavailable" as NotificationReadMode,
  connected: false,
  failed: false,
  refresh: () => {},
  preferences: null as NotificationPreferences | null,
});
export const useNotifications = () => useContext(Context);
export function NotificationBell() {
  const { uid, counts, revision, mode, failed, connected, refresh } = useNotifications();
  const [open,setOpen]=useState(false);
  const overridePending=useRef(false);
  const [override,setOverride]=useState<{uid:string|null;unread:number;pending:boolean}|null>(null);
  const unread=mode==="v1"&&override?.uid===uid?override.unread:counts.unread;
  useEffect(()=>{overridePending.current=false;setOpen(false);setOverride(null)},[uid]);
  useEffect(()=>{overridePending.current=false;setOverride(null)},[mode]);
  useEffect(()=>{setOverride(current=>current?.pending?current:null)},[revision]);
  const close=()=>{if(overridePending.current)return;setOpen(false);refresh()};
  const label=!uid?"Notifications · sign in":combinedViewer&&!connected
    ? "Notifications · unavailable in isolated staging"
    : failed||mode==="unavailable"?"Notifications · reconnecting":`Notifications · ${unread} unread`;
  const icon=<><Bell size={21}/>{uid&&!failed&&mode!=="unavailable"&&unread>0&&<span className="notification-badge" aria-hidden="true">{unread>99?"99+":unread}</span>}</>;
  if(combinedViewer&&!uid)return <Link className="update-bell" href="/notifications" aria-label={label}>{icon}</Link>;
  return <>
    <button type="button" className="update-bell" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>{icon}</button>
    {open&&<NotificationDrawer uid={uid} mode={mode} counts={counts} revision={revision} refresh={refresh} onClose={close}
      onCount={(n,pending)=>{overridePending.current=pending;setOverride(n===null?null:{uid,unread:n,pending})}}/>}
  </>;
}
export default function NotificationProvider(props: { children: ReactNode }) {
  return combinedViewer ? (
    <CombinedNotificationProvider {...props} />
  ) : (
    <OrdinaryNotificationProvider {...props} />
  );
}
function CombinedNotificationProvider({ children }: { children: ReactNode }) {
  const viewer = useViewerIdentity();
  const uid =
    viewer.state === "ready" && viewer.capabilities.notifications
      ? (viewer.session?.user.id ?? null)
      : null;
  return (
    <CombinedNotificationSession key={uid ?? "unavailable"} uid={uid}>
      {children}
    </CombinedNotificationSession>
  );
}
function CombinedNotificationSession({
  children,
  uid,
}: {
  children: ReactNode;
  uid: string | null;
}) {
  const [state, setState] = useState({
    counts: empty,
    revision: 0,
    mode: "unavailable" as NotificationReadMode,
    connected: false,
    failed: true,
    preferences: null as NotificationPreferences | null,
  });
  const refreshRef = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true,
      generation = 0;
    const refresh = async () => {
      if (!uid) return;
      const request = ++generation;
      const [counts, preferences] = await Promise.all([
        readNotificationCounts(name=>supabase.rpc(name),false),
        supabase
          .from("notification_preferences")
          .select("*")
          .eq("user_id", uid)
          .maybeSingle(),
      ]);
      if (!active || request !== generation) return;
      const c = counts.counts;
      if (
        preferences.error ||
        !c ||
        [c.unread, c.unviewed, c.messages].some(
          (n) => !Number.isInteger(n) || n < 0,
        )
      ) {
        setState((s) => ({
          ...s,
          counts: empty,
          mode: "unavailable",
          connected: false,
          failed: true,
          preferences: null,
        }));
        return;
      }
      setState((s) => ({
        counts: c,
        mode: counts.mode,
        revision: s.revision + 1,
        connected: true,
        failed: false,
        preferences: preferences.data,
      }));
    };
    refreshRef.current = () => {
      void refresh();
    };
    void refresh();
    const timer = uid ? setInterval(refreshRef.current, 30000) : undefined;
    window.addEventListener("vq-notification-preferences", refreshRef.current);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(
        "vq-notification-preferences",
        refreshRef.current,
      );
      refreshRef.current = () => {};
    };
  }, [uid]);
  // Deliberately no realtime, pulse, push, email, sounds or outbound dispatch.
  return (
    <Context.Provider
      value={{ ...state, uid, refresh: () => refreshRef.current() }}
    >
      {children}
    </Context.Provider>
  );
}
function OrdinaryNotificationProvider({ children }: { children: ReactNode }) {
  const router=useRouter();
  const toastBusy=useRef(false);
  const toastUid=useRef<string|null>(null);
  const [toastError,setToastError]=useState(false);
  const [uid, setUid] = useState<string | null>(null),
    [counts, setCounts] = useState(empty),
    [revision, setRevision] = useState(0),
    [mode,setMode]=useState<NotificationReadMode>("unavailable"),
    [connected, setConnected] = useState(false),
    [failed, setFailed] = useState(false),
    [preferences, setPreferences] = useState<NotificationPreferences | null>(
      null,
    ),
    [toast, setToast] = useState<NotificationRow | null>(null);
  toastUid.current=uid;
  const countOwner = useRef<string | null>(null);
  const refreshRef = useRef<() => void>(() => {}),
    prefsRef = useRef(preferences),
    lastToast = useRef(0);
  useEffect(() => {
    prefsRef.current = preferences;
  }, [preferences]);
  useEffect(() => {
    let live = true, authEpoch=0;
    const apply = (id: string | null) => {
      if (live) { toastUid.current=id;setUid(id); }
    };
    const requestedAt=authEpoch;
    void supabase.auth.getSession().then((r)=>{if(authEpoch===requestedAt)apply(r.data.session?.user.id||null)});
    const auth=supabase.auth.onAuthStateChange((_,s)=>{authEpoch++;apply(s?.user.id||null)});
    return () => {
      live = false;
      auth.data.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    let live = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new Map<string, string>();
    const device = crypto.randomUUID();
    countOwner.current=null;
    setCounts(empty);
    setMode("unavailable");
    setToast(null);
    setPreferences(null);
    prefsRef.current = null;
    setConnected(false);
    setFailed(false);
    if (!uid) {
      refreshRef.current = () => {};
      return;
    }
    let countRequest = 0;
    async function refresh() {
      const request = ++countRequest;
      const r = await readNotificationCounts(name=>supabase.rpc(name),true);
      if (!live || request !== countRequest) return;
      const parsed=r.counts;
      setFailed(!parsed);
      setMode(r.mode);
      if (!parsed) {setCounts(empty);countOwner.current=null;}
      if (parsed) {
        countOwner.current = uid;
        setCounts(parsed);
        setRevision((v) => v + 1);
      }
    }
    async function pulse() {
      if (live)
        await supabase.rpc("notification_pulse", {
          p_device: device,
          p_visible: document.visibilityState === "visible",
        });
    }
    async function prefs() {
      const r = await supabase
        .from("notification_preferences")
        .select("*")
        .eq("user_id", uid)
        .maybeSingle();
      if (live && !r.error) setPreferences(r.data);
    }
    const focus = () => {
      if (document.visibilityState === "visible") {
        void refresh();
        void prefs();
        void supabase.rpc("notification_sync_updates").then(() => {
          if (live) void refresh();
        });
      }
      void pulse();
    };
    refreshRef.current = () => void refresh();
    void supabase.rpc("notification_sync_updates").then(() => {
      if (live) {
        void refresh();
        void prefs();
      }
    });
    void pulse();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const coalescedRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        if (live) void refresh();
      }, 150);
    };
    const channel = supabase
      .channel(`personal-notifications:${uid}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${uid}`,
        },
        (payload) => {
          if (!live) return;
          coalescedRefresh();
          const row = payload.new as NotificationRow;
          if (!row?.id || row.read_at || seen.get(row.id) === row.updated_at+":"+row.event_count)
            return;
          seen.set(row.id, row.updated_at+":"+row.event_count);
          if (seen.size > 200) seen.delete(seen.keys().next().value!);
          if (row.priority === "low") return;
          if (
            document.visibilityState !== "visible" ||
            (location.pathname === "/notifications" || document.querySelector("dialog[data-vq-notification-drawer][open]"))
          )
            return;
          // Medium-priority bursts update counts immediately but toast at most once per 15 seconds.
          if (
            row.priority === "medium" &&
            Date.now() - lastToast.current < 15000
          )
            return;
          lastToast.current = Date.now();
          setToastError(false);
          setToast(row);
          clearTimeout(timer);
          timer = setTimeout(() => setToast(null), 7000);
          if (
            prefsRef.current?.haptics_enabled &&
            typeof navigator.vibrate === "function"
          )
            navigator.vibrate(20);
          if (prefsRef.current?.sound_enabled) {
            try {
              const audio = new AudioContext();
              if (audio.state !== "running") {
                void audio.close();
                return;
              }
              const tone = audio.createOscillator(),
                gain = audio.createGain();
              gain.gain.value = 0.035;
              tone.frequency.value = 660;
              tone.connect(gain);
              gain.connect(audio.destination);
              tone.start();
              tone.stop(audio.currentTime + 0.1);
              tone.onended = () => void audio.close();
            } catch {
              /* Audio permission may require another user gesture. */
            }
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "app_updates" },
        () => {
          void supabase.rpc("notification_sync_updates").then(() => {
            if (live) void refresh();
          });
        },
      )
      .subscribe((status) => {
        if (live) {
          setConnected(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") void refresh();
        }
      });
    const polling = setInterval(() => {
        if (document.visibilityState === "visible") void refresh();
      }, 30000),
      heartbeat = setInterval(() => {
        if (document.visibilityState === "visible") void pulse();
      }, 45000);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("vq-notification-preferences", prefs);
    return () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      clearInterval(polling);
      clearInterval(heartbeat);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("vq-notification-preferences", prefs);
      void supabase.removeChannel(channel);
    };
  }, [uid]);
  return (
    <Context.Provider
      value={{
        uid,
        counts: countOwner.current === uid ? counts : empty,
        revision,
        mode: countOwner.current === uid ? mode : "unavailable",
        connected,
        failed,
        preferences: preferences?.user_id === uid ? preferences : null,
        refresh: () => refreshRef.current(),
      }}
    >
      {children}
      {toast && toast.recipient_id === uid && (
        <aside className="notification-toast" role="status">
          <Link href={drawerDestination(toast.deep_link)} onClick={async(e)=>{
            e.preventDefault();
            if(toastBusy.current||toast.recipient_id!==toastUid.current)return;
            toastBusy.current=true;
            const opened=toast;
            try{
              if(mode==="legacy"){
                // Legacy service has no exact receipt; route read-only without pretending dismissal.
                setToast(current=>current?.id===opened.id&&current.updated_at===opened.updated_at&&current.event_count===opened.event_count?null:current);
                router.push(drawerDestination(opened.deep_link));return;
              }
              if(mode!=="v1"){setToastError(true);return}
              const r=await supabase.rpc("notification_drawer_dismiss_v1",{p_id:opened.id,p_version:opened.updated_at,p_event_count:opened.event_count,p_snapshot:null});
              if(toastUid.current!==opened.recipient_id)return;
              const receipt=dismissalReceipt(r.data,true);
              if(r.error||!receipt){setToastError(true);return}
              setToast(current=>current?.id===opened.id&&current.updated_at===opened.updated_at&&current.event_count===opened.event_count?null:current);
              refreshRef.current();
              if(receipt.dismissed===1)router.push(drawerDestination(opened.deep_link));
            }catch{if(toastUid.current===opened.recipient_id)setToastError(true)}finally{toastBusy.current=false}
          }}>
            <strong>{toast.priority==="critical"?"Important update":"New activity"}</strong>
            <span>{notificationText(toast)}</span>
            {toastError&&<small>Couldn't dismiss. Try again.</small>}
          </Link>
          <button type="button" aria-label="Dismiss notification" onClick={async()=>{
            if(toastBusy.current||toast.recipient_id!==toastUid.current)return;
            toastBusy.current=true;const opened=toast;
            try{
              if(mode==="legacy"){setToast(current=>current?.id===opened.id&&current.updated_at===opened.updated_at&&current.event_count===opened.event_count?null:current);return}
              if(mode!=="v1"){setToastError(true);return}
              const r=await supabase.rpc("notification_drawer_dismiss_v1",{p_id:opened.id,p_version:opened.updated_at,p_event_count:opened.event_count,p_snapshot:null});
              if(toastUid.current!==opened.recipient_id)return;
              const receipt=dismissalReceipt(r.data,true);
              if(r.error||!receipt){setToastError(true);return}
              setToast(current=>current?.id===opened.id&&current.updated_at===opened.updated_at&&current.event_count===opened.event_count?null:current);
              refreshRef.current();
            }catch{if(toastUid.current===opened.recipient_id)setToastError(true)}finally{toastBusy.current=false}
          }}>×</button>
        </aside>
      )}
    </Context.Provider>
  );
}


