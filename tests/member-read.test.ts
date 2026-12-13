import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memberRead } from "../src/lib/member-read";

/** A controllable world: reads resolve when the test says, ticks run when flushed. */
function world() {
  const pending: { resolve: (v: string | null) => void; who: string }[] = [];
  const ticks: (() => void)[] = [];
  const applied: (string | null)[] = [];
  let account = "A";
  let changed = () => {};
  let subscribedDuringCallback = false;
  let inCallback = false;
  let unsubscribed = false;
  const reader = memberRead<string>({
    read: () => {
      if (inCallback) subscribedDuringCallback = true;
      return new Promise((resolve) => pending.push({ resolve, who: account }));
    },
    apply: (v) => applied.push(v),
    subscribe: (fn) => {
      changed = fn;
      return () => {
        unsubscribed = true;
      };
    },
    schedule: (fn) => ticks.push(fn),
  });
  return {
    reader,
    pending,
    applied,
    /** onUserChange fires only when the signed-in account differs (sign-in as other, sign-out). */
    switchTo(next: string) {
      account = next;
      inCallback = true;
      changed();
      inCallback = false;
    },
    flush() {
      ticks.splice(0).forEach((fn) => fn());
    },
    readDuringCallback: () => subscribedDuringCallback,
    unsubscribed: () => unsubscribed,
  };
}
const settle = () => new Promise((r) => setImmediate(r));

test("account swap: clears at once, reads after the callback, drops member A's late answer", async () => {
  const w = world();
  assert.equal(w.pending.length, 1);
  w.switchTo("B");
  // Cleared synchronously, and no Supabase call from inside the auth callback.
  assert.deepEqual(w.applied, [null]);
  assert.equal(w.readDuringCallback(), false);
  assert.equal(w.pending.length, 1);
  w.flush();
  assert.equal(w.pending.length, 2);
  assert.equal(w.pending[1].who, "B");
  // B answers first, then A's delayed answer arrives: A's is dropped.
  w.pending[1].resolve("lines for B");
  w.pending[0].resolve("lines for A");
  await settle();
  assert.deepEqual(w.applied, [null, "lines for B"]);
});

test("sign-out during a read: nothing from member A lands afterwards", async () => {
  const w = world();
  w.switchTo("signed-out");
  w.pending[0].resolve("lines for A");
  await settle();
  assert.deepEqual(w.applied, [null]);
  w.flush();
  w.pending[1].resolve(null); // the board answers access:false, mapped to null
  await settle();
  assert.deepEqual(w.applied, [null, null]);
});

test("two quick swaps run one deferred read, for the last account", async () => {
  const w = world();
  w.switchTo("B");
  w.switchTo("C");
  w.flush();
  assert.equal(w.pending.length, 2);
  assert.equal(w.pending[1].who, "C");
});

test("stop drops late answers and deferred reads, and unsubscribes", async () => {
  const w = world();
  w.switchTo("B");
  w.reader.stop();
  w.flush();
  w.pending[0].resolve("lines for A");
  await settle();
  assert.equal(w.pending.length, 1);
  assert.deepEqual(w.applied, [null]);
  assert.equal(w.unsubscribed(), true);
  w.reader.refresh();
  assert.equal(w.pending.length, 1);
});

test("a same-account token refresh neither clears nor re-reads", async () => {
  // onUserChange (auth-user.ts) returns early when the session's user id is unchanged, so a
  // TOKEN_REFRESHED or foreground SIGNED_IN for the same account never calls `changed`.
  const src = readFileSync("src/lib/auth-user.ts", "utf8");
  assert.match(src, /if \(id === current\) return;/);
  const w = world();
  w.pending[0].resolve("lines for A");
  await settle();
  w.reader.refresh(); // the 2-minute poll
  w.pending[1].resolve("lines for A, newer");
  await settle();
  assert.deepEqual(w.applied, ["lines for A", "lines for A, newer"]);
});

test("the SOG hook reads through memberRead with onUserChange", () => {
  const src = readFileSync("src/lib/use-nhl-sog-lines.ts", "utf8");
  // The read is wrapped ({ page }) so the Shots tab can tell a failed read from a pending one.
  assert.match(src, /memberRead<\{ page: SportPage \| null \}>\(/);
  assert.match(src, /subscribe: onUserChange/);
});
