/**
 * Browser render crashes are otherwise invisible: the error page shows a generic message and
 * nothing reaches the server logs. This reports the error's message, the page path and the first
 * stack frames (no query string, user, session or page data) to /api/client-error, which writes
 * one log line. Each distinct error is sent at most once per page load, and at most five per load.
 */
const sent = new Set<string>();
const MAX_PER_LOAD = 5;

export type ClientErrorReport = {
  where: string;
  message: string;
  digest?: string;
  path: string;
  stack: string[];
};

/** Pure shaping step, kept separate so tests can check what leaves the browser. */
export function clientErrorReport(
  where: string,
  error: unknown,
  pathname: string,
): ClientErrorReport {
  const e = error instanceof Error ? error : null;
  const digest = (error as { digest?: unknown } | null)?.digest;
  return {
    where: where.slice(0, 80),
    message: (e?.message || String(error ?? "unknown")).slice(0, 300),
    digest: typeof digest === "string" ? digest.slice(0, 64) : undefined,
    // Path only: never the query string or hash, which can carry tokens or member choices.
    path: pathname.split(/[?#]/)[0].slice(0, 200),
    stack: (e?.stack || "")
      .split("\n")
      .slice(1, 4)
      .map((l) => l.trim().slice(0, 200))
      .filter(Boolean),
  };
}

/**
 * Server side: turns a posted body back into a capped report. Anything that is not a JSON object,
 * and any field that is not a string, is ignored rather than coerced, so a malformed post can
 * never throw on the server.
 */
export function parseClientErrorBody(text: string): ClientErrorReport | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const str = (v: unknown, fallback: string) =>
    typeof v === "string" ? v : fallback;
  const frames = Array.isArray(body.stack)
    ? body.stack.filter((f): f is string => typeof f === "string")
    : [];
  const error = Object.assign(new Error(str(body.message, "unknown")), {
    stack: ["Error", ...frames].join("\n"),
    digest: typeof body.digest === "string" ? body.digest : undefined,
  });
  return clientErrorReport(
    str(body.where, "unknown"),
    error,
    str(body.path, ""),
  );
}

export function reportClientError(where: string, error: unknown) {
  try {
    if (typeof window === "undefined") return;
    const report = clientErrorReport(where, error, window.location.pathname);
    const key = `${report.where}|${report.message}`;
    if (sent.has(key) || sent.size >= MAX_PER_LOAD) return;
    sent.add(key);
    const body = JSON.stringify(report);
    if (
      !navigator.sendBeacon?.(
        "/api/client-error",
        new Blob([body], { type: "application/json" }),
      )
    )
      void fetch("/api/client-error", {
        method: "POST",
        body,
        keepalive: true,
        headers: { "Content-Type": "application/json" },
      }).catch(() => undefined);
  } catch {
    // Reporting must never cause a second failure.
  }
}
