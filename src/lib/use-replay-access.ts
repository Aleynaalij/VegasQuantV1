"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { sessionKey } from "./use-admin";

/**
 * Game replays are for members (owner, 2026-12-04: "make it for the users"), like the rest of the
 * member research: membership_status.allowed, or an admin. One check per account and assurance
 * level, shared by every replay link on the page.
 */
let cached: { key: string; ok: Promise<boolean> } | null = null;

function accessFor(key: string | null) {
  if (!key) return Promise.resolve(false);
  if (cached?.key !== key)
    cached = {
      key,
      ok: Promise.resolve(supabase.rpc("membership_status")).then(
        (r) => !r.error && (r.data?.allowed === true || r.data?.admin === true),
        () => false,
      ),
    };
  return cached.ok;
}

/** true or false once known; null while checking. */
export function useReplayAccess() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    let generation = 0;
    let current: string | null | undefined;
    const sync = (session: Session | null) => {
      const key = sessionKey(session);
      if (key === current) return;
      if (current !== undefined) cached = null;
      current = key;
      setOk(null);
      const read = ++generation;
      setTimeout(() => {
        if (!live || read !== generation) return;
        void accessFor(key).then((a) => {
          if (live && read === generation) setOk(a);
        });
      }, 0);
    };
    void supabase.auth.getSession().then((r) => {
      if (live && current === undefined) sync(r.data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, session) => sync(session));
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return ok;
}
