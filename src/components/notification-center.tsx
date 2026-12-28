"use client";
import { combinedViewer, useViewerIdentity } from "@/lib/viewer-auth";
import { CombinedNotificationContent } from "./combined-viewer";
import { useEffect, useState } from "react";
import { Shell } from "./ui";
import UpdateInbox from "./update-inbox";
import { useNotifications } from "./notification-provider";
import { NotificationActivity } from "./notification-drawer";
import { supabase } from "@/lib/supabase";
import {
  defaultNotificationPreferences,
  notificationConnectionLabel,
  type NotificationPreferences,
} from "@/lib/notifications";
import {
  registerDevice,
  setAlertsWanted,
  supportsPush,
} from "@/lib/push-client";
const switches = [
  ["like", "Likes"],
  ["comment", "Comments"],
  ["reply", "Replies"],
  ["mention", "Mentions"],
  ["follow", "Legacy follow alerts"],
  ["share", "Shares"],
  ["post", "New Zone posts"],
  ["pick", "Live pick updates (when a pick hits or goes final)"],
  ["player", "Saved players (ruled out, or a line moves a point or more)"],
  ["contributor", "Contributor lays"],
  ["comment_reaction", "Comment reactions"],
  ["message", "Direct messages"],
  ["group_message", "Group messages"],
  ["message_request", "Message requests"],
  ["message_reminder", "Message reminders"],
  ["feature", "Feature announcements"],
  ["profile_reminder", "Profile reminders"],
];
export default function NotificationCenter({
  burgundyPreview = false,
}: {
  burgundyPreview?: boolean;
}) {
  const viewer = useViewerIdentity();
  return combinedViewer && !viewer.capabilities.notifications ? (
    <Shell active="membership">
      <CombinedNotificationContent />
    </Shell>
  ) : (
    <OrdinaryNotificationCenter burgundyPreview={burgundyPreview} />
  );
}
function OrdinaryNotificationCenter({burgundyPreview}: { burgundyPreview: boolean }) {
  const { uid, counts, revision, mode, refresh, preferences, connected, failed } = useNotifications();
  const [pref, setPref] = useState<NotificationPreferences | null>(null),
    [saving, setSaving] = useState(false),
    [emailReady, setEmailReady] = useState(false);
  const [prefNotice, setPrefNotice] = useState("");
  useEffect(() => {
    setPref(preferences || (uid ? defaultNotificationPreferences(uid) : null));
  }, [preferences, uid]);
  useEffect(() => {
    let live = true;
    if (combinedViewer) return;
    void fetch("/api/notifications/channels")
      .then((r) => r.json())
      .then((d) => {
        if (live) setEmailReady(d.email === true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!uid || !pref || saving) return;
    setSaving(true);
    setPrefNotice("");
    try {
      if (combinedViewer && (pref.push_enabled || pref.email_enabled))
        throw Error("External delivery is disabled in isolated staging.");
      if (pref.push_enabled) {
        if (!supportsPush())
          throw Error(
            "Browser push is not supported here. On iPhone, install Vegas Quant to your Home Screen first.",
          );
        setAlertsWanted(uid, true);
        if ((await Notification.requestPermission()) !== "granted")
          throw Error(
            "Allow notifications in your browser settings before enabling push.",
          );
        if (!(await registerDevice(uid)))
          throw Error("This device could not register for push.");
        const registration = await navigator.serviceWorker.getRegistration();
        const socialCapable = await new Promise<boolean>((resolve) => {
          if (!registration?.active) {
            resolve(false);
            return;
          }
          const channel = new MessageChannel();
          const timer = setTimeout(() => {
            channel.port1.close();
            resolve(false);
          }, 2000);
          channel.port1.onmessage = (event) => {
            clearTimeout(timer);
            channel.port1.close();
            resolve(event.data?.social === true);
          };
          registration.active.postMessage("PUSH_CAPABILITIES", [channel.port2]);
        });
        if (!socialCapable) {
          await registration?.update();
          registration?.waiting?.postMessage("ACTIVATE_UPDATE");
          throw Error(
            "App notifications are updating. Refresh once, then enable push again.",
          );
        }
      }
      const r = await supabase
        .from("notification_preferences")
        .upsert({ ...pref, user_id: uid }, { onConflict: "user_id" });
      if (r.error) throw Error("Preferences could not save.");
      setPrefNotice("Notification preferences saved.");
      window.dispatchEvent(new Event("vq-notification-preferences"));
    } catch (e) {
      setPrefNotice(
        e instanceof Error ? e.message : "Could not save preferences.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Shell active="account">
      <section className="notification-center">
        <section className="vq-notify-page" aria-label="Notifications">
          <NotificationActivity uid={uid} mode={mode} counts={counts} revision={revision} refresh={refresh}/>
          {burgundyPreview && !uid && <p>Your activity and alert settings appear after sign-in.</p>}
          {uid && <p className="vq-notify-connection" role="status">{notificationConnectionLabel(combinedViewer, connected, failed)}</p>}
        </section>
        {uid && (
          <>
            {pref && pref.user_id === uid && (
              <details id="notification-preferences" className="notification-settings">
                <summary>Notification preferences</summary>
                <form onSubmit={save}>
                  <h2>Choose what reaches you</h2>
                  <p>
                    Security and account alerts stay in your inbox. External
                    channels require your permission. Product reminders stay
                    in-app.
                  </p>
                  <div className="notification-switches">
                    {switches.map(([value, label]) => (
                      <label className="notification-check" key={value}>
                        <input
                          type="checkbox"
                          checked={!pref.disabled_types.includes(value)}
                          onChange={(e) =>
                            setPref({
                              ...pref,
                              disabled_types: e.target.checked
                                ? pref.disabled_types.filter((t) => t !== value)
                                : [...pref.disabled_types, value],
                            })
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <label className="notification-check">
                    <input
                      type="checkbox"
                      checked={pref.push_enabled}
                      onChange={(e) =>
                        setPref({ ...pref, push_enabled: e.target.checked })
                      }
                    />
                    Browser / mobile web push
                  </label>
                  <label className="notification-check">
                    <input
                      type="checkbox"
                      disabled={!emailReady}
                      checked={pref.email_enabled}
                      onChange={(e) =>
                        setPref({ ...pref, email_enabled: e.target.checked })
                      }
                    />
                    Email for critical notifications
                    {emailReady ? "" : " · provider not configured"}
                  </label>
                  <p className="muted">
                    SMS is not enabled. Direct-message alerts will activate when
                    messaging is available.
                  </p>
                  <label className="notification-check">
                    <input
                      type="checkbox"
                      checked={pref.sound_enabled}
                      onChange={(e) =>
                        setPref({ ...pref, sound_enabled: e.target.checked })
                      }
                    />
                    Sound while the app is open (browser permitting)
                  </label>
                  <label className="notification-check">
                    <input
                      type="checkbox"
                      checked={pref.haptics_enabled}
                      onChange={(e) =>
                        setPref({ ...pref, haptics_enabled: e.target.checked })
                      }
                    />
                    Haptic feedback (supported devices)
                  </label>
                  <label>
                    Group activity for
                    <select
                      value={pref.batch_minutes}
                      onChange={(e) =>
                        setPref({ ...pref, batch_minutes: +e.target.value })
                      }
                    >
                      {[1, 5, 10, 15, 30].map((v) => (
                        <option key={v} value={v}>
                          {v} minutes
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="notification-check">
                    <input
                      type="checkbox"
                      checked={pref.quiet_enabled}
                      onChange={(e) =>
                        setPref({ ...pref, quiet_enabled: e.target.checked })
                      }
                    />
                    Quiet hours for social pushes
                  </label>
                  <label>
                    Timezone
                    <input
                      maxLength={80}
                      value={pref.timezone}
                      onChange={(e) =>
                        setPref({ ...pref, timezone: e.target.value })
                      }
                    />
                  </label>
                  <div className="notification-hours">
                    <label>
                      From
                      <select
                        value={pref.quiet_start}
                        onChange={(e) =>
                          setPref({ ...pref, quiet_start: +e.target.value })
                        }
                      >
                        {Array.from({ length: 24 }, (_, i) => (
                          <option key={i} value={i}>
                            {String(i).padStart(2, "0")}:00
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Until
                      <select
                        value={pref.quiet_end}
                        onChange={(e) =>
                          setPref({ ...pref, quiet_end: +e.target.value })
                        }
                      >
                        {Array.from({ length: 24 }, (_, i) => (
                          <option key={i} value={i}>
                            {String(i).padStart(2, "0")}:00
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {prefNotice && <p role="status">{prefNotice}</p>}
                  <button className="primary" disabled={saving}>
                    {saving ? "Saving…" : "Save preferences"}
                  </button>
                </form>
              </details>
            )}
            <details className="notification-settings">
              <summary>Older platform announcements</summary>
              <UpdateInbox />
            </details>
          </>
        )}
      </section>
    </Shell>
  );
}


