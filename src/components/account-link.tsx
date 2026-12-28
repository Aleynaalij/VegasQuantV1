"use client";
import { combinedViewer } from "@/lib/viewer-auth";
import { CombinedAccountLink } from "./combined-viewer";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
type Me = { username: string; avatar: string | null } | null;
/** Top-bar identity: your photo links to your own Account settings once signed in; otherwise Login. */
export default function AccountLink() {
  return combinedViewer ? <CombinedAccountLink /> : <OrdinaryAccountLink />;
}
function OrdinaryAccountLink() {
  const [signedIn, setSignedIn] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const [me, setMe] = useState<Me>(null);
  useEffect(() => {
    let active = true;
    let generation = 0;
    let identity: string | undefined;
    async function load(userId: string | undefined) {
      if (!active) return;
      const request = ++generation;
      setSignedIn(Boolean(userId));
      if(identity!==userId){identity=userId;setMe(null);setFailedAvatar(null)}
      if (!userId) return setMe(null);
      const { data } = await supabase
        .from("community_profiles")
        .select("username,avatar")
        .eq("user_id", userId)
        .maybeSingle();
      // Ignore responses that an account switch or newer refresh has superseded.
      if (active && request === generation) setMe(data?.username ? data : null);
    }
    const refresh = () => {
      void supabase.auth
        .getSession()
        .then(({ data }) => load(data.session?.user.id));
    };
    refresh();
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void load(session?.user.id);
    });
    window.addEventListener("vq-community-changed", refresh);
    return () => {
      active = false;
      data.subscription.unsubscribe();
      window.removeEventListener("vq-community-changed", refresh);
    };
  }, []);
  if (signedIn && me)
    return (
      <Link
        href="/membership#community-settings"
        className="admin-link top-profile"
        aria-label={`Your account, ${me.username}`}
        title="Your account and profile settings"
      >
        {me.avatar && me.avatar !== failedAvatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            onError={() => setFailedAvatar(me.avatar)}
            src={me.avatar}
            alt=""
            width={36}
            height={36}
          />
        ) : (
          <span aria-hidden="true">
            {me.username.slice(0, 2).toUpperCase()}
          </span>
        )}
      </Link>
    );
  return (
    <Link href="/membership" className="admin-link">
      {signedIn ? "Account" : "Login"}
    </Link>
  );
}

