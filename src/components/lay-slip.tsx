"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { viewerAuth } from "@/lib/viewer-auth";
import { onUserChange } from "@/lib/auth-user";
import { supabase } from "@/lib/supabase";
import { gamblySlipSelection } from "@/lib/lay-gambly";
import GamblyLink from "./gambly-link";
import "@/app/lay-slip.css";
import {
  SAVED_LAYS_EVENT,
  combinedPrice,
  defaultLayTitle,
  canFlip,
  flipLeg,
  fmtOdds,
  legClosed,
  legPrice,
  parseSlip,
  removeLeg,
  saveRequest,
  slipStorageKey,
  slipText,
  toggleLeg,
  type SlipLeg,
} from "@/lib/lay-slip";

/**
 * Storage events cover other tabs; the local event covers sibling desks in this tab.
 */
export function useLaySlip() {
  const [storageError, setStorageError] = useState("");
  const persisted = useRef<SlipLeg[]>([]);
  const [owner, setOwner] = useState<string | null>(null);
  const [legs, setLegs] = useState<SlipLeg[]>([]);
  const snapshot = useRef<string | null>(null);

  useEffect(() => {
    let viewer: string | null = null;
    let active = true;
    const read = (id: string) => {
      viewer = id;
      try {
        snapshot.current = localStorage.getItem(slipStorageKey(id));
        setStorageError("");
      } catch {
        snapshot.current = null;
        setStorageError("Slip storage is unavailable on this device.");
      }
      persisted.current = parseSlip(snapshot.current);
      setLegs(persisted.current);
      setOwner(id);
    };
    const sync = (e: StorageEvent | CustomEvent<{key:string; source:unknown}>) => {
      const key = "key" in e ? e.key : e.detail.key;
      if (viewer === null || (key !== null && key !== slipStorageKey(viewer))) return;
      if (e instanceof CustomEvent && e.detail.source === snapshot) return;
      read(viewer);
    };
    void viewerAuth.getSession().then(r => {
      if (active && viewer === null) read(r.data.session?.user.id ?? "");
    });
    const stop = onUserChange(id => read(id ?? ""));
    window.addEventListener("storage", sync);
    window.addEventListener("vq:slip", sync as EventListener);
    return () => {
      active = false;
      stop();
      window.removeEventListener("storage", sync);
      window.removeEventListener("vq:slip", sync as EventListener);
    };
  }, []);

  useEffect(() => {
    if (owner === null || legs === persisted.current) return;
    const key = slipStorageKey(owner);
    try {
      const stored = localStorage.getItem(key);
      if (stored !== snapshot.current) {
        snapshot.current = stored;
        persisted.current = parseSlip(stored);
        setLegs(persisted.current);
        setStorageError("Your slip changed in another tab. Review it and try again.");
        return;
      }
      const next = JSON.stringify(legs);
      localStorage.setItem(key, next);
      snapshot.current = next;
      persisted.current = legs;
      setStorageError("");
      window.dispatchEvent(new CustomEvent("vq:slip", { detail: { key, source:snapshot } }));
    } catch {
      setStorageError("Could not save this slip on your device. Changes reverted.");
      setLegs(persisted.current);
    }
  }, [legs, owner]);

  const toggle = useCallback(
    (leg: SlipLeg) => setLegs((s) => toggleLeg(s.filter(l => !legClosed(l, Date.now())), leg)),
    [],
  );
  const remove = useCallback(
    (key: string) => setLegs((s) => removeLeg(s, key)),
    [],
  );
  const flip = useCallback(
    (key: string) => setLegs((s) => flipLeg(s, key)),
    [],
  );
  const clear = useCallback(() => setLegs([]), []);
  return { legs, toggle, remove, flip, clear, owner, storageError, setLegs };
}

export type LaySlipApi = ReturnType<typeof useLaySlip>;

