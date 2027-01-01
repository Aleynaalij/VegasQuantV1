"use client";
import { useSyncExternalStore } from "react";
import { easternYear } from "@/lib/eastern-year";

// The shared Shell can appear in static HTML built in another calendar year.
// Keep its initial server and hydrating client snapshots identical, then read
// the actual Eastern year from the browser after hydration. No clock polling.
const subscribe = (_onStoreChange: () => void) => () => {};
const serverYear = () => null;

export default function CopyrightYear() {
  const year = useSyncExternalStore<number | null>(subscribe, easternYear, serverYear);
  return year === null ? null : <>{year}{" "}</>;
}
