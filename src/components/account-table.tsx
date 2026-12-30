"use client";
// One settings table for the signed-in Account page (Mike, Dec 30): username, profile photo,
// password, notifications, membership and sign out. Delete account lives in the Danger zone below.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { createClient, type Session } from "@supabase/supabase-js";
import { supabase, supabaseUrl, publishableKey } from "@/lib/supabase";
import CommunitySettings from "./community-settings";
import PickAlerts from "./pick-alerts";
import FollowTopics from "./follow-topics";
import BillingAccount from "./billing-account";
import { Avatar } from "./community-home";

type Profile = { username: string; avatar: string | null };

function Row({
  label,
  value,
  action,
  children,
  id,
}: {
  label: string;
  value?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  id?: string;
}) {
  return (
    <div className="acct-row" id={id}>
      <div className="acct-row-main">
        <span className="acct-label">{label}</span>
        {value !== undefined && <span className="acct-value">{value}</span>}
        {action && <span className="acct-action">{action}</span>}
      </div>
      {children && <div className="acct-row-body">{children}</div>}
    </div>
  );
}

function PasswordForm({
  email,
  onDone,
}: {
  email: string;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const current = String(f.get("current") || ""),
      next = String(f.get("next") || ""),
      again = String(f.get("again") || "");
    if (next.length < 8) return setNotice("Use at least 8 characters.");
    if (next !== again) return setNotice("The new passwords don’t match.");
    setBusy(true);
    setNotice("");
    try {
      // Check the current password on a throwaway client so this tab's session (and an
      // admin's two-step level) is never replaced.
      const check = createClient(supabaseUrl, publishableKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: "vq-password-check",
        },
      });
      const ok = await check.auth.signInWithPassword({
        email,
        password: current,
      });
      if (ok.error) throw Error("Your current password is incorrect.");
      await check.auth.signOut({ scope: "local" }).catch(() => {});
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error)
        throw Error(
          "Couldn’t change your password. Try “Email me a reset link” instead.",
        );
      form.reset();
      setNotice("Password changed.");
      setTimeout(onDone, 1200);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : "Couldn’t change your password.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/account/recovery`,
    });
    setBusy(false);
    setNotice(
      error
        ? "Couldn’t send a reset link. Wait a few minutes and retry."
        : "Reset link sent. Check your email (and spam).",
    );
  }
  return (
    <form className="member-form acct-password" onSubmit={submit}>
      <label>
        Current password
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
          disabled={busy}
        />
      </label>
      <label>
        New password
        <input
          name="next"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          disabled={busy}
        />
      </label>
      <label>
        Confirm new password
        <input
          name="again"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          disabled={busy}
        />
      </label>
      <div className="acct-buttons">
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={() => void reset()}
        >
          Email me a reset link
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}

export default function AccountTable({
  session,
  membership,
}: {
  session: Session;
  membership: ReactNode;
}) {
  const uid = session.user.id;
  const [profile, setProfile] = useState<Profile | null>(null),
    [open, setOpen] = useState<"" | "profile" | "password">(""),
    [more, setMore] = useState(false);
  async function load() {
    const r = await supabase
      .from("community_profiles")
      .select("username,avatar")
      .eq("user_id", uid)
      .maybeSingle();
    setProfile(r.error ? null : r.data || { username: "", avatar: null });
  }
  useEffect(() => {
    void load();
    // Old links to #community-settings open the profile editor; #follow opens the alert topics.
    if (location.hash === "#community-settings") setOpen("profile");
    if (location.hash === "#follow") {
      const d = document.querySelector<HTMLDetailsElement>("#follow-details");
      if (d) {
        d.open = true;
        setMore(true);
        d.scrollIntoView();
      }
    }
  }, [uid]);
  const toggle = (k: "profile" | "password") =>
    setOpen((v) => (v === k ? "" : k));
  const edit = (k: "profile" | "password", label: string) => (
    <button
      type="button"
      className="acct-edit"
      aria-expanded={open === k}
      aria-label={`${open === k ? "Close" : "Change"} ${label}`}
      onClick={() => toggle(k)}
    >
      {open === k ? "Close" : "Change"}
    </button>
  );
  return (
    <section className="acct-table" aria-label="Account settings">
      <Row
        label="Username"
        value={profile ? profile.username || "Not set" : "…"}
        action={edit("profile", "username")}
      />
      <Row
        label="Profile photo"
        value={
          profile?.avatar ? (
            <span className="acct-avatar">
              <Avatar profile={profile} />
            </span>
          ) : profile ? (
            "None"
          ) : (
            "…"
          )
        }
        action={edit("profile", "profile photo")}
      >
        {open === "profile" && (
          <CommunitySettings
            key={`profile-${uid}`}
            uid={uid}
            onSaved={() => {
              void load();
              setOpen("");
            }}
          />
        )}
      </Row>
      <Row label="Email" value={session.user.email} />
      <Row
        label="Password"
        value="••••••••"
        action={edit("password", "password")}
      >
        {open === "password" && session.user.email && (
          <PasswordForm email={session.user.email} onDone={() => setOpen("")} />
        )}
      </Row>
      <Row label="Notifications" id="notification-settings">
        <PickAlerts compact />
        <details
          className="acct-more"
          id="follow-details"
          onToggle={(e) => setMore(e.currentTarget.open)}
        >
          <summary>Choose teams &amp; players, text alerts</summary>
          {more && <FollowTopics />}
          {more && (
            <button
              type="button"
              className="text-link"
              onClick={() =>
                window.dispatchEvent(new Event("vq:phone-settings"))
              }
            >
              Mobile number &amp; future text alerts →
            </button>
          )}
        </details>
      </Row>
      <Row label="Membership" id="access-settings">
        {membership}
        <BillingAccount token={session.access_token} compact />
      </Row>
      {/* Lays left the bottom tabs (Mike, Dec 28); saved and tailed slips stay one tap away here. */}
      <Row label="Lays" action={<Link href="/parlays">Your lays →</Link>} />
      <Row
        label="Sign out"
        action={
          <button
            type="button"
            className="acct-signout"
            onClick={() => void supabase.auth.signOut()}
          >
            Sign out
          </button>
        }
      />
    </section>
  );
}
