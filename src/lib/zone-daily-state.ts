// Daily member card reads and mutations are scoped to one authenticated owner and one ET day.
const et = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export function dailyDay(now: number) { return et.format(now); }
export function dailyScope(uid: string | null, accountEpoch: number, day: string) {
  return uid ? JSON.stringify([uid, accountEpoch, day]) : null;
}
export function scopedDaily<T>(scope: string | null, snapshot: { scope: string; value: T } | null, empty: T): T {
  return scope && snapshot?.scope === scope ? snapshot.value : empty;
}

/** Reads outstanding when a mutation starts, or started during a save, are never accepted. */
export function createDailyGate(current: () => boolean) {
  let sequence = 0;
  let revision = 0;
  let pending = 0;
  let closed = false;
  const live = () => !closed && current();
  return {
    live,
    close() { closed = true; },
    beginRead() {
      if (!live() || pending) return null;
      const read = ++sequence;
      const version = revision;
      return () => live() && read === sequence && version === revision && pending === 0;
    },
    beginWrite() {
      if (!live()) return null;
      ++pending;
      ++revision;
      let ended = false;
      return {
        live: () => !ended && live(),
        end() {
          if (ended) return;
          ended = true;
          --pending;
          ++revision;
        },
      };
    },
  };
}
