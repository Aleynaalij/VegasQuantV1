/** A short, revocable UI decision; never persisted and never substitutes for data authorization. */
export function createBurgundyOwnerSelection(
  render: (value: boolean) => void,
  request: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  let generation = 0;
  let active = true;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let pending: AbortController | undefined;
  const invalidate = () => {
    ++generation;
    clearTimeout(expiry);
    pending?.abort();
    pending = undefined;
  };
  return {
    clear() {
      invalidate();
      if (active) render(false);
    },
    async check(token?: string, expiresAt?: number) {
      if (!active) return;
      pending?.abort();
      const own = ++generation;
      const end = expiresAt === undefined ? NaN : expiresAt * 1000;
      if (!token || !Number.isFinite(end) || end <= now()) {
        invalidate();
        render(false);
        return;
      }
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await request("/api/consumer/burgundy-owner", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(9000),
          ]),
        });
        const body = response.ok ? await response.json() : null;
        if (!active || own !== generation) return;
        clearTimeout(expiry);
        if (body?.enabled !== true || end <= now()) return render(false);
        render(true);
        expiry = setTimeout(
          () => {
            if (active) render(false);
          },
          Math.min(40000, end - now()),
        );
      } catch {
        if (active && own === generation) {
          clearTimeout(expiry);
          render(false);
        }
      } finally {
        if (pending === controller) pending = undefined;
      }
    },
    dispose() {
      active = false;
      invalidate();
    },
  };
}
