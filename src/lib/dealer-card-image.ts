// Capture only the published face, never the member's slip, comments or account controls.
export async function dealerCardImage(button: HTMLButtonElement) {
  const shell = button.closest<HTMLElement>(".dealer-shell");
  const face = shell?.querySelector<HTMLElement>(":scope > .dc");
  if (!shell || !face) throw Error("Missing Dealer card");
  const { toBlob } = await import("html-to-image");
  const host = shell.cloneNode(false) as HTMLElement;
  host.removeAttribute("id");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  const copy = face.cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll(
      "button, details, .publication-controls, [role=status], [role=alert], textarea",
    )
    .forEach((el) => el.remove());
  host.append(copy);
  // Measure at the original viewport width to retain grid and type breakpoints.
  const holder = document.createElement("div");
  holder.style.cssText =
    "position:fixed;left:-20000px;top:0;pointer-events:none";
  holder.style.width = shell.getBoundingClientRect().width + "px";
  holder.append(host);
  shell.after(holder);
  try {
    await document.fonts.ready;
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) throw Error("Empty card");
    const png = await toBlob(host, {
      pixelRatio: Math.min(1080 / width, 4096 / height),
      backgroundColor: "#19151b",
      style: { margin: "0", boxSizing: "border-box" },
      preferredFontFormat: "woff2",
    });
    if (!png) throw Error("No card image");
    return png;
  } finally {
    holder.remove();
  }
}
