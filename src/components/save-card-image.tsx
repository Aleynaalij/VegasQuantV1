"use client";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { ImageDown } from "lucide-react";
import "./save-card-image.css";

export async function pngFromUrl(src: string) {
  const r = await fetch(src, { cache: "force-cache" });
  if (!r.ok) throw Error("Image unavailable");
  const blob = await r.blob();
  if (blob.type !== "image/png" || !blob.size) throw Error("Not an image");
  return blob;
}

// Keep sharing in the tap handler. If rendering outlasts user activation,
// the preview offers a fresh gesture with the same, already prepared file.
export default function SaveCardImage({
  make,
  filename,
  disabled = false,
  label = "Save image",
}: {
  make: (button: HTMLButtonElement) => Promise<Blob> | Blob;
  filename: string;
  disabled?: boolean;
  label?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const [preview, setPreview] = useState<{
    url: string;
    file: File;
    retry: boolean;
  } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!preview) return;
    const d = dialog.current!;
    d.showModal();
    return () => {
      URL.revokeObjectURL(preview.url);
    };
  }, [preview]);
  async function save() {
    if (busy || !button.current) return;
    const trigger = button.current;
    setBusy(true);
    setError(false);
    try {
      const blob = await make(trigger);
      if (!trigger.isConnected) return;
      if (!blob.size || blob.type !== "image/png") throw Error("Invalid image");
      const file = new File([blob], filename, { type: blob.type });
      let retry = false;
      try {
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          retry = true;
          await navigator.share({ files: [file] });
          return;
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
      if (trigger.isConnected)
        setPreview({ file, url: URL.createObjectURL(file), retry });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="secondary vq-save-image"
        disabled={disabled || busy}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={() => void save()}
      >
        <ImageDown aria-hidden size={17} />
        {busy ? "Preparing…" : label}
      </button>
      {error && (
        <small role="alert">
          Couldn’t prepare this image. Please try again.
        </small>
      )}
      {preview &&
        createPortal(
          <dialog
            ref={dialog}
            className="vq-photo"
            aria-label="Save card image"
            onClose={() => setPreview(null)}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <strong>Save image</strong>
              <button type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
            <p>
              Press and hold the image to save it to Photos. On desktop,
              right-click and choose Save Image As.
            </p>
            {preview.retry && (
              <button
                type="button"
                onClick={() =>
                  navigator
                    .share({ files: [preview.file] })
                    .then(() => dialog.current?.close())
                    .catch(() => {})
                }
              >
                Open share sheet
              </button>
            )}
            <img src={preview.url} alt="Vegas Quant card" />
          </dialog>,
          document.body,
        )}
    </>
  );
}
