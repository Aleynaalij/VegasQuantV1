"use client";
import LiveDirectoryView from "./live-directory";
import type { DirectoryLoad } from "./requests";

/** Until the reviewed public directory endpoint exists, the honest answer is "unavailable" (null). */
const noSource: DirectoryLoad = async () => null;

export default function LiveGuide() {
  return <LiveDirectoryView load={noSource} />;
}