/** The floating slip above the tab bar; tap to open the full slip sheet. */
export function LaySlipDock({
  slip,
  desk = false,
}: {
  slip: LaySlipApi;
  desk?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    if (!slip.legs.length) setOpen(false);
  }, [slip.legs.length]);

  const openLegs = slip.legs.filter((l) => !legClosed(l, now));
  const entertainment = openLegs.some((l) => l.inclusive);
  const closed = slip.legs.length - openLegs.length;
  const started = slip.legs.filter(
    (leg) => Date.parse(leg.tipoff) <= now,
  ).length;
  const unavailable = closed - started;
  const price = combinedPrice(slip.legs, now);
  const gamblySelection = gamblySlipSelection(slip.legs, now);

  function allowGamblyTransfer() {
    const currentTime = Date.now();
    if (
      gamblySelection &&
      gamblySlipSelection(slip.legs, currentTime) === gamblySelection
    ) {
      return true;
    }
    setNow(currentTime);
    setNote(
      "A selection is no longer available. Review the remaining legs before opening Gambly.",
    );
    return false;
  }

  async function share() {
    const text = slipText(slip.legs, now);
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote("Copied to your clipboard.");
    } catch {
      setNote("Could not share from this browser.");
    }
  }

  // Saved on the account: the server rebuilds every leg from FanDuel's current quote.
  async function save() {
    if (saving || entertainment) return;
    setSaving(true);
    setNote("");
    try {
      const r = await supabase.rpc("create_member_prop_lay", {
        p_title: defaultLayTitle(slip.legs, now),
        p_legs: saveRequest(slip.legs, now),
      });
      if (r.error) {
        setNote(
          /active membership|sign in/i.test(r.error.message)
            ? "Sign in with an active membership to save lays."
            : r.error.message.replace(/^.*?:\s*/, "") ||
                "Could not save. Try again.",
        );
        return;
      }
      setNote("Saved to Saved prop lays.");
      window.dispatchEvent(new Event(SAVED_LAYS_EVENT));
    } catch {
      setNote("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const warning = slip.storageError ? <p role="alert">{slip.storageError}</p> : null;
  if (!slip.legs.length) return warning;
  return (
    <>
      {warning}
      <button
        type="button"
        className="lay-dock"
        onClick={() => {
          setNote("");
          setOpen(true);
        }}
        aria-haspopup="dialog"
      >
        <span className="lay-dock-count">{openLegs.length}</span>
        <span className="lay-dock-text">
          <b>
            {openLegs.length} {openLegs.length === 1 ? "leg" : "legs"} on your
            slip
          </b>
          <small>
            {entertainment
              ? "Entertainment · markets unconfirmed"
              : desk && openLegs.length === 1
                ? [
                    openLegs[0].player,
                    openLegs[0].side,
                    openLegs[0].line,
                    openLegs[0].stat,
                  ].join(" ")
                : price == null
                  ? openLegs.length < 2
                    ? "Add one more leg to combine"
                    : "Combined price unavailable"
                  : `Combined at quoted prices ${fmtOdds(price)}`}
          </small>
        </span>
        <span className="lay-dock-go">
          {desk && !entertainment ? (
            <>
              View<span> &amp; save</span> slip
            </>
          ) : (
            "View slip"
          )}
        </span>
      </button>
      <dialog
        ref={sheet}
        className="lay-sheet"
        aria-label="Your slip"
        onClose={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
      >
        <div className="lay-sheet-body">
          <span className="lay-sheet-grip" aria-hidden="true" />
          <header className="lay-sheet-head">
            <h2>Your slip</h2>
            <button
              type="button"
              className="lay-sheet-close"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </header>
          <ul className="lay-legs">
            {slip.legs.map((l) => {
              const isClosed = legClosed(l, now);
              return (
                <li key={l.key} className={isClosed ? "is-closed" : ""}>
                  <span className="lay-leg-who">
                    <b>{l.player}</b>
                    <small>
                      {l.game}
                      {isClosed
                        ? Date.parse(l.tipoff) <= now
                          ? " · game started, not counted"
                          : " · quote unavailable, not counted"
                        : ""}
                    </small>
                  </span>
                  {canFlip(l) ? (
                    <button
                      type="button"
                      className={`lay-side ${l.side === "over" ? "is-over" : "is-under"}`}
                      onClick={() => slip.flip(l.key)}
                      aria-label={`${l.side === "over" ? "Over" : "Under"} ${l.line} ${l.stat}. Switch to ${l.side === "over" ? "under" : "over"}`}
                      disabled={isClosed}
                    >
                      {l.side === "over" ? "O" : "U"} {l.line} {l.stat}
                    </button>
                  ) : (
                    <span
                      className="lay-side is-over"
                      title={l.book ? `${l.book} price` : undefined}
                    >
                      {l.inclusive ? l.line + "+" : "O " + l.line} {l.stat}
                    </span>
                  )}
                  <span className="lay-leg-price">
                    {!l.inclusive && fmtOdds(legPrice(l))}
                  </span>
                  <button
                    type="button"
                    className="lay-leg-remove"
                    onClick={() => slip.remove(l.key)}
                    aria-label={`Remove ${l.player} from your slip`}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="lay-total">
            <span>
              {openLegs.length} open {openLegs.length === 1 ? "leg" : "legs"}
              {started ? ` · ${started} started` : ""}
              {unavailable ? ` · ${unavailable} unavailable` : ""}
            </span>
            <b>{price == null ? "—" : fmtOdds(price)}</b>
          </div>
          <p className="lay-fine">
            {entertainment ? (
              "Entertainment targets are saved on this device only. Exact markets are unconfirmed. Remove these targets to save a priced lay."
            ) : (
              <>
                Combined from each leg&rsquo;s quoted price (FanDuel; soccer
                legs use the best book quoting them); books price same-game legs
                differently, so treat it as a reference. Tap O/U to switch sides
                (soccer props are over only). Save lay keeps it in Saved prop
                lays. To use Gambly, copy your recorded selections and paste
                them there. This does not verify current lines or prices; review
                any changes before using them. Research, not a wager
                confirmation or a guarantee. 21+.
              </>
            )}
          </p>
          <div className="lay-actions">
            <button
              type="button"
              className="lay-save"
              onClick={save}
              disabled={saving || entertainment || openLegs.length < 2}
            >
              {saving ? "Saving…" : "Save lay"}
            </button>
            <div className="lay-gambly">
              <GamblyLink
                key={gamblySelection ?? "unavailable"}
                url="https://gambly.com/"
                label="Open in Gambly ↗"
                selection={gamblySelection ?? undefined}
                beforeOpen={async () => allowGamblyTransfer()}
                allowTransfer={allowGamblyTransfer}
                disabled={!gamblySelection}
                portalDialog
                showKalshi={false}
              />
            </div>
            <button type="button" className="lay-share" onClick={share}>
              Share slip
            </button>
            <button type="button" className="lay-clear" onClick={slip.clear}>
              Clear slip
            </button>
          </div>
          {!gamblySelection && slip.legs.length >= 2 ? (
            <p className="lay-note" role="status">
              {slip.legs.some((l) => l.sport === "soccer")
                ? "Gambly copy covers NBA, NHL and NFL legs. Remove soccer legs to use it."
                : "Gambly needs the whole slip. Refresh or remove selections that have expired or need a newer quote."}
            </p>
          ) : null}
          {note ? (
            <p className="lay-note" role="status">
              {note}
            </p>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
