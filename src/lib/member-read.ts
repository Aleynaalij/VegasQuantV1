/**
 * One member-only read that must never show one account's data under another. On an account
 * change it clears at once and invalidates every read in flight, then reads again on a later tick:
 * Supabase must not be called from inside its own auth callback. A late answer from before the
 * change, or after stop, is dropped. Same-account token refreshes never reach `subscribe`
 * (onUserChange filters them), so they neither clear nor re-read.
 */
export function memberRead<T>(o: {
  read: () => Promise<T | null>;
  apply: (value: T | null) => void;
  subscribe: (changed: () => void) => () => void;
  schedule?: (fn: () => void) => unknown;
}) {
  const schedule = o.schedule ?? ((fn: () => void) => setTimeout(fn, 0));
  let version = 0,
    live = true;
  const run = async () => {
    const mine = ++version;
    let value: T | null = null;
    try {
      value = await o.read();
    } catch {
      value = null;
    }
    if (live && mine === version) o.apply(value);
  };
  const unsubscribe = o.subscribe(() => {
    version++;
    o.apply(null);
    const after = version;
    schedule(() => {
      // A later change or stop supersedes this deferred read.
      if (live && after === version) void run();
    });
  });
  void run();
  return {
    refresh: () => {
      if (live) void run();
    },
    stop: () => {
      live = false;
      version++;
      unsubscribe();
    },
  };
}
