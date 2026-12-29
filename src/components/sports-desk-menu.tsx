"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./sports-desk-menu.css";

/**
 * Sports Desk menu (Mike, Dec 29): a glowing gold "Sports Desk" button in the top-left of the
 * header opens a panel listing every sport we track, so the desks have one home on every page
 * (Home has no sport rail). The sport links are rendered by the server and passed in as children.
 */
export default function SportsDeskMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = useId();
  const path = usePathname();

  // Close on navigation, Escape, and return focus to the button.
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const restore = button.current;
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>("a, button")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = overflow;
      restore?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="sdm-toggle"
        aria-expanded={open}
        aria-controls={open ? `${title}-panel` : undefined}
        aria-haspopup="dialog"
        aria-label="Sports Desk"
        onClick={() => setOpen((v) => !v)}
      >
        <Menu size={20} aria-hidden="true" />
        <span>Sports Desk</span>
      </button>
      {open && (
        <div className="sdm-layer">
          <button type="button" className="sdm-backdrop" aria-label="Close Sports Desk" tabIndex={-1} onClick={() => setOpen(false)} />
          <div
            ref={panel}
            id={`${title}-panel`}
            className="sdm-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={title}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a")) setOpen(false);
            }}
          >
            <header className="sdm-head">
              <h2 id={title}>Sports Desk</h2>
              <button type="button" className="sdm-close" aria-label="Close Sports Desk" onClick={() => setOpen(false)}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <nav aria-label="Sports we track">{children}</nav>
          </div>
        </div>
      )}
    </>
  );
}
