"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./sports-desk-menu.css";

/**
 * Sports Desk menu (Mike, Dec 29): a glowing gold "Sports Desk" button in the top-left of the
 * header opens a panel listing every sport we track, so the desks have one home on every page
 * (Home has no sport rail). The sport links are rendered by the server and passed in as children.
 *
 * The panel is a native modal <dialog> (showModal): it sits in the browser's top layer, so the
 * header's backdrop-filter cannot clip it, and everything behind it is inert (no focus or clicks
 * reach the page or another overlay). Escape closes it natively; Tab wraps inside it rather than
 * leaving for the browser's toolbar. The page is scroll-locked by CSS only while the dialog is open
 * (html:has(.sdm-dialog[open])), so no saved value can be left behind; focus returns to the button.
 */
export default function SportsDeskMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = useId();
  const path = usePathname();

  const hide = useCallback(() => {
    if (dialog.current?.open) dialog.current.close();
  }, []);
  const show = () => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    setOpen(true);
  };
  // The links exist only while open (a closed menu adds no hidden duplicates of the site's sport
  // links); once rendered, focus goes to the first sport, the list the member opened this for.
  useEffect(() => {
    if (open) dialog.current?.querySelector<HTMLElement>("nav a")?.focus();
  }, [open]);
  // Every way of closing (Escape, backdrop, X, a link, navigation) ends here.
  const onClose = () => {
    setOpen(false);
    if (button.current?.isConnected) button.current.focus({ preventScroll: true });
  };

  useEffect(hide, [path, hide]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="sdm-toggle"
        aria-expanded={open}
        aria-controls={`${title}-panel`}
        aria-haspopup="dialog"
        aria-label="Sports Desk"
        onClick={() => (open ? hide() : show())}
      >
        <Menu size={20} aria-hidden="true" />
        <span className="sdm-long">Sports Desk</span>
        <span className="sdm-short" aria-hidden="true">Desk</span>
      </button>
      <dialog
        ref={dialog}
        id={`${title}-panel`}
        className="sdm-dialog"
        aria-labelledby={title}
        onClose={onClose}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button")];
          if (!items.length) return;
          const first = items[0], last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }}
        onClick={(e) => {
          // The dialog box itself is the dimmed area around the panel: a click there closes.
          if (e.target === e.currentTarget || (e.target as HTMLElement).closest("a")) hide();
        }}
      >
        {open && (
          <div className="sdm-panel">
            <header className="sdm-head">
              <h2 id={title}>Sports Desk</h2>
              <button type="button" className="sdm-close" aria-label="Close Sports Desk" onClick={hide}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <nav aria-label="Sports we track">{children}</nav>
          </div>
        )}
      </dialog>
    </>
  );
}
