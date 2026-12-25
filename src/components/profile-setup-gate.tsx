"use client";
import {
  combinedViewer,
  viewerAuth,
  useViewerIdentity,
} from "@/lib/viewer-auth";
import { CombinedProfileNotice, CombinedSignOut } from "./combined-viewer";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import CommunitySettings from "./community-settings";
import { dropPrompt, markPromptShown, wantPrompt } from "@/lib/prompt-queue";

export default function ProfileSetupGate() {
  const viewer = useViewerIdentity();
  return combinedViewer && !viewer.capabilities.profile ? (
    <CombinedProfileNotice />
  ) : (
    <OrdinaryProfileSetupGate />
  );
}
// The Zone shows member names and photos, so a profile is required there (the database also refuses
// posts and comments without one). Everywhere else a new member can choose "Not now" and browse;
// we ask again on their next visit (member walkthrough, Dec 25).
const LATER_KEY = "vq-profile-later";
const zonePath = (path: string | null) =>
  !!path && (path === "/feed" || path === "/community" || path.startsWith("/community/"));
function OrdinaryProfileSetupGate() {
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const mandatory = zonePath(path);
  const [later, setLater] = useState(false);
  useEffect(() => {
    try {
      setLater(sessionStorage.getItem(LATER_KEY) === "1");
    } catch {}
  }, []);
  const notNow = () => {
    try {
      sessionStorage.setItem(LATER_KEY, "1");
    } catch {}
    setLater(true);
  };
  const [uid, setUid] = useState<string | null>(null);
  const [required, setRequired] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true,
      generation = 0;
    async function check() {
      const current = ++generation;
      const { data } = await viewerAuth.getSession();
      if (!live || current !== generation) return;
      const id = data.session?.user.id;
      setUid(id || null);
      if (!id) {
        setRequired(false);
        dropPrompt("profile");
        return;
      }
      // Hold the visit until we know whether setup is required, so optional pop-ups can't go first.
      wantPrompt("profile");
      const r = await supabase
        .from("community_profiles")
        .select("username,avatar")
        .eq("user_id", id)
        .maybeSingle();
      if (!live || current !== generation) return;
      setError(!!r.error);
      const p = r.data;
      const needed =
        !!r.error ||
        !p ||
        !/^[A-Za-z0-9_]{3,24}$/.test(p.username || "") ||
        /^Member_[a-f0-9]{8}$/i.test(p.username || "") ||
        !p.avatar;
      setRequired(needed);
      if (!needed) dropPrompt("profile");
    }
    void check();
    const listener = viewerAuth.onAuthStateChange(() => {
      setTimeout(() => void check(), 0);
    });
    window.addEventListener("vq-community-changed", check);
    return () => {
      live = false;
      listener.data.subscription.unsubscribe();
      window.removeEventListener("vq-community-changed", check);
    };
  }, []);
  // Whether setup is enforced right now. Other prompts (phone, alerts) wait while this is true, so a
  // member who chose "Not now" must not keep blocking them.
  const ask = required && (mandatory || !later);
  useEffect(() => {
    const el = dialog.current;
    const show = () => {
      if (
        ask &&
        el &&
        !el.open &&
        !document.querySelector("dialog[open]")
      ) {
        el.showModal();
        markPromptShown("profile");
      }
    };
    show();
    const timer = ask ? setInterval(show, 300) : undefined;
    if (!ask && el?.open) el.close();
    return () => clearInterval(timer);
  }, [ask]);
  return (
    <dialog
      ref={dialog}
      className="phone-contact-dialog profile-setup-dialog"
      data-profile-required={ask}
      aria-labelledby="profile-setup-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!mandatory) notNow();
      }}
    >
      <span className="eyebrow">FINISH YOUR PROFILE</span>
      {uid && required && (
        <CommunitySettings
          key={uid}
          uid={uid}
          required
          titleId="profile-setup-title"
        />
      )}
      {error && (
        <p role="status">
          We couldn’t check your profile. Use Retry above to load it again.
        </p>
      )}
      {mandatory ? (
        <p className="profile-setup-why">
          The Zone shows each member&rsquo;s username and photo, so finish your profile to join in.
        </p>
      ) : (
        <button type="button" className="text-link profile-setup-later" onClick={notNow}>
          Not now · browse first
        </button>
      )}
      {combinedViewer ? (
        <CombinedSignOut />
      ) : (
        <button
          type="button"
          className="text-link"
          onClick={() => void viewerAuth.signOut()}
        >
          Sign out
        </button>
      )}
    </dialog>
  );
}
