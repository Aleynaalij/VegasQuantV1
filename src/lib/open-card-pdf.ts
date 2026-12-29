import { supabase } from "./supabase";

/**
 * Open a members-only card PDF in a new tab. A new tab can't carry the member's token, so the
 * tab is opened during the tap (browsers allow that), the PDF is fetched with the token, and the
 * tab is pointed at it. If the member isn't signed in, isn't allowed, or the fetch fails, the tab
 * goes to the card's own page instead, which explains sign-in and membership as it does today.
 */
export async function openMemberPdf(pdf: string, fallback: string) {
  const tab = window.open("", "_blank");
  const go = (url: string) => {
    if (tab && !tab.closed) tab.location.href = url;
    else window.location.assign(url);
  };
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return go(fallback);
    const r = await fetch(pdf, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
      redirect: "error",
    });
    if (!r.ok || !(r.headers.get("content-type") || "").startsWith("application/pdf")) return go(fallback);
    const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "application/pdf" }));
    go(url);
    // The tab has its own copy once loaded; free ours after a while.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    go(fallback);
  }
}
