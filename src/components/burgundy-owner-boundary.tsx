"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { createBurgundyOwnerSelection } from "@/lib/burgundy-owner-selection";

const OwnerPreview = createContext(false);

export function useBurgundyOwner() {
  return useContext(OwnerPreview);
}

export function BurgundyOwnerVariant({
  ordinary,
  preview,
}: {
  ordinary?: ReactNode;
  preview: ReactNode;
}) {
  return useBurgundyOwner() ? preview : (ordinary ?? null);
}

/** Presentation only. Runtime permission and all feature data checks stay server-side. */
export default function BurgundyOwnerBoundary({
  children,
}: {
  children: ReactNode;
}) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const show = (next: boolean) => {
      setEnabled(next);
      if (next) document.documentElement.dataset.vqBurgundy = "review";
      else delete document.documentElement.dataset.vqBurgundy;
    };
    const selection = createBurgundyOwnerSelection(show);
    let observed = false;
    let current: Session | null = null;
    const update = (next: Session | null) => {
      observed = true;
      // SDKs can emit the same sign-in on focus; actual token changes clear immediately.
      if (current?.access_token === next?.access_token) return;
      current = next;
      selection.clear();
      queueMicrotask(() => {
        if (current === next)
          void selection.check(next?.access_token, next?.expires_at);
      });
    };
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      update(session),
    );
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!observed) update(error ? null : data.session);
      })
      .catch(() => {
        if (!observed) update(null);
      });
    const refresh = () => {
      if (document.visibilityState !== "hidden")
        void selection.check(current?.access_token, current?.expires_at);
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    const interval = setInterval(refresh, 30000);
    return () => {
      selection.dispose();
      data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      clearInterval(interval);
      delete document.documentElement.dataset.vqBurgundy;
    };
  }, []);
  return (
    <OwnerPreview.Provider value={enabled}>{children}</OwnerPreview.Provider>
  );
}
