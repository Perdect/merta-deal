"use client";
import * as React from "react";
import { Camera, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/overlay";
import { cn, formatDateTime } from "@/lib/utils";

/**
 * "View photo": asks for a five-minute signed link only when tapped, and shows the picture in a dialog.
 * The link is not kept: opening it again asks for a new one.
 */
export function DeliveryPhotoButton({ takenAt, open, label = "View photo", className }: { takenAt: string; open: () => Promise<string | null>; label?: string; className?: string }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const show = async () => {
    setBusy(true); setFailed(false);
    const u = await open().catch(() => null);
    setBusy(false);
    if (u) setUrl(u); else setFailed(true);
  };
  return (
    <>
      <button type="button" onClick={show} disabled={busy} className={cn("tap inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-3.5 text-sm font-semibold text-ink hover:bg-surface disabled:opacity-60", className)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Camera className="h-4 w-4 text-ink-3" aria-hidden />}{label}
      </button>
      {failed ? <p role="alert" className="mt-1.5 text-xs font-medium text-danger">The photo could not be opened. Check your connection and try again.</p> : null}
      <Modal open={Boolean(url)} onClose={() => setUrl(null)} title="Delivery photo" description={`Taken ${formatDateTime(takenAt)}`} size="lg">
        {url ? (
          // A short-lived signed link to a private file: it must not go through the public picture resizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Photo of the delivered order, taken by the delivery partner" className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-lg" />
        ) : null}
      </Modal>
    </>
  );
}
